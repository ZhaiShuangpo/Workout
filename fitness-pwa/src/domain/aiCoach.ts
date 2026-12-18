import type { GoogleGenAI } from '@google/genai';
import {
  db,
  isCardioExercise,
  isTimedHoldExercise,
  type AiFollowUpItem,
  type BodyMetric,
  type Exercise,
  type TrainingGoal,
  type UserProfile,
  type WorkoutSession,
  type WorkoutSet,
  type WorkoutTemplate
} from '../db.ts';
import {
  estimatedOneRepMax,
  exerciseMeetsPlan,
  formatRecordedSet,
  getDistanceMeters,
  getDurationSeconds,
  groupSessionSetsByExercise,
  setVolume
} from './fitness.ts';

export interface AiWorkoutAnalysis {
  headline: string;
  loadScore: string;
  coachReview: string[];
  biomechanics: string[];
  nutrition: {
    postWorkout: string;
    dailyMacroTip: string;
  };
  nextPlanAdvice: string[];
}

export const FOLLOW_UP_QUICK_PROMPTS = [
  '换个更省事的家常菜搭配',
  '给我3个针对今天的拉伸动作',
  '下周怎么安全加重量？'
] as const;

const GEMINI_API_KEY_STORAGE = 'fitness_gemini_api_key';
const GEMINI_MODEL_STORAGE = 'fitness_gemini_model';
const GEMINI_BASE_URL_STORAGE = 'fitness_gemini_base_url';
const DEFAULT_TIMEOUT_MS = 45_000;
const TEST_TIMEOUT_MS = 20_000;

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (默认 · 极速低拥堵)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (均衡新一代主力)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (高阶深度分析)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (旗舰专家 · 仅付费层)' }
] as const;

// 自动降级链仅包含全层级高可用模型，避免免费用户误落入仅付费层的 Neon
const FALLBACK_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-carbon'
] as const;

const VALID_MODEL_IDS = new Set<string>(AVAILABLE_GEMINI_MODELS.map(m => m.id));

export const GOAL_LABELS: Record<TrainingGoal, string> = {
  hypertrophy: '增肌塑形',
  strength: '力量突破',
  fat_loss: '减脂控体',
  health: '健康体能'
};

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    throw new Error('自定义 API 代理地址须以 https:// 或 http:// 开头');
  }
  return trimmed;
}

export function getThinkingLevelForModel(model: string): 'low' | 'medium' {
  // Gemini 4 系列最低支持 low，禁止传 minimal；Flash-Lite 用 low 保障极速稳定，Gemini 4 用 medium 平衡深度与响应速度
  if (model === 'gemini-3.5-flash-lite') return 'low';
  return 'medium';
}

export function getGeminiConfig(): { apiKey: string; model: string; baseUrl: string } {
  if (typeof localStorage === 'undefined') {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL, baseUrl: '' };
  }
  const apiKey = (localStorage.getItem(GEMINI_API_KEY_STORAGE) || '').trim();
  const savedModel = (localStorage.getItem(GEMINI_MODEL_STORAGE) || '').trim();
  const model = VALID_MODEL_IDS.has(savedModel) ? savedModel : DEFAULT_GEMINI_MODEL;
  const rawBaseUrl = (localStorage.getItem(GEMINI_BASE_URL_STORAGE) || '').trim();
  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(rawBaseUrl);
  } catch {
    baseUrl = '';
  }
  return { apiKey, model, baseUrl };
}

export function saveGeminiConfig(
  apiKey: string,
  model: string = DEFAULT_GEMINI_MODEL,
  baseUrl: string = ''
) {
  if (typeof localStorage === 'undefined') return;
  const cleanKey = apiKey.trim();
  const cleanModel = VALID_MODEL_IDS.has(model.trim()) ? model.trim() : DEFAULT_GEMINI_MODEL;
  const cleanBaseUrl = normalizeBaseUrl(baseUrl);

  if (cleanKey) {
    localStorage.setItem(GEMINI_API_KEY_STORAGE, cleanKey);
  } else {
    localStorage.removeItem(GEMINI_API_KEY_STORAGE);
  }
  localStorage.setItem(GEMINI_MODEL_STORAGE, cleanModel);

  if (cleanBaseUrl) {
    localStorage.setItem(GEMINI_BASE_URL_STORAGE, cleanBaseUrl);
  } else {
    localStorage.removeItem(GEMINI_BASE_URL_STORAGE);
  }
}

export function hasGeminiApiKey(): boolean {
  return getGeminiConfig().apiKey.length > 0;
}

