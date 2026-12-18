import React, { useMemo, useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, isTimedHoldExercise, type WorkoutSession, type WorkoutSet, type WorkoutTemplate, type Exercise } from '../db';
import { estimatedOneRepMax, formatRecordedSet, groupSessionSetsByExercise, SET_KIND_LABELS, setVolume } from '../domain/fitness';
import { downloadBackup, restoreBackup } from '../domain/backup';
import { applyTheme, getInitialTheme, type ThemeMode } from '../domain/theme';
import {
  generateAndSaveSessionAiAnalysis,
  hasGeminiApiKey,
  isValidWorkoutForAi,
  parseAiAnalysisJson
} from '../domain/aiCoach';
import { SvgBarChart, SvgLineChart } from '../components/SimpleCharts';
import { AiSettingsModal } from '../components/AiSettingsModal';
import { AiAnalysisLoadingCard, AiAnalysisReportCard } from '../components/AiAnalysisView';
import { useFeedback } from '../components/FeedbackUI';
import {
  Activity,
  Calendar,
  Zap,
  Trash2,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  Flame,
  Scale,
  Download,
  Upload,
  Moon,
  Sun,
  Edit3,
  Sparkles,
  RefreshCw,
  Dumbbell,
  Clock
} from 'lucide-react';

function SessionCard({
  session,
  sessionSets,
  template,
  exerciseMap,
  fallbackBodyWeight,
  onRequestAiSettings
}: {
  session: WorkoutSession;
  sessionSets: WorkoutSet[];
  template: WorkoutTemplate | undefined;
  exerciseMap: Map<number, Exercise>;
  fallbackBodyWeight: number;
  onRequestAiSettings: () => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiStage, setAiStage] = useState('');
  const { confirmDialog, promptDialog, toast } = useFeedback();

  const savedAnalysis = useMemo(
    () => (session.aiAnalysis ? parseAiAnalysisJson(session.aiAnalysis) : null),
    [session.aiAnalysis]
  );
  const canAnalyze = Boolean(session.endTime) && isValidWorkoutForAi(sessionSets);

  const handleRunAiReview = async () => {
    if (!session.id) return;
    if (!hasGeminiApiKey()) {
      toast('请先配置 Gemini API Key', 'info');
      onRequestAiSettings();
      return;
    }
    setIsGeneratingAi(true);
    setAiStage('正在连接 Gemini 专家引擎...');
    try {
      await generateAndSaveSessionAiAnalysis(session.id, stage => {
        setAiStage(stage);
      });
      toast('AI 专家复盘已生成！');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI 分析失败', 'error');
    } finally {
      setIsGeneratingAi(false);
      setAiStage('');
    }
  };

  const templateName = template?.name || (session.templateId ? '未知计划' : '自由训练');
  const effectiveBodyWeight = session.bodyWeight ?? fallbackBodyWeight;

  const totalVolume = useMemo(() => {
    return sessionSets.reduce((total, set) => {
      const exercise = exerciseMap.get(set.exerciseId);
      if (exercise?.type === 'cardio') return total;
      return total + setVolume(set, exercise, effectiveBodyWeight);
    }, 0);
  }, [sessionSets, exerciseMap, effectiveBodyWeight]);

  const orderedExerciseGroups = useMemo(
    () => groupSessionSetsByExercise(sessionSets, template),
    [sessionSets, template]
  );

  let durationStr = '进行中';
  let currentMins = 0;
  if (session.endTime) {
    const diffMs = new Date(session.endTime).getTime() - new Date(session.startTime).getTime();
    currentMins = Math.max(1, Math.round(diffMs / 60000));
    durationStr = `${currentMins} 分钟`;
  }

  const dateStr = new Date(session.startTime).toLocaleDateString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const handleEditDuration = async () => {
    if (!session.id || !session.endTime) return;
    const input = await promptDialog({
      title: '修正本次训练时长 (分钟)',
      placeholder: '输入实际训练分钟数，如 60',
      defaultValue: String(currentMins)
    });
    if (input === null) return;
    const mins = Math.round(Number(input));
    if (!Number.isFinite(mins) || mins <= 0 || mins > 600) {
      toast('请输入 1~600 之间的有效分钟数', 'error');
      return;
    }
    const nextEnd = new Date(new Date(session.startTime).getTime() + mins * 60000);
    await db.workoutSessions.update(session.id, { endTime: nextEnd });
    toast('训练时长已更新');
  };

  return (
    <article className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontWeight: 750, fontSize: '0.9375rem' }}>{templateName}</span>
          {savedAnalysis && (
            <span className="badge badge-ai" style={{ padding: '2px 7px' }}>
              <Sparkles size={10} /> AI复盘
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <span className="num" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={12} /> {dateStr}
          </span>
          <button
            type="button"
            aria-label="删除训练记录"
            onClick={async e => {
              e.stopPropagation();
              const res = await confirmDialog({
                title: '删除训练记录',
                message: '确定删除这条训练记录吗？相关的组数数据也会被一并删除。',
                confirmText: '删除',
                danger: true
              });
              if (res === 'confirm') {
                await db.transaction('rw', [db.workoutSets, db.workoutSessions], async () => {
                  await db.workoutSets.where({ sessionId: session.id }).delete();
                  await db.workoutSessions.delete(session.id!);
                });
                toast('训练记录已删除', 'info');
              }
            }}
            className="icon-btn-sm"
            style={{ width: '28px', height: '28px', color: 'var(--danger-color)' }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8125rem' }}>
        <span className="num" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)' }}>
          <Clock size={13} />
          {durationStr}
          {session.endTime && (
            <button
              type="button"
              aria-label="修正训练时长"
              title="修正训练时长"
              onClick={handleEditDuration}
              className="icon-btn-sm"
              style={{ width: '24px', height: '24px' }}
            >
              <Edit3 size={12} />
            </button>
          )}
        </span>
        <span className="num" style={{ fontWeight: 750, color: 'var(--primary-color)' }}>
          容量 {Math.round(totalVolume).toLocaleString()} kg
        </span>
      </div>

      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        style={{
          background: 'none',
          border: 'none',
          borderTop: '1px solid var(--border-color)',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '4px',
          padding: '8px 0 0',
          fontSize: '0.75rem',
          fontWeight: 600
        }}
      >
        <span>{isExpanded ? '收起明细' : `展开 ${orderedExerciseGroups.length} 个动作明细`}</span>
        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {isExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '4px' }}>
          {isGeneratingAi && <AiAnalysisLoadingCard statusText={aiStage} />}

          {!isGeneratingAi && savedAnalysis && (
            <div>
              <AiAnalysisReportCard
                analysis={savedAnalysis}
                sessionId={session.id}
                followUps={session.aiFollowUps}
                compact
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={handleRunAiReview}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--primary-color)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 6px'
                  }}
                >
                  <RefreshCw size={12} /> 重新生成 AI 复盘
                </button>
              </div>
            </div>
          )}

          {!isGeneratingAi && !savedAnalysis && canAnalyze && (
            <button
              type="button"
              onClick={handleRunAiReview}
              className="btn btn-dashed"
              style={{ minBlockSize: '42px', fontSize: '0.8125rem', borderRadius: '12px' }}
            >
              <Sparkles size={15} /> 生成本次训练 AI 专家团复盘
            </button>
          )}

          {orderedExerciseGroups.map(({ exerciseId, sets: setsArray }) => {
            const exercise = exerciseMap.get(exerciseId);
            const exName = exercise?.name || '未知动作';
            const isCardio = exercise?.type === 'cardio';
            return (
              <div key={exerciseId} className="card-subtle" style={{ padding: '11px 12px' }}>
                <div style={{ fontWeight: 750, fontSize: '0.875rem', marginBottom: '6px', color: 'var(--primary-color)' }}>
                  {exName}
                </div>
                {setsArray.map((set, idx) => (
                  <div
                    key={set.id}
                    className="num"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '0.8125rem',
                      padding: '5px 0',
                      borderBottom: idx === setsArray.length - 1 ? 'none' : '1px solid var(--border-color)'
                    }}
                  >
                    <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>第 {idx + 1} 组</span>
                    <span style={{ flex: 1, minWidth: 0, textAlign: 'center', fontWeight: 650, paddingInline: '6px' }}>{formatRecordedSet(set, exercise)}</span>
                    <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', textAlign: 'right', flexShrink: 0 }}>
                      {!isCardio && (set.setKind ? SET_KIND_LABELS[set.setKind] : '正式')}
                      {set.rpe ? ` · RPE ${set.rpe}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

export function ProfilePage() {
  const { toast, confirmDialog } = useFeedback();
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [hasApiKey, setHasApiKey] = useState<boolean>(hasGeminiApiKey);

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  };

  const sessionsQuery = useLiveQuery(() => db.workoutSessions.orderBy('startTime').reverse().toArray());
  const setsQuery = useLiveQuery(() => db.workoutSets.toArray());
  const templatesQuery = useLiveQuery(() => db.workoutTemplates.toArray());
  const exercisesQuery = useLiveQuery(() => db.exercises.toArray());
  const profile = useLiveQuery(() => db.userProfiles.get('current'));

  const sessions = useMemo(() => sessionsQuery || [], [sessionsQuery]);
  const sets = useMemo(() => setsQuery || [], [setsQuery]);
  const templates = useMemo(() => templatesQuery || [], [templatesQuery]);
  const exercises = useMemo(() => exercisesQuery || [], [exercisesQuery]);

  const exerciseMap = useMemo(() => {
    const map = new Map<number, Exercise>();
    for (const ex of exercises) {
      if (ex.id !== undefined) map.set(ex.id, ex);
    }
    return map;
  }, [exercises]);

  const templateMap = useMemo(() => {
    const map = new Map<number, WorkoutTemplate>();
    for (const tpl of templates) {
      if (tpl.id !== undefined) map.set(tpl.id, tpl);
    }
    return map;
  }, [templates]);

  const setsBySessionMap = useMemo(() => {
    const map = new Map<number, WorkoutSet[]>();
    for (const s of sets) {
      let bucket = map.get(s.sessionId);
      if (!bucket) {
        bucket = [];
        map.set(s.sessionId, bucket);
      }
      bucket.push(s);
    }
    return map;
  }, [sets]);

  const completedSessions = useMemo(() => sessions.filter(s => s.endTime), [sessions]);

  const [chartType, setChartType] = useState<'1rm' | 'volume'>('1rm');
  const [selectedExerciseId, setSelectedExerciseId] = useState<number>(0);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState<number>(15);

  const bodyMetrics = useLiveQuery(() => db.bodyMetrics.orderBy('date').reverse().toArray());
  const bodyMetricsList = useMemo(() => bodyMetrics || [], [bodyMetrics]);
  const bodyWeight = bodyMetricsList[0]?.weight || profile?.weight || 70;
  const [inputWeight, setInputWeight] = useState<string>('');

  useEffect(() => {
    if (bodyWeight && !inputWeight) {
      const timer = window.setTimeout(() => setInputWeight(String(bodyWeight)), 0);
      return () => window.clearTimeout(timer);
    }
  }, [bodyWeight, inputWeight]);

  const handleSaveWeight = async () => {
    const w = parseFloat(inputWeight);
    if (isNaN(w) || w <= 0 || w > 350) {
      toast('请输入有效的体重数值 (kg)', 'error');
      return;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const existing = bodyMetricsList.find(m => {
      const d = new Date(m.date);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === todayStr;
    });

    await db.transaction('rw', [db.bodyMetrics, db.userProfiles], async () => {
      if (existing) {
        await db.bodyMetrics.update(existing.id!, { weight: w });
      } else {
        await db.bodyMetrics.add({ date: today, weight: w });
      }
      const prevProfile = await db.userProfiles.get('current');
      await db.userProfiles.put({ ...prevProfile, id: 'current', weight: w });
    });

    toast('今日体重已记录！');
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;

    const res = await confirmDialog({
      title: '恢复备份数据',
      message: '恢复备份会替换当前设备上的全部健身数据，确定继续吗？',
      confirmText: '确认恢复',
      danger: true
    });
    if (res !== 'confirm') return;

    try {
      await restoreBackup(file);
      toast('数据恢复成功');
    } catch (error) {
      toast(error instanceof Error ? error.message : '数据恢复失败', 'error');
    }
  };

  const coreStats = useMemo(() => {
    const totalCount = completedSessions.length;
    let totalDurationMs = 0;
    let totalVolumeKg = 0;

    for (const s of completedSessions) {
      totalDurationMs += Math.max(0, new Date(s.endTime!).getTime() - new Date(s.startTime).getTime());
      const sessionSets = setsBySessionMap.get(s.id!) || [];
      const sessionWeight = s.bodyWeight ?? bodyWeight;
      for (const set of sessionSets) {
        const ex = exerciseMap.get(set.exerciseId);
        if (ex?.type === 'cardio') continue;
        totalVolumeKg += setVolume(set, ex, sessionWeight);
      }
    }

    const totalHours = Math.round((totalDurationMs / (1000 * 60 * 60)) * 10) / 10;

    return {
      totalCount,
      totalHours,
      totalVolumeKg: Math.round(totalVolumeKg),
      bodyWeight
    };
  }, [completedSessions, setsBySessionMap, exerciseMap, bodyWeight]);

  const heatmapData = useMemo(() => {
    const today = new Date();
    const startSunday = new Date(today);
    startSunday.setDate(today.getDate() - today.getDay() - 17 * 7);
    startSunday.setHours(0, 0, 0, 0);

    const days: Date[] = [];
    const temp = new Date(startSunday);
    for (let i = 0; i < 126; i++) {
      days.push(new Date(temp));
      temp.setDate(temp.getDate() + 1);
    }

    const counts: Record<string, number> = {};
    for (const s of completedSessions) {
      const date = new Date(s.startTime);
      const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      counts[dateStr] = (counts[dateStr] || 0) + 1;
    }

    return { days, counts };
  }, [completedSessions]);

  const strengthExercisesWithData = useMemo(() => {
    if (exercises.length === 0 || sets.length === 0) return [];
    const completedSessionIds = new Set(completedSessions.map(s => s.id));
    const exerciseIdsWithSets = new Set(
      sets.filter(s => completedSessionIds.has(s.sessionId) && s.setKind !== 'warmup').map(s => s.exerciseId)
    );
    return exercises.filter(
      e =>
        exerciseIdsWithSets.has(e.id!) &&
        e.type !== 'cardio' &&
        e.recordingMode !== 'timed_hold' &&
        !isTimedHoldExercise(e)
    );
  }, [exercises, sets, completedSessions]);

  const defaultExerciseId = useMemo(() => {
    if (strengthExercisesWithData.length === 0) return 0;
    const coreLifts = ['杠铃平板卧推', '杠铃深蹲 (高杠)', '硬拉 (传统)', '杠铃深蹲', '杠铃卧推', '硬拉', '哑铃平板卧推'];
    for (const lift of coreLifts) {
      const found = strengthExercisesWithData.find(e => e.name === lift);
      if (found) return found.id!;
    }
    return strengthExercisesWithData[0].id!;
  }, [strengthExercisesWithData]);

  const activeExerciseId = strengthExercisesWithData.some(e => e.id === selectedExerciseId)
    ? selectedExerciseId
    : defaultExerciseId;
  const selectedExObj = exerciseMap.get(activeExerciseId);

  const oneRepMaxData = useMemo(() => {
    if (!activeExerciseId || completedSessions.length === 0) return [];
    const exercise = exerciseMap.get(activeExerciseId);
    const points: { date: Date; value: number }[] = [];

    for (const session of completedSessions) {
      const sessionSets = setsBySessionMap.get(session.id!) || [];
      const effectiveSessionBodyWeight = session.bodyWeight ?? bodyWeight ?? 70;
      let max1RM = 0;
      for (const set of sessionSets) {
        if (set.exerciseId !== activeExerciseId) continue;
        const val = estimatedOneRepMax(set, exercise, effectiveSessionBodyWeight);
        if (val !== null && val > max1RM) max1RM = val;
      }
      if (max1RM > 0) {
        points.push({
          date: new Date(session.startTime),
          value: Math.round(max1RM * 10) / 10
        });
      }
    }

    points.sort((a, b) => a.date.getTime() - b.date.getTime());
    return points.map(p => ({
      label: `${p.date.getMonth() + 1}/${p.date.getDate()}`,
      value: p.value
    }));
  }, [activeExerciseId, completedSessions, exerciseMap, setsBySessionMap, bodyWeight]);

  const volumeChartData = useMemo(() => {
    const recent = completedSessions.slice(0, 7).reverse();
    return recent.map(session => {
      const sessionSets = setsBySessionMap.get(session.id!) || [];
      const effectiveSessionWeight = session.bodyWeight ?? bodyWeight;
      const volume = sessionSets.reduce((total, set) => {
        const exercise = exerciseMap.get(set.exerciseId);
        if (exercise?.type === 'cardio') return total;
        return total + setVolume(set, exercise, effectiveSessionWeight);
      }, 0);

      const d = new Date(session.startTime);
      return {
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        value: Math.round(volume)
      };
    });
  }, [completedSessions, setsBySessionMap, exerciseMap, bodyWeight]);

  const weightTrendData = useMemo(() => {
    const sorted = bodyMetricsList
      .toSorted((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .slice(-12);
    return sorted.map(m => {
      const d = new Date(m.date);
      return {
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        value: m.weight
      };
    });
  }, [bodyMetricsList]);

  const visibleSessions = sessions.slice(0, visibleHistoryCount);

  return (
    <div className="page">
      {/* 顶部标题与工具栏 */}
      <header className="page-header">
        <h1 className="page-title">
          <Activity size={22} color="var(--primary-color)" />
          <span>数据统计</span>
        </h1>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            aria-label="AI 配置"
            title="配置 Gemini API Key 与身体档案"
            onClick={() => setAiSettingsOpen(true)}
            className="icon-btn"
            style={{ borderColor: hasApiKey ? 'var(--success-border)' : 'var(--ai-border)' }}
          >
            <Sparkles size={17} color={hasApiKey ? 'var(--success-color)' : 'var(--ai-accent)'} />
            <span
              style={{
                position: 'absolute',
                top: '5px',
                right: '5px',
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor: hasApiKey ? 'var(--success-color)' : 'var(--amber-color)'
              }}
            />
          </button>
          <button
            type="button"
            aria-label="切换明暗主题"
            title="切换明暗主题"
            onClick={handleToggleTheme}
            className="icon-btn"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            type="button"
            aria-label="导出数据"
            title="导出数据"
            onClick={() => {
              void downloadBackup().then(() => toast('备份已导出'));
            }}
            className="icon-btn"
          >
            <Download size={17} />
          </button>
          <label
            aria-label="导入数据"
            title="导入数据"
            className="icon-btn"
          >
            <Upload size={17} />
            <input type="file" accept="application/json" hidden onChange={handleRestore} />
          </label>
        </div>
      </header>

      {/* 2x2 Bento 核心战绩看板 */}
      <section className="bento-grid" aria-label="核心训练统计">
        <div className="bento-stat">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>累计训练</span>
            <span className="badge badge-primary" style={{ padding: '4px', borderRadius: '8px' }}>
              <Dumbbell size={13} />
            </span>
          </div>
          <div className="bento-stat-value" style={{ color: 'var(--primary-color)' }}>
            {coreStats.totalCount}
            <span className="bento-stat-unit">次</span>
          </div>
        </div>

        <div className="bento-stat">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>累计总容量</span>
            <span className="badge badge-success" style={{ padding: '4px', borderRadius: '8px' }}>
              <Zap size={13} />
            </span>
          </div>
          <div className="bento-stat-value" style={{ color: 'var(--success-color)' }}>
            {coreStats.totalVolumeKg >= 10000 ? (
              <>
                {(coreStats.totalVolumeKg / 1000).toFixed(1)}
                <span className="bento-stat-unit">吨</span>
              </>
            ) : (
              <>
                {coreStats.totalVolumeKg.toLocaleString()}
                <span className="bento-stat-unit">kg</span>
              </>
            )}
          </div>
        </div>

        <div className="bento-stat">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>总训练用时</span>
            <span className="badge badge-amber" style={{ padding: '4px', borderRadius: '8px' }}>
              <Clock size={13} />
            </span>
          </div>
          <div className="bento-stat-value">
            {coreStats.totalHours}
            <span className="bento-stat-unit">小时</span>
          </div>
        </div>

        <div className="bento-stat">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>当前体重</span>
            <span className="badge badge-ai" style={{ padding: '4px', borderRadius: '8px' }}>
              <Scale size={13} />
            </span>
          </div>
          <div className="bento-stat-value">
            {coreStats.bodyWeight}
            <span className="bento-stat-unit">kg</span>
          </div>
        </div>
      </section>

      {/* 训练出勤打卡墙 */}
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 750, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Flame size={17} color="var(--amber-color)" /> 训练出勤墙 (近 18 周)
          </h2>
          <span className="num" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            出勤 {Object.keys(heatmapData.counts).length} 天
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', overflowX: 'auto', paddingBottom: '4px' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              height: '92px',
              fontSize: '0.625rem',
              color: 'var(--text-muted)',
              marginRight: '8px',
              textAlign: 'right',
              flexShrink: 0
            }}
          >
            <span>日</span>
            <span>二</span>
            <span>四</span>
            <span>六</span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateRows: 'repeat(7, 10px)',
              gridAutoFlow: 'column',
              gridAutoColumns: '10px',
              gap: '3.5px'
            }}
          >
            {heatmapData.days.map((day, idx) => {
              const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
              const cnt = heatmapData.counts[dateStr] || 0;
              const isFuture = day.getTime() > new Date().setHours(23, 59, 59, 999);

              let bgColor = 'var(--surface-subtle)';
              if (cnt === 1) bgColor = 'color-mix(in oklab, var(--primary-color) 50%, var(--surface-subtle))';
              else if (cnt >= 2) bgColor = 'var(--primary-color)';

              const readableDate = `${day.getMonth() + 1}月${day.getDate()}日`;
              return (
                <div
                  key={idx}
                  title={isFuture ? undefined : `${readableDate}: ${cnt} 次训练`}
                  style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '3px',
                    backgroundColor: isFuture ? 'transparent' : bgColor
                  }}
                />
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '5px', marginTop: '8px', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
          <span>少</span>
          <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: 'var(--surface-subtle)' }} />
          <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: 'color-mix(in oklab, var(--primary-color) 50%, var(--surface-subtle))' }} />
          <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: 'var(--primary-color)' }} />
          <span>多</span>
        </div>
      </section>

      {/* 力量进阶与容量趋势图 */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="segmented">
          <button
            type="button"
            aria-pressed={chartType === '1rm'}
            onClick={() => setChartType('1rm')}
            className="segmented-btn"
            style={{ fontSize: '0.8125rem' }}
          >
            <TrendingUp size={15} /> 力量估算 (1RM)
          </button>
          <button
            type="button"
            aria-pressed={chartType === 'volume'}
            onClick={() => setChartType('volume')}
            className="segmented-btn"
            style={{ fontSize: '0.8125rem' }}
          >
            <Zap size={15} /> 训练容量 (Volume)
          </button>
        </div>

        {chartType === '1rm' && strengthExercisesWithData.length > 0 && (
          <select
            aria-label="选择动作查看1RM趋势"
            value={activeExerciseId}
            onChange={e => setSelectedExerciseId(Number(e.target.value))}
            className="field"
            style={{ fontWeight: 650 }}
          >
            {strengthExercisesWithData.map(ex => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>
        )}

        {chartType === '1rm' ? (
          oneRepMaxData.length > 0 ? (
            <SvgLineChart data={oneRepMaxData} height={185} color="var(--primary-color)" unit="kg" seriesName="1RM" />
          ) : (
            <p style={{ color: 'var(--text-muted)', textAlign: 'center', fontSize: '0.8125rem', margin: '26px 0' }}>
              {selectedExObj ? `暂无 ${selectedExObj.name} 的正式组数据，完成训练后自动生成曲线` : '暂无力量正式组数据'}
            </p>
          )
        ) : volumeChartData.length > 0 ? (
          <SvgBarChart data={volumeChartData} height={185} color="var(--primary-color)" unit="kg" seriesName="容量" />
        ) : (
          <p style={{ color: 'var(--text-muted)', textAlign: 'center', fontSize: '0.8125rem', margin: '26px 0' }}>
            完成训练后自动展示最近 7 次容量变化。
          </p>
        )}
      </section>

      {/* 体重追踪卡片 */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 750, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Scale size={17} color="var(--success-color)" /> 体重趋势
          </h2>
          <span className="num" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            当前 <strong style={{ color: 'var(--text-color)' }}>{bodyWeight} kg</strong>
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="number"
            aria-label="输入今日体重"
            inputMode="decimal"
            step="0.1"
            placeholder="输入今日体重 (kg)"
            value={inputWeight}
            onChange={e => setInputWeight(e.target.value)}
            className="field num"
            style={{ flex: 1, minWidth: 0, fontWeight: 650 }}
          />
          <button type="button" onClick={handleSaveWeight} className="btn btn-primary" style={{ whiteSpace: 'nowrap' }}>
            记录体重
          </button>
        </div>

        {weightTrendData.length > 1 && (
          <SvgLineChart data={weightTrendData} height={145} color="var(--success-color)" unit="kg" seriesName="体重" />
        )}
      </section>

      {/* 训练历史流水 */}
      <section>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h2 className="section-label" style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-color)' }}>
            训练历史
          </h2>
          {sessions.length > 0 && (
            <span className="num" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              共 {sessions.length} 条记录
            </span>
          )}
        </div>

        {sessions.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
            暂无训练记录，开启第一场训练吧
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {visibleSessions.map(session => (
              <SessionCard
                key={session.id}
                session={session}
                sessionSets={setsBySessionMap.get(session.id!) || []}
                template={session.templateId ? templateMap.get(session.templateId) : undefined}
                exerciseMap={exerciseMap}
                fallbackBodyWeight={bodyWeight}
                onRequestAiSettings={() => setAiSettingsOpen(true)}
              />
            ))}

            {sessions.length > visibleHistoryCount && (
              <button
                type="button"
                onClick={() => setVisibleHistoryCount(prev => prev + 15)}
                className="btn btn-secondary"
                style={{ width: '100%' }}
              >
                加载更多历史记录 (剩余 {sessions.length - visibleHistoryCount} 条)
              </button>
            )}
          </div>
        )}
      </section>

      <AiSettingsModal
        isOpen={aiSettingsOpen}
        profile={profile}
        currentBodyWeight={bodyWeight}
        onClose={() => setAiSettingsOpen(false)}
        onSaved={() => setHasApiKey(hasGeminiApiKey())}
      />
    </div>
  );
}
