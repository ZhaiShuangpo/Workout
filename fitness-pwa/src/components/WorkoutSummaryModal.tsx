import { Award, RefreshCw, Settings, Sparkles, Trophy, Flame } from 'lucide-react';
import type { AiWorkoutAnalysis } from '../domain/aiCoach';
import { AiAnalysisLoadingCard, AiAnalysisReportCard } from './AiAnalysisView';
import { ModalDialog } from './ModalDialog';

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
  aiStage?: string;
  onRetryAi: () => void;
  onOpenAiSettings: () => void;
  onClose: () => void;
}

export function WorkoutSummaryModal({
  data,
  aiStatus,
  aiAnalysis,
  aiError,
  aiStage,
  onRetryAi,
  onOpenAiSettings,
  onClose
}: WorkoutSummaryModalProps) {
  return (
    <ModalDialog
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy="workout-summary-dialog-title"
      maxWidth="430px"
      padding="20px"
    >
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: '54px',
            height: '54px',
            borderRadius: '18px',
            background: 'linear-gradient(145deg var(--in-oklab), var(--amber-soft), var(--success-soft))',
            border: '1px solid var(--amber-border)',
            color: 'var(--amber-color)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '10px'
          }}
        >
          <Trophy size={26} />
        </div>
        <h2 id="workout-summary-dialog-title" style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 800 }}>
          本次训练圆满完成
        </h2>
        <p style={{ margin: '0 0 16px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          每一组扎实的执行都在积累长期力量
        </p>

        {/* 核心战报 2x2 Bento */}
        <div className="bento-grid" style={{ marginBottom: '14px', textAlign: 'left' }}>
          <div className="card-subtle" style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 600 }}>训练时长</div>
            <div className="num" style={{ fontSize: 'clamp(1.0625rem, 4.4vw, 1.25rem)', fontWeight: 800, marginTop: '4px', color: 'var(--primary-color)', whiteSpace: 'nowrap' }}>
              {data.durationMinutes} <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>分钟</span>
            </div>
          </div>
          <div className="card-subtle" style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 600 }}>累计容量</div>
            <div className="num" style={{ fontSize: 'clamp(1.0625rem, 4.4vw, 1.25rem)', fontWeight: 800, marginTop: '4px', color: 'var(--success-color)', whiteSpace: 'nowrap' }}>
              {Math.round(data.totalVolumeKg).toLocaleString()} <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>kg</span>
            </div>
          </div>
          <div className="card-subtle" style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 600 }}>完成正式组</div>
            <div className="num" style={{ fontSize: 'clamp(1.0625rem, 4.4vw, 1.25rem)', fontWeight: 800, marginTop: '4px', whiteSpace: 'nowrap' }}>
              {data.totalSets} <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>组</span>
            </div>
          </div>
          <div className="card-subtle" style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 600 }}>动作达标</div>
            <div className="num" style={{ fontSize: 'clamp(1.0625rem, 4.4vw, 1.25rem)', fontWeight: 800, marginTop: '4px', whiteSpace: 'nowrap' }}>
              {data.completedExercisesCount}/{data.totalExercisesCount}
            </div>
          </div>
        </div>

        {/* 突破纪录彩蛋 */}
        {data.newPrs.length > 0 && (
          <div
            style={{
              background: 'linear-gradient(135deg var(--in-oklab), var(--amber-soft), var(--danger-soft))',
              border: '1px solid var(--amber-border)',
              borderRadius: '14px',
              padding: '12px',
              marginBottom: '14px',
              textAlign: 'left'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amber-color)', fontWeight: 750, fontSize: '0.8125rem', marginBottom: '6px' }}>
              <Award size={15} />
              <Flame size={14} />
              <span>达成全新个人纪录 (PR)</span>
            </div>
            {data.newPrs.map(pr => (
              <div key={pr.exerciseName} className="num" style={{ fontSize: '0.75rem', marginTop: '4px', lineHeight: 1.5 }}>
                · <strong>{pr.exerciseName}</strong>：{pr.setSummary}（估算 1RM <strong>{pr.estimated1RM} kg</strong>）
              </div>
            ))}
          </div>
        )}

        {/* AI 专家团自动复盘区块 */}
        {data.isValidWorkout && (
          <>
            {aiStatus === 'loading' && <AiAnalysisLoadingCard statusText={aiStage} />}

            {aiStatus === 'success' && aiAnalysis && (
              <AiAnalysisReportCard analysis={aiAnalysis} sessionId={data.sessionId} />
            )}

            {aiStatus === 'missing_key' && (
              <div
                style={{
                  backgroundColor: 'var(--ai-soft)',
                  border: '1px dashed var(--ai-border)',
                  borderRadius: '14px',
                  padding: '14px',
                  marginBottom: '14px',
                  textAlign: 'left'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: 750, color: 'var(--ai-accent)', marginBottom: '5px' }}>
                  <Sparkles size={15} />
                  <span>解锁 AI 教练 · 结构专家 · 营养师复盘</span>
                </div>
                <p style={{ margin: '0 0 10px', fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  配置 Gemini API Key 后，每次有效训练结束都会结合历史负荷与身体指标给出专业指导。
                </p>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="btn btn-primary"
                  style={{ width: '100%', minBlockSize: '38px', fontSize: '0.8125rem' }}
                >
                  <Settings size={14} /> 配置 API Key 并分析本次训练
                </button>
              </div>
            )}

            {aiStatus === 'error' && (
              <div
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  border: '1px solid var(--danger-border)',
                  borderRadius: '14px',
                  padding: '12px',
                  marginBottom: '14px',
                  textAlign: 'left'
                }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--danger-color)', fontWeight: 700, marginBottom: '8px', lineHeight: 1.5 }}>
                  {aiError || 'AI 分析请求未完成'}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={onRetryAi}
                    className="btn btn-primary"
                    style={{ flex: 1, minBlockSize: '36px', fontSize: '0.75rem' }}
                  >
                    <RefreshCw size={13} /> 重试分析
                  </button>
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="btn btn-secondary"
                    style={{ minBlockSize: '36px', fontSize: '0.75rem' }}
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
          className={`btn ${aiStatus === 'loading' ? 'btn-secondary' : 'btn-primary'}`}
          style={{ width: '100%', minBlockSize: '46px', fontSize: aiStatus === 'loading' ? '0.8125rem' : '0.9375rem' }}
        >
          {aiStatus === 'loading' ? '分析中（点击可后台保存至历史）' : '完成并返回'}
        </button>
      </div>
    </ModalDialog>
  );
}
