import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBarbellPlates, effectiveLoad, estimatedOneRepMax, formatPace, formatRecordedSet, groupSessionSetsByExercise, setMeetsPlan, exerciseMeetsPlan, setVolume } from './fitness.ts';
import { isBarbellExercise, isCardioExercise, isTimedHoldExercise, exerciseDefaults, type Exercise, type PlannedExercise, type WorkoutSet, type WorkoutTemplate } from '../db.ts';
import {
  AVAILABLE_GEMINI_MODELS,
  buildFollowUpFallbackPrompt,
  buildWorkoutAnalysisPrompt,
  extractInteractionOutputText,
  getThinkingLevelForModel,
  isValidWorkoutForAi,
  normalizeBaseUrl,
  parseAiAnalysisJson,
  runWithModelFallback
} from './aiCoach.ts';

const baseSet: WorkoutSet = { sessionId: 1, exerciseId: 1, setNumber: 1, weight: 20, reps: 10, completed: true };

test('按动作负荷类型计算真实负荷', () => {
  const exercise = (loadType: Exercise['loadType']): Exercise => ({ name: '测试', muscleGroup: '测试', description: '', loadType });
  assert.equal(effectiveLoad(baseSet, exercise('external'), 70), 20);
  assert.equal(effectiveLoad(baseSet, exercise('bodyweight-added'), 70), 90);
  assert.equal(effectiveLoad(baseSet, exercise('assisted'), 70), 50);
  assert.equal(effectiveLoad(baseSet, { ...exercise('external'), weightInputMode: 'per_implement', implementCount: 2 }, 70), 40);
});

test('热身组不计容量', () => {
  assert.equal(setVolume({ ...baseSet, setKind: 'warmup' }, { name: '卧推', muscleGroup: '胸部', description: '', countInVolume: true }, 70), 0);
  assert.equal(setVolume({ ...baseSet, setKind: 'working' }, { name: '卧推', muscleGroup: '胸部', description: '', countInVolume: true }, 70), 200);
});

test('计划完成度按记录模式判断：超过目标次数依然判定为单组达标', () => {
  const plan: PlannedExercise = { exerciseId: 1, order: 0, targetSets: 4, minReps: 6, maxReps: 8, restSeconds: 90 };
  assert.equal(setMeetsPlan({ ...baseSet, reps: 5, setKind: 'working' }, plan, { name: '卧推', muscleGroup: '胸部', description: '', recordingMode: 'weight_reps' }), false);
  assert.equal(setMeetsPlan({ ...baseSet, reps: 8, setKind: 'working' }, plan, { name: '卧推', muscleGroup: '胸部', description: '', recordingMode: 'weight_reps' }), true);
  assert.equal(setMeetsPlan({ ...baseSet, reps: 10, setKind: 'working' }, plan, { name: '卧推', muscleGroup: '胸部', description: '', recordingMode: 'weight_reps' }), true);
  assert.equal(setMeetsPlan({ ...baseSet, reps: 10, setKind: 'warmup' }, plan, { name: '卧推', muscleGroup: '胸部', description: '', recordingMode: 'weight_reps' }), false);
  assert.equal(setMeetsPlan({ ...baseSet, reps: 0, durationSeconds: 60, setKind: 'working' }, { ...plan, targetDurationSeconds: 60 }, { name: '平板', muscleGroup: '核心', description: '', recordingMode: 'timed_hold' }), true);
});

