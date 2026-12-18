import React, { useState } from 'react';
import { db, exerciseDefaults, type Exercise } from '../db';
import { useFeedback } from './FeedbackUI';
import { ModalDialog } from './ModalDialog';
import { X, Dumbbell, Save, Check } from 'lucide-react';

interface CustomExerciseModalProps {
  exercise?: Exercise | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (exercise: Exercise) => void;
}

const MUSCLE_GROUPS = ['胸部', '背部', '腿部', '臀部', '肩部', '手臂', '核心', '小腿', '有氧心肺', '全身'];

const RECORDING_MODES = [
  { value: 'weight_reps', label: '负重次数', desc: '按重量(kg) × 次数，如杠铃卧推、哑铃推举' },
  { value: 'bodyweight_reps', label: '自重次数', desc: '按自重/加重 × 次数，如引体向上、俯卧撑、悬垂举腿' },
  { value: 'timed_hold', label: '静态计时', desc: '按时长(秒)，如平板支撑、靠墙静蹲、死挂悬垂' },
  { value: 'distance_time', label: '有氧心肺', desc: '按用时(分钟)与距离(km)，如跑步、单车、划船' }
] as const;

const EQUIPMENT_OPTIONS = ['杠铃', '哑铃', '绳索器械', '固定器械', '自重/通用', '有氧器械'];