/**
 * 判断当次训练是否构成“有效训练”：
 * 至少包含 1 组正式力量/计时组，或至少 1 组有效时长/距离的有氧运动（排除仅有热身组或空白组）
 */
export function isValidWorkoutForAi(sets: WorkoutSet[]): boolean {
  if (!sets || sets.length === 0) return false;
  return sets.some(s => {
    if (s.setKind === 'warmup') return false;
    return s.reps > 0 || getDurationSeconds(s) > 0 || getDistanceMeters(s) > 0;
  });
}

export function parseAiAnalysisJson(raw: string): AiWorkoutAnalysis | null {
  if (!raw || !raw.trim()) return null;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as Partial<AiWorkoutAnalysis>;
    const toStrList = (val: unknown): string[] =>
      Array.isArray(val) ? val.map(v => String(v).trim()).filter(Boolean) : [];

    const coachReview = toStrList(parsed.coachReview);
    const biomechanics = toStrList(parsed.biomechanics);
    const nextPlanAdvice = toStrList(parsed.nextPlanAdvice);
    const postWorkout = String(parsed.nutrition?.postWorkout || '').trim();
    const dailyMacroTip = String(parsed.nutrition?.dailyMacroTip || '').trim();

    if (coachReview.length === 0 && biomechanics.length === 0 && !postWorkout) {
      return null;
    }

    return {
      headline: String(parsed.headline || '今日训练专家复盘报告').trim(),
      loadScore: String(parsed.loadScore || '已评估').trim(),
      coachReview: coachReview.length > 0 ? coachReview : ['已完成本次有效训练刺激。'],
      biomechanics: biomechanics.length > 0 ? biomechanics : ['注意训练目标肌群的静态拉伸与关节放松。'],
      nutrition: {
        postWorkout: postWorkout || '练后 1 小时内建议补充优质蛋白与适量碳水化合物。',
        dailyMacroTip: dailyMacroTip || '全天保持充足饮水与蛋白质摄入。'
      },
      nextPlanAdvice: nextPlanAdvice.length > 0 ? nextPlanAdvice : ['下次训练保持动作质量，视恢复状态小幅进阶。']
    };
  } catch {
    return null;
  }
}

export interface PromptBuildInput {
  session: WorkoutSession;
  sessionSets: WorkoutSet[];
  template?: WorkoutTemplate;
  exerciseMap: Map<number, Exercise>;
  profile?: UserProfile;
  recentBodyMetrics: BodyMetric[];
  pastSessions: WorkoutSession[];
  pastSetsBySession: Map<number, WorkoutSet[]>;
}