test('动作整体达标：完成4组10次或6组8次或超量完成均判定为达标', () => {
  const plan: PlannedExercise = { exerciseId: 1, order: 0, targetSets: 4, minReps: 6, maxReps: 8, restSeconds: 90 };
  const exercise: Exercise = { id: 1, name: '卧推', muscleGroup: '胸部', description: '', recordingMode: 'weight_reps' };
  
  // 场景 1: 完成 4 组 10 次（目标 4 组 6-8 次）
  const sets4x10: WorkoutSet[] = [1, 2, 3, 4].map(num => ({ ...baseSet, setNumber: num, reps: 10, setKind: 'working' }));
  assert.equal(exerciseMeetsPlan(sets4x10, plan, exercise), true);

  // 场景 2: 完成 6 组 8 次（目标 4 组 6-8 次）
  const sets6x8: WorkoutSet[] = [1, 2, 3, 4, 5, 6].map(num => ({ ...baseSet, setNumber: num, reps: 8, setKind: 'working' }));
  assert.equal(exerciseMeetsPlan(sets6x8, plan, exercise), true);

  // 场景 3: 完成 3 组 12 次（总次数 36 次 >= 目标最低 24 次）
  const sets3x12: WorkoutSet[] = [1, 2, 3].map(num => ({ ...baseSet, setNumber: num, reps: 12, setKind: 'working' }));
  assert.equal(exerciseMeetsPlan(sets3x12, plan, exercise), true);

  // 场景 4: 计划设置了目标重量 50kg，用户完成 4 组 12 次（重量仅 20kg），依然判定达标（目标重量不作硬性阻断）
  const planWithWeight: PlannedExercise = { ...plan, targetWeight: 50, targetSets: 4, minReps: 12, maxReps: 12 };
  const sets4x12Light: WorkoutSet[] = [1, 2, 3, 4].map(num => ({ ...baseSet, setNumber: num, weight: 20, reps: 12, setKind: 'working' }));
  assert.equal(exerciseMeetsPlan(sets4x12Light, planWithWeight, exercise), true);
});

test('配速格式使用秒级精度', () => {
  assert.equal(formatPace(330), '5:30/km');
});

test('科学估算1RM：支持1-30次及高次数组合理估算，杜绝返回0或null', () => {
  // 1 次重复即为单次最大重量
  assert.equal(estimatedOneRepMax({ ...baseSet, reps: 1, weight: 100 }, undefined, 70), 100);

  // 10 次做组 (20kg @ 10 reps) -> 20 * (1 + 10/30) = 26.67kg
  assert.equal(Math.round(estimatedOneRepMax(baseSet, undefined, 70) || 0), 27);

  // 13-15 次肌肥大组（以前由于 reps > 12 错误返回 null 导致 1RM 显示为 0）
  const set15 = estimatedOneRepMax({ ...baseSet, reps: 15, weight: 20 }, undefined, 70);
  assert.equal(set15, 30); // 20 * (1 + 15/30) = 30kg

  // 20 次耐力组
  const set20 = estimatedOneRepMax({ ...baseSet, reps: 20, weight: 20 }, undefined, 70);
  assert.equal(Math.round(set20 || 0), 33);

  // 超过 30 次的高次数组，平滑截断至 30 次计，不返回 null 也不产生离谱极大值
  const set40 = estimatedOneRepMax({ ...baseSet, reps: 40, weight: 20 }, undefined, 70);
  assert.equal(set40, 40); // 20 * (1 + 30/30) = 40kg

  // 正式做组 (working) 正常计算 1RM
  assert.equal(estimatedOneRepMax({ ...baseSet, reps: 10, weight: 50, setKind: 'working' }, undefined, 70), 50 * (1 + 10 / 30));

  // 热身组不计算 1RM
  assert.equal(estimatedOneRepMax({ ...baseSet, setKind: 'warmup' }, undefined, 70), null);

  // 有氧动作或静态计时动作不计算 1RM
  assert.equal(estimatedOneRepMax(baseSet, { name: '跑步', muscleGroup: '有氧心肺', description: '', type: 'cardio' }, 70), null);
  assert.equal(estimatedOneRepMax(baseSet, { name: '平板支撑', muscleGroup: '核心', description: '', recordingMode: 'timed_hold' }, 70), null);

  // 0 重量动作（且非自重动作）不计算 1RM
  assert.equal(estimatedOneRepMax({ ...baseSet, weight: 0 }, { name: '哑铃飞鸟', muscleGroup: '胸部', description: '', loadType: 'external' }, 70), null);
});

