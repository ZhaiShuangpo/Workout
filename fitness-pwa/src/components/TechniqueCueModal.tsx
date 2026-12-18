import { getExerciseCues } from '../domain/fitness';
import { type Exercise } from '../db';
import { ModalDialog } from './ModalDialog';
import { X, Lightbulb, CheckCircle2, Pin } from 'lucide-react';

export function TechniqueCueModal({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const cues = getExerciseCues(exercise);

  return (
    <ModalDialog
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy="technique-cue-dialog-title"
      maxWidth="380px"
      padding="20px"
    >
      <div>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0 }}>
            <div className="modal-icon-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary-color)', border: '1px solid var(--primary-border)' }}>
              <Lightbulb size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <h3 id="technique-cue-dialog-title" className="modal-title">
                  {exercise.name}
                </h3>
                <span className="badge badge-primary">{exercise.muscleGroup}</span>
              </div>
              {exercise.equipment && (
                <span className="modal-subtitle">器械类型：{exercise.equipment}</span>
              )}
            </div>
          </div>
          <button type="button" aria-label="关闭动作要领弹窗" onClick={onClose} className="modal-close-btn">
            <X size={17} />
          </button>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <div className="section-label" style={{ color: 'var(--primary-color)' }}>
            核心技术要领 & 避坑指南
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {cues.map((cue, idx) => (
              <div
                key={idx}
                className="card-subtle"
                style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', fontSize: '0.8125rem', lineHeight: 1.55 }}
              >
                <CheckCircle2 size={15} color="var(--success-color)" style={{ flexShrink: 0, marginTop: '3px' }} />
                <span>{cue}</span>
              </div>
            ))}
          </div>
        </div>

        {exercise.note && (
          <div
            style={{
              backgroundColor: 'var(--amber-soft)',
              border: '1px solid var(--amber-border)',
              borderRadius: '12px',
              padding: '10px 12px',
              marginBottom: '16px',
              fontSize: '0.75rem',
              color: 'var(--amber-color)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '6px',
              lineHeight: 1.5
            }}
          >
            <Pin size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>你的专属器械备忘：</strong>
              {exercise.note}
            </span>
          </div>
        )}

        <button type="button" onClick={onClose} className="btn btn-primary" style={{ width: '100%' }}>
          掌握了，开始做组
        </button>
      </div>
    </ModalDialog>
  );
}