export function buildWorkoutAnalysisPrompt(input: PromptBuildInput): string {
  const {
    session,
    sessionSets,
    template,
    exerciseMap,
    profile,
    recentBodyMetrics,
    pastSessions,
    pastSetsBySession
  } = input;

  const effectiveWeight = session.bodyWeight ?? recentBodyMetrics[0]?.weight ?? profile?.weight ?? 70;
  const heightCm = profile?.height;
  const bmiStr =
    heightCm && heightCm >= 100
      ? `，BMI ${(effectiveWeight / Math.pow(heightCm / 100, 2)).toFixed(1)}`
      : '';
  const genderStr = profile?.gender === 'female' ? '女' : profile?.gender === 'male' ? '男' : '未填';
  const ageStr = profile?.age ? `${profile.age}岁` : '未填';
  const heightStr = heightCm ? `${heightCm}cm` : '未填';
  const goalStr = profile?.goal ? GOAL_LABELS[profile.goal] : '综合增肌与健康体能';
  const injuryStr = profile?.injuryNotes?.trim() || '无特殊伤病记录';

  // 近 30 天体重变化趋势
  let weightTrendStr = '暂无近期多次记录';
  if (recentBodyMetrics.length >= 2) {
    const sorted = recentBodyMetrics.toSorted((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const oldest = sorted[0];
    const newest = sorted[sorted.length - 1];
    const diff = Number((newest.weight - oldest.weight).toFixed(1));
    weightTrendStr = `近期从 ${oldest.weight}kg 变为 ${newest.weight}kg (${diff >= 0 ? `+${diff}` : diff}kg)`;
  }

  // 近期训练频率与疲劳背景
  const sessionStartMs = new Date(session.startTime).getTime();
  const sevenDaysAgo = sessionStartMs - 7 * 86400000;
  const twentyEightDaysAgo = sessionStartMs - 28 * 86400000;
  const count7d = pastSessions.filter(s => {
    const t = new Date(s.startTime).getTime();
    return t >= sevenDaysAgo && t < sessionStartMs;
  }).length;
  const count28d = pastSessions.filter(s => {
    const t = new Date(s.startTime).getTime();
    return t >= twentyEightDaysAgo && t < sessionStartMs;
  }).length;

  const prevSession = pastSessions.find(s => new Date(s.startTime).getTime() < sessionStartMs);
  let prevSessionSummary = '无更早历史训练';
  if (prevSession) {
    const daysAgo = Math.max(0, Math.round((sessionStartMs - new Date(prevSession.startTime).getTime()) / 86400000));
    const prevSets = pastSetsBySession.get(prevSession.id!) || [];
    const prevMuscles = Array.from(
      new Set(
        prevSets
          .map(s => exerciseMap.get(s.exerciseId)?.muscleGroup)
          .filter((m): m is string => Boolean(m))
      )
    ).join('、');
    prevSessionSummary = `距上一练间隔 ${daysAgo} 天（上次涉及部位：${prevMuscles || '综合'}）`;
  }

  // 本次训练总体统计
  const endMs = session.endTime ? new Date(session.endTime).getTime() : Date.now();
  const durationMins = Math.max(1, Math.round((endMs - sessionStartMs) / 60000));
  const totalVolumeKg = Math.round(
    sessionSets.reduce((sum, s) => {
      const ex = exerciseMap.get(s.exerciseId);
      return sum + (ex?.type === 'cardio' ? 0 : setVolume(s, ex, effectiveWeight));
    }, 0)
  );

  const orderedGroups = groupSessionSetsByExercise(sessionSets, template);
  const exerciseLines: string[] = [];

  orderedGroups.forEach((group, idx) => {
    const ex = exerciseMap.get(group.exerciseId);
    const exName = ex?.name || `动作#${group.exerciseId}`;
    const isCardio = isCardioExercise(ex);
    const isTimed = isTimedHoldExercise(ex);
    const plan = template?.exercises?.find(p => p.exerciseId === group.exerciseId);

    const setDescriptions = group.sets.map((s, sIdx) => {
      const kindTag = isCardio ? '' : s.setKind === 'warmup' ? '[热身]' : '[正式]';
      const rpeTag = !isCardio && s.rpe ? `@RPE${s.rpe}` : '';
      return `第${sIdx + 1}组${kindTag} ${formatRecordedSet(s, ex)}${rpeTag}`;
    });

    const todayMax1RM = group.sets.reduce((max, s) => {
      const rm = estimatedOneRepMax(s, ex, effectiveWeight);
      return rm && rm > max ? rm : max;
    }, 0);
    const todayExVol = Math.round(
      group.sets.reduce((sum, s) => sum + setVolume(s, ex, effectiveWeight), 0)
    );

    const planStatus = plan
      ? `计划目标(${plan.targetSets}组, ${exerciseMeetsPlan(sessionSets, plan, ex) ? '已达标' : '未完全达标'})`
      : '自由安排';

    // 查找该动作上一次已完成训练的表现进行纵向对比
    let historyComparison = '历史对标：首次记录该动作';
    for (const pSess of pastSessions) {
      if (new Date(pSess.startTime).getTime() >= sessionStartMs) continue;
      const pSets = (pastSetsBySession.get(pSess.id!) || [])
        .filter(s => s.exerciseId === group.exerciseId)
        .toSorted((a, b) => (a.setNumber || 0) - (b.setNumber || 0) || (a.id || 0) - (b.id || 0));
      if (pSets.length > 0) {
        const pWeight = pSess.bodyWeight ?? effectiveWeight;
        const pWorking = pSets.filter(s => s.setKind !== 'warmup');
        const refSets = pWorking.length > 0 ? pWorking : pSets;
        const pMax1RM = pSets.reduce((max, s) => {
          const rm = estimatedOneRepMax(s, ex, pWeight);
          return rm && rm > max ? rm : max;
        }, 0);
        const pVol = Math.round(pSets.reduce((sum, s) => sum + setVolume(s, ex, pWeight), 0));
        const daysGap = Math.max(1, Math.round((sessionStartMs - new Date(pSess.startTime).getTime()) / 86400000));
        const pSetSummary = refSets.map(s => formatRecordedSet(s, ex)).join(', ');
        const rmDiffStr =
          !isCardio && !isTimed && todayMax1RM > 0 && pMax1RM > 0
            ? `，估算1RM对比上次 ${todayMax1RM - pMax1RM >= 0 ? '+' : ''}${(todayMax1RM - pMax1RM).toFixed(1)}kg`
            : '';
        const volDiffStr =
          !isCardio && !isTimed && pVol > 0
            ? `，单动作容量对比上次 ${todayExVol - pVol >= 0 ? '+' : ''}${todayExVol - pVol}kg`
            : '';
        historyComparison = `上次同动作(${daysGap}天前)：正式组[${pSetSummary}]${rmDiffStr}${volDiffStr}`;
        break;
      }
    }

    exerciseLines.push(
      `${idx + 1}. 【${exName}】(${ex?.muscleGroup || '综合'} | 模式:${ex?.movementPattern || '常规'} | 器械:${ex?.equipment || '通用'}${ex?.note ? ` | 器械设置:${ex.note}` : ''})\n` +
        `   - ${planStatus}${!isCardio && !isTimed ? ` | 今日容量:${todayExVol}kg | 今日最高估算1RM:${todayMax1RM.toFixed(1)}kg` : ''}\n` +
        `   - 今日明细：${setDescriptions.join('；')}\n` +
        `   - ${historyComparison}`
    );
  });

  return [
    `【受训者身体与结构档案】`,
    `- 性别：${genderStr} | 年龄：${ageStr} | 身高：${heightStr} | 当前体重：${effectiveWeight}kg${bmiStr}`,
    `- 近期体重趋势：${weightTrendStr}`,
    `- 核心训练目标：${goalStr}`,
    `- 关节/体态/伤病备忘：${injuryStr}`,
    ``,
    `【近期频率与恢复背景】`,
    `- 过去7天已完成训练：${count7d} 次 | 过去28天已完成：${count28d} 次`,
    `- ${prevSessionSummary}`,
    ``,
    `【本次训练总览】`,
    `- 训练主题：${template ? template.name : '自由训练'}`,
    `- 训练用时：${durationMins} 分钟 | 总抗阻容量：${totalVolumeKg} kg | 总记录组数：${sessionSets.length} 组`,
    ``,
    `【按执行顺序的动作明细与纵向历史对比】`,
    exerciseLines.join('\n')
  ].join('\n');
}

const SYSTEM_INSTRUCTION = `你是由以下三位顶尖专家组成的私人运动健康专家委员会：
1. CSCS认证资深体能与力量训练教练（聚焦：渐进超负荷评估、RPE神经疲劳监控、有效组数与动作编排顺序分析）；
2. 运动生物力学与人体结构学专家（聚焦：推拉/上下肢/前后链肌群张力平衡、关节剪切力与受训者伤病风险预警、练后精准解剖部位拉伸松解建议）；
3. ISSN注册运动营养师（聚焦：基于受训者真实体重、目标与当次训练消耗量，给出精准到克数并附带家常食物直观份量的练后黄金窗口与全天营养方案）。

请严格依据用户提供的【身体档案】、【本次动作明细】及【上次同动作对比数据】进行专业、克制、一针见血的联合复盘：
- 拒绝一切空洞客套话、套话与免责声明，所有判断必须锚定用户实际完成的动作名称、重量、次数、RPE与体重数值。
- 每条要点控制在 1~2 句话以内，极适合手机屏幕快速阅读。
- 营养建议同时给出精确克数（如蛋白质 30g、碳水 50g）与日常食物直观参照（如 1勺蛋白粉/4个鸡蛋白 + 1碗米饭/1根大香蕉）。`;

const FOLLOW_UP_SYSTEM_INSTRUCTION = `你是用户的私人运动健康专家团（体能教练 + 人体结构学专家 + 注册运动营养师），正在针对刚刚完成的本次训练复盘回答用户的追问。
要求：
- 严守极简克制原则，拒绝寒暄套话，直接给出清晰可落地执行的建议；
- 回答控制在 120~240 字以内，善用简短要点列表，适合手机屏幕一眼看完；
- 所有建议紧密结合用户本次完成的动作、重量/强度与身体情况。`;

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: {
      type: 'string',
      description: '一句话核心训练定调总结（25字以内，直指核心亮点或注意点）'
    },
    loadScore: {
      type: 'string',
      description: '训练质量与负荷评级标签，例如 "A · 稳健超负荷突破" 或 "B+ · 高疲劳维持刺激"'
    },
    coachReview: {
      type: 'array',
      items: { type: 'string' },
      description: '健身教练视角：针对今日容量、RPE强度、对比上次进步/回落及动作编排的2-3条具体点评'
    },
    biomechanics: {
      type: 'array',
      items: { type: 'string' },
      description: '人体结构学与运动康复视角：针对今日动作模式的关节受力、拮抗肌张力平衡及练后重点松解部位的2-3条建议'
    },
    nutrition: {
      type: 'object',
      properties: {
        postWorkout: {
          type: 'string',
          description: '练后1-2小时黄金窗口补充建议（含具体蛋白/碳水克数及常见食物直观份量）'
        },
        dailyMacroTip: {
          type: 'string',
          description: '结合训练目标与体重的全天热量、宏量营养素及补水/电解质微调建议'
        }
      },
      required: ['postWorkout', 'dailyMacroTip']
    },
    nextPlanAdvice: {
      type: 'array',
      items: { type: 'string' },
      description: '下次训练的具体可执行进阶或减载建议（明确到具体动作如何调整重量/次数/休息间隔，2-3条）'
    }
  },
  required: ['headline', 'loadScore', 'coachReview', 'biomechanics', 'nutrition', 'nextPlanAdvice']
};

