import React, { useState } from 'react';
import { db, type TrainingGoal, type UserProfile } from '../db';
import {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  GOAL_LABELS,
  getGeminiConfig,
  saveGeminiConfig,
  testGeminiConnection
} from '../domain/aiCoach';
import { useFeedback } from './FeedbackUI';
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
      const res = await testGeminiConnection(apiKey, model);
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

    saveGeminiConfig(apiKey, model);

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
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10010,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        backdropFilter: 'blur(4px)'
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--surface-color)',
          color: 'var(--text-color)',
          borderRadius: '18px',
          padding: '20px',
          width: '100%',
          maxWidth: '430px',
          maxHeight: '90vh',
          overflowY: 'auto',
          border: '1px solid var(--border-color)',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.4)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, rgba(37,99,235,0.18), rgba(16,185,129,0.18))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--primary-color)'
              }}
            >
              <Sparkles size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 'bold' }}>AI 专家团与身体档案</h3>
              <span style={{ fontSize: '11px', opacity: 0.6 }}>配置 Gemini 密钥与基础体征，获取精准练后指导</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--text-color)', opacity: 0.7, cursor: 'pointer', padding: '4px', display: 'flex' }}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Gemini API Key 模块 */}
          <div
            style={{
              backgroundColor: 'var(--bg-color)',
              padding: '12px',
              borderRadius: '12px',
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '12px', fontWeight: 'bold' }}>Gemini API Key</label>
              <button
                type="button"
                disabled={isTesting || !apiKey.trim()}
                onClick={handleTestConnection}
                style={{
                  fontSize: '11px',
                  padding: '3px 9px',
                  borderRadius: '6px',
                  border: '1px solid var(--primary-color)',
                  backgroundColor: 'rgba(37, 99, 235, 0.08)',
                  color: 'var(--primary-color)',
                  fontWeight: 'bold',
                  cursor: isTesting || !apiKey.trim() ? 'not-allowed' : 'pointer',
                  opacity: isTesting || !apiKey.trim() ? 0.5 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                {isTesting ? <Loader2 size={12} className="spin-icon" /> : <CheckCircle2 size={12} />}
                {isTesting ? '测试中...' : '测试连接'}
              </button>
            </div>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="粘贴您的 AIza... 密钥"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                autoComplete="off"
                style={{ ...fieldStyle, paddingRight: '36px' }}
              />
              <button
                type="button"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShowKey(v => !v)}
                style={{
                  position: 'absolute',
                  right: '8px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-color)',
                  opacity: 0.6,
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex'
                }}
              >
                {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11px', opacity: 0.75, marginBottom: '4px' }}>分析模型</label>
              <select value={model} onChange={e => setModel(e.target.value)} style={fieldStyle}>
                {AVAILABLE_GEMINI_MODELS.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <span style={{ fontSize: '11px', opacity: 0.55, lineHeight: 1.4 }}>
              密钥仅保存在当前设备本地浏览器中，训练结束时由浏览器直连 Google 官方接口，不会导出到备份文件。
            </span>
          </div>

          {/* 身体与结构基本信息 */}
          <div
            style={{
              backgroundColor: 'var(--bg-color)',
              padding: '12px',
              borderRadius: '12px',
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 'bold' }}>个人身体与结构档案（供营养师/结构专家参考）</div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={subLabelStyle}>性别</label>
                <select value={gender} onChange={e => setGender(e.target.value as 'male' | 'female')} style={fieldStyle}>
                  <option value="male">男</option>
                  <option value="female">女</option>
                </select>
              </div>
              <div>
                <label style={subLabelStyle}>核心目标</label>
                <select value={goal} onChange={e => setGoal(e.target.value as TrainingGoal)} style={fieldStyle}>
                  {(Object.keys(GOAL_LABELS) as TrainingGoal[]).map(g => (
                    <option key={g} value={g}>
                      {GOAL_LABELS[g]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <div>
                <label style={subLabelStyle}>年龄 (选填)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="如 28"
                  value={age}
                  onChange={e => setAge(e.target.value)}
                  style={fieldStyle}
                />
              </div>
              <div>
                <label style={subLabelStyle}>身高 cm (选填)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="如 175"
                  value={height}
                  onChange={e => setHeight(e.target.value)}
                  style={fieldStyle}
                />
              </div>
              <div>
                <label style={subLabelStyle}>当前体重 kg</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={weight}
                  onChange={e => setWeight(e.target.value)}
                  style={fieldStyle}
                />
              </div>
            </div>

            <div>
              <label style={subLabelStyle}>关节 / 体态 / 伤病注意（选填，极有助人体结构评估）</label>
              <input
                type="text"
                placeholder="例如：左肩前束偶有弹响，腰椎避免大重量反弓"
                value={injuryNotes}
                onChange={e => setInjuryNotes(e.target.value)}
                style={fieldStyle}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '2px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                padding: '11px',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-color)',
                fontSize: '14px',
                cursor: 'pointer'
              }}
            >
              取消
            </button>
            <button
              type="submit"
              style={{
                flex: 1.5,
                padding: '11px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: '#fff',
                fontSize: '14px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <Save size={16} /> 保存设置
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AiSettingsModal(props: AiSettingsModalProps) {
  if (!props.isOpen) return null;
  return (
    <AiSettingsModalContent
      profile={props.profile}
      currentBodyWeight={props.currentBodyWeight}
      onClose={props.onClose}
      onSaved={props.onSaved}
    />
  );
}

const subLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '11px',
  opacity: 0.75,
  marginBottom: '4px'
};

const fieldStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: '8px',
  border: '1px solid var(--border-color)',
  backgroundColor: 'var(--surface-color)',
  color: 'var(--text-color)',
  fontSize: '13px',
  outline: 'none'
};