test('杠铃片速算器准确计算单侧挂片', () => {
  // 100kg 总重，20kg 杠铃杆，单侧 40kg -> 25kg + 15kg
  const calc100 = calculateBarbellPlates(100, 20);
  assert.equal(calc100.perSideWeight, 40);
  assert.deepEqual(calc100.plates, [{ weight: 25, count: 1 }, { weight: 15, count: 1 }]);
  assert.equal(calc100.remainder, 0);

  // 82.5kg 总重，20kg 杆，单侧 31.25kg -> 25kg + 5kg + 1.25kg
  const calc82_5 = calculateBarbellPlates(82.5, 20);
  assert.equal(calc82_5.perSideWeight, 31.25);
  assert.deepEqual(calc82_5.plates, [{ weight: 25, count: 1 }, { weight: 5, count: 1 }, { weight: 1.25, count: 1 }]);
  assert.equal(calc82_5.remainder, 0);

  // 20kg 只有杠铃杆，单侧 0kg
  const calc20 = calculateBarbellPlates(20, 20);
  assert.equal(calc20.perSideWeight, 0);
  assert.equal(calc20.plates.length, 0);
});

test('智能识别有氧运动与静态时长保持动作', () => {
  assert.equal(isCardioExercise({ name: '跑步', muscleGroup: '腿部' }), true);
  assert.equal(isCardioExercise({ name: '户外慢跑', muscleGroup: '全身' }), true);
  assert.equal(isCardioExercise({ name: '动感单车', muscleGroup: '有氧心肺' }), true);
  assert.equal(isCardioExercise({ name: '游泳', muscleGroup: '有氧心肺' }), true);
  assert.equal(isCardioExercise({ name: '跳绳', muscleGroup: '有氧心肺' }), true);
  assert.equal(isCardioExercise({ name: '战绳', muscleGroup: '有氧心肺' }), true);
  assert.equal(isCardioExercise({ name: '波比跳', muscleGroup: '全身/核心' }), false);
  assert.equal(isCardioExercise({ name: '杠铃卧推', muscleGroup: '胸部' }), false);

  // 纯静态时长保持（计时）动作
  assert.equal(isTimedHoldExercise({ name: '平板支撑', muscleGroup: '核心' }), true);
  assert.equal(isTimedHoldExercise({ name: '侧平板支撑', muscleGroup: '核心' }), true);
  assert.equal(isTimedHoldExercise({ name: '靠墙静蹲', muscleGroup: '腿部' }), true);
  assert.equal(isTimedHoldExercise({ name: '静态悬垂 (死挂)', muscleGroup: '背部/肩部' }), true);
  assert.equal(isTimedHoldExercise({ name: '单杠悬垂', muscleGroup: '背部' }), true);
  assert.equal(isTimedHoldExercise({ name: '跑步', muscleGroup: '有氧心肺' }), false);

  // 计数动作（绝不能被判定为计时）
  assert.equal(isTimedHoldExercise({ name: '悬垂举腿', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '悬垂提膝', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '卷腹', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '俄罗斯转体', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '健腹轮', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '死虫式', muscleGroup: '核心' }), false);
  assert.equal(isTimedHoldExercise({ name: '双杠臂屈伸 (Dips)', muscleGroup: '胸部/三头' }), false);
  assert.equal(isTimedHoldExercise({ name: '波比跳', muscleGroup: '全身/核心' }), false);
});