interface InteractionResponsePayload {
  id?: string;
  steps?: {
    type?: string;
    content?: { type?: string; text?: string }[];
  }[];
}

export function extractInteractionOutputText(payload: InteractionResponsePayload): string {
  const steps = payload.steps || [];
  const chunks: string[] = [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step.type === 'model_output') {
      const stepText = (step.content || [])
        .filter(item => item.type === 'text' && typeof item.text === 'string')
        .map(item => item.text!)
        .join('');
      chunks.unshift(stepText);
    } else if (chunks.length > 0) {
      break;
    }
  }
  return chunks.join('');
}

async function createGenAIClient(
  apiKey: string,
  baseUrl: string = '',
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<GoogleGenAI> {
  const cleanBaseUrl = normalizeBaseUrl(baseUrl);
  const { GoogleGenAI: GenAIClient } = await import('@google/genai');
  return new GenAIClient({
    apiKey: apiKey.trim(),
    httpOptions: {
      ...(cleanBaseUrl ? { baseUrl: cleanBaseUrl } : {}),
      timeout: timeoutMs
    }
  });
}

export function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (typeof record.status === 'number') return record.status;
  if (typeof record.statusCode === 'number') return record.statusCode;
  if (typeof record.message === 'string') {
    const match = record.message.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function isRetryableModelError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status !== undefined) {
    return status === 503 || status === 502 || status === 504 || status === 429 || status === 404;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('high demand') || msg.includes('overloaded') || msg.includes('unavailable');
}

function isTransientCongestion(err: unknown): boolean {
  const status = getErrorStatus(err);
  return status === 503 || status === 502 || status === 504;
}

function isNetworkOrTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

export function formatGeminiError(err: unknown, hasCustomBaseUrl: boolean): string {
  const status = getErrorStatus(err);
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('timeout') || lower.includes('timed out') || (err instanceof Error && err.name === 'AbortError')) {
    return hasCustomBaseUrl
      ? 'AI 请求超时（超过 45 秒），请检查您的代理服务状态后重试'
      : 'AI 请求超时（超过 45 秒），国内网络直连 Google 偶发丢包，可在 AI 设置中填写自定义 API 代理地址';
  }

  if (isNetworkOrTimeoutError(err) && status === undefined) {
    return hasCustomBaseUrl
      ? '无法连接到您配置的自定义 API 代理地址，请检查代理域名与网络环境'
      : '无法直连 Google AI 接口（蜂窝/Wi-Fi 环境下常见）。请检查网络，或在 AI 设置中填写自定义 API 代理地址';
  }

  if (status === 400 && lower.includes('api key')) {
    return 'API Key 无效，请检查密钥是否填写完整且无多余空格';
  }
  if (status === 401 || status === 403) {
    return 'API Key 权限不足或无效（如选择了 Neon 旗舰模型需付费层权限）';
  }
  if (status === 429) {
    return '当前 API Key 请求频率或免费额度已达上限 (429)，请稍后再试';
  }
  if (status === 503 || lower.includes('high demand') || lower.includes('overloaded')) {
    return 'Gemini 官方节点当前处于访问高峰 (503 High Demand)，请稍等片刻后重试';
  }
  if (rawMsg) {
    return status ? `请求失败 (${status}): ${rawMsg}` : rawMsg;
  }
  return 'AI 服务请求失败，请稍后重试';
}

function delayMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function runWithModelFallback<T>(
  preferredModel: string,
  executor: (model: string) => Promise<T>,
  onFallback?: (nextModel: string) => void
): Promise<{ result: T; usedModel: string; didFallback: boolean }> {
  const primary = preferredModel || DEFAULT_GEMINI_MODEL;

  try {
    const result = await executor(primary);
    return { result, usedModel: primary, didFallback: false };
  } catch (firstErr) {
    let lastErr: unknown = firstErr;
    if (!isRetryableModelError(firstErr)) {
      throw firstErr;
    }

    // 503/502/504 瞬时拥堵时，短暂退避后对首选模型重试一次
    if (isTransientCongestion(firstErr)) {
      await delayMs(700);
      try {
        const retryResult = await executor(primary);
        return { result: retryResult, usedModel: primary, didFallback: false };
      } catch (retryErr) {
        lastErr = retryErr;
        if (!isRetryableModelError(retryErr)) {
          throw retryErr;
        }
      }
    }

    // 自动级联降级到高可用低拥堵备选模型链
    for (const candidate of FALLBACK_MODEL_CHAIN) {
      if (candidate === primary) continue;
      onFallback?.(candidate);
      try {
        const candidateResult = await executor(candidate);
        return { result: candidateResult, usedModel: candidate, didFallback: true };
      } catch (candidateErr) {
        lastErr = candidateErr;
        if (!isRetryableModelError(candidateErr)) {
          throw candidateErr;
        }
      }
    }

    throw lastErr;
  }
}

