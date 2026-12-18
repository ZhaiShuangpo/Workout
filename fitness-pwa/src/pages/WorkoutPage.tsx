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
  X
} from 'lucide-react';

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
  const [rpe, setRpe] = useState<number>(8); // 固定默认为 8，不静默继承上次极端值
  const [selectedRestTime, setSelectedRestTime] = useLocalStorageNumber('workout_selectedRestTime', 90);

  // 组间休息倒计时状态
  const [restEndTime, setRestEndTime] = useLocalStorageNullableNumber('workout_restEndTime');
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

  // 训练进行中保持屏幕常亮，防止组间休息锁屏需湿手解锁
  useWakeLock(Boolean(activeSession));

  const currentSets = useLiveQuery(
    () => (activeSession?.id ? db.workoutSets.where('sessionId').equals(activeSession.id).toArray() : []),
    [activeSession?.id]
  );

  const templatesQuery = useLiveQuery(() => db.workoutTemplates.toArray());
  const templates = useMemo(() => templatesQuery || [], [templatesQuery]);
  const profile = useLiveQuery(() => db.userProfiles.get('current'));

  // 获取当前动作在上一次已完成训练中的表现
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
              reg.showNotification('休息结束 ⏰', {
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

  // 智能回填指定动作的历史正式组重量/次数或计划默认值（RPE 始终归 8）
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

      // 若本场训练已做过该动作，优先延续本场刚做的正式组参数；否则读取上次已完成训练的首个正式组参数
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

      // 常规器械/杠铃/哑铃负重动作：自动带出上次正式组重量与次数，避免残留上一动作的大重量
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

  // 根据当前会话的模板过滤动作列表（保留原有计划动作 / 同类替换双模式）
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

  const currentPlanText = currentPlan
    ? (() => {
        if (isCardio) {
          const distStr =
            (currentPlan.targetDistanceMeters || 0) > 0
              ? `${((currentPlan.targetDistanceMeters || 0) / 1000).toFixed(1)} km / `
              : '';
          return `目标 ${distStr}${Math.round((currentPlan.targetDurationSeconds || 0) / 60)} 分钟`;
        }
        if (isTimedHold) {
          return `目标 ${currentPlan.targetSets} 组 × ${currentPlan.targetDurationSeconds || 60} 秒`;
        }
        return `目标 ${currentPlan.targetSets} 组 × ${currentPlan.minReps}-${currentPlan.maxReps} 次 @ RPE ${currentPlan.targetRpe || 8}`;
      })()
    : '';

  const completedForTemplate =
    sessionTemplate?.exercises?.filter(item =>
      exerciseMeetsPlan(currentSets || [], item, allExercises.find(exercise => exercise.id === item.exerciseId))
    ).length || 0;

  const handleEndWorkout = async () => {
    if (!activeSession?.id) return;
    const sets = currentSets || [];

    // 若无做组记录，提供直接放弃机制，不留空白脏数据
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

    // 检测是否忘记及时点结束（距最后一组打卡超过 90 分钟，或总挂机超 180 分钟）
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

    // 计算是否突破 1RM（严格对比已完成历史会话，并使用各历史会话当时的体重基准）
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

  // 一键完成本组并自动开启休息倒计时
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

    // 记录保存后 RPE 恢复为默认 8，避免无意带到后续组
    setRpe(8);

    // 自动开启休息倒计时
    if (!isCardio && selectedRestTime > 0) {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(console.error);
      }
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
    setRestEndTime(nextEnd);
    setRestTimeLeft(Math.max(0, Math.round((nextEnd - Date.now()) / 1000)));
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // 动作专属器械备忘快速编辑（非阻塞弹窗）
  const handleEditNote = async () => {
    if (!currentEx?.id) return;
    const next = await promptDialog({
      title: `📌 ${currentEx.name} - 器械备忘`,
      placeholder: '例如：座椅高4档，靠背孔位2',
      defaultValue: currentEx.note || ''
    });
    if (next !== null) {
      await db.exercises.update(currentEx.id, { note: next.trim() || undefined });
      toast(next.trim() ? '器械备忘已保存' : '器械备忘已清空');
    }
  };

  // 切换动作时的统一处理逻辑：自动校准并加载该动作的历史正式组重量/参数
  const handleSelectExercise = (id: number) => {
    setSelectedExId(id);
    const plan = sessionTemplate?.exercises?.find(item => item.exerciseId === id);
    void hydrateInputsForExercise(id, allExercises, plan, currentSets || [], activeSession?.id);
  };

  // 自动选中当前会话第一个有效动作（及处理从计划页一键开练的初始化）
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

  // 当前动作用来对比的上次数据（严格按正式组对标正式组，排除热身干扰）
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

  // 已完成组的行内快速修改与热身/正式一键切换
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
      <div style={{ marginTop: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h4 style={{ margin: 0, opacity: 0.85, fontSize: '14px' }}>
            本动作已完成 ({currentWorkingSets.length} 正式
            {currentExSets.length > currentWorkingSets.length
              ? ` · ${currentExSets.length - currentWorkingSets.length} 热身`
              : ''}
            )
          </h4>
          {!isCardio && <span style={{ fontSize: '11px', opacity: 0.55 }}>点击标签切换热身/正式，点铅笔微调</span>}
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
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 12px',
                    backgroundColor: 'var(--surface-color)',
                    borderRadius: '8px',
                    border: '1px solid var(--primary-color)',
                    fontSize: '13px'
                  }}
                >
                  <span style={{ fontWeight: 'bold', fontSize: '12px', color: 'var(--primary-color)', marginRight: '2px' }}>
                    {setLabel}
                  </span>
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
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>分</span>
                      <SmartNumberInput
                        ariaLabel="修改距离(km)"
                        min={0}
                        step={0.1}
                        value={editSecondMetric}
                        onChange={setEditSecondMetric}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>km</span>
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
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>kg ×</span>
                      <SmartNumberInput
                        ariaLabel={isTimedHold ? '修改秒数' : '修改次数'}
                        min={1}
                        step={isTimedHold ? 5 : 1}
                        value={editSecondMetric}
                        onChange={setEditSecondMetric}
                        style={inlineEditInputStyle}
                      />
                      <span style={{ fontSize: '11px', opacity: 0.7 }}>{isTimedHold ? '秒' : '次'}</span>
                      <select
                        aria-label="修改RPE"
                        value={editRpe}
                        onChange={e => setEditRpe(Number(e.target.value))}
                        style={{
                          padding: '4px 6px',
                          borderRadius: '6px',
                          fontSize: '12px',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-color)',
                          color: 'var(--text-color)'
                        }}
                      >
                        {[6, 7, 8, 9, 10].map(v => (
                          <option key={v} value={v}>
                            RPE {v}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      aria-label="保存修改"
                      onClick={() => handleSaveEditedSet(set)}
                      style={{
                        border: 'none',
                        borderRadius: '6px',
                        padding: '5px 8px',
                        backgroundColor: 'var(--success-color)',
                        color: '#fff',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                    >
                      <Check size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="取消修改"
                      onClick={() => setEditingSetId(null)}
                      style={{
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        padding: '5px 8px',
                        backgroundColor: 'var(--bg-color)',
                        color: 'var(--text-color)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center'
                      }}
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
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  backgroundColor: 'var(--surface-color)',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  fontSize: '14px',
                  gap: '6px'
                }}
              >
                {isCardio ? (
                  <span style={{ opacity: 0.65, fontSize: '12px', minWidth: '42px' }}>{setLabel}</span>
                ) : (
                  <button
                    type="button"
                    title="点击切换热身/正式"
                    onClick={() => handleToggleSetKind(set)}
                    style={{
                      padding: '2px 7px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      border: `1px solid ${isWarmup ? 'var(--border-color)' : 'rgba(37, 99, 235, 0.35)'}`,
                      backgroundColor: isWarmup ? 'var(--bg-color)' : 'rgba(37, 99, 235, 0.1)',
                      color: isWarmup ? 'var(--text-color)' : 'var(--primary-color)',
                      opacity: isWarmup ? 0.75 : 1,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {setLabel}
                  </button>
                )}

                <span
                  onClick={() => startEditSet(set)}
                  style={{ flex: 1, fontWeight: 'bold', textAlign: 'center', cursor: 'pointer' }}
                  title="点击微调该组数据"
                >
                  {formatRecordedSet(set, currentEx)}
                </span>

                {!isCardio && set.rpe && (
                  <span style={{ opacity: 0.65, fontSize: '12px', whiteSpace: 'nowrap' }}>RPE {set.rpe}</span>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    aria-label="编辑该组"
                    onClick={() => startEditSet(set)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--primary-color)',
                      opacity: 0.85,
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'flex'
                    }}
                  >
                    <Edit3 size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="删除该组"
                    onClick={() => handleDeleteSet(set.id!)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--danger-color)',
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'flex'
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  if (activeSession === undefined) {
    return <div style={{ padding: '20px' }}>加载中...</div>;
  }

  if (activeSession === null) {
    const currentDay = new Date().getDay();
    const todayTemplates = templates.filter(t => t.scheduledDays?.includes(currentDay));
    const otherTemplates = templates.filter(t => !t.scheduledDays?.includes(currentDay));

    return (
      <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '20px', marginBottom: '32px' }}>
          <div
            style={{
              width: '80px',
              height: '80px',
              backgroundColor: 'var(--surface-color)',
              borderRadius: '50%',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: '16px'
            }}
          >
            <Timer size={40} color="var(--primary-color)" />
          </div>
          <h2 style={{ marginTop: 0, marginBottom: '8px' }}>准备好流汗了吗？</h2>
          <p style={{ color: 'var(--text-color)', opacity: 0.6, textAlign: 'center', margin: 0 }}>
            选择一个计划模板，或开始自由训练。
          </p>
        </div>

        {todayTemplates.length > 0 && (
          <div style={{ marginBottom: '24px' }}>
            <h4 style={{ margin: '0 0 12px 0', opacity: 0.8, color: 'var(--primary-color)' }}>🔥 今日专属计划</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {todayTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  onClick={() => handleStartWorkout(tpl.id)}
                  style={{
                    width: '100%',
                    padding: '16px',
                    borderRadius: '12px',
                    border: '2px solid var(--primary-color)',
                    backgroundColor: 'var(--surface-color)',
                    color: 'var(--text-color)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.1)'
                  }}
                >
                  <Dumbbell size={20} color="var(--primary-color)" />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 'bold', fontSize: '16px', marginBottom: '4px' }}>{tpl.name}</div>
                    <div style={{ fontSize: '12px', opacity: 0.6 }}>包含 {tpl.exerciseIds.length} 个动作</div>
                  </div>
                  <Play size={20} color="var(--primary-color)" />
                </button>
              ))}
            </div>
          </div>
        )}

        {otherTemplates.length > 0 && (
          <div style={{ marginBottom: '24px' }}>
            <h4 style={{ margin: '0 0 12px 0', opacity: 0.8 }}>其他计划模板</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {otherTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  onClick={() => handleStartWorkout(tpl.id)}
                  style={{
                    width: '100%',
                    padding: '16px',
                    borderRadius: '12px',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--surface-color)',
                    color: 'var(--text-color)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  <Dumbbell size={20} color="var(--primary-color)" />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 'bold', fontSize: '16px', marginBottom: '4px' }}>{tpl.name}</div>
                    <div style={{ fontSize: '12px', opacity: 0.6 }}>包含 {tpl.exerciseIds.length} 个动作</div>
                  </div>
                  <Play size={20} color="var(--primary-color)" />
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={() => handleStartWorkout()}
          style={{
            width: '100%',
            padding: '16px',
            fontSize: '16px',
            fontWeight: 'bold',
            color: 'var(--primary-color)',
            backgroundColor: 'transparent',
            border: '2px dashed var(--primary-color)',
            borderRadius: '12px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            marginTop: 'auto'
          }}
        >
          <Plus size={20} />
          开始自由训练
        </button>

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

  const isPerImplement = currentEx?.weightInputMode === 'per_implement';
  const showPlateCalcBtn = isBarbellExercise(currentEx);

  return (
    <div style={{ padding: '20px' }}>
      {/* 顶部状态栏 */}
      <h2 style={{ marginTop: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>{sessionTemplate ? sessionTemplate.name : '今日自由训练'}</span>
        {isResting && (
          <span
            style={{
              fontSize: '15px',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              backgroundColor: 'var(--primary-color)',
              padding: '4px 12px',
              borderRadius: '20px'
            }}
          >
            <Timer size={16} /> 休息中 {formatTime(restTimeLeft)}
          </span>
        )}
      </h2>

      {sessionTemplate?.exercises && (
        <div style={{ margin: '-6px 0 16px', fontSize: '13px', opacity: 0.75 }}>
          计划进度：{completedForTemplate}/{sessionTemplate.exercises.length} 个动作达标
        </div>
      )}

      {/* 动作选择器 */}
      <div style={{ marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontWeight: 'bold', fontSize: '14px' }}>当前动作</label>
            {currentEx && (
              <button
                onClick={() => setShowTechniqueModal(true)}
                style={{
                  fontSize: '11px',
                  padding: '2px 7px',
                  borderRadius: '12px',
                  border: '1px solid var(--primary-color)',
                  background: 'rgba(37, 99, 235, 0.1)',
                  color: 'var(--primary-color)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px'
                }}
              >
                <Info size={12} /> 动作要领
              </button>
            )}
          </div>
          {sessionTemplate && (
            <button
              onClick={() => setShowAllExercises(v => !v)}
              style={{
                fontSize: '12px',
                padding: '2px 8px',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                background: 'var(--surface-color)',
                color: 'var(--text-color)',
                cursor: 'pointer'
              }}
            >
              {showAllExercises ? '显示计划动作' : '临时替换同类动作'}
            </button>
          )}
        </div>

        <select
          value={selectedExId}
          onChange={e => handleSelectExercise(Number(e.target.value))}
          style={{
            width: '100%',
            padding: '12px',
            fontSize: '16px',
            fontWeight: '500',
            borderRadius: '10px',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--surface-color)',
            color: 'var(--text-color)'
          }}
        >
          {sessionExercises.map(ex => {
            const plan = sessionTemplate?.exercises?.find(item => item.exerciseId === ex.id);
            const isMet = plan ? exerciseMeetsPlan(currentSets || [], plan, ex) : false;
            return (
              <option key={ex.id} value={ex.id}>
                {isMet ? '✅ ' : ''}
                {ex.name}
              </option>
            );
          })}
        </select>

        {/* 动作目标与套用上次 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '6px',
            fontSize: '12px',
            opacity: 0.85
          }}
        >
          <span>
            {currentPlan ? (
              <>
                {currentPlanText}
                {exerciseMeetsPlan(currentSets || [], currentPlan, currentEx) && (
                  <span style={{ marginLeft: '6px', color: 'var(--success-color)', fontWeight: 'bold' }}>(已达标 ✅)</span>
                )}
              </>
            ) : (
              '自由/替换动作'
            )}
          </span>
          {lastExerciseSets?.sets.length ? (
            <button
              onClick={applyLastPerformance}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '3px',
                border: 'none',
                background: 'none',
                color: 'var(--primary-color)',
                cursor: 'pointer',
                fontSize: '12px'
              }}
            >
              <RefreshCw size={12} /> 套用上次
            </button>
          ) : null}
        </div>

        {/* 动作专属器械备忘/孔位记录 */}
        {currentEx && (
          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
            {currentEx.note ? (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  color: '#d97706',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  border: '1px solid rgba(245, 158, 11, 0.25)'
                }}
              >
                <span>📌 器械备忘: {currentEx.note}</span>
                <button
                  onClick={handleEditNote}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: '#d97706',
                    cursor: 'pointer',
                    padding: '0 2px',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                  title="修改器械备忘"
                >
                  <Edit3 size={12} />
                </button>
              </div>
            ) : (
              <button
                onClick={handleEditNote}
                style={{
                  border: '1px dashed var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-color)',
                  opacity: 0.6,
                  cursor: 'pointer',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Plus size={12} /> 添加器械孔位/角度备忘
              </button>
            )}
          </div>
        )}
      </div>

      {/* 上次同正式组历史数据精准对标（不受上次热身组干扰） */}
      {!isCardio && (
        <div
          style={{
            backgroundColor: 'rgba(59, 130, 246, 0.08)',
            border: '1px solid rgba(59, 130, 246, 0.25)',
            borderRadius: '8px',
            padding: '8px 12px',
            marginBottom: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            fontSize: '13px'
          }}
        >
          <span>
            <strong>正式第 {nextWorkingNum} 组准备</strong>
          </span>
          <span style={{ color: 'var(--primary-color)', fontWeight: 'bold', textAlign: 'right' }}>
            {lastSameWorkingSet
              ? `🎯 上次正式第 ${nextWorkingNum} 组: ${formatRecordedSet(lastSameWorkingSet, currentEx)}`
              : lastWorkingSets.length > 0
                ? `🎯 挑战正式第 ${nextWorkingNum} 组 (上次${lastWorkingSets.length}组)`
                : lastExerciseSets?.sets.length
                  ? `🎯 上次记录(热身): ${formatRecordedSet(lastExerciseSets.sets[0], currentEx)}`
                  : `🎯 首次挑战第 ${nextWorkingNum} 组`}
          </span>
        </div>
      )}

      {/* 核心指标录入区 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '14px' }}>
        {isCardio ? (
          <>
            <MetricControl label="运动时长" value={duration} min={1} step={5} suffix="分钟" onChange={setDuration} />
            <MetricControl label="运动距离" value={distance} min={0} step={0.5} suffix="km" onChange={setDistance} />
          </>
        ) : isTimedHold ? (
          <>
            <MetricControl label="负重" value={weight} min={0} step={2.5} suffix="kg" onChange={setWeight} />
            <MetricControl label="时长" value={holdSeconds} min={5} step={5} suffix="秒" onChange={setHoldSeconds} />
          </>
        ) : (
          <>
            <MetricControl
              label={isPerImplement ? '单只重量' : '重量'}
              value={weight}
              min={0}
              step={2.5}
              suffix={isPerImplement ? 'kg (单侧×2计容量)' : 'kg'}
              onChange={setWeight}
              extraButton={
                showPlateCalcBtn ? (
                  <span
                    onClick={() => setShowPlateCalculator(true)}
                    style={{
                      color: 'var(--primary-color)',
                      fontSize: '11px',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      marginLeft: '4px'
                    }}
                  >
                    🧮 算片
                  </span>
                ) : undefined
              }
            />
            <MetricControl label="次数" value={reps} min={1} step={1} suffix="次" onChange={setReps} />
          </>
        )}
      </div>

      {/* 力量/时长训练辅助项：紧凑的 RPE 下拉选择 + 组间休息预设 */}
      {!isCardio && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--surface-color)',
            padding: '8px 12px',
            borderRadius: '10px',
            border: '1px solid var(--border-color)',
            marginBottom: '16px',
            fontSize: '12px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ opacity: 0.75 }}>RPE强度:</span>
            <select
              aria-label="RPE强度"
              value={rpe}
              onChange={e => setRpe(Number(e.target.value))}
              style={{
                padding: '4px 8px',
                borderRadius: '6px',
                fontSize: '12px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontWeight: 'bold',
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              {[6, 7, 8, 9, 10].map(val => (
                <option key={val} value={val}>
                  {val === 8 ? '8 (标准)' : val === 9 ? '9 (吃力)' : val === 10 ? '10 (极限)' : `${val}`}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ opacity: 0.75 }}>休息:</span>
            <div style={{ display: 'flex', gap: '4px' }}>
              {[60, 90, 120, 180].map(sec => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSelectedRestTime(sec)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    border: `1px solid ${selectedRestTime === sec ? 'var(--success-color)' : 'var(--border-color)'}`,
                    background: selectedRestTime === sec ? 'var(--success-color)' : 'transparent',
                    color: selectedRestTime === sec ? '#fff' : 'var(--text-color)',
                    cursor: 'pointer'
                  }}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 休息中状态面板 vs 一键完成本组 */}
      {isResting ? (
        <div
          style={{
            backgroundColor: 'var(--surface-color)',
            border: '2px solid var(--primary-color)',
            borderRadius: '16px',
            padding: '16px',
            textAlign: 'center',
            marginBottom: '20px',
            boxShadow: '0 4px 16px rgba(37, 99, 235, 0.15)'
          }}
        >
          <div style={{ fontSize: '13px', opacity: 0.75, marginBottom: '4px' }}>组间休息倒计时</div>
          <div
            style={{
              fontSize: '38px',
              fontWeight: 'bold',
              color: 'var(--primary-color)',
              fontFamily: 'monospace',
              margin: '4px 0'
            }}
          >
            {formatTime(restTimeLeft)}
          </div>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
            <button
              onClick={() => handleAdjustRest(30)}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              +30 秒
            </button>
            <button
              onClick={handleSkipRest}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--primary-color)',
                color: '#fff',
                fontSize: '13px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <SkipForward size={16} /> 结束休息
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
          {!isCardio && (
            <button
              onClick={() => handleFinishSet(true)}
              style={{
                padding: '14px',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--surface-color)',
                color: 'var(--text-color)',
                fontSize: '14px',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              记为热身组
            </button>
          )}
          <button
            onClick={() => handleFinishSet(false)}
            style={{
              flex: 1,
              padding: '15px',
              fontSize: '17px',
              fontWeight: 'bold',
              color: '#fff',
              backgroundColor: 'var(--success-color)',
              border: 'none',
              borderRadius: '12px',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(16, 185, 129, 0.3)'
            }}
          >
            <Check size={22} />
            {isCardio
              ? '完成有氧记录'
              : `完成正式第 ${nextWorkingNum} 组 (休${selectedRestTime}s)`}
          </button>
        </div>
      )}

      <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '20px 0' }} />

      {/* 本动作已完成的组数 */}
      {renderCurrentExerciseSets()}

      {/* 结束训练大按钮 */}
      <div style={{ marginTop: '36px' }}>
        <button
          onClick={handleEndWorkout}
          style={{
            width: '100%',
            padding: '14px',
            fontSize: '15px',
            fontWeight: 'bold',
            color: (currentSets || []).length === 0 ? 'var(--text-color)' : 'var(--danger-color)',
            backgroundColor: 'transparent',
            border: `1px solid ${(currentSets || []).length === 0 ? 'var(--border-color)' : 'var(--danger-color)'}`,
            borderRadius: '12px',
            opacity: (currentSets || []).length === 0 ? 0.75 : 1,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer'
          }}
        >
          <Square fill="currentColor" size={16} />
          {(currentSets || []).length === 0 ? '放弃本次训练 (无做组记录)' : '结束本次训练'}
        </button>
      </div>

      {/* 动作要领弹窗 */}
      {showTechniqueModal && currentEx && (
        <TechniqueCueModal exercise={currentEx} onClose={() => setShowTechniqueModal(false)} />
      )}

      {/* 杠铃片速算器弹窗 */}
      {showPlateCalculator && <PlateCalculatorModal weight={weight} onClose={() => setShowPlateCalculator(false)} />}

      {/* 训练结束战报总结弹窗 */}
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

const btnStyle: React.CSSProperties = {
  width: '32px',
  height: '32px',
  borderRadius: '50%',
  border: 'none',
  backgroundColor: 'var(--border-color)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  cursor: 'pointer',
  color: 'var(--text-color)',
  flexShrink: 0
};

const inlineEditInputStyle: React.CSSProperties = {
  width: '54px',
  padding: '4px 6px',
  borderRadius: '6px',
  border: '1px solid var(--border-color)',
  backgroundColor: 'var(--bg-color)',
  color: 'var(--text-color)',
  fontSize: '13px',
  fontWeight: 'bold',
  textAlign: 'center',
  outline: 'none'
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
    <div style={{ backgroundColor: 'var(--surface-color)', padding: '12px 6px', borderRadius: '12px', textAlign: 'center' }}>
      <div style={{ fontSize: '13px', marginBottom: '8px', opacity: 0.8, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
        <span>{label}</span>
        {extraButton}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '4px' }}>
        <button
          type="button"
          aria-label={`减少${label}`}
          onClick={() => onChange(clamp(Number((value - step).toFixed(2))))}
          style={btnStyle}
        >
          <Minus size={16} />
        </button>
        <SmartNumberInput
          ariaLabel={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={onChange}
          style={{
            fontSize: '20px',
            fontWeight: 'bold',
            width: '64px',
            textAlign: 'center',
            border: 'none',
            background: 'transparent',
            color: 'var(--text-color)',
            outline: 'none',
            padding: 0
          }}
        />
        <button
          type="button"
          aria-label={`增加${label}`}
          onClick={() => onChange(clamp(Number((value + step).toFixed(2))))}
          style={btnStyle}
        >
          <Plus size={16} />
        </button>
      </div>
      {suffix && <div style={{ fontSize: '10px', opacity: 0.55, marginTop: '2px' }}>{suffix}</div>}
    </div>
  );
}