function CustomExerciseModalContent({
  exercise,
  onClose,
  onSaved
}: {
  exercise?: Exercise | null;
  onClose: () => void;
  onSaved?: (exercise: Exercise) => void;
}) {
  const isEditing = Boolean(exercise?.id);
  const { toast } = useFeedback();

  const [name, setName] = useState(exercise?.name || '');
  const [muscleGroup, setMuscleGroup] = useState(exercise?.muscleGroup || '胸部');
  const [recordingMode, setRecordingMode] = useState<Exercise['recordingMode']>(
    exercise?.recordingMode || (exercise?.type === 'cardio' ? 'distance_time' : 'weight_reps')
  );
  const [equipment, setEquipment] = useState(
    exercise?.equipment || (exercise?.type === 'cardio' ? '有氧器械' : '杠铃')
  );
  const [description, setDescription] = useState(
    exercise?.description && exercise.description !== '自定义动作' ? exercise.description : ''
  );
  const [note, setNote] = useState(exercise?.note || '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleModeChange = (newMode: typeof recordingMode) => {
    setRecordingMode(newMode);
    if (newMode === 'distance_time') {
      setEquipment('有氧器械');
      if (muscleGroup !== '有氧心肺') setMuscleGroup('有氧心肺');
    } else if (newMode === 'bodyweight_reps' || newMode === 'timed_hold') {
      if (equipment === '有氧器械' || equipment === '杠铃') {
        setEquipment('自重/通用');
      }
    } else if (newMode === 'weight_reps') {
      if (equipment === '有氧器械' || equipment === '自重/通用') {
        setEquipment('杠铃');
      }
      if (muscleGroup === '有氧心肺') setMuscleGroup('胸部');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      toast('请输入动作名称', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      const allExercises = await db.exercises.toArray();
      const duplicate = allExercises.find(
        ex => ex.name.trim().toLowerCase() === cleanName.toLowerCase() && ex.id !== exercise?.id
      );
      if (duplicate) {
        toast(`已存在“${cleanName}”，请换个名称`, 'error');
        setIsSubmitting(false);
        return;
      }

      const isCardio = recordingMode === 'distance_time';
      const isTimed = recordingMode === 'timed_hold';
      const isBodyweight = recordingMode === 'bodyweight_reps';

      const seedData: Partial<Exercise> = {
        name: cleanName,
        muscleGroup,
        type: isCardio ? 'cardio' : 'strength',
        recordingMode,
        equipment,
        description: description.trim() || '自定义动作',
        note: note.trim() || undefined,
        loadType: isBodyweight || isTimed ? 'bodyweight-added' : 'external',
        countInVolume: !isCardio && !isTimed,
        supports1RM: !isCardio && !isTimed,
        isCustom: true
      };

      const defaults = exerciseDefaults(seedData as Exercise);
      const mergedExercise: Exercise = {
        ...defaults,
        ...seedData
      } as Exercise;

      if (isEditing && exercise?.id) {
        await db.exercises.put({ ...mergedExercise, id: exercise.id });
        onSaved?.({ ...mergedExercise, id: exercise.id });
        toast('动作修改已保存');
      } else {
        const id = await db.exercises.add(mergedExercise);
        onSaved?.({ ...mergedExercise, id: Number(id) });
        toast('自定义动作已添加');
      }

      onClose();
    } catch (err) {
      console.error('Failed to save custom exercise:', err);
      toast('保存失败，请重试', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div className="modal-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div className="modal-icon-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary-color)', border: '1px solid var(--primary-border)' }}>
            <Dumbbell size={18} />
          </div>
          <div>
            <h3 id="custom-exercise-dialog-title" className="modal-title">
              {isEditing ? '编辑自定义动作' : '添加自定义动作'}
            </h3>
            <span className="modal-subtitle">完善动作细节，精准贴合你的训练习惯</span>
          </div>
        </div>
        <button type="button" aria-label="关闭动作弹窗" onClick={onClose} className="modal-close-btn">
          <X size={17} />
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}>
        <div>
          <label htmlFor="custom-ex-name" className="field-label">
            动作名称 <span style={{ color: 'var(--danger-color)' }}>*</span>
          </label>
          <input
            id="custom-ex-name"
            type="text"
            placeholder="例如：上斜哑铃卧推、死挂悬垂"
            value={name}
            onChange={e => setName(e.target.value)}
            className="field"
            required
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <label htmlFor="custom-ex-muscle" className="field-label">
              所属部位
            </label>
            <select id="custom-ex-muscle" value={muscleGroup} onChange={e => setMuscleGroup(e.target.value)} className="field">
              {MUSCLE_GROUPS.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="custom-ex-equipment" className="field-label">
              器械类型
            </label>
            <select id="custom-ex-equipment" value={equipment} onChange={e => setEquipment(e.target.value)} className="field">
              {EQUIPMENT_OPTIONS.map(eq => (
                <option key={eq} value={eq}>
                  {eq}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className="field-label">记录模式（计数 vs 计时）</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {RECORDING_MODES.map(item => {
              const isSelected = recordingMode === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleModeChange(item.value)}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '11px',
                    border: `1px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`,
                    backgroundColor: isSelected ? 'var(--primary-soft)' : 'var(--bg-color)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    textAlign: 'left',
                    color: 'var(--text-color)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                    <span style={{ fontSize: '0.8125rem', fontWeight: isSelected ? 750 : 600, color: isSelected ? 'var(--primary-color)' : 'var(--text-color)' }}>
                      {item.label}
                    </span>
                    {isSelected && <Check size={14} color="var(--primary-color)" strokeWidth={2.8} />}
                  </div>
                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>{item.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="custom-ex-note" className="field-label">
            器械孔位 / 调节备忘（选填）
          </label>
          <input
            id="custom-ex-note"
            type="text"
            placeholder="例如：座椅高4档，靠背孔位2"
            value={note}
            onChange={e => setNote(e.target.value)}
            className="field"
          />
        </div>

        <div>
          <label htmlFor="custom-ex-desc" className="field-label">
            动作描述 / 发力要领（选填）
          </label>
          <textarea
            id="custom-ex-desc"
            rows={2}
            placeholder="记录动作规范、注意事项或发力提示..."
            value={description}
            onChange={e => setDescription(e.target.value)}
            className="field"
            style={{ resize: 'vertical', minBlockSize: '64px' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
          <button type="button" onClick={onClose} className="btn btn-ghost" style={{ flex: 1 }}>
            取消
          </button>
          <button type="submit" disabled={isSubmitting} className="btn btn-primary" style={{ flex: 1.5 }}>
            <Save size={15} /> {isEditing ? '保存修改' : '保存动作'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function CustomExerciseModal({ exercise, isOpen, onClose, onSaved }: CustomExerciseModalProps) {
  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="custom-exercise-dialog-title"
      maxWidth="440px"
      padding="20px"
    >
      <CustomExerciseModalContent
        key={exercise?.id ?? 'new'}
        exercise={exercise}
        onClose={onClose}
        onSaved={onSaved}
      />
    </ModalDialog>
  );
}