function inferStreamingStage(accumulatedJson: string): string {
  if (accumulatedJson.includes('"nextPlanAdvice"')) {
    return '正在制定下次训练进阶方案...';
  }
  if (accumulatedJson.includes('"nutrition"')) {
    return '注册运动营养师正在配比练后黄金餐食...';
  }
  if (accumulatedJson.includes('"biomechanics"')) {
    return '人体结构学专家正在评估肌群张力与关节养护...';
  }
  if (accumulatedJson.includes('"coachReview"')) {
    return '资深体能教练正在复盘负荷与 RPE 表现...';
  }
  return '专家团正在撰写结构化复盘报告...';
}

async function streamInteractionCall(
  client: GoogleGenAI,
  params: {
    model: string;
    input: string;
    systemInstruction?: string;
    previousInteractionId?: string;
    useStructuredSchema?: boolean;
    store?: boolean;
    timeoutMs?: number;
  },
  callbacks?: {
    onThought?: () => void;
    onTextDelta?: (chunk: string, accumulated: string) => void;
  }
): Promise<{ text: string; interactionId?: string }> {
  const stream = await client.interactions.create(
    {
      model: params.model,
      input: params.input,
      store: params.store ?? true,
      stream: true,
      ...(params.previousInteractionId ? { previous_interaction_id: params.previousInteractionId } : {}),
      ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
      generation_config: {
        thinking_level: getThinkingLevelForModel(params.model)
      },
      ...(params.useStructuredSchema
        ? {
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: RESPONSE_JSON_SCHEMA
            }
          }
        : {})
    },
    {
      timeout_ms: params.timeoutMs ?? DEFAULT_TIMEOUT_MS
    }
  );

  let accumulatedText = '';
  let interactionId: string | undefined;

  for await (const event of stream) {
    if (event.event_type === 'interaction.created') {
      if (event.interaction?.id) interactionId = event.interaction.id;
    } else if (event.event_type === 'interaction.completed') {
      if (event.interaction?.id) interactionId = event.interaction.id;
    } else if (event.event_type === 'step.delta') {
      if (event.delta.type === 'thought_summary') {
        callbacks?.onThought?.();
      } else if (event.delta.type === 'text' && event.delta.text) {
        accumulatedText += event.delta.text;
        callbacks?.onTextDelta?.(event.delta.text, accumulatedText);
      }
    } else if (event.event_type === 'error') {
      throw new Error(event.error?.message || 'Gemini 流式响应异常中断');
    }
  }

  return { text: accumulatedText, interactionId };
}

export interface WorkoutAnalysisResult {
  analysis: AiWorkoutAnalysis;
  interactionId?: string;
  usedModel: string;
}

