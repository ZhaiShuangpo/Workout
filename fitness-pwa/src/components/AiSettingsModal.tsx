import React, { useState } from 'react';
import { db, type TrainingGoal, type UserProfile } from '../db';
import {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  GOAL_LABELS,
  getGeminiConfig,
  normalizeBaseUrl,
  saveGeminiConfig,
  testGeminiConnection
} from '../domain/aiCoach';
import { useFeedback } from './FeedbackUI';
import { ModalDialog } from './ModalDialog';
import { X, Sparkles, Eye, EyeOff, CheckCircle2, Loader2, Save } from 'lucide-react';

interface AiSettingsModalProps {
  isOpen: boolean;
  profile?: UserProfile;
  currentBodyWeight: number;
  onClose: () => void;
  onSaved?: () => void;
}

function AiSettingsModalContent({
  profile,
  currentBodyWeight,
  onClose,
  onSaved
}: Omit<AiSettingsModalProps, 'isOpen'>) {
  const { toast } = useFeedback();
  const initialGemini = getGeminiConfig();

  const [apiKey, setApiKey] = useState(initialGemini.apiKey);
  const [model, setModel] = useState(initialGemini.model || DEFAULT_GEMINI_MODEL);
  const [baseUrl, setBaseUrl] = useState(initialGemini.baseUrl);
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const [gender, setGender] = useState<'male' | 'female'>(profile?.gender || 'male');
  const [age, setAge] = useState<string>(profile?.age ? String(profile.age) : '');
  const [height, setHeight] = useState<string>(profile?.height ? String(profile.height) : '');
  const [weight, setWeight] = useState<string>(String(currentBodyWeight || profile?.weight || 70));
  const [goal, setGoal] = useState<TrainingGoal>(profile?.goal || 'hypertrophy');
  const [injuryNotes, setInjuryNotes] = useState<string>(profile?.injuryNotes || '');

  const handleTestConnection = async () => {
    setIsTesting(true);
    try {
      const cleanBaseUrl = normalizeBaseUrl(baseUrl);
      const res = await testGeminiConnection(apiKey, model, cleanBaseUrl);
      if (res.didFallback) {
        setModel(res.usedModel);
        toast(`连接通过！原模型高峰拥堵，已自动为您切换至空闲模型 ${res.usedModel}`);
      } else {
        toast(`Gemini API 连接测试通过 (${res.usedModel})！`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '连接测试失败', 'error');
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsedWeight = parseFloat(weight);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 350) {
      toast('请输入有效的体重 (kg)', 'error');
      return;
    }

    const parsedAge = age.trim() ? Math.round(Number(age)) : undefined;
    if (parsedAge !== undefined && (!Number.isFinite(parsedAge) || parsedAge < 10 || parsedAge > 110)) {
      toast('请输入合理的年龄 (10~110)', 'error');
      return;
    }

    const parsedHeight = height.trim() ? Math.round(Number(height)) : undefined;
    if (parsedHeight !== undefined && (!Number.isFinite(parsedHeight) || parsedHeight < 100 || parsedHeight > 240)) {
      toast('请输入合理的身高 (100~240 cm)', 'error');
      return;
    }

    let cleanBaseUrl: string;
    try {
      cleanBaseUrl = normalizeBaseUrl(baseUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : '自定义 API 代理地址格式无效', 'error');
      return;
    }

    saveGeminiConfig(apiKey, model, cleanBaseUrl);

    await db.userProfiles.put({
      id: 'current',
      weight: parsedWeight,
      gender,
      age: parsedAge,
      height: parsedHeight,
      goal,
      injuryNotes: injuryNotes.trim() || undefined
    });

    toast(apiKey.trim() ? 'AI 配置与个人档案已保存' : '个人档案已保存（未填 API Key）');
    onSaved?.();
    onClose();
  };

  return (
    <div>
      <div className="modal-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div className="modal-icon-badge" style={{ background: 'var(--ai-soft)', color: 'var(--ai-accent)', border: '1px solid var(--ai-border)' }}>
            <Sparkles size={18} />
          </div>
          <div>
            <h3 id="ai-settings-dialog-title" className="modal-title">
              AI 专家团与身体档案
            </h3>
            <span className="modal-subtitle">配置 Gemini 密钥与基础体征，获取精准练后指导</span>
          </div>
        </div>
        <button type="button" aria-label="关闭设置弹窗" onClick={onClose} className="modal-close-btn">
          <X size={17} />
        </button>
      </div>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Gemini API Key 模块 */}
        <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label htmlFor="gemini-api-key-input" style={{ fontSize: '0.75rem', fontWeight: 750 }}>
              Gemini API Key
            </label>
            <button
              type="button"
              disabled={isTesting || !apiKey.trim()}
              onClick={handleTestConnection}
              className="badge badge-primary"
              style={{
                cursor: isTesting || !apiKey.trim() ? 'not-allowed' : 'pointer',
                opacity: isTesting || !apiKey.trim() ? 0.5 : 1,
                padding: '4px 10px'
              }}
            >
              {isTesting ? <Loader2 size={12} className="spin-icon" /> : <CheckCircle2 size={12} />}
              {isTesting ? '测试中...' : '测试连接'}
            </button>
          </div>

          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              id="gemini-api-key-input"
              type={showKey ? 'text' : 'password'}
              placeholder="粘贴您的 AIza... 密钥"
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              autoComplete="off"
              className="field"
              style={{ paddingInlineEnd: '38px', backgroundColor: 'var(--surface-color)' }}
            />
            <button
              type="button"
              aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              onClick={() => setShowKey(v => !v)}
              className="icon-btn-sm"
              style={{ position: 'absolute', insetInlineEnd: '4px' }}
            >
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>

          <div>
            <label htmlFor="gemini-model-select" className="field-label">
              分析模型
            </label>
            <select
              id="gemini-model-select"
              value={model}
              onChange={e => setModel(e.target.value)}
              className="field"
              style={{ backgroundColor: 'var(--surface-color)' }}
            >
              {AVAILABLE_GEMINI_MODELS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="gemini-baseurl-input" className="field-label">
              自定义 API 代理地址 (选填 · 解决国内网络直连报错)
            </label>
            <input
              id="gemini-baseurl-input"
              type="url"
              placeholder="留空直连 Google，如 https://your-proxy.workers.dev"
              value={baseUrl}
              onChange={e => setBaseUrl(e.target.value)}
              autoComplete="off"
              className="field"
              style={{ backgroundColor: 'var(--surface-color)' }}
            />
          </div>

          <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            密钥与代理地址仅保存在当前设备本地浏览器中，不会导出到备份文件。
          </span>
        </div>

        {/* 身体与结构基本信息 */}
        <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 750 }}>个人身体与结构档案</div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label htmlFor="profile-gender" className="field-label">
                性别
              </label>
              <select
                id="profile-gender"
                value={gender}
                onChange={e => setGender(e.target.value as 'male' | 'female')}
                className="field"
                style={{ backgroundColor: 'var(--surface-color)' }}
              >
                <option value="male">男</option>
                <option value="female">女</option>
              </select>
            </div>
            <div>
              <label htmlFor="profile-goal" className="field-label">
                核心目标
              </label>
              <select
                id="profile-goal"
                value={goal}
                onChange={e => setGoal(e.target.value as TrainingGoal)}
                className="field"
                style={{ backgroundColor: 'var(--surface-color)' }}
              >
                {(Object.keys(GOAL_LABELS) as TrainingGoal[]).map(g => (
                  <option key={g} value={g}>
                    {GOAL_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-age" className="field-label" style={{ whiteSpace: 'nowrap' }}>
                年龄
              </label>
              <input
                id="profile-age"
                type="number"
                inputMode="numeric"
                placeholder="28"
                value={age}
                onChange={e => setAge(e.target.value)}
                className="field num"
                style={{ backgroundColor: 'var(--surface-color)', padding: '8px', textAlign: 'center' }}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-height" className="field-label" style={{ whiteSpace: 'nowrap' }}>
                身高 (cm)
              </label>
              <input
                id="profile-height"
                type="number"
                inputMode="numeric"
                placeholder="175"
                value={height}
                onChange={e => setHeight(e.target.value)}
                className="field num"
                style={{ backgroundColor: 'var(--surface-color)', padding: '8px', textAlign: 'center' }}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-weight" className="field-label" style={{ whiteSpace: 'nowrap' }}>
                体重 (kg)
              </label>
              <input
                id="profile-weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={weight}
                onChange={e => setWeight(e.target.value)}
                className="field num"
                style={{ backgroundColor: 'var(--surface-color)', padding: '8px', textAlign: 'center' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-injury" className="field-label">
              关节 / 体态 / 伤病注意（选填）
            </label>
            <input
              id="profile-injury"
              type="text"
              placeholder="例如：左肩前束偶有弹响，腰椎避免大重量反弓"
              value={injuryNotes}
              onChange={e => setInjuryNotes(e.target.value)}
              className="field"
              style={{ backgroundColor: 'var(--surface-color)' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', marginTop: '2px' }}>
          <button type="button" onClick={onClose} className="btn btn-ghost" style={{ flex: 1 }}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" style={{ flex: 1.5 }}>
            <Save size={15} /> 保存设置
          </button>
        </div>
      </form>
    </div>
  );
}

export function AiSettingsModal(props: AiSettingsModalProps) {
  return (
    <ModalDialog
      isOpen={props.isOpen}
      onClose={props.onClose}
      ariaLabelledBy="ai-settings-dialog-title"
      maxWidth="430px"
      padding="20px"
    >
      <AiSettingsModalContent
        profile={props.profile}
        currentBodyWeight={props.currentBodyWeight}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    </ModalDialog>
  );
}
