import { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Exercise, type PlannedExercise, type WorkoutTemplate } from '../db';
import { navigateTo } from '../hooks/useHashRoute';
import { TechniqueCueModal } from '../components/TechniqueCueModal';
import { CustomExerciseModal } from '../components/CustomExerciseModal';
import { SmartNumberInput } from '../components/SmartNumberInput';
import { useFeedback } from '../components/FeedbackUI';
import {
  Plus,
  Check,
  Dumbbell,
  Calendar as CalendarIcon,
  Edit2,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Play,
  Info,
  Search,
  ClipboardList,
  BookOpen
} from 'lucide-react';

const WEEK_DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const MUSCLE_GROUPS = ['全部', '胸部', '背部', '腿部', '肩部', '手臂', '核心', '有氧'];

function makeDefaultPlan(exercise: Exercise | undefined, order: number): PlannedExercise {
  const mode = exercise?.recordingMode || (exercise?.type === 'cardio' ? 'distance_time' : 'weight_reps');
  return {
    exerciseId: exercise?.id || 0,
    order,
    targetSets: mode === 'distance_time' ? 1 : 3,
    minReps: 8,
    maxReps: 12,
    targetRpe: 8,
    restSeconds: mode === 'distance_time' ? 0 : 90,
    targetDurationSeconds: mode === 'timed_hold' ? 60 : mode === 'distance_time' ? 1200 : undefined,
    targetDistanceMeters: mode === 'distance_time' ? 3000 : undefined
  };
}