test('悬垂举腿与经典力量动作默认配置为计数', () => {
  const hangingLegRaiseDef = exerciseDefaults({ name: '悬垂举腿', muscleGroup: '核心' });
  assert.equal(hangingLegRaiseDef.recordingMode, 'bodyweight_reps');
  assert.equal(hangingLegRaiseDef.type, 'strength');
  assert.equal(hangingLegRaiseDef.loadType, 'bodyweight-added');

  const dipsDef = exerciseDefaults({ name: '双杠臂屈伸 (Dips)', muscleGroup: '胸部/三头' });
  assert.equal(dipsDef.recordingMode, 'bodyweight_reps');
  assert.equal(dipsDef.type, 'strength');

  const abWheelDef = exerciseDefaults({ name: '健腹轮', muscleGroup: '核心' });
  assert.equal(abWheelDef.recordingMode, 'bodyweight_reps');
  assert.equal(abWheelDef.type, 'strength');

  const deadHangDef = exerciseDefaults({ name: '静态悬垂 (死挂)', muscleGroup: '背部/肩部' });
  assert.equal(deadHangDef.recordingMode, 'timed_hold');
  assert.equal(deadHangDef.type, 'strength');
});

test('悬垂举腿等计数动作格式化为“重量/自重 × 次数”', () => {
  const hangingLegRaiseEx: Exercise = {
    name: '悬垂举腿',
    muscleGroup: '核心',
    description: '',
    ...exerciseDefaults({ name: '悬垂举腿', muscleGroup: '核心' })
  };

  const set1: WorkoutSet = {
    ...baseSet,
    exerciseId: 1,
    weight: 0,
    reps: 12,
    setKind: 'working'
  };
  assert.equal(formatRecordedSet(set1, hangingLegRaiseEx), '自重 × 12次');

  const setWeighted: WorkoutSet = {
    ...baseSet,
    exerciseId: 1,
    weight: 5,
    reps: 10,
    setKind: 'working'
  };
  assert.equal(formatRecordedSet(setWeighted, hangingLegRaiseEx), '自重 + 5 kg × 10次');
});

test('时长类动作（平板支撑）达标与格式化验证', () => {
  const plankEx: Exercise = {
    name: '平板支撑',
    muscleGroup: '核心',
    description: '',
    recordingMode: 'timed_hold',
    ...exerciseDefaults({ name: '平板支撑', muscleGroup: '核心' })
  };
  const plankPlan: PlannedExercise = {
    exerciseId: 1,
    order: 0,
    targetSets: 3,
    minReps: 1,
    maxReps: 1,
    restSeconds: 60,
    targetDurationSeconds: 60
  };

  // 1组60秒平板支撑，格式化为 "1:00 · 自重"
  const set1: WorkoutSet = {
    ...baseSet,
    exerciseId: 1,
    weight: 0,
    reps: 1,
    durationSeconds: 60,
    setKind: 'working'
  };
  assert.equal(formatRecordedSet(set1, plankEx), '1:00 · 自重');
  assert.equal(setMeetsPlan(set1, plankPlan, plankEx), true);

  // 完成3组60秒 -> 动作达标
  const sets3 = [1, 2, 3].map(setNumber => ({ ...set1, setNumber }));
  assert.equal(exerciseMeetsPlan(sets3, plankPlan, plankEx), true);
});

test('历史训练组与计划清洗逻辑：悬垂举腿误存为时长时自动恢复为有效次数并清除秒数', () => {
  // 模拟以前因分类错误将悬垂举腿记录为时长组的情况
  const legacyHangingLegRaiseSet: WorkoutSet = {
    sessionId: 10,
    exerciseId: 100,
    setNumber: 1,
    weight: 0,
    reps: 1,
    durationSeconds: 12, // 用户在输入框实际上写了 12 次
    duration: 0.2,
    completed: true
  };

  // 清洗逻辑
  const repairedSet = { ...legacyHangingLegRaiseSet };
  if (repairedSet.durationSeconds !== undefined) {
    if (repairedSet.reps <= 1) {
      if (repairedSet.durationSeconds >= 2 && repairedSet.durationSeconds <= 35) {
        repairedSet.reps = repairedSet.durationSeconds;
      } else {
        repairedSet.reps = 12;
      }
    }
    delete repairedSet.durationSeconds;
    delete repairedSet.duration;
  }

  assert.equal(repairedSet.reps, 12);
  assert.equal(repairedSet.durationSeconds, undefined);
  assert.equal(repairedSet.duration, undefined);
});

