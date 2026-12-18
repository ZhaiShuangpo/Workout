import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  isBarbellExercise,
  isCardioExercise,
  isTimedHoldExercise,
  type Exercise,
  type PlannedExercise,
  type WorkoutSession,
  type WorkoutSet
} from '../db';
import {
  estimatedOneRepMax,
  exerciseMeetsPlan,
  formatRecordedSet,
  getDistanceMeters,
  getDurationSeconds,
  setVolume,
  triggerRestEndAlert
} from '../domain/fitness';
import { PlateCalculatorModal } from '../components/PlateCalculatorModal';
import { WorkoutSummaryModal, type PostWorkoutAiStatus, type WorkoutSummaryData } from '../components/WorkoutSummaryModal';
import { TechniqueCueModal } from '../components/TechniqueCueModal';
import { AiSettingsModal } from '../components/AiSettingsModal';
import { SmartNumberInput } from '../components/SmartNumberInput';
import { useFeedback } from '../components/FeedbackUI';
import {
  generateAndSaveSessionAiAnalysis,
  hasGeminiApiKey,
  isValidWorkoutForAi,
  type AiWorkoutAnalysis
} from '../domain/aiCoach';
import { useLocalStorageNullableNumber, useLocalStorageNumber } from '../hooks/useLocalStorageState';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  Timer,
  Plus,
  Minus,
  Check,
  Play,
  Dumbbell,
  SkipForward,
  Trash2,
  RefreshCw,
  Square,
  Edit3,
  Info,
  X,
  Target,
  Flame,
  Pin,
  Calculator,
  CheckCircle2,
  ArrowLeftRight
} from 'lucide-react';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

async function fetchLatestCompletedExerciseSets(exerciseId: number, excludeSessionId?: number): Promise<WorkoutSet[]> {
  if (!exerciseId) return [];
  const allSetsOfEx = await db.workoutSets.where('exerciseId').equals(exerciseId).toArray();
  if (allSetsOfEx.length === 0) return [];

  const sessionIds = Array.from(new Set(allSetsOfEx.map(s => s.sessionId))).filter(id => id !== excludeSessionId);
  if (sessionIds.length === 0) return [];

  const pastSessions = await db.workoutSessions.bulkGet(sessionIds);
  const completedPastSessions = pastSessions.filter((s): s is WorkoutSession => !!s && !!s.endTime);
  if (completedPastSessions.length === 0) return [];

  completedPastSessions.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  const latestPastSession = completedPastSessions[0];
  return allSetsOfEx
    .filter(s => s.sessionId === latestPastSession.id)
    .sort((a, b) => (a.setNumber || 0) - (b.setNumber || 0) || (a.id || 0) - (b.id || 0));
}