export function PlansPage() {
  const { toast, confirmDialog } = useFeedback();
  const [activeTab, setActiveTab] = useState<'templates' | 'library'>('templates');
  const [isCreating, setIsCreating] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [selectedExerciseIds, setSelectedExerciseIds] = useState<number[]>([]);
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [exercisePlans, setExercisePlans] = useState<Record<number, PlannedExercise>>({});

  const [muscleFilter, setMuscleFilter] = useState('全部');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewCueExercise, setViewCueExercise] = useState<Exercise | null>(null);

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustomExercise, setEditingCustomExercise] = useState<Exercise | null>(null);

  const allExercisesQuery = useLiveQuery(() => db.exercises.toArray());
  const exercises = useMemo(() => allExercisesQuery || [], [allExercisesQuery]);
  const templates = useLiveQuery(() => db.workoutTemplates.toArray()) || [];
  const profile = useLiveQuery(() => db.userProfiles.get('current'));

  const handleStartWorkoutFromTemplate = async (templateId: number) => {
    const latest = await db.workoutSessions.orderBy('startTime').last();
    if (latest && !latest.endTime) {
      const choice = await confirmDialog({
        title: '已有进行中的训练',
        message: '当前有一场尚未结束的训练，是否直接前往继续？',
        confirmText: '前往继续',
        cancelText: '暂不'
      });
      if (choice === 'confirm') {
        navigateTo('/');
      }
      return;
    }
    await db.workoutSessions.add({
      templateId,
      startTime: new Date(),
      notes: '',
      bodyWeight: profile?.weight
    });
    localStorage.setItem('workout_needsHydrateSession', '1');
    navigateTo('/');
  };

  const resetEditor = () => {
    setIsCreating(false);
    setEditingTemplateId(null);
    setNewTemplateName('');
    setSelectedExerciseIds([]);
    setSelectedDays([]);
    setExercisePlans({});
  };

  const handleSaveTemplate = async () => {
    if (!newTemplateName.trim()) {
      toast('请输入计划名称', 'error');
      return;
    }
    if (selectedExerciseIds.length === 0) {
      toast('请至少选择一个动作', 'error');
      return;
    }

    const plannedExercises = selectedExerciseIds.map((exerciseId, order) => ({
      ...(exercisePlans[exerciseId] || makeDefaultPlan(exercises.find(item => item.id === exerciseId), order)),
      exerciseId,
      order
    }));
    if (
      plannedExercises.some(
        item => item.minReps > item.maxReps || (item.targetRpe !== undefined && (item.targetRpe < 5 || item.targetRpe > 10))
      )
    ) {
      toast('最低次数不能超过最高次数', 'error');
      return;
    }

    if (editingTemplateId) {
      await db.workoutTemplates.update(editingTemplateId, {
        name: newTemplateName.trim(),
        exerciseIds: selectedExerciseIds,
        scheduledDays: selectedDays,
        exercises: plannedExercises
      });
      toast('计划已更新');
    } else {
      await db.workoutTemplates.add({
        name: newTemplateName.trim(),
        exerciseIds: selectedExerciseIds,
        scheduledDays: selectedDays,
        exercises: plannedExercises
      });
      toast('新计划已保存');
    }

    resetEditor();
  };

  const handleEditTemplate = (tpl: WorkoutTemplate) => {
    setEditingTemplateId(tpl.id!);
    setNewTemplateName(tpl.name);
    setSelectedExerciseIds(tpl.exerciseIds);
    setSelectedDays(tpl.scheduledDays || []);
    setExercisePlans(
      Object.fromEntries(
        (
          tpl.exercises ||
          tpl.exerciseIds.map((exerciseId, order) =>
            makeDefaultPlan(exercises.find(item => item.id === exerciseId), order)
          )
        ).map(item => [item.exerciseId, item])
      )
    );
    setIsCreating(true);
  };

  const handleDeleteTemplate = async (id: number) => {
    const res = await confirmDialog({
      title: '删除计划模板',
      message: '确定要删除这个计划模板吗？（不影响已完成的训练历史）',
      confirmText: '删除',
      danger: true
    });
    if (res === 'confirm') {
      await db.workoutTemplates.delete(id);
      toast('计划已删除', 'info');
    }
  };

  const toggleExerciseSelection = (id: number) => {
    setSelectedExerciseIds(prev => {
      if (prev.includes(id)) {
        setExercisePlans(plans => {
          const next = { ...plans };
          delete next[id];
          return next;
        });
        return prev.filter(eId => eId !== id);
      }
      setExercisePlans(plans => ({ ...plans, [id]: makeDefaultPlan(exercises.find(item => item.id === id), prev.length) }));
      return [...prev, id];
    });
  };

  const updatePlan = (id: number, patch: Partial<PlannedExercise>) => {
    setExercisePlans(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };

  const moveExercise = (id: number, direction: -1 | 1) => {
    setSelectedExerciseIds(prev => {
      const from = prev.indexOf(id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  const handleDuplicateTemplate = async (tpl: WorkoutTemplate) => {
    await db.workoutTemplates.add({ ...tpl, id: undefined, name: `${tpl.name}（副本）` });
    toast('计划副本已创建');
  };

  const toggleDaySelection = (dayIndex: number) => {
    setSelectedDays(prev =>
      prev.includes(dayIndex) ? prev.filter(d => d !== dayIndex) : [...prev, dayIndex].toSorted((a, b) => a - b)
    );
  };

  const filteredExercisesForPicker = useMemo(() => {
    return exercises
      .filter(ex => {
        if (selectedExerciseIds.includes(ex.id!)) return true;
        if (searchTerm.trim() && !ex.name.toLowerCase().includes(searchTerm.trim().toLowerCase())) {
          return false;
        }
        if (muscleFilter === '全部') return true;
        if (muscleFilter === '有氧') return ex.type === 'cardio' || ex.muscleGroup.includes('有氧');
        return ex.muscleGroup.includes(muscleFilter) || ex.primaryMuscles?.some(m => m.includes(muscleFilter));
      })
      .toSorted((a, b) => {
        const ai = selectedExerciseIds.indexOf(a.id!);
        const bi = selectedExerciseIds.indexOf(b.id!);
        if (ai >= 0 && bi >= 0) return ai - bi;
        if (ai >= 0) return -1;
        if (bi >= 0) return 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
  }, [exercises, selectedExerciseIds, searchTerm, muscleFilter]);

  const filteredLibraryExercises = useMemo(() => {
    return exercises.filter(ex => {
      if (searchTerm.trim() && !ex.name.toLowerCase().includes(searchTerm.trim().toLowerCase())) {
        return false;
      }
      if (muscleFilter === '全部') return true;
      if (muscleFilter === '有氧') return ex.type === 'cardio' || ex.muscleGroup.includes('有氧');
      return ex.muscleGroup.includes(muscleFilter) || ex.primaryMuscles?.some(m => m.includes(muscleFilter));
    });
  }, [exercises, searchTerm, muscleFilter]);

  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">
          <ClipboardList size={22} color="var(--primary-color)" />
          <span>计划与动作库</span>
        </h1>
        <span className="badge" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
          {activeTab === 'templates' ? `${templates.length} 个计划` : `${filteredLibraryExercises.length} 个动作`}
        </span>
      </header>

      {/* 分段控制器 */}
      <div className="segmented" role="tablist" aria-label="计划与动作库切换">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'templates'}
          onClick={() => {
            setActiveTab('templates');
            setSearchTerm('');
            setMuscleFilter('全部');
          }}
          className="segmented-btn"
        >
          <ClipboardList size={15} /> 我的计划
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'library'}
          onClick={() => {
            setActiveTab('library');
            setSearchTerm('');
            setMuscleFilter('全部');
          }}
          className="segmented-btn"
        >
          <BookOpen size={15} /> 标准动作库
        </button>
      </div>

      {/* 我的计划 Tab */}
      {activeTab === 'templates' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {!isCreating ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsCreating(true);
                  setSearchTerm('');
                  setMuscleFilter('全部');
                }}
                className="btn btn-dashed"
              >
                <Plus size={19} /> 创建新训练计划
              </button>

              {templates.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-secondary)' }}>
                  <Dumbbell size={28} style={{ opacity: 0.4, marginBottom: '8px' }} />
                  <p style={{ margin: 0, fontSize: '0.875rem' }}>暂无训练计划，点击上方快速建立你的第一套课表</p>
                </div>
              ) : (
                templates.map(tpl => (
                  <article key={tpl.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div style={{ minWidth: 0 }}>
                        <h2 style={{ margin: '0 0 6px', fontSize: '1.0625rem', fontWeight: 750, display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Dumbbell size={17} color="var(--primary-color)" style={{ flexShrink: 0 }} />
                          <span>{tpl.name}</span>
                        </h2>

                        {tpl.scheduledDays && tpl.scheduledDays.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px' }}>
                            <CalendarIcon size={12} color="var(--primary-color)" />
                            {tpl.scheduledDays.map(d => (
                              <span key={d} className="badge badge-primary" style={{ padding: '2px 7px' }}>
                                {WEEK_DAYS[d]}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '2px' }}>
                        <button
                          type="button"
                          aria-label={`复制${tpl.name}`}
                          title="复制计划"
                          onClick={() => handleDuplicateTemplate(tpl)}
                          className="icon-btn-sm"
                          style={{ color: 'var(--primary-color)' }}
                        >
                          <Copy size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label={`编辑${tpl.name}`}
                          title="编辑计划"
                          onClick={() => handleEditTemplate(tpl)}
                          className="icon-btn-sm"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label={`删除${tpl.name}`}
                          title="删除计划"
                          onClick={() => handleDeleteTemplate(tpl.id!)}
                          className="icon-btn-sm"
                          style={{ color: 'var(--danger-color)' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {tpl.exerciseIds.map(id => exercises.find(e => e.id === id)?.name).filter(Boolean).join(' · ')}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingTop: '10px',
                        borderTop: '1px solid var(--border-color)'
                      }}
                    >
                      <span className="num" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        共 {tpl.exerciseIds.length} 个动作
                      </span>
                      <button
                        type="button"
                        onClick={() => handleStartWorkoutFromTemplate(tpl.id!)}
                        className="btn btn-success"
                        style={{ minBlockSize: '36px', padding: '6px 14px', fontSize: '0.8125rem', borderRadius: '11px' }}
                      >
                        <Play size={13} fill="currentColor" /> 开始训练
                      </button>
                    </div>
                  </article>
                ))
              )}
            </>
          ) : (
            /* 计划创建/编辑器 */
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 750 }}>
                {editingTemplateId ? '编辑训练计划' : '创建新训练计划'}
              </h2>

              <div>
                <label htmlFor="plan-name-input" className="field-label">
                  计划名称
                </label>
                <input
                  id="plan-name-input"
                  type="text"
                  placeholder="例如：推拉腿 · 练腿日"
                  value={newTemplateName}
                  onChange={e => setNewTemplateName(e.target.value)}
                  className="field"
                  style={{ fontSize: '0.9375rem', fontWeight: 600 }}
                />
              </div>

              <div>
                <span className="field-label">周训练排表（选填）</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {WEEK_DAYS.map((day, idx) => {
                    const isSelected = selectedDays.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleDaySelection(idx)}
                        className="chip"
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="field-label" style={{ margin: 0 }}>
                    编排动作（已选 <span className="num">{selectedExerciseIds.length}</span> 个）
                  </span>
                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>已选动作自动置顶</span>
                </div>

                <div className="search-wrap">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="搜索动作名称"
                    placeholder="搜索动作名称..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="field"
                  />
                </div>

                <div className="chip-row">
                  {MUSCLE_GROUPS.map(m => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={muscleFilter === m}
                      onClick={() => setMuscleFilter(m)}
                      className="chip"
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '2px' }}>
                  {filteredExercisesForPicker.length === 0 ? (
                    <p style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem', margin: '20px 0' }}>
                      未找到匹配动作
                    </p>
                  ) : (
                    filteredExercisesForPicker.map(ex => {
                      const isSelected = selectedExerciseIds.includes(ex.id!);
                      const plan = exercisePlans[ex.id!];
                      const mode = ex.recordingMode || (ex.type === 'cardio' ? 'distance_time' : 'weight_reps');
                      return (
                        <div
                          key={ex.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            padding: '12px',
                            borderRadius: '14px',
                            border: `1px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`,
                            backgroundColor: isSelected ? 'var(--primary-soft)' : 'var(--bg-color)'
                          }}
                        >
                          <div
                            onClick={() => toggleExerciseSelection(ex.id!)}
                            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                              <span style={{ fontWeight: isSelected ? 750 : 600, fontSize: '0.875rem', color: 'var(--text-color)' }}>
                                {ex.name}
                              </span>
                              <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>{ex.muscleGroup}</span>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  setViewCueExercise(ex);
                                }}
                                className="badge badge-primary"
                                style={{ cursor: 'pointer', padding: '1px 6px' }}
                                title="查看动作要领"
                              >
                                <Info size={11} /> 要领
                              </button>
                              {ex.isCustom && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setEditingCustomExercise(ex);
                                    setCustomModalOpen(true);
                                  }}
                                  className="badge"
                                  style={{ cursor: 'pointer', padding: '1px 6px', background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                                  title="编辑自定义动作"
                                >
                                  <Edit2 size={10} /> 编辑
                                </button>
                              )}
                            </div>

                            <span
                              style={{
                                width: '22px',
                                height: '22px',
                                borderRadius: '7px',
                                border: `1.5px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-strong)'}`,
                                backgroundColor: isSelected ? 'var(--primary-color)' : 'transparent',
                                color: '#fff',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0
                              }}
                            >
                              {isSelected && <Check size={14} strokeWidth={3} />}
                            </span>
                          </div>

                          {isSelected && plan && (
                            <div
                              onClick={event => event.stopPropagation()}
                              style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}
                            >
                              <PlanNumber label="组数" value={plan.targetSets} onChange={value => updatePlan(ex.id!, { targetSets: value })} />
                              {(mode === 'weight_reps' || mode === 'bodyweight_reps') && (
                                <>
                                  <PlanNumber label="最低次" value={plan.minReps} onChange={value => updatePlan(ex.id!, { minReps: value })} />
                                  <PlanNumber label="最高次" value={plan.maxReps} onChange={value => updatePlan(ex.id!, { maxReps: value })} />
                                </>
                              )}
                              {mode === 'timed_hold' && (
                                <PlanNumber
                                  label="目标秒"
                                  value={plan.targetDurationSeconds || 60}
                                  min={5}
                                  step={5}
                                  onChange={value => updatePlan(ex.id!, { targetDurationSeconds: value })}
                                />
                              )}
                              {mode === 'distance_time' && (
                                <>
                                  <PlanNumber
                                    label="分钟"
                                    value={Math.round((plan.targetDurationSeconds || 0) / 60)}
                                    min={0}
                                    onChange={value => updatePlan(ex.id!, { targetDurationSeconds: value * 60 })}
                                  />
                                  <PlanNumber
                                    label="公里"
                                    value={(plan.targetDistanceMeters || 0) / 1000}
                                    min={0}
                                    step={0.1}
                                    onChange={value => updatePlan(ex.id!, { targetDistanceMeters: Math.round(value * 1000) })}
                                  />
                                </>
                              )}
                              <PlanNumber
                                label="休息秒"
                                value={plan.restSeconds}
                                min={0}
                                step={15}
                                onChange={value => updatePlan(ex.id!, { restSeconds: value })}
                              />
                              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                <button
                                  type="button"
                                  aria-label="上移动作"
                                  onClick={() => moveExercise(ex.id!, -1)}
                                  className="icon-btn-sm"
                                  style={{ background: 'var(--surface-color)', borderColor: 'var(--border-color)' }}
                                >
                                  <ArrowUp size={14} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="下移动作"
                                  onClick={() => moveExercise(ex.id!, 1)}
                                  className="icon-btn-sm"
                                  style={{ background: 'var(--surface-color)', borderColor: 'var(--border-color)' }}
                                >
                                  <ArrowDown size={14} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" onClick={resetEditor} className="btn btn-ghost" style={{ flex: 1 }}>
                  取消
                </button>
                <button type="button" onClick={handleSaveTemplate} className="btn btn-primary" style={{ flex: 1.5 }}>
                  保存计划
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* 动作库 Tab */}
      {activeTab === 'library' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className="search-wrap">
              <Search size={15} aria-hidden="true" />
              <input
                type="text"
                aria-label="搜索动作库"
                placeholder="搜索动作名称..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="field"
                style={{ backgroundColor: 'var(--surface-color)' }}
              />
            </div>
            <div className="chip-row">
              {MUSCLE_GROUPS.map(m => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={muscleFilter === m}
                  onClick={() => setMuscleFilter(m)}
                  className="chip"
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingCustomExercise(null);
              setCustomModalOpen(true);
            }}
            className="btn btn-dashed"
          >
            <Plus size={18} /> 添加自定义动作
          </button>

          {filteredLibraryExercises.map(ex => (
            <article key={ex.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 750 }}>{ex.name}</h2>
                  <span className="badge badge-primary">{ex.muscleGroup}</span>
                  {ex.isCustom && (
                    <span className="badge badge-amber">自定义</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewCueExercise(ex)}
                  className="badge badge-primary"
                  style={{ cursor: 'pointer', flexShrink: 0, padding: '4px 9px' }}
                >
                  <Info size={12} /> 要领
                </button>
              </div>

              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {ex.description}
              </p>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid var(--border-color)' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {ex.equipment || '通用'} · {ex.movementPattern || ex.recordingMode}
                </span>
                {ex.isCustom && (
                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                    <button
                      type="button"
                      aria-label={`编辑${ex.name}`}
                      onClick={() => {
                        setEditingCustomExercise(ex);
                        setCustomModalOpen(true);
                      }}
                      className="badge badge-primary"
                      style={{ cursor: 'pointer', padding: '4px 8px' }}
                    >
                      <Edit2 size={11} /> 编辑
                    </button>
                    <button
                      type="button"
                      aria-label={`删除${ex.name}`}
                      onClick={async () => {
                        const res = await confirmDialog({
                          title: '删除自定义动作',
                          message: '删除自定义动作会让已有历史显示为未知动作，确定继续吗？',
                          confirmText: '确认删除',
                          danger: true
                        });
                        if (res === 'confirm') {
                          await db.exercises.delete(ex.id!);
                          toast('动作已删除', 'info');
                        }
                      }}
                      className="icon-btn-sm"
                      style={{ color: 'var(--danger-color)' }}
                      title="删除动作"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {viewCueExercise && <TechniqueCueModal exercise={viewCueExercise} onClose={() => setViewCueExercise(null)} />}

      <CustomExerciseModal
        isOpen={customModalOpen}
        exercise={editingCustomExercise}
        onClose={() => {
          setCustomModalOpen(false);
          setEditingCustomExercise(null);
        }}
      />
    </div>
  );
}

function PlanNumber({
  label,
  value,
  onChange,
  min = 1,
  step = 1
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
}) {
  return (
    <label style={{ fontSize: '0.6875rem', fontWeight: 650, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {label}
      <SmartNumberInput
        ariaLabel={label}
        min={min}
        step={step}
        value={value}
        onChange={onChange}
        style={{
          width: '100%',
          minWidth: 0,
          padding: '7px 8px',
          borderRadius: '8px',
          border: '1px solid var(--border-strong)',
          backgroundColor: 'var(--surface-color)',
          color: 'var(--text-color)',
          fontSize: '0.875rem',
          fontWeight: 700,
          textAlign: 'center',
          fontVariantNumeric: 'tabular-nums'
        }}
      />
    </label>
  );
}