test('自定义动作创建与编辑：支持更新部位、模式与器械且默认值匹配', () => {
  const customSeed: Partial<Exercise> = {
    name: '墙壁倒立静止',
    muscleGroup: '肩部',
    recordingMode: 'timed_hold',
    equipment: '自重/通用',
    description: '背靠墙壁静态倒立',
    note: '手距与肩同宽',
    isCustom: true
  };

  const initialDefaults = exerciseDefaults(customSeed as Exercise);
  const createdExercise: Exercise = {
    id: 999,
    ...initialDefaults,
    ...customSeed
  } as Exercise;

  assert.equal(createdExercise.recordingMode, 'timed_hold');
  assert.equal(createdExercise.isCustom, true);
  assert.equal(isTimedHoldExercise(createdExercise), true);

  const updatedExercise: Exercise = {
    ...createdExercise,
    name: '手倒立支撑',
    muscleGroup: '核心',
    note: '离墙20cm'
  };

  assert.equal(updatedExercise.id, 999);
  assert.equal(updatedExercise.name, '手倒立支撑');
  assert.equal(updatedExercise.muscleGroup, '核心');
  assert.equal(updatedExercise.note, '离墙20cm');
  assert.equal(updatedExercise.recordingMode, 'timed_hold');
  assert.equal(isTimedHoldExercise(updatedExercise), true);
});

test('训练历史记录中动作顺序：关联计划模板时严格遵循计划 order 顺序，杜绝数字ID键升序错乱', () => {
  // 模拟计划：用户设定的动作执行顺序为：
  // 1. 动作 ID 50 (引体向上, order 0)
  // 2. 动作 ID 12 (卧推, order 1)
  // 3. 动作 ID 99 (深蹲, order 2)
  const template: WorkoutTemplate = {
    id: 1,
    name: '全身力量计划',
    exerciseIds: [50, 12, 99],
    exercises: [
      { exerciseId: 50, order: 0, targetSets: 4, minReps: 8, maxReps: 10, restSeconds: 90 },
      { exerciseId: 12, order: 1, targetSets: 4, minReps: 8, maxReps: 10, restSeconds: 90 },
      { exerciseId: 99, order: 2, targetSets: 4, minReps: 8, maxReps: 10, restSeconds: 90 }
    ]
  };

  // 用户按顺序执行了这 3 个动作，每个动作做了 2 组
  const sessionSets: WorkoutSet[] = [
    { id: 1, sessionId: 101, exerciseId: 50, setNumber: 1, weight: 0, reps: 10, completed: true },
    { id: 2, sessionId: 101, exerciseId: 50, setNumber: 2, weight: 0, reps: 9, completed: true },
    { id: 3, sessionId: 101, exerciseId: 12, setNumber: 1, weight: 60, reps: 10, completed: true },
    { id: 4, sessionId: 101, exerciseId: 12, setNumber: 2, weight: 60, reps: 10, completed: true },
    { id: 5, sessionId: 101, exerciseId: 99, setNumber: 1, weight: 80, reps: 8, completed: true },
    { id: 6, sessionId: 101, exerciseId: 99, setNumber: 2, weight: 80, reps: 8, completed: true }
  ];

  // 如果按旧的 Object.entries(groupedSets)，因为 JS 对象对数字键强制按升序遍历，
  // 会错误地变成 [12, 50, 99]，使卧推排在引体向上前面！
  const groups = groupSessionSetsByExercise(sessionSets, template);

  assert.equal(groups.length, 3);
  assert.equal(groups[0].exerciseId, 50); // 第1个：引体向上 (ID 50)
  assert.equal(groups[1].exerciseId, 12); // 第2个：卧推 (ID 12)
  assert.equal(groups[2].exerciseId, 99); // 第3个：深蹲 (ID 99)

  // 内部组数保持 setNumber 升序
  assert.deepEqual(groups[0].sets.map(s => s.setNumber), [1, 2]);
  assert.deepEqual(groups[1].sets.map(s => s.setNumber), [1, 2]);
  assert.deepEqual(groups[2].sets.map(s => s.setNumber), [1, 2]);
});