export async function requestGeminiWorkoutAnalysis(
  prompt: string,
  onProgress?: (stage: string) => void
): Promise<WorkoutAnalysisResult> {
  const { apiKey, model, baseUrl } = getGeminiConfig();
  if (!apiKey) {
    throw new Error('尚未配置 Gemini API Key');
  }

  onProgress?.('正在连接 Gemini 专家引擎...');
  const client = await createGenAIClient(apiKey, baseUrl, DEFAULT_TIMEOUT_MS);

  let lastStage = '';
  const emitStage = (stage: string) => {
    if (stage !== lastStage) {
      lastStage = stage;
      onProgress?.(stage);
    }
  };

  try {
    const { result, usedModel } = await runWithModelFallback(
      model,
      targetModel =>
        streamInteractionCall(
          client,
          {
            model: targetModel,
            input: prompt,
            systemInstruction: SYSTEM_INSTRUCTION,
            useStructuredSchema: true,
            store: true,
            timeoutMs: DEFAULT_TIMEOUT_MS
          },
          {
            onThought: () => emitStage('专家团正在对比历史负荷与动作结构...'),
            onTextDelta: (_chunk, accumulated) => emitStage(inferStreamingStage(accumulated))
          }
        ),
      fallbackModel => emitStage(`当前节点高峰拥堵，已切换至 ${fallbackModel}...`)
    );

    const parsed = parseAiAnalysisJson(result.text);
    if (!parsed) {
      throw new Error('AI 返回内容解析异常，请点击重试');
    }
    return {
      analysis: parsed,
      interactionId: result.interactionId,
      usedModel
    };
  } catch (err) {
    throw new Error(formatGeminiError(err, Boolean(baseUrl)), { cause: err });
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model: string,
  baseUrl: string = ''
): Promise<{ usedModel: string; didFallback: boolean }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) throw new Error('请先输入 Gemini API Key');
  const cleanBaseUrl = normalizeBaseUrl(baseUrl);
  const preferred = VALID_MODEL_IDS.has(model) ? model : DEFAULT_GEMINI_MODEL;
  const client = await createGenAIClient(cleanKey, cleanBaseUrl, TEST_TIMEOUT_MS);

  try {
    const { usedModel, didFallback } = await runWithModelFallback(preferred, async targetModel => {
      const interaction = await client.interactions.create(
        {
          model: targetModel,
          input: '请仅回复 OK',
          store: false,
          generation_config: {
            thinking_level: getThinkingLevelForModel(targetModel)
          }
        },
        { timeout_ms: TEST_TIMEOUT_MS }
      );
      return extractInteractionOutputText(interaction as unknown as InteractionResponsePayload);
    });
    return { usedModel, didFallback };
  } catch (err) {
    throw new Error(formatGeminiError(err, Boolean(cleanBaseUrl)), { cause: err });
  }
}

/**
 * 读取指定训练会话的完整上下文（含身体档案、最近体重趋势与历史表现），流式生成并持久化 AI 复盘报告
 */
export async function generateAndSaveSessionAiAnalysis(
  sessionId: number,
  onProgress?: (stage: string) => void
): Promise<AiWorkoutAnalysis> {
  const session = await db.workoutSessions.get(sessionId);
  if (!session) throw new Error('未找到对应的训练记录');

  const [allExercises, allTemplates, allSessions, allSets, profile, bodyMetrics] = await Promise.all([
    db.exercises.toArray(),
    db.workoutTemplates.toArray(),
    db.workoutSessions.orderBy('startTime').reverse().toArray(),
    db.workoutSets.toArray(),
    db.userProfiles.get('current'),
    db.bodyMetrics.orderBy('date').reverse().limit(15).toArray()
  ]);

  const exerciseMap = new Map<number, Exercise>();
  for (const ex of allExercises) {
    if (ex.id !== undefined) exerciseMap.set(ex.id, ex);
  }

  const pastSetsBySession = new Map<number, WorkoutSet[]>();
  for (const s of allSets) {
    let bucket = pastSetsBySession.get(s.sessionId);
    if (!bucket) {
      bucket = [];
      pastSetsBySession.set(s.sessionId, bucket);
    }
    bucket.push(s);
  }

  const sessionSets = pastSetsBySession.get(sessionId) || [];
  if (!isValidWorkoutForAi(sessionSets)) {
    throw new Error('本次训练暂无有效正式组或有氧数据，无需分析');
  }

  const template = session.templateId ? allTemplates.find(t => t.id === session.templateId) : undefined;
  const completedPastSessions = allSessions.filter(s => s.id !== sessionId && Boolean(s.endTime));

  const prompt = buildWorkoutAnalysisPrompt({
    session,
    sessionSets,
    template,
    exerciseMap,
    profile,
    recentBodyMetrics: bodyMetrics,
    pastSessions: completedPastSessions,
    pastSetsBySession
  });

  const { analysis, interactionId } = await requestGeminiWorkoutAnalysis(prompt, onProgress);
  await db.workoutSessions.update(sessionId, {
    aiAnalysis: JSON.stringify(analysis),
    ...(interactionId ? { aiInteractionId: interactionId } : {})
  });
  return analysis;
}

