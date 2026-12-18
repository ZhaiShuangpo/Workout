import React, { useState } from 'react';
import type { AiFollowUpItem } from '../db';
import {
  FOLLOW_UP_QUICK_PROMPTS,
  askAiCoachFollowUp,
  hasGeminiApiKey,
  type AiWorkoutAnalysis
} from '../domain/aiCoach';
import { useFeedback } from './FeedbackUI';
import {
  Loader2,
  Sparkles,
  Dumbbell,
  Bone,
  Utensils,
  Compass,
  MessageCircle,
  Send
} from 'lucide-react';

export function AiAnalysisLoadingCard({ statusText }: { statusText?: string }) {
  return (
    <div
      style={{
        background: 'linear-gradient(135deg var(--in-oklab), var(--ai-soft), var(--primary-soft))',
        border: '1px solid var(--ai-border)',
        borderRadius: '16px',
        padding: '18px 14px',
        textAlign: 'center',
        marginBottom: '16px'
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          color: 'var(--ai-accent)',
          fontWeight: 750,
          fontSize: '0.875rem',
          marginBottom: '6px'
        }}
      >
        <Loader2 size={17} className="spin-icon" />
        <span>AI 专家团正在联合复盘本次训练</span>
      </div>
      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
        体能教练 · 人体结构学专家 · 注册运动营养师
        <br />
        <span style={{ color: 'var(--primary-color)', fontWeight: 650 }}>
          {statusText || '正在对比您的历史负荷、动作结构平衡与身体指标...'}
        </span>
      </div>
    </div>
  );
}