test('训练历史记录中动作顺序：自由训练（无模板）严格按照实际打卡执行顺序排列', () => {
  // 自由训练场景，用户先做 ID 30，再做 ID 5，最后做 ID 18
  const freeWorkoutSets: WorkoutSet[] = [
    { id: 10, sessionId: 202, exerciseId: 30, setNumber: 1, weight: 20, reps: 12, completed: true },
    { id: 11, sessionId: 202, exerciseId: 30, setNumber: 2, weight: 20, reps: 12, completed: true },
    { id: 12, sessionId: 202, exerciseId: 5, setNumber: 1, weight: 15, reps: 10, completed: true },
    { id: 13, sessionId: 202, exerciseId: 18, setNumber: 1, weight: 40, reps: 8, completed: true }
  ];

  const groups = groupSessionSetsByExercise(freeWorkoutSets, undefined);

  assert.equal(groups.length, 3);
  assert.equal(groups[0].exerciseId, 30);
  assert.equal(groups[1].exerciseId, 5);
  assert.equal(groups[2].exerciseId, 18);
});

test('训练历史记录中动作顺序：包含临时加练的计划外动作时，计划动作按计划在前，加练动作按执行顺序在后', () => {
  const template: WorkoutTemplate = {
    id: 2,
    name: '上肢日',
    exerciseIds: [20, 10],
    exercises: [
      { exerciseId: 20, order: 0, targetSets: 3, minReps: 10, maxReps: 12, restSeconds: 60 },
      { exerciseId: 10, order: 1, targetSets: 3, minReps: 10, maxReps: 12, restSeconds: 60 }
    ]
  };

  // 用户按计划做了 20 和 10，之后临时加练了动作 1 和动作 99
  const setsWithBonus: WorkoutSet[] = [
    { id: 1, sessionId: 303, exerciseId: 20, setNumber: 1, weight: 30, reps: 10, completed: true },
    { id: 2, sessionId: 303, exerciseId: 10, setNumber: 1, weight: 40, reps: 10, completed: true },
    { id: 3, sessionId: 303, exerciseId: 1, setNumber: 1, weight: 10, reps: 15, completed: true },
    { id: 4, sessionId: 303, exerciseId: 99, setNumber: 1, weight: 5, reps: 20, completed: true }
  ];

  const groups = groupSessionSetsByExercise(setsWithBonus, template);

  assert.equal(groups.length, 4);
  assert.equal(groups[0].exerciseId, 20); // 计划动作 1
  assert.equal(groups[1].exerciseId, 10); // 计划动作 2
  assert.equal(groups[2].exerciseId, 1);  // 临时加练 1
  assert.equal(groups[3].exerciseId, 99); // 临时加练 2
});

test('杠铃动作识别与自定义哑铃动作单双侧容量配置', () => {
  assert.equal(isBarbellExercise({ name: '杠铃平板卧推', equipment: '杠铃' }), true);
  assert.equal(isBarbellExercise({ name: '罗马尼亚硬拉 (RDL)', equipment: '杠铃' }), true);
  assert.equal(isBarbellExercise({ name: '引体向上', equipment: '自重/通用' }), false);
  assert.equal(isBarbellExercise({ name: '哑铃侧平举', equipment: '哑铃' }), false);

  // 自定义动作即使名称不含“哑铃”，只要器械类型选为“哑铃”，也应自动按双侧单只计重
  const spiderCurlDefaults = exerciseDefaults({ name: '蜘蛛弯举', muscleGroup: '手臂', equipment: '哑铃' });
  assert.equal(spiderCurlDefaults.weightInputMode, 'per_implement');
  assert.equal(spiderCurlDefaults.implementCount, 2);

  const spiderCurlEx: Exercise = {
    name: '蜘蛛弯举',
    muscleGroup: '手臂',
    description: '',
    ...spiderCurlDefaults
  };
  const set: WorkoutSet = { ...baseSet, weight: 15, reps: 10, setKind: 'working' };
  assert.equal(formatRecordedSet(set, spiderCurlEx), '每只 15 kg × 10次/侧');
  assert.equal(setVolume(set, spiderCurlEx, 70), 300); // 15 * 2 * 10 = 300kg
});