export function buildFollowUpFallbackPrompt(
  analysis: AiWorkoutAnalysis,
  previousFollowUps: AiFollowUpItem[],
  question: string
): string {
  const historyLines = previousFollowUps
    .slice(-3)
    .map(item => `问：${item.question}\n答：${item.answer}`)
    .join('\n\n');

  return [
    `【本次训练复盘报告摘要】`,
    `- 总评：${analysis.headline} (${analysis.loadScore})`,
    `- 教练点评：${analysis.coachReview.join('；')}`,
    `- 结构养护：${analysis.biomechanics.join('；')}`,
    `- 营养建议：${analysis.nutrition.postWorkout} / ${analysis.nutrition.dailyMacroTip}`,
    `- 下次建议：${analysis.nextPlanAdvice.join('；')}`,
    ...(historyLines ? ['', '【此前追问记录】', historyLines] : []),
    '',
    `【用户当前追问】`,
    question
  ].join('\n');
}

function isExpiredInteractionError(err: unknown): boolean {
  const status = getErrorStatus(err);
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    (status === 400 || status === 404) &&
    (msg.includes('interaction') || msg.includes('not found') || msg.includes('expired') || msg.includes('previous'))
  );
}

/**
 * 基于 Gemini Interactions API 的练后多轮专家追问：
 * 优先复用 previous_interaction_id 延续完整上下文；若过期或历史老记录无 ID，自动无缝降级携带复盘摘要作答并持久化。
 */
export async function askAiCoachFollowUp(
  sessionId: number,
  rawQuestion: string,
  onDelta?: (accumulatedAnswer: string) => void
): Promise<AiFollowUpItem> {
  const question = rawQuestion.trim();
  if (!question) throw new Error('请输入想要追问的问题');

  const { apiKey, model, baseUrl } = getGeminiConfig();
  if (!apiKey) throw new Error('尚未配置 Gemini API Key');

  const session = await db.workoutSessions.get(sessionId);
  if (!session || !session.aiAnalysis) {
    throw new Error('请先生成本次训练的 AI 复盘报告');
  }
  const analysis = parseAiAnalysisJson(session.aiAnalysis);
  if (!analysis) {
    throw new Error('复盘报告数据格式异常，请重新生成复盘');
  }

  const client = await createGenAIClient(apiKey, baseUrl, DEFAULT_TIMEOUT_MS);
  const existingFollowUps = session.aiFollowUps || [];

  const runStandalone = () =>
    runWithModelFallback(model, targetModel =>
      streamInteractionCall(
        client,
        {
          model: targetModel,
          input: buildFollowUpFallbackPrompt(analysis, existingFollowUps, question),
          systemInstruction: FOLLOW_UP_SYSTEM_INSTRUCTION,
          store: true,
          timeoutMs: DEFAULT_TIMEOUT_MS
        },
        {
          onTextDelta: (_chunk, accumulated) => onDelta?.(accumulated)
        }
      )
    );

  let answerText: string;
  let nextInteractionId = session.aiInteractionId;

  try {
    if (session.aiInteractionId) {
      try {
        const chained = await runWithModelFallback(model, targetModel =>
          streamInteractionCall(
            client,
            {
              model: targetModel,
              input: question,
              previousInteractionId: session.aiInteractionId,
              systemInstruction: FOLLOW_UP_SYSTEM_INSTRUCTION,
              store: true,
              timeoutMs: DEFAULT_TIMEOUT_MS
            },
            {
              onTextDelta: (_chunk, accumulated) => onDelta?.(accumulated)
            }
          )
        );
        answerText = chained.result.text;
        nextInteractionId = chained.result.interactionId || nextInteractionId;
      } catch (chainErr) {
        if (isExpiredInteractionError(chainErr)) {
          const fallback = await runStandalone();
          answerText = fallback.result.text;
          nextInteractionId = fallback.result.interactionId;
        } else {
          throw chainErr;
        }
      }
    } else {
      const standalone = await runStandalone();
      answerText = standalone.result.text;
      nextInteractionId = standalone.result.interactionId;
    }
  } catch (err) {
    throw new Error(formatGeminiError(err, Boolean(baseUrl)), { cause: err });
  }

  const cleanAnswer = answerText.trim();
  if (!cleanAnswer) {
    throw new Error('AI 未返回有效回复，请重试');
  }

  const followUpItem: AiFollowUpItem = {
    question,
    answer: cleanAnswer,
    createdAt: Date.now()
  };

  await db.workoutSessions.update(sessionId, {
    aiFollowUps: [...existingFollowUps, followUpItem],
    ...(nextInteractionId ? { aiInteractionId: nextInteractionId } : {})
  });

  return followUpItem;
}