export function AiAnalysisReportCard({
  analysis,
  sessionId,
  followUps,
  compact = false,
  onFollowUpAdded
}: {
  analysis: AiWorkoutAnalysis;
  sessionId?: number;
  followUps?: AiFollowUpItem[];
  compact?: boolean;
  onFollowUpAdded?: (item: AiFollowUpItem) => void;
}) {
  const { toast } = useFeedback();
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [streamingAnswer, setStreamingAnswer] = useState('');
  const [localAdded, setLocalAdded] = useState<AiFollowUpItem[]>([]);

  const displayedFollowUps = React.useMemo(() => {
    const base = followUps || [];
    if (localAdded.length === 0) return base;
    const existingTimestamps = new Set(base.map(item => item.createdAt));
    const extras = localAdded.filter(item => !existingTimestamps.has(item.createdAt));
    return [...base, ...extras];
  }, [followUps, localAdded]);

  const handleAsk = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || !sessionId || isAsking) return;
    if (!hasGeminiApiKey()) {
      toast('请先在 AI 设置中配置 Gemini API Key', 'info');
      return;
    }

    setIsAsking(true);
    setPendingQuestion(q);
    setStreamingAnswer('');
    setQuestion('');

    try {
      const savedItem = await askAiCoachFollowUp(sessionId, q, partial => {
        setStreamingAnswer(partial);
      });
      setLocalAdded(prev => [...prev, savedItem]);
      onFollowUpAdded?.(savedItem);
    } catch (err) {
      toast(err instanceof Error ? err.message : '追问请求失败，请重试', 'error');
      setQuestion(q);
    } finally {
      setIsAsking(false);
      setPendingQuestion('');
      setStreamingAnswer('');
    }
  };

  return (
    <div
      style={{
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        marginBottom: compact ? '0' : '16px'
      }}
    >
      {/* 顶部总评定调卡 */}
      <div
        style={{
          background: 'linear-gradient(135deg var(--in-oklab), var(--ai-soft), var(--primary-soft))',
          border: '1px solid var(--ai-border)',
          borderRadius: '14px',
          padding: '13px 14px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '7px', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.75rem', fontWeight: 750, color: 'var(--ai-accent)' }}>
            <Sparkles size={14} /> AI 专家团深度复盘
          </span>
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 750,
              padding: '3px 9px',
              borderRadius: '999px',
              backgroundColor: 'var(--primary-color)',
              color: '#fff'
            }}
          >
            {analysis.loadScore}
          </span>
        </div>
        <div style={{ fontSize: '0.875rem', fontWeight: 750, lineHeight: 1.45, color: 'var(--text-color)' }}>
          {analysis.headline}
        </div>
      </div>

      {/* 1. 健身教练视角 */}
      <ExpertSection
        icon={<Dumbbell size={14} />}
        title="资深健身教练 · 负荷与进阶评估"
        accentColor="var(--primary-color)"
        items={analysis.coachReview}
      />

      {/* 2. 人体结构学专家视角 */}
      <ExpertSection
        icon={<Bone size={14} />}
        title="人体结构学专家 · 肌群张力与关节养护"
        accentColor="var(--amber-color)"
        items={analysis.biomechanics}
      />

      {/* 3. 注册运动营养师视角 */}
      <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 750, color: 'var(--success-color)' }}>
          <Utensils size={14} />
          <span>注册运动营养师 · 补充与饮食指导</span>
        </div>
        <div style={{ fontSize: '0.8125rem', lineHeight: 1.55, color: 'var(--text-color)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div>
            <strong style={{ color: 'var(--success-color)' }}>练后窗口：</strong>
            {analysis.nutrition.postWorkout}
          </div>
          <div>
            <strong style={{ color: 'var(--text-secondary)' }}>全天微调：</strong>
            {analysis.nutrition.dailyMacroTip}
          </div>
        </div>
      </div>

      {/* 4. 下次训练推进建议 */}
      <ExpertSection
        icon={<Compass size={14} />}
        title="下次训练与周期推进建议"
        accentColor="var(--ai-accent)"
        items={analysis.nextPlanAdvice}
      />

      {/* 5. 练后顺手追问专家 */}
      {sessionId !== undefined && (
        <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 750, color: 'var(--primary-color)' }}>
            <MessageCircle size={14} />
            <span>顺手追问专家</span>
          </div>

          {displayedFollowUps.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {displayedFollowUps.map((item, idx) => (
                <div
                  key={`${item.createdAt}-${idx}`}
                  style={{
                    backgroundColor: 'var(--surface-color)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '9px 11px',
                    fontSize: '0.8125rem',
                    lineHeight: 1.55
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--primary-color)', marginBottom: '4px', fontSize: '0.75rem' }}>
                    问：{item.question}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-color)' }}>{item.answer}</div>
                </div>
              ))}
            </div>
          )}

          {isAsking && (
            <div
              style={{
                backgroundColor: 'var(--surface-color)',
                border: '1px solid var(--primary-border)',
                borderRadius: '12px',
                padding: '9px 11px',
                fontSize: '0.8125rem',
                lineHeight: 1.55
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--primary-color)', marginBottom: '4px', fontSize: '0.75rem' }}>
                问：{pendingQuestion}
              </div>
              {streamingAnswer ? (
                <div style={{ whiteSpace: 'pre-wrap' }}>{streamingAnswer}</div>
              ) : (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                  <Loader2 size={13} className="spin-icon" />
                  <span>专家正在结合本次记录思考回复...</span>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {FOLLOW_UP_QUICK_PROMPTS.map(promptText => (
              <button
                key={promptText}
                type="button"
                disabled={isAsking}
                onClick={() => void handleAsk(promptText)}
                className="chip"
                style={{ minBlockSize: '28px', padding: '3px 10px', fontSize: '0.6875rem' }}
              >
                {promptText}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input
              type="text"
              aria-label="追问专家"
              value={question}
              disabled={isAsking}
              onChange={e => setQuestion(e.target.value)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAsk(question);
                }
              }}
              placeholder="针对本次动作、饮食或拉伸继续追问..."
              className="field"
              style={{ flex: 1, minWidth: 0, minBlockSize: '38px', fontSize: '0.8125rem', backgroundColor: 'var(--surface-color)' }}
            />
            <button
              type="button"
              aria-label="发送追问"
              disabled={isAsking || !question.trim()}
              onClick={() => void handleAsk(question)}
              className="btn btn-primary"
              style={{ minBlockSize: '38px', padding: '6px 12px', fontSize: '0.75rem', borderRadius: '10px', flexShrink: 0 }}
            >
              {isAsking ? <Loader2 size={13} className="spin-icon" /> : <Send size={13} />}
              <span>提问</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExpertSection({
  icon,
  title,
  accentColor,
  items
}: {
  icon: React.ReactNode;
  title: string;
  accentColor: string;
  items: string[];
}) {
  return (
    <div className="card-subtle" style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 750, color: accentColor }}>
        {icon}
        <span>{title}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.8125rem', lineHeight: 1.55, color: 'var(--text-color)' }}>
        {items.map((item, idx) => (
          <div key={idx} style={{ display: 'flex', gap: '6px' }}>
            <span style={{ color: accentColor, fontWeight: 800 }}>·</span>
            <span>{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