export function WorkoutPage() {
  const { toast, confirmDialog, promptDialog } = useFeedback();

  const allExercisesQuery = useLiveQuery(() => db.exercises.toArray());
  const allExercises = useMemo(() => allExercisesQuery || [], [allExercisesQuery]);

  const [selectedExId, setSelectedExId] = useLocalStorageNumber('workout_selectedExId', 0);
  const [weight, setWeight] = useLocalStorageNumber('workout_weight', 20);
  const [reps, setReps] = useLocalStorageNumber('workout_reps', 8);
  const [duration, setDuration] = useLocalStorageNumber('workout_duration', 20);
  const [distance, setDistance] = useLocalStorageNumber('workout_distance', 3.0);
  const [holdSeconds, setHoldSeconds] = useLocalStorageNumber('workout_holdSeconds', 60);
  const [rpe, setRpe] = useState<number>(8);
  const [selectedRestTime, setSelectedRestTime] = useLocalStorageNumber('workout_selectedRestTime', 90);

  // 组间休息倒计时状态
  const [restEndTime, setRestEndTime] = useLocalStorageNullableNumber('workout_restEndTime');
  const [restTotalSeconds, setRestTotalSeconds] = useLocalStorageNumber('workout_restTotalSeconds', 90);
  const [restTimeLeft, setRestTimeLeft] = useState<number>(0);
  const [showAllExercises, setShowAllExercises] = useState(false);

  // 已完成组行内编辑状态
  const [editingSetId, setEditingSetId] = useState<number | null>(null);
  const [editWeight, setEditWeight] = useState<number>(0);
  const [editSecondMetric, setEditSecondMetric] = useState<number>(0);
  const [editDurationMin, setEditDurationMin] = useState<number>(20);
  const [editRpe, setEditRpe] = useState<number>(8);

  // 弹窗状态
  const [showPlateCalculator, setShowPlateCalculator] = useState(false);
  const [showTechniqueModal, setShowTechniqueModal] = useState(false);
  const [summaryData, setSummaryData] = useState<WorkoutSummaryData | null>(null);
  const [aiStatus, setAiStatus] = useState<PostWorkoutAiStatus>('idle');
  const [aiAnalysis, setAiAnalysis] = useState<AiWorkoutAnalysis | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiStage, setAiStage] = useState<string>('');
  const [showAiSettingsModal, setShowAiSettingsModal] = useState(false);

  const triggerSessionAiAnalysis = useCallback(async (sessionId: number) => {
    if (!hasGeminiApiKey()) {
      setAiStatus('missing_key');
      return;
    }
    setAiStatus('loading');
    setAiError(null);
    setAiStage('正在连接 Gemini 专家引擎...');
    try {
      const result = await generateAndSaveSessionAiAnalysis(sessionId, stage => {
        setAiStage(stage);
      });
      setAiAnalysis(result);
      setAiStatus('success');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 分析请求失败，请重试');
      setAiStatus('error');
    }
  }, []);

  const isResting = restEndTime !== null;

  // 活跃会话与组数数据
  const activeSession = useLiveQuery(async () => {
    const latest = await db.workoutSessions.orderBy('startTime').last();
    return latest && !latest.endTime ? latest : null;
  });

  useWakeLock(Boolean(activeSession));

  const currentSets = useLiveQuery(
    () => (activeSession?.id ? db.workoutSets.where('sessionId').equals(activeSession.id).toArray() : []),
    [activeSession?.id]
  );

  const templatesQuery = useLiveQuery(() => db.workoutTemplates.toArray());
  const templates = useMemo(() => templatesQuery || [], [templatesQuery]);
  const profile = useLiveQuery(() => db.userProfiles.get('current'));

  const lastExerciseSets = useLiveQuery(async () => {
    if (!selectedExId) return null;
    const targetSets = await fetchLatestCompletedExerciseSets(selectedExId, activeSession?.id);
    if (targetSets.length === 0) return null;
    return { sets: targetSets };
  }, [selectedExId, activeSession?.id]);

  // 休息倒计时逻辑（支持息屏与后台切回）
  useEffect(() => {
    if (!restEndTime) return;

    const checkTime = () => {
      const now = Date.now();
      const left = Math.round((restEndTime - now) / 1000);
      if (left <= 0) {
        setRestTimeLeft(0);
        setRestEndTime(null);
        triggerRestEndAlert();
        if ('Notification' in window && Notification.permission === 'granted') {
          navigator.serviceWorker?.ready
            .then(reg =>
              reg.showNotification('休息结束', {
                body: '组间休息已完成，准备好开始下一组！',
                icon: '/favicon.svg',
                tag: 'rest-timer'
              })
            )
            .catch(console.error);
        }
      } else {
        setRestTimeLeft(left);
      }
    };

    checkTime();
    const interval = window.setInterval(checkTime, 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkTime();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [restEndTime, setRestEndTime]);

  const sessionTemplate = templates.find(t => t.id === activeSession?.templateId);

  const hydrateInputsForExercise = useCallback(
    async (
      id: number,
      exList: Exercise[],
      plan: PlannedExercise | undefined,
      sessionSets: WorkoutSet[],
      currentSessionId?: number
    ) => {
      const ex = exList.find(e => e.id === id);
      if (!ex) return;

      if (plan?.restSeconds !== undefined && plan.restSeconds > 0) {
        setSelectedRestTime(plan.restSeconds);
      }
      setRpe(8);
      setEditingSetId(null);

      const todayExSets = sessionSets
        .filter(s => s.exerciseId === id)
        .sort((a, b) => (a.setNumber || 0) - (b.setNumber || 0) || (a.id || 0) - (b.id || 0));
      const todayWorking = todayExSets.filter(s => s.setKind !== 'warmup');

      let sourceSet: WorkoutSet | undefined = todayWorking.at(-1) || todayExSets.at(-1);
      if (!sourceSet) {
        const pastSets = await fetchLatestCompletedExerciseSets(id, currentSessionId);
        const pastWorking = pastSets.filter(s => s.setKind !== 'warmup');
        sourceSet = pastWorking[0] || pastSets[0];
      }

      if (isCardioExercise(ex)) {
        if (sourceSet) {
          setDuration(Math.max(1, Math.round(getDurationSeconds(sourceSet) / 60)) || 20);
          setDistance(Number((getDistanceMeters(sourceSet) / 1000).toFixed(2)));
        } else {
          setDuration(plan?.targetDurationSeconds ? Math.max(1, Math.round(plan.targetDurationSeconds / 60)) : 20);
          setDistance(plan?.targetDistanceMeters ? Number((plan.targetDistanceMeters / 1000).toFixed(1)) : 3.0);
        }
        return;
      }

      if (isTimedHoldExercise(ex)) {
        if (sourceSet) {
          setWeight(sourceSet.weight || 0);
          setHoldSeconds(getDurationSeconds(sourceSet) || plan?.targetDurationSeconds || 60);
        } else {
          setWeight(0);
          setHoldSeconds(plan?.targetDurationSeconds || 60);
        }
        return;
      }

      if (ex.loadType === 'bodyweight' || ex.loadType === 'bodyweight-added') {
        if (sourceSet) {
          setWeight(sourceSet.weight || 0);
          setReps(sourceSet.reps || plan?.minReps || 8);
        } else {
          setWeight(0);
          setReps(plan?.minReps || 8);
        }
        return;
      }

      if (sourceSet) {
        setWeight(sourceSet.weight);
        setReps(sourceSet.reps || plan?.minReps || 8);
      } else {
        setWeight(plan?.targetWeight ?? (isBarbellExercise(ex) ? 20 : 10));
        setReps(plan?.minReps || 8);
      }
    },
    [setDistance, setDuration, setHoldSeconds, setReps, setSelectedRestTime, setWeight]
  );

  const handleStartWorkout = async (templateId?: number) => {
    const newSessionId = Number(
      await db.workoutSessions.add({
        templateId,
        startTime: new Date(),
        notes: '',
        bodyWeight: profile?.weight
      })
    );

    const tpl = templates.find(t => t.id === templateId);
    const orderedPlan = tpl?.exercises ? tpl.exercises.toSorted((a, b) => a.order - b.order) : [];
    const firstExId = orderedPlan[0]?.exerciseId ?? tpl?.exerciseIds[0] ?? allExercises[0]?.id ?? 0;

    if (firstExId) {
      setSelectedExId(firstExId);
      const firstPlan = tpl?.exercises?.find(item => item.exerciseId === firstExId);
      await hydrateInputsForExercise(firstExId, allExercises, firstPlan, [], newSessionId);
    }
  };

  const plannedIds = sessionTemplate?.exercises
    ? sessionTemplate.exercises.toSorted((a, b) => a.order - b.order).map(item => item.exerciseId)
    : sessionTemplate?.exerciseIds;
  const selectedBaseExercise = allExercises.find(e => e.id === selectedExId);

  const similarityScore = (exercise: (typeof allExercises)[number]) => {
    if (!selectedBaseExercise) return 0;
    let score = 0;
    if (exercise.movementPattern && exercise.movementPattern === selectedBaseExercise.movementPattern) score += 4;
    if (exercise.primaryMuscles?.some(muscle => selectedBaseExercise.primaryMuscles?.includes(muscle))) score += 3;
    if (exercise.equipment && exercise.equipment === selectedBaseExercise.equipment) score += 1;
    return score;
  };

  const similarExercises = allExercises
    .filter(exercise => exercise.id === selectedExId || similarityScore(exercise) >= 3)
    .toSorted((a, b) => similarityScore(b) - similarityScore(a));
  const sessionExercises = sessionTemplate
    ? showAllExercises
      ? similarExercises
      : (plannedIds || []).map(id => allExercises.find(ex => ex.id === id)).filter(ex => ex !== undefined)
    : allExercises;

  const currentEx = selectedBaseExercise;
  const isCardio = isCardioExercise(currentEx);
  const isTimedHold = isTimedHoldExercise(currentEx);
  const currentPlan = sessionTemplate?.exercises?.find(item => item.exerciseId === selectedExId);
  const isCurrentMet = currentPlan ? exerciseMeetsPlan(currentSets || [], currentPlan, currentEx) : false;

  const currentPlanText = currentPlan
    ? (() => {
        if (isCardio) {
          const distStr =
            (currentPlan.targetDistanceMeters || 0) > 0
              ? `${((currentPlan.targetDistanceMeters || 0) / 1000).toFixed(1)} km · `
              : '';
          return `目标 ${distStr}${Math.round((currentPlan.targetDurationSeconds || 0) / 60)} 分钟`;
        }
        if (isTimedHold) {
          return `目标 ${currentPlan.targetSets} 组 × ${currentPlan.targetDurationSeconds || 60} 秒`;
        }
        return `目标 ${currentPlan.targetSets} 组 × ${currentPlan.minReps}-${currentPlan.maxReps} 次 · RPE ${currentPlan.targetRpe || 8}`;
      })()
    : '';

  const completedForTemplate =
    sessionTemplate?.exercises?.filter(item =>
      exerciseMeetsPlan(currentSets || [], item, allExercises.find(exercise => exercise.id === item.exerciseId))
    ).length || 0;

  const handleEndWorkout = async () => {
    if (!activeSession?.id) return;
    const sets = currentSets || [];

    if (sets.length === 0) {
      const res = await confirmDialog({
        title: '放弃空白训练',
        message: '本次训练尚未记录任何组数，确认放弃吗？（不会在历史中留下空白记录）',
        confirmText: '确认放弃',
        danger: true
      });
      if (res === 'confirm') {
        await db.workoutSessions.delete(activeSession.id);
        setRestEndTime(null);
        setRestTimeLeft(0);
      }
      return;
    }

    const incomplete = sessionTemplate?.exercises?.length ? sessionTemplate.exercises.length - completedForTemplate : 0;
    const now = new Date();
    const startMs = new Date(activeSession.startTime).getTime();
    const rawMins = Math.max(1, Math.round((now.getTime() - startMs) / 60000));

    const lastSetTime = Math.max(0, ...sets.map(s => s.createdAt || 0));
    const isIdleTooLong =
      (lastSetTime > 0 && now.getTime() - lastSetTime > 90 * 60 * 1000) ||
      (lastSetTime === 0 && rawMins > 180);

    const suggestedEndMs =
      lastSetTime > 0
        ? Math.max(startMs + 60000, lastSetTime + 5 * 60 * 1000)
        : startMs + Math.min(90, Math.max(20, sets.length * 4)) * 60000;
    const suggestedMins = Math.max(1, Math.round((suggestedEndMs - startMs) / 60000));

    let finalEndTime = now;

    if (isIdleTooLong && rawMins > suggestedMins + 30) {
      const choice = await confirmDialog({
        title: '检测到训练未及时结束',
        message: `距离开始已过去 ${rawMins} 分钟${incomplete > 0 ? `（另有 ${incomplete} 个计划动作未达标）` : ''}。是否按实际做组节奏结算为 ${suggestedMins} 分钟，避免异常挂机时长影响统计？`,
        confirmText: `按 ${suggestedMins} 分钟结算 (推荐)`,
        secondaryText: `保留原始 ${rawMins} 分钟`,
        cancelText: '返回继续训练'
      });
      if (choice === 'cancel') return;
      if (choice === 'confirm') {
        finalEndTime = new Date(suggestedEndMs);
      }
    } else {
      const choice = await confirmDialog({
        title: '结束本次训练',
        message: incomplete > 0 ? `还有 ${incomplete} 个动作未达到计划目标，仍要结束吗？` : '确认完成并保存本次训练记录吗？',
        confirmText: '完成训练'
      });
      if (choice !== 'confirm') return;
    }

    const finishedSessionId = activeSession.id;
    const validWorkout = isValidWorkoutForAi(sets);

    await db.workoutSessions.update(finishedSessionId, { endTime: finalEndTime });

    const durationMinutes = Math.max(1, Math.round((finalEndTime.getTime() - startMs) / 60000));
    const sessionBodyWeight = activeSession.bodyWeight || profile?.weight || 70;
    const totalVolumeKg = sets.reduce((sum, s) => {
      const ex = allExercises.find(e => e.id === s.exerciseId);
      return sum + (ex?.type === 'cardio' ? 0 : setVolume(s, ex, sessionBodyWeight));
    }, 0);

    const allSessions = await db.workoutSessions.toArray();
    const completedPastSessionMap = new Map<number, WorkoutSession>();
    for (const s of allSessions) {
      if (s.id !== undefined && s.id !== finishedSessionId && s.endTime) {
        completedPastSessionMap.set(s.id, s);
      }
    }

    const newPrs: WorkoutSummaryData['newPrs'] = [];
    const distinctExIds = Array.from(new Set(sets.map(s => s.exerciseId)));

    for (const exId of distinctExIds) {
      const ex = allExercises.find(e => e.id === exId);
      if (!ex || ex.type === 'cardio' || ex.recordingMode === 'timed_hold' || isTimedHoldExercise(ex)) continue;
      const todaySets = sets.filter(s => s.exerciseId === exId && s.setKind !== 'warmup');
      let maxToday1RM = 0;
      let maxSet: WorkoutSet | null = null;
      for (const s of todaySets) {
        const rm = estimatedOneRepMax(s, ex, sessionBodyWeight);
        if (rm && rm > maxToday1RM) {
          maxToday1RM = rm;
          maxSet = s;
        }
      }
      if (!maxSet || maxToday1RM <= 0) continue;

      const allPast = await db.workoutSets.where('exerciseId').equals(exId).toArray();
      let maxPast1RM = 0;
      for (const s of allPast) {
        const pastSession = completedPastSessionMap.get(s.sessionId);
        if (!pastSession || s.setKind === 'warmup') continue;
        const pastWeight = pastSession.bodyWeight ?? profile?.weight ?? 70;
        const rm = estimatedOneRepMax(s, ex, pastWeight);
        if (rm && rm > maxPast1RM) maxPast1RM = rm;
      }

      if (maxToday1RM > maxPast1RM) {
        newPrs.push({
          exerciseName: ex.name,
          setSummary: formatRecordedSet(maxSet, ex),
          estimated1RM: Math.round(maxToday1RM)
        });
      }
    }

    setAiAnalysis(null);
    setAiError(null);
    setSummaryData({
      sessionId: finishedSessionId,
      isValidWorkout: validWorkout,
      durationMinutes,
      totalVolumeKg,
      totalSets: sets.filter(s => s.setKind !== 'warmup').length || sets.length,
      completedExercisesCount: completedForTemplate,
      totalExercisesCount: sessionTemplate?.exercises?.length || distinctExIds.length,
      newPrs
    });

    if (validWorkout) {
      void triggerSessionAiAnalysis(finishedSessionId);
    } else {
      setAiStatus('idle');
    }

    setRestEndTime(null);
    setRestTimeLeft(0);
  };

  const handleFinishSet = async (isWarmup = false) => {
    if (!activeSession?.id) return;
    if (!currentEx) {
      toast('请先选择一个有效动作', 'error');
      return;
    }

    const exSets = currentSets?.filter(s => s.exerciseId === selectedExId) || [];
    const setNumber = exSets.length + 1;

    if (isCardio) {
      if (duration <= 0) {
        toast('请填写有效的运动时长', 'error');
        return;
      }
    } else if (isTimedHold) {
      if (holdSeconds <= 0) {
        toast('请填写有效的保持时长（秒）', 'error');
        return;
      }
    } else {
      if (weight < 0 || reps <= 0) {
        toast('请填写有效的重量与次数', 'error');
        return;
      }
    }

    await db.workoutSets.add({
      sessionId: activeSession.id,
      exerciseId: selectedExId,
      setNumber,
      weight: isCardio ? 0 : weight,
      reps: isCardio ? 0 : isTimedHold ? 1 : reps,
      duration: isCardio ? duration : isTimedHold ? Math.round((holdSeconds / 60) * 10) / 10 : undefined,
      distance: isCardio ? distance : undefined,
      durationSeconds: isCardio ? duration * 60 : isTimedHold ? holdSeconds : undefined,
      distanceMeters: isCardio ? Math.round(distance * 1000) : undefined,
      setKind: isWarmup ? 'warmup' : 'working',
      rpe: isCardio ? undefined : rpe,
      completed: true,
      createdAt: Date.now()
    });

    setRpe(8);

    if (!isCardio && selectedRestTime > 0) {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(console.error);
      }
      setRestTotalSeconds(selectedRestTime);
      setRestEndTime(Date.now() + selectedRestTime * 1000);
      setRestTimeLeft(selectedRestTime);
    }
  };

  const handleSkipRest = () => {
    setRestEndTime(null);
    setRestTimeLeft(0);
  };

  const handleAdjustRest = (secondsDelta: number) => {
    if (!restEndTime) return;
    const nextEnd = restEndTime + secondsDelta * 1000;
    const nextLeft = Math.max(0, Math.round((nextEnd - Date.now()) / 1000));
    setRestTotalSeconds(Math.max(restTotalSeconds, nextLeft));
    setRestEndTime(nextEnd);
    setRestTimeLeft(nextLeft);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleEditNote = async () => {
    if (!currentEx?.id) return;
    const next = await promptDialog({
      title: `${currentEx.name} · 器械备忘`,
      placeholder: '例如：座椅高4档，靠背孔位2',
      defaultValue: currentEx.note || ''
    });
    if (next !== null) {
      await db.exercises.update(currentEx.id, { note: next.trim() || undefined });
      toast(next.trim() ? '器械备忘已保存' : '器械备忘已清空');
    }
  };

  const handleSelectExercise = (id: number) => {
    setSelectedExId(id);
    const plan = sessionTemplate?.exercises?.find(item => item.exerciseId === id);
    void hydrateInputsForExercise(id, allExercises, plan, currentSets || [], activeSession?.id);
  };

  useEffect(() => {
    if (!activeSession?.id || sessionExercises.length === 0) return;
    const needsHydrateFromPlans = localStorage.getItem('workout_needsHydrateSession') === '1';
    const isInvalidSelection = !selectedExId || !sessionExercises.some(ex => ex.id === selectedExId);

    if (needsHydrateFromPlans || isInvalidSelection) {
      localStorage.removeItem('workout_needsHydrateSession');
      const targetId = isInvalidSelection ? sessionExercises[0].id! : selectedExId;
      const timer = window.setTimeout(() => {
        if (isInvalidSelection) setSelectedExId(targetId);
        const plan = sessionTemplate?.exercises?.find(item => item.exerciseId === targetId);
        void hydrateInputsForExercise(targetId, allExercises, plan, currentSets || [], activeSession.id);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeSession?.id, allExercises, currentSets, hydrateInputsForExercise, selectedExId, sessionExercises, sessionTemplate, setSelectedExId]);

  const currentExSets = useMemo(
    () =>
      (currentSets?.filter(s => s.exerciseId === selectedExId) || []).toSorted(
        (a, b) => (a.setNumber || 0) - (b.setNumber || 0) || (a.id || 0) - (b.id || 0)
      ),
    [currentSets, selectedExId]
  );

  const currentWorkingSets = useMemo(() => currentExSets.filter(s => s.setKind !== 'warmup'), [currentExSets]);
  const nextWorkingNum = currentWorkingSets.length + 1;

  const lastWorkingSets = useMemo(
    () => (lastExerciseSets?.sets || []).filter(s => s.setKind !== 'warmup'),
    [lastExerciseSets]
  );

  const lastSameWorkingSet = useMemo(
    () => lastWorkingSets[nextWorkingNum - 1] || null,
    [lastWorkingSets, nextWorkingNum]
  );

  const applyLastPerformance = () => {
    const target = lastSameWorkingSet || lastWorkingSets.at(-1) || lastExerciseSets?.sets.at(-1);
    if (!target) return;
    if (isTimedHold) {
      setWeight(target.weight || 0);
      setHoldSeconds(getDurationSeconds(target) || 60);
    } else if (!isCardio) {
      setWeight(target.weight);
      setReps(target.reps);
    } else {
      const seconds = getDurationSeconds(target);
      setDuration(Math.max(1, Math.round(seconds / 60)) || 20);
      setDistance(Number((getDistanceMeters(target) / 1000).toFixed(2)));
    }
    toast('已套用上次数据', 'info');
  };

  const startEditSet = (set: WorkoutSet) => {
    setEditingSetId(set.id!);
    setEditWeight(set.weight || 0);
    setEditRpe(set.rpe || 8);
    if (isCardio) {
      setEditDurationMin(Math.max(1, Math.round(getDurationSeconds(set) / 60)));
      setEditSecondMetric(Number((getDistanceMeters(set) / 1000).toFixed(2)));
    } else if (isTimedHold) {
      setEditSecondMetric(getDurationSeconds(set) || 60);
    } else {
      setEditSecondMetric(set.reps || 1);
    }
  };

  const handleSaveEditedSet = async (set: WorkoutSet) => {
    if (!set.id) return;
    if (isCardio) {
      if (editDurationMin <= 0) {
        toast('运动时长需大于 0', 'error');
        return;
      }
      await db.workoutSets.update(set.id, {
        duration: editDurationMin,
        durationSeconds: Math.round(editDurationMin * 60),
        distance: editSecondMetric,
        distanceMeters: Math.round(editSecondMetric * 1000)
      });
    } else if (isTimedHold) {
      if (editSecondMetric <= 0) {
        toast('保持秒数需大于 0', 'error');
        return;
      }
      await db.workoutSets.update(set.id, {
        weight: Math.max(0, editWeight),
        durationSeconds: Math.round(editSecondMetric),
        duration: Math.round((editSecondMetric / 60) * 10) / 10,
        rpe: editRpe
      });
    } else {
      if (editSecondMetric <= 0) {
        toast('次数需大于 0', 'error');
        return;
      }
      await db.workoutSets.update(set.id, {
        weight: Math.max(0, editWeight),
        reps: Math.round(editSecondMetric),
        rpe: editRpe
      });
    }
    setEditingSetId(null);
    toast('本组记录已修改');
  };

  const handleToggleSetKind = async (set: WorkoutSet) => {
    if (!set.id || isCardio) return;
    const nextKind = set.setKind === 'warmup' ? 'working' : 'warmup';
    await db.workoutSets.update(set.id, { setKind: nextKind });
  };

  const handleDeleteSet = async (setId: number) => {
    if (!activeSession?.id) return;
    const res = await confirmDialog({
      title: '删除该组记录',
      message: '确定删除这一组记录吗？剩余组号将自动连续重排。',
      confirmText: '删除',
      danger: true
    });
    if (res !== 'confirm') return;

    await db.transaction('rw', db.workoutSets, async () => {
      await db.workoutSets.delete(setId);
      const remaining = (await db.workoutSets.where('sessionId').equals(activeSession.id!).toArray())
        .filter(s => s.exerciseId === selectedExId)
        .sort((a, b) => (a.setNumber || 0) - (b.setNumber || 0) || (a.id || 0) - (b.id || 0));
      const renumbered = remaining.map((s, index) => ({ ...s, setNumber: index + 1 }));
      if (renumbered.length > 0) {
        await db.workoutSets.bulkPut(renumbered);
      }
    });
    if (editingSetId === setId) setEditingSetId(null);
  };

  const renderCurrentExerciseSets = () => {
    if (currentExSets.length === 0) return null;

    let workingIdx = 0;

    return (
      <section>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '10px', gap: '8px' }}>
          <h2 className="section-label" style={{ margin: 0 }}>
            已完成记录 · {currentWorkingSets.length} 正式
            {currentExSets.length > currentWorkingSets.length
              ? ` / ${currentExSets.length - currentWorkingSets.length} 热身`
              : ''}
          </h2>
          {!isCardio && (
            <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>点标签切热身 · 点数值微调</span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {currentExSets.map((set, idx) => {
            const isWarmup = set.setKind === 'warmup';
            if (!isWarmup) workingIdx += 1;
            const setLabel = isCardio ? `组 ${idx + 1}` : isWarmup ? '热身' : `正式 ${workingIdx}`;
            const isEditing = editingSetId === set.id;

            if (isEditing) {
              return (
                <div
                  key={set.id}
                  className="card"
                  style={{
                    padding: '10px 12px',
                    borderRadius: '14px',
                    borderColor: 'var(--primary-color)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span className="badge badge-primary">{setLabel}</span>
                  {isCardio ? (
                    <>
                      <SmartNumberInput
                        ariaLabel="修改时长(分钟)"
                        min={1}
                        step={1}
                        value={editDurationMin}
                        onChange={setEditDurationMin}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>分</span>
                      <SmartNumberInput
                        ariaLabel="修改距离(km)"
                        min={0}
                        step={0.1}
                        value={editSecondMetric}
                        onChange={setEditSecondMetric}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>km</span>
                    </>
                  ) : (
                    <>
                      <SmartNumberInput
                        ariaLabel="修改重量"
                        min={0}
                        step={2.5}
                        value={editWeight}
                        onChange={setEditWeight}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>kg ×</span>
                      <SmartNumberInput
                        ariaLabel={isTimedHold ? '修改秒数' : '修改次数'}
                        min={1}
                        step={isTimedHold ? 5 : 1}
                        value={editSecondMetric}
                        onChange={setEditSecondMetric}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{isTimedHold ? '秒' : '次'}</span>
                      <select
                        aria-label="修改RPE"
                        value={editRpe}
                        onChange={e => setEditRpe(Number(e.target.value))}
                        className="field"
                        style={{ width: 'auto', minBlockSize: '32px', padding: '4px 8px', fontSize: '0.75rem' }}
                      >
                        {[6, 7, 8, 9, 10].map(v => (
                          <option key={v} value={v}>
                            RPE {v}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  <div style={{ marginInlineStart: 'auto', display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      aria-label="保存修改"
                      onClick={() => handleSaveEditedSet(set)}
                      className="btn btn-success"
                      style={{ minBlockSize: '32px', padding: '4px 10px', borderRadius: '9px' }}
                    >
                      <Check size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="取消修改"
                      onClick={() => setEditingSetId(null)}
                      className="btn btn-secondary"
                      style={{ minBlockSize: '32px', padding: '4px 10px', borderRadius: '9px' }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={set.id}
                className="card"
                style={{
                  padding: '10px 12px',
                  borderRadius: '14px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                {isCardio ? (
                  <span className="badge" style={{ background: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}>
                    {setLabel}
                  </span>
                ) : (
                  <button
                    type="button"
                    title="点击切换热身/正式"
                    onClick={() => handleToggleSetKind(set)}
                    className={`badge ${isWarmup ? '' : 'badge-primary'}`}
                    style={{
                      cursor: 'pointer',
                      backgroundColor: isWarmup ? 'var(--surface-subtle)' : undefined,
                      color: isWarmup ? 'var(--text-secondary)' : undefined,
                      border: isWarmup ? '1px solid var(--border-color)' : undefined,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {setLabel}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => startEditSet(set)}
                  className="num"
                  style={{
                    flex: 1,
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-color)',
                    fontWeight: 700,
                    fontSize: '0.9375rem',
                    textAlign: 'center',
                    cursor: 'pointer',
                    padding: '2px 4px'
                  }}
                  title="点击微调该组数据"
                >
                  {formatRecordedSet(set, currentEx)}
                </button>

                {!isCardio && set.rpe && (
                  <span className="num" style={{ color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    RPE {set.rpe}
                  </span>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                  <button
                    type="button"
                    aria-label="编辑该组"
                    onClick={() => startEditSet(set)}
                    className="icon-btn-sm"
                    style={{ color: 'var(--primary-color)' }}
                  >
                    <Edit3 size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="删除该组"
                    onClick={() => handleDeleteSet(set.id!)}
                    className="icon-btn-sm"
                    style={{ color: 'var(--danger-color)' }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  if (activeSession === undefined) {
    return (
      <div className="page" style={{ alignItems: 'center', justifyContent: 'center', minBlockSize: '40dvh', color: 'var(--text-muted)' }}>
        加载中...
      </div>
    );
  }

  /* ==================== 未开练引导状态 ==================== */
  if (activeSession === null) {
    const now = new Date();
    const currentDay = now.getDay();
    const todayDateLabel = `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAY_NAMES[currentDay]}`;
    const todayTemplates = templates.filter(t => t.scheduledDays?.includes(currentDay));
    const otherTemplates = templates.filter(t => !t.scheduledDays?.includes(currentDay));

    return (
      <div className="page" style={{ minBlockSize: 'calc(100dvh - 100px)' }}>
        {/* 顶部极简运动 Hero */}
        <header style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '18px 8px 10px' }}>
          <span className="badge badge-primary" style={{ marginBottom: '14px' }}>
            {todayDateLabel}
          </span>
          <div
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '22px',
              background: 'linear-gradient(145deg var(--in-oklab), var(--primary-soft), var(--ai-soft))',
              border: '1px solid var(--primary-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '14px',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            <Dumbbell size={30} color="var(--primary-color)" strokeWidth={2.2} />
          </div>
          <h1 className="page-title" style={{ justifyContent: 'center', fontSize: '1.5rem', marginBottom: '6px' }}>
            准备好开始训练了吗
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            按计划高效推进，或随时开启一场自由训练
          </p>
        </header>

        {/* 今日专属排表计划 */}
        {todayTemplates.length > 0 && (
          <section>
            <h2 className="section-label" style={{ color: 'var(--primary-color)' }}>
              <Flame size={14} /> 今日推荐计划
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {todayTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleStartWorkout(tpl.id)}
                  className="card-accent"
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--text-color)'
                  }}
                >
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '13px',
                      backgroundColor: 'var(--primary-color)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      boxShadow: '0 6px 14px -3px color-mix(in oklab, var(--primary-color) 45%, transparent)'
                    }}
                  >
                    <Play size={18} fill="currentColor" style={{ marginLeft: '2px' }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 750, fontSize: '1rem', marginBottom: '3px' }}>{tpl.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      共 {tpl.exerciseIds.length} 个动作 · 点击立即开练
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 其他计划模板 */}
        {otherTemplates.length > 0 && (
          <section>
            <h2 className="section-label">全部训练计划</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {otherTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleStartWorkout(tpl.id)}
                  className="card"
                  style={{
                    width: '100%',
                    padding: '14px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--text-color)'
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '12px',
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--primary-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <Dumbbell size={18} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9375rem', marginBottom: '2px' }}>{tpl.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>包含 {tpl.exerciseIds.length} 个动作</div>
                  </div>
                  <span
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--primary-soft)',
                      color: 'var(--primary-color)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Play size={15} fill="currentColor" style={{ marginLeft: '1px' }} />
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <div style={{ marginTop: 'auto', paddingTop: '8px' }}>
          <button type="button" onClick={() => handleStartWorkout()} className="btn btn-dashed">
            <Plus size={19} /> 开始自由训练
          </button>
        </div>

        {summaryData && (
          <WorkoutSummaryModal
            data={summaryData}
            aiStatus={aiStatus}
            aiAnalysis={aiAnalysis}
            aiError={aiError}
            aiStage={aiStage}
            onRetryAi={() => void triggerSessionAiAnalysis(summaryData.sessionId)}
            onOpenAiSettings={() => setShowAiSettingsModal(true)}
            onClose={() => setSummaryData(null)}
          />
        )}

        <AiSettingsModal
          isOpen={showAiSettingsModal}
          profile={profile}
          currentBodyWeight={profile?.weight || 70}
          onClose={() => setShowAiSettingsModal(false)}
          onSaved={() => {
            if (summaryData?.isValidWorkout && hasGeminiApiKey() && aiStatus !== 'success') {
              void triggerSessionAiAnalysis(summaryData.sessionId);
            }
          }}
        />
      </div>
    );
  }

  /* ==================== 训练进行中主控制台 ==================== */
  const isPerImplement = currentEx?.weightInputMode === 'per_implement';
  const showPlateCalcBtn = isBarbellExercise(currentEx);
  const templateTotal = sessionTemplate?.exercises?.length || 0;
  const progressPct = templateTotal > 0 ? Math.min(100, Math.round((completedForTemplate / templateTotal) * 100)) : 0;
  const restProgressPct =
    restTotalSeconds > 0 ? Math.min(100, Math.max(0, Math.round((restTimeLeft / restTotalSeconds) * 100))) : 0;

  return (
    <div className="page">
      {/* 顶部会话状态与纤细进度条 */}
      <header style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className="page-header">
          <h1 className="page-title" style={{ fontSize: '1.25rem', minWidth: 0 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sessionTemplate ? sessionTemplate.name : '今日自由训练'}
            </span>
          </h1>
          {isResting ? (
            <span className="badge badge-primary num" style={{ fontSize: '0.8125rem', padding: '5px 11px', flexShrink: 0 }}>
              <span
                className="pulse-dot"
                style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--primary-color)' }}
              />
              <Timer size={14} /> {formatTime(restTimeLeft)}
            </span>
          ) : (
            templateTotal > 0 && (
              <span className="badge badge-success num" style={{ flexShrink: 0 }}>
                {completedForTemplate}/{templateTotal} 达标
              </span>
            )
          )}
        </div>

        {templateTotal > 0 && (
          <div className="slim-progress-track" aria-label={`计划完成进度 ${completedForTemplate}/${templateTotal}`}>
            <div className="slim-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </header>

      {/* 动作主控卡（整合选择器、目标、要领、替换、器械备忘） */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label htmlFor="active-exercise-select" style={{ fontWeight: 700, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              当前动作
            </label>
            {currentEx && (
              <button
                type="button"
                onClick={() => setShowTechniqueModal(true)}
                className="badge badge-primary"
                style={{ cursor: 'pointer' }}
              >
                <Info size={12} /> 要领
              </button>
            )}
          </div>

          {sessionTemplate && (
            <button
              type="button"
              onClick={() => setShowAllExercises(v => !v)}
              className="chip"
              aria-pressed={showAllExercises}
              style={{ minBlockSize: '28px', padding: '3px 10px' }}
            >
              <ArrowLeftRight size={12} />
              {showAllExercises ? '切回计划动作' : '替换同类'}
            </button>
          )}
        </div>

        <select
          id="active-exercise-select"
          value={selectedExId}
          onChange={e => handleSelectExercise(Number(e.target.value))}
          className="field"
          style={{ fontSize: '1rem', fontWeight: 700, minBlockSize: '46px', padding: '10px 12px' }}
        >
          {sessionExercises.map(ex => {
            const plan = sessionTemplate?.exercises?.find(item => item.exerciseId === ex.id);
            const isMet = plan ? exerciseMeetsPlan(currentSets || [], plan, ex) : false;
            return (
              <option key={ex.id} value={ex.id}>
                {isMet ? '✓ ' : ''}
                {ex.name}
              </option>
            );
          })}
        </select>

        {/* 目标与套用上次 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            <span>{currentPlan ? currentPlanText : '自由 / 替换动作'}</span>
            {isCurrentMet && (
              <span className="badge badge-success" style={{ padding: '2px 7px' }}>
                <CheckCircle2 size={11} /> 已达标
              </span>
            )}
          </div>

          {lastExerciseSets?.sets.length ? (
            <button
              type="button"
              onClick={applyLastPerformance}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                border: 'none',
                background: 'none',
                color: 'var(--primary-color)',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 650,
                padding: '2px 4px'
              }}
            >
              <RefreshCw size={12} /> 套用上次
            </button>
          ) : null}
        </div>

        {/* 器械孔位备忘 */}
        {currentEx && (
          <div>
            {currentEx.note ? (
              <button
                type="button"
                onClick={handleEditNote}
                className="badge badge-amber"
                style={{ cursor: 'pointer', padding: '4px 10px', maxWidth: '100%' }}
                title="点击修改器械备忘"
              >
                <Pin size={12} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {currentEx.note}
                </span>
                <Edit3 size={11} style={{ flexShrink: 0, opacity: 0.75 }} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEditNote}
                style={{
                  border: '1px dashed var(--border-strong)',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Plus size={12} /> 添加器械孔位 / 角度备忘
              </button>
            )}
          </div>
        )}
      </section>

      {/* 上次同正式组精准对标条 */}
      {!isCardio && (
        <div
          style={{
            background: 'var(--primary-soft)',
            border: '1px solid var(--primary-border)',
            borderRadius: '14px',
            padding: '10px 14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '6px 10px',
            fontSize: '0.8125rem'
          }}
        >
          <span style={{ fontWeight: 750, color: 'var(--text-color)', whiteSpace: 'nowrap' }}>
            正式第 <span className="num">{nextWorkingNum}</span> 组
          </span>
          <span
            className="num"
            style={{
              color: 'var(--primary-color)',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              textAlign: 'right'
            }}
          >
            <Target size={14} style={{ flexShrink: 0 }} />
            {lastSameWorkingSet
              ? `上次同组 ${formatRecordedSet(lastSameWorkingSet, currentEx)}`
              : lastWorkingSets.length > 0
                ? `突破组 (上次共 ${lastWorkingSets.length} 组)`
                : lastExerciseSets?.sets.length
                  ? `上次参考 ${formatRecordedSet(lastExerciseSets.sets[0], currentEx)}`
                  : `首次记录第 ${nextWorkingNum} 组`}
          </span>
        </div>
      )}

      {/* 核心指标仪表盘录入区 */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
        {isCardio ? (
          <>
            <MetricControl label="运动时长" value={duration} min={1} step={5} suffix="分钟" onChange={setDuration} />
            <MetricControl label="运动距离" value={distance} min={0} step={0.5} suffix="km" onChange={setDistance} />
          </>
        ) : isTimedHold ? (
          <>
            <MetricControl label="额外负重" value={weight} min={0} step={2.5} suffix="kg" onChange={setWeight} />
            <MetricControl label="保持时长" value={holdSeconds} min={5} step={5} suffix="秒" onChange={setHoldSeconds} />
          </>
        ) : (
          <>
            <MetricControl
              label={isPerImplement ? '单只重量' : '训练重量'}
              value={weight}
              min={0}
              step={2.5}
              suffix={isPerImplement ? 'kg · 单侧×2' : 'kg'}
              onChange={setWeight}
              extraButton={
                showPlateCalcBtn ? (
                  <button
                    type="button"
                    onClick={() => setShowPlateCalculator(true)}
                    className="badge badge-primary"
                    style={{ cursor: 'pointer', padding: '2px 7px', fontSize: '0.6875rem' }}
                  >
                    <Calculator size={11} /> 算片
                  </button>
                ) : undefined
              }
            />
            <MetricControl label="完成次数" value={reps} min={1} step={1} suffix="次" onChange={setReps} />
          </>
        )}
      </section>

      {/* RPE 强度与组间休息预设栏 */}
      {!isCardio && (
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderRadius: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label htmlFor="rpe-select" style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>
              RPE
            </label>
            <select
              id="rpe-select"
              aria-label="RPE强度"
              value={rpe}
              onChange={e => setRpe(Number(e.target.value))}
              className="field num"
              style={{ width: 'auto', minBlockSize: '30px', padding: '3px 8px', fontSize: '0.75rem', fontWeight: 700 }}
            >
              {[6, 7, 8, 9, 10].map(val => (
                <option key={val} value={val}>
                  {val === 8 ? '8 标准' : val === 9 ? '9 吃力' : val === 10 ? '10 极限' : `${val}`}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)' }}>休息</span>
            <div style={{ display: 'flex', gap: '4px' }}>
              {[60, 90, 120, 180].map(sec => {
                const active = selectedRestTime === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedRestTime(sec)}
                    className="num"
                    style={{
                      padding: '4px 7px',
                      minBlockSize: '30px',
                      borderRadius: '8px',
                      fontSize: '0.75rem',
                      fontWeight: active ? 750 : 600,
                      border: `1px solid ${active ? 'var(--success-color)' : 'var(--border-color)'}`,
                      backgroundColor: active ? 'var(--success-color)' : 'var(--surface-subtle)',
                      color: active ? '#fff' : 'var(--text-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 组间休息倒计时仪表盘 vs 一键打卡行动区 */}
      {isResting ? (
        <section className="rest-panel">
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', letterSpacing: '0.04em' }}>
            组间休息倒计时
          </div>
          <div
            className="num"
            style={{
              fontSize: '2.75rem',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              color: 'var(--primary-color)',
              lineHeight: 1.15,
              marginTop: '4px'
            }}
          >
            {formatTime(restTimeLeft)}
          </div>
          <div className="rest-progress-track">
            <div className="rest-progress-fill" style={{ width: `${restProgressPct}%` }} />
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button type="button" onClick={() => handleAdjustRest(30)} className="btn btn-secondary" style={{ minWidth: '96px' }}>
              +30 秒
            </button>
            <button type="button" onClick={handleSkipRest} className="btn btn-primary" style={{ minWidth: '124px' }}>
              <SkipForward size={16} /> 结束休息
            </button>
          </div>
        </section>
      ) : (
        <div style={{ display: 'flex', gap: '10px' }}>
          {!isCardio && (
            <button
              type="button"
              onClick={() => handleFinishSet(true)}
              className="btn btn-secondary"
              style={{ minBlockSize: '52px', padding: '0 14px', whiteSpace: 'nowrap', fontSize: '0.8125rem' }}
            >
              热身组
            </button>
          )}
          <button
            type="button"
            onClick={() => handleFinishSet(false)}
            className="btn btn-success"
            style={{ flex: 1, minBlockSize: '52px', fontSize: '1rem', fontWeight: 750, borderRadius: '16px' }}
          >
            <Check size={20} strokeWidth={2.6} />
            {isCardio ? '完成有氧记录' : `完成正式第 ${nextWorkingNum} 组 · 休 ${selectedRestTime}s`}
          </button>
        </div>
      )}

      {/* 本动作已完成的组数 */}
      {renderCurrentExerciseSets()}

      {/* 结束训练行动按钮 */}
      <div style={{ paddingTop: '12px' }}>
        <button
          type="button"
          onClick={handleEndWorkout}
          className={`btn ${(currentSets || []).length === 0 ? 'btn-ghost' : 'btn-danger-outline'}`}
          style={{ width: '100%', minBlockSize: '48px', borderRadius: '14px' }}
        >
          <Square fill="currentColor" size={14} />
          {(currentSets || []).length === 0 ? '放弃本次训练 (无做组记录)' : '结束本次训练并结算'}
        </button>
      </div>

      {showTechniqueModal && currentEx && (
        <TechniqueCueModal exercise={currentEx} onClose={() => setShowTechniqueModal(false)} />
      )}

      {showPlateCalculator && <PlateCalculatorModal weight={weight} onClose={() => setShowPlateCalculator(false)} />}

      {summaryData && (
        <WorkoutSummaryModal
          data={summaryData}
          aiStatus={aiStatus}
          aiAnalysis={aiAnalysis}
          aiError={aiError}
          aiStage={aiStage}
          onRetryAi={() => void triggerSessionAiAnalysis(summaryData.sessionId)}
          onOpenAiSettings={() => setShowAiSettingsModal(true)}
          onClose={() => setSummaryData(null)}
        />
      )}

      <AiSettingsModal
        isOpen={showAiSettingsModal}
        profile={profile}
        currentBodyWeight={profile?.weight || 70}
        onClose={() => setShowAiSettingsModal(false)}
        onSaved={() => {
          if (summaryData?.isValidWorkout && hasGeminiApiKey() && aiStatus !== 'success') {
            void triggerSessionAiAnalysis(summaryData.sessionId);
          }
        }}
      />
    </div>
  );
}

const inlineEditInputStyle: React.CSSProperties = {
  width: '66px',
  minWidth: '60px',
  padding: '5px 6px',
  borderRadius: '8px',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--bg-color)',
  color: 'var(--text-color)',
  fontSize: '0.8125rem',
  fontWeight: 700,
  textAlign: 'center',
  fontVariantNumeric: 'tabular-nums'
};

function MetricControl({
  label,
  value,
  onChange,
  min = 0,
  step,
  max,
  suffix,
  extraButton
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step: number;
  max?: number;
  suffix?: string;
  extraButton?: React.ReactNode;
}) {
  const clamp = (next: number) => Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, next));
  return (
    <div className="metric-card">
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', minHeight: '22px' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 650, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{label}</span>
        {extraButton || (suffix && <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>{suffix}</span>)}
      </div>

      {/* 独立全宽数字输入框，小数(如 102.5 / 22.5)永不溢出截断 */}
      <div className="metric-value-box">
        <SmartNumberInput
          ariaLabel={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={onChange}
          style={{
            width: '100%',
            minWidth: 0,
            fontSize: 'clamp(1.375rem, 5.5vw, 1.75rem)',
            fontWeight: 800,
            letterSpacing: '-0.02em',
            fontVariantNumeric: 'tabular-nums',
            textAlign: 'center',
            border: 'none',
            background: 'transparent',
            color: 'var(--text-color)',
            padding: '2px 4px',
            lineHeight: 1.2
          }}
        />
      </div>

      <div className="metric-stepper">
        <button
          type="button"
          aria-label={`减少${label}`}
          onClick={() => onChange(clamp(Number((value - step).toFixed(2))))}
          className="stepper-btn"
        >
          <Minus size={17} strokeWidth={2.4} />
        </button>
        <button
          type="button"
          aria-label={`增加${label}`}
          onClick={() => onChange(clamp(Number((value + step).toFixed(2))))}
          className="stepper-btn"
        >
          <Plus size={17} strokeWidth={2.4} />
        </button>
      </div>

      {extraButton && suffix && (
        <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '-2px' }}>{suffix}</div>
      )}
    </div>
  );
}