test('AI 复盘有效训练判定：排除空白与纯热身组，保留正式力量组与有氧记录', () => {
  assert.equal(isValidWorkoutForAi([]), false);
  assert.equal(isValidWorkoutForAi([{ ...baseSet, setKind: 'warmup', reps: 12 }]), false);
  assert.equal(isValidWorkoutForAi([{ ...baseSet, setKind: 'working', reps: 8 }]), true);
  assert.equal(
    isValidWorkoutForAi([
      { sessionId: 1, exerciseId: 9, setNumber: 1, weight: 0, reps: 0, durationSeconds: 1200, distanceMeters: 3000, completed: true }
    ]),
    true
  );
});

test('AI 复盘 JSON 解析与多维专家上下文构建：完整涵盖身体档案、今日明细与历史纵向对标', () => {
  const rawJson = '```json\n' + JSON.stringify({
    headline: '卧推稳步进阶，注意前肩松解',
    loadScore: 'A · 渐进超负荷达标',
    coachReview: ['杠铃平板卧推对比上次估算1RM提升2.5kg'],
    biomechanics: ['建议练后针对胸小肌与三角肌前束拉伸'],
    nutrition: {
      postWorkout: '补充约30g蛋白质（1勺乳清）+ 50g快碳（1根大香蕉+半碗米饭）',
      dailyMacroTip: '今日总蛋白建议达150g，多补水'
    },
    nextPlanAdvice: ['下次卧推可尝试保持75kg冲击9次']
  }) + '\n```';

  const parsed = parseAiAnalysisJson(rawJson);
  assert.ok(parsed);
  assert.equal(parsed.loadScore, 'A · 渐进超负荷达标');
  assert.equal(parsed.coachReview.length, 1);

  const benchEx: Exercise = {
    id: 1,
    name: '杠铃平板卧推',
    muscleGroup: '胸部',
    description: '',
    ...exerciseDefaults({ name: '杠铃平板卧推', muscleGroup: '胸部', equipment: '杠铃' })
  };
  const exMap = new Map<number, Exercise>([[1, benchEx]]);

  const pastSession = {
    id: 10,
    startTime: new Date('2026-11-25T10:00:00Z'),
    endTime: new Date('2026-11-25T11:00:00Z'),
    notes: '',
    bodyWeight: 74
  };
  const todaySession = {
    id: 11,
    startTime: new Date('2026-12-01T10:00:00Z'),
    endTime: new Date('2026-12-01T10:50:00Z'),
    notes: '',
    bodyWeight: 73.5
  };

  const prompt = buildWorkoutAnalysisPrompt({
    session: todaySession,
    sessionSets: [
      { id: 1, sessionId: 11, exerciseId: 1, setNumber: 1, weight: 40, reps: 12, setKind: 'warmup', completed: true },
      { id: 2, sessionId: 11, exerciseId: 1, setNumber: 2, weight: 75, reps: 8, rpe: 8, setKind: 'working', completed: true }
    ],
    exerciseMap: exMap,
    profile: { id: 'current', weight: 73.5, gender: 'male', age: 29, height: 178, goal: 'hypertrophy', injuryNotes: '左肩轻度弹响' },
    recentBodyMetrics: [
      { date: new Date('2026-12-01T00:00:00Z'), weight: 73.5 },
      { date: new Date('2026-11-15T00:00:00Z'), weight: 74.5 }
    ],
    pastSessions: [pastSession],
    pastSetsBySession: new Map([
      [10, [{ id: 99, sessionId: 10, exerciseId: 1, setNumber: 1, weight: 72.5, reps: 8, setKind: 'working', completed: true }]]
    ])
  });

  assert.ok(prompt.includes('178cm'));
  assert.ok(prompt.includes('左肩轻度弹响'));
  assert.ok(prompt.includes('增肌塑形'));
  assert.ok(prompt.includes('杠铃平板卧推'));
  assert.ok(prompt.includes('上次同动作(6天前)'));

  const interactionOutput = extractInteractionOutputText({
    steps: [
      { type: 'thought', content: [{ type: 'text', text: 'internal reasoning' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"headline":"好"' }] },
      { type: 'model_output', content: [{ type: 'text', text: '}' }] }
    ]
  });
  assert.equal(interactionOutput, '{"headline":"好"}');
});

test('AI 请求遇到 503 High Demand 时自动重试并无缝降级至高可用备选模型', async () => {
  const calledModels: string[] = [];
  const mockExecutor = async (model: string) => {
    calledModels.push(model);
    if (model === 'gemini-4-hydrogen') {
      const err = new Error('This model is currently experiencing high demand.') as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    return 'OK';
  };

  const res = await runWithModelFallback('gemini-4-hydrogen', mockExecutor);
  assert.equal(res.result, 'OK');
  assert.equal(res.didFallback, true);
  assert.equal(res.usedModel, 'gemini-3.5-flash-lite');
  // 首选模型尝试 + 短暂退避重试 1 次 + 切换至 gemini-3.5-flash-lite 成功
  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
});

test('Gemini 4 模型配置、thinking_level、自定义代理地址与多轮追问降级上下文校验', () => {
  const modelIds = AVAILABLE_GEMINI_MODELS.map(m => m.id);
  assert.ok(modelIds.includes('gemini-3.5-flash-lite'));
  assert.ok(modelIds.includes('gemini-4-hydrogen'));
  assert.ok(modelIds.includes('gemini-4-carbon'));
  assert.ok(modelIds.includes('gemini-4-neon'));
  // 确保已弃用的 gemini-4-argon 与旧代模型不再出现
  assert.equal(modelIds.includes('gemini-4-argon' as never), false);

  // Gemini 4 禁止使用 minimal thinking_level
  assert.equal(getThinkingLevelForModel('gemini-3.5-flash-lite'), 'low');
  assert.equal(getThinkingLevelForModel('gemini-4-hydrogen'), 'medium');
  assert.equal(getThinkingLevelForModel('gemini-4-carbon'), 'medium');
  assert.equal(getThinkingLevelForModel('gemini-4-neon'), 'medium');

  // 自定义代理地址清洗与校验
  assert.equal(normalizeBaseUrl(''), '');
  assert.equal(normalizeBaseUrl('  https://proxy.example.com/// '), 'https://proxy.example.com');
  assert.throws(() => normalizeBaseUrl('proxy.example.com'), /https?:\/\//);

  // 追问降级上下文构建（用于历史老记录或超过保留期的会话）
  const fallbackPrompt = buildFollowUpFallbackPrompt(
    {
      headline: '卧推稳健进阶',
      loadScore: 'A',
      coachReview: ['容量较上次提升 5%'],
      biomechanics: ['重点拉伸胸小肌'],
      nutrition: { postWorkout: '蛋白 30g + 碳水 50g', dailyMacroTip: '多补水' },
      nextPlanAdvice: ['下次尝试 77.5kg']
    },
    [{ question: '晚饭吃什么好？', answer: '鸡胸肉 150g 配一碗米饭与西兰花。', createdAt: 1 }],
    '给我3个针对今天的拉伸动作'
  );
  assert.ok(fallbackPrompt.includes('卧推稳健进阶'));
  assert.ok(fallbackPrompt.includes('晚饭吃什么好？'));
  assert.ok(fallbackPrompt.includes('给我3个针对今天的拉伸动作'));
});





