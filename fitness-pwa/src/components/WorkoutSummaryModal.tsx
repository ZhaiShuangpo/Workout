import { Award, RefreshCw, Settings, Sparkles } from 'lucide-react';
import type { AiWorkoutAnalysis } from '../domain/aiCoach';
import { AiAnalysisLoadingCard, AiAnalysisReportCard } from './AiAnalysisView';

export type PostWorkoutAiStatus = 'idle' | 'missing_key' | 'loading' | 'success' | 'error';

export interface WorkoutSummaryData {
  sessionId: number;
  isValidWorkout: boolean;
  durationMinutes: number;
  totalVolumeKg: number;
  totalSets: number;
  completedExercisesCount: number;
  totalExercisesCount: number;
  newPrs: { exerciseName: string; setSummary: string; estimated1RM: number }[];
}

interface WorkoutSummaryModalProps {
  data: WorkoutSummaryData;
  aiStatus: PostWorkoutAiStatus;
  aiAnalysis: AiWorkoutAnalysis | null;
  aiError: string | null;
  onRetryAi: () => void;
  onOpenAiSettings: () => void;
  onClose: () => void;
}

export function WorkoutSummaryModal({
  data,
  aiStatus,
  aiAnalysis,
  aiError,
  onRetryAi,
  onOpenAiSettings,
  onClose
}: WorkoutSummaryModalProps) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
        backdropFilter: 'blur(6px)'
      }}
    >
      <div
        style={{
          backgroundColor: 'var(--surface-color)',
          borderRadius: '20px',
          padding: '20px',
          width: '100%',
          maxWidth: '420px',
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
          border: '1px solid var(--border-color)',
          textAlign: 'center'
        }}
      >
        <div style={{ fontSize: '34px', marginBottom: '4px' }}>🎉</div>
        <h2 style={{ margin: '0 0 4px', fontSize: '20px' }}>今日训练圆满完成！</h2>
        <p style={{ margin: '0 0 16px', fontSize: '12px', opacity: 0.65 }}>每一滴汗水都在塑造更强大的你</p>

        {/* 核心战报指标 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '16px' }}>
          <div style={{ background: 'var(--bg-color)', padding: '10px', borderRadius: '12px' }}>
            <div style={{ fontSize: '11px', opacity: 0.7 }}>训练时长</div>
            <div style={{ fontSize: '19px', fontWeight: 'bold', marginTop: '3px', color: 'var(--primary-color)' }}>
              {data.durationMinutes} <span style={{ fontSize: '12px' }}>分钟</span>
            </div>
          </div>
          <div style={{ background: 'var(--bg-color)', padding: '10px', borderRadius: '12px' }}>
            <div style={{ fontSize: '11px', opacity: 0.7 }}>累计训练容量</div>
            <div style={{ fontSize: '19px', fontWeight: 'bold', marginTop: '3px', color: 'var(--success-color)' }}>
              {Math.round(data.totalVolumeKg).toLocaleString()} <span style={{ fontSize: '12px' }}>kg</span>
            </div>
          </div>
          <div style={{ background: 'var(--bg-color)', padding: '10px', borderRadius: '12px' }}>
            <div style={{ fontSize: '11px', opacity: 0.7 }}>完成总组数</div>
            <div style={{ fontSize: '19px', fontWeight: 'bold', marginTop: '3px' }}>
              {data.totalSets} <span style={{ fontSize: '12px' }}>组</span>
            </div>
          </div>
          <div style={{ background: 'var(--bg-color)', padding: '10px', borderRadius: '12px' }}>
            <div style={{ fontSize: '11px', opacity: 0.7 }}>动作达标数</div>
            <div style={{ fontSize: '19px', fontWeight: 'bold', marginTop: '3px' }}>
              {data.completedExercisesCount}/{data.totalExercisesCount}
            </div>
          </div>
        </div>

        {/* 突破纪录彩蛋 */}
        {data.newPrs.length > 0 && (
          <div
            style={{
              background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(239, 68, 68, 0.15))',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              borderRadius: '12px',
              padding: '12px',
              marginBottom: '16px',
              textAlign: 'left'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#f59e0b', fontWeight: 'bold', fontSize: '13px', marginBottom: '6px' }}>
              <Award size={16} />
              <span>🔥 达成全新个人纪录 (PR)！</span>
            </div>
            {data.newPrs.map(pr => (
              <div key={pr.exerciseName} style={{ fontSize: '12px', marginTop: '4px' }}>
                • <strong>{pr.exerciseName}</strong>：{pr.setSummary} (推测1RM达 <strong>{pr.estimated1RM}kg</strong>)
              </div>
            ))}
          </div>
        )}

        {/* AI 专家团自动复盘区块（仅在有效训练时展示） */}
        {data.isValidWorkout && (
          <>
            {aiStatus === 'loading' && <AiAnalysisLoadingCard />}

            {aiStatus === 'success' && aiAnalysis && <AiAnalysisReportCard analysis={aiAnalysis} />}

            {aiStatus === 'missing_key' && (
              <div
                style={{
                  backgroundColor: 'var(--bg-color)',
                  border: '1px dashed var(--primary-color)',
                  borderRadius: '12px',
                  padding: '14px',
                  marginBottom: '16px',
                  textAlign: 'left'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 'bold', color: 'var(--primary-color)', marginBottom: '4px' }}>
                  <Sparkles size={15} />
                  <span>解锁 AI 教练 · 结构专家 · 营养师复盘</span>
                </div>
                <p style={{ margin: '0 0 10px', fontSize: '12px', opacity: 0.78, lineHeight: 1.5 }}>
                  配置 Gemini API Key 后，每次有效训练结束都会自动结合您的历史表现与身体情况给出专业指导。
                </p>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--primary-color)',
                    backgroundColor: 'rgba(37, 99, 235, 0.1)',
                    color: 'var(--primary-color)',
                    fontWeight: 'bold',
                    fontSize: '12px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px'
                  }}
                >
                  <Settings size={13} /> 立即配置 API Key 并分析本次训练
                </button>
              </div>
            )}

            {aiStatus === 'error' && (
              <div
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: '12px',
                  padding: '12px',
                  marginBottom: '16px',
                  textAlign: 'left'
                }}
              >
                <div style={{ fontSize: '12px', color: 'var(--danger-color)', fontWeight: 'bold', marginBottom: '8px' }}>
                  ⚠️ {aiError || 'AI 分析请求未完成'}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={onRetryAi}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'var(--primary-color)',
                      color: '#fff',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px'
                    }}
                  >
                    <RefreshCw size={13} /> 重试 AI 分析
                  </button>
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-color)',
                      color: 'var(--text-color)',
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <Settings size={13} /> 检查配置
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          style={{
            width: '100%',
            padding: '13px',
            borderRadius: '12px',
            backgroundColor: aiStatus === 'loading' ? 'var(--bg-color)' : 'var(--primary-color)',
            color: aiStatus === 'loading' ? 'var(--text-color)' : '#fff',
            border: aiStatus === 'loading' ? '1px solid var(--border-color)' : 'none',
            fontWeight: 'bold',
            fontSize: aiStatus === 'loading' ? '13px' : '15px',
            opacity: aiStatus === 'loading' ? 0.8 : 1,
            cursor: 'pointer',
            boxShadow: aiStatus === 'loading' ? 'none' : '0 4px 12px rgba(37, 99, 235, 0.3)'
          }}
        >
          {aiStatus === 'loading' ? '分析中（点击可后台保存至历史）' : '太棒了，完成！'}
        </button>
      </div>
    </div>
  );
}
