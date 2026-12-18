import React, { useState } from 'react';
import type { AiFollowUpItem } from '../db';
import {
  FOLLOW_UP_QUICK_PROMPTS,
  askAiCoachFollowUp,
  hasGeminiApiKey,
  type AiWorkoutAnalysis
} from '../domain/aiCoach';
import { useFeedback } from './FeedbackUI';
import { Loader2, Sparkles, Dumbbell, Bone, Utensils, Compass, MessageCircle, Send } from 'lucide-react';

export function AiAnalysisLoadingCard({ statusText }: { statusText?: string }) {
  return (
    <div
      style={{
        background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.09), rgba(16, 185, 129, 0.09))',
        border: '1px solid rgba(37, 99, 235, 0.3)',
        borderRadius: '14px',
        padding: '18px 14px',
        textAlign: 'center',
        marginBottom: '18px'
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          color: 'var(--primary-color)',
          fontWeight: 'bold',
          fontSize: '14px',
          marginBottom: '8px'
        }}
      >
        <Loader2 size={18} className="spin-icon" />
        <span>AI 专家团正在联合复盘本次训练...</span>
      </div>
      <div style={{ fontSize: '12px', opacity: 0.78, lineHeight: 1.6 }}>
        资深体能教练 · 人体结构学专家 · 注册运动营养师
        <br />
        <span style={{ color: 'var(--primary-color)', fontWeight: 500 }}>
          {statusText || '正在对比您的历史负荷、动作结构平衡与身体指标，请稍候...'}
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

  // 合并外部传入的持久化追问与当前组件刚提交的追问（去重）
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
        marginBottom: compact ? '0' : '18px'
      }}
    >
      {/* 顶部总评定调 */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.12), rgba(16, 185, 129, 0.12))',
          border: '1px solid rgba(37, 99, 235, 0.3)',
          borderRadius: '12px',
          padding: '12px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 'bold', color: 'var(--primary-color)' }}>
            <Sparkles size={14} /> AI 专家团深度复盘
          </span>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 'bold',
              padding: '2px 8px',
              borderRadius: '10px',
              backgroundColor: 'var(--primary-color)',
              color: '#fff'
            }}
          >
            {analysis.loadScore}
          </span>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 'bold', lineHeight: 1.45 }}>
          {analysis.headline}
        </div>
      </div>

      {/* 1. 健身教练视角 */}
      <ExpertSection
        icon={<Dumbbell size={14} color="#3b82f6" />}
        title="资深健身教练 · 负荷与进阶评估"
        accentColor="#3b82f6"
        items={analysis.coachReview}
      />

      {/* 2. 人体结构学专家视角 */}
      <ExpertSection
        icon={<Bone size={14} color="#f59e0b" />}
        title="人体结构学专家 · 肌群张力与关节养护"
        accentColor="#f59e0b"
        items={analysis.biomechanics}
      />

      {/* 3. 注册运动营养师视角 */}
      <div
        style={{
          backgroundColor: 'var(--bg-color)',
          border: '1px solid var(--border-color)',
          borderRadius: '10px',
          padding: '10px 12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 'bold', color: '#10b981', marginBottom: '6px' }}>
          <Utensils size={14} color="#10b981" />
          <span>注册运动营养师 · 补充与饮食指导</span>
        </div>
        <div style={{ fontSize: '12px', lineHeight: 1.55, opacity: 0.9, display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <div>
            <strong>⚡ 练后黄金窗口：</strong>
            {analysis.nutrition.postWorkout}
          </div>
          <div>
            <strong>🥗 全天营养微调：</strong>
            {analysis.nutrition.dailyMacroTip}
          </div>
        </div>
      </div>

      {/* 4. 下次训练推进建议 */}
      <ExpertSection
        icon={<Compass size={14} color="#8b5cf6" />}
        title="下次训练与周期推进建议"
        accentColor="#8b5cf6"
        items={analysis.nextPlanAdvice}
      />

      {/* 5. 练后顺手追问专家（多轮上下文延续） */}
      {sessionId !== undefined && (
        <div
          style={{
            backgroundColor: 'var(--bg-color)',
            border: '1px solid var(--border-color)',
            borderRadius: '10px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 'bold', color: 'var(--primary-color)' }}>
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
                    borderRadius: '8px',
                    padding: '8px 10px',
                    fontSize: '12px',
                    lineHeight: 1.55
                  }}
                >
                  <div style={{ fontWeight: 'bold', color: 'var(--primary-color)', marginBottom: '4px' }}>
                    Q: {item.question}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', opacity: 0.9 }}>{item.answer}</div>
                </div>
              ))}
            </div>
          )}

          {isAsking && (
            <div
              style={{
                backgroundColor: 'var(--surface-color)',
                border: '1px solid rgba(37, 99, 235, 0.35)',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '12px',
                lineHeight: 1.55
              }}
            >
              <div style={{ fontWeight: 'bold', color: 'var(--primary-color)', marginBottom: '4px' }}>
                Q: {pendingQuestion}
              </div>
              {streamingAnswer ? (
                <div style={{ whiteSpace: 'pre-wrap', opacity: 0.9 }}>{streamingAnswer}</div>
              ) : (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', opacity: 0.72 }}>
                  <Loader2 size={13} className="spin-icon" />
                  <span>专家正在结合本次记录思考回复...</span>
                </div>
              )}
            </div>
          )}

          {/* 快捷提问芯片 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {FOLLOW_UP_QUICK_PROMPTS.map(promptText => (
              <button
                key={promptText}
                type="button"
                disabled={isAsking}
                onClick={() => void handleAsk(promptText)}
                style={{
                  fontSize: '11px',
                  padding: '4px 8px',
                  borderRadius: '999px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--surface-color)',
                  color: 'var(--text-color)',
                  cursor: isAsking ? 'not-allowed' : 'pointer',
                  opacity: isAsking ? 0.5 : 0.9
                }}
              >
                {promptText}
              </button>
            ))}
          </div>

          {/* 自由追问输入框（含 IME 组合态回车保护） */}
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <input
              type="text"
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
              style={{
                flex: 1,
                minWidth: 0,
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--surface-color)',
                color: 'var(--text-color)',
                fontSize: '12px',
                outline: 'none'
              }}
            />
            <button
              type="button"
              aria-label="发送追问"
              disabled={isAsking || !question.trim()}
              onClick={() => void handleAsk(question)}
              style={{
                padding: '7px 11px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: '#fff',
                fontSize: '12px',
                fontWeight: 'bold',
                cursor: isAsking || !question.trim() ? 'not-allowed' : 'pointer',
                opacity: isAsking || !question.trim() ? 0.5 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0
              }}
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
    <div
      style={{
        backgroundColor: 'var(--bg-color)',
        border: '1px solid var(--border-color)',
        borderRadius: '10px',
        padding: '10px 12px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 'bold', color: accentColor, marginBottom: '6px' }}>
        {icon}
        <span>{title}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px', lineHeight: 1.55, opacity: 0.9 }}>
        {items.map((item, idx) => (
          <div key={idx}>• {item}</div>
        ))}
      </div>
    </div>
  );
}
