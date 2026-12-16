import { beforeEach, describe, expect, it } from 'vitest';

import { actionable, runCoach } from '@/core/coach/engine';
import { volumeAdvice, weeklySummary } from '@/core/coach/summary';
import { filterAlternatives, nextSessionAdvice, plateauAdvice, restAdvice, sessionLine, substitutionAdvice, weightLabel } from '@/core/coach/training';
import type { CoachData, CoachExercise, CoachMuscle, CoachSession, CoachSet } from '@/core/coach/types';
import { bodyweightGoalAdvice, nutritionAdvice, recoveryAdvice, trainingGoalAdvice } from '@/core/coach/wellbeing';
import { addDays, startOfDayMs } from '@/core/dates';
import type { GoalProjection } from '@/core/health/weight';
import { suggestProgression } from '@/core/training/progression';
import { MUSCLE_LABELS, MUSCLES } from '@/core/types';
import { gatherCoachData } from '@/features/coach/data';
import { coachResult } from '@/features/coach/useCoach';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { logMeasurement } from '@/db/repos/body';
import { updatePreferences } from '@/db/repos/settings';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const DAY = 86400000;
const T = '2026-12-03';
const set = (w: number | null, reps: number, rir: number | null = null, setType: CoachSet['setType'] = 'normal'): CoachSet => ({ setType, weightKg: w, reps, rir, rpe: null, completed: true });
const session = (daysAgo: number, sets: CoachSet[]): CoachSession => ({ at: startOfDayMs(addDays(T, -daysAgo)) + 18 * 3600000, date: addDays(T, -daysAgo), gymId: null, sets });

function ex(o: Partial<CoachExercise> = {}): CoachExercise {
  return {
    exerciseId: 'bench',
    name: 'Bench press',
    equipment: 'barbell',
    mechanic: 'compound',
    category: 'strength',
    loadType: 'total',
    metric: 'weight_reps',
    repMin: 6,
    repMax: 8,
    targetRir: null,
    method: 'double',
    incrementKg: 2.5,
    bodyweightKg: 80,
    baseWeightKg: null,
    history: [session(2, [set(100, 7), set(100, 7)])],
    e1rmSeries: [],
    avgRestSec: null,
    restSamples: 0,
    customRestSec: null,
    alternatives: [],
    ...o,
  };
}

const series = (values: number[], stepDays = 7) => values.map((v, i) => ({ at: startOfDayMs(T) - (values.length - 1 - i) * stepDays * DAY, value: v, lowConfidence: false }));

function data(o: Partial<CoachData> = {}): CoachData {
  const week = { weekStart: T, workouts: 0, sets: 0, hardSets: 0, volumeKg: 0 };
  return {
    today: T,
    unit: 'kg',
    goal: null,
    experience: 'intermediate',
    readinessScore: null,
    defaultRestSec: 120,
    warmupRestSec: 60,
    exercises: [],
    week: { current: week, previous: { ...week, weekStart: addDays(T, -7) }, daysElapsed: 4, weekDays: 7 },
    plan: null,
    muscleWeeks: 4,
    trainedWeeks: 0,
    muscles: [],
    recovery: { score: null, adviceText: null, reasons: [], hasCheckin: false, sleepAvgMin: null, sleepNights: 0, sleepGoalMin: 480, recentHardSets: 0, baselineHardSets: 0, loadRatio: null },
    bodyweight: null,
    nutrition: null,
    gym: null,
    nextWorkout: null,
    ...o,
  };
}

// ───────────── Progression (built on progression.ts) ─────────────

describe('progression engine: load types and big jumps', () => {
  const S = (w: number | null, reps: number, rir: number | null = null) => ({ setType: 'normal' as const, weightKg: w, reps, rir, completed: true });
  it('assisted: top of range → less assistance', () => {
    const r = suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: 5, loadType: 'assisted', history: [{ at: 0, sets: [S(30, 8), S(30, 8)] }] });
    expect(r.action).toBe('increase');
    expect(r.weightKg).toBe(25);
  });
  it('assisted: below range twice → hold, and point at more assistance or a substitute', () => {
    const r = suggestProgression({
      method: 'double',
      repMin: 6,
      repMax: 8,
      incrementKg: 5,
      loadType: 'assisted',
      history: [
        { at: 1, sets: [S(30, 4)] },
        { at: 0, sets: [S(30, 4)] },
      ],
    });
    // Repeated struggle holds the weight (never changed by itself) and offers substitutes.
    expect(r.action).toBe('maintain');
    expect(r.weightKg).toBe(30);
    expect(r.hold).toBe('struggle');
    expect(r.alternatives).toBe(true);
    expect(r.reason).toMatch(/more assistance/);
  });
  it('assisted: top set is the one with the least assistance', () => {
    const r = suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: 5, loadType: 'assisted', history: [{ at: 0, sets: [S(40, 8), S(30, 7)] }] });
    expect(r.weightKg).toBe(30);
    expect(r.action).toBe('add_reps');
  });
  it('big relative jump (2 kg on a 12 kg dumbbell) → reps first', () => {
    const r = suggestProgression({ method: 'double', repMin: 8, repMax: 12, incrementKg: 2, loadType: 'per_dumbbell', history: [{ at: 0, sets: [S(12, 12), S(12, 12)] }] });
    expect(r.action).toBe('add_reps');
    expect(r.targetReps).toBe(13);
    expect(r.weightKg).toBe(12);
  });
  it('big jump: after earning repMax + 2 → increase', () => {
    const r = suggestProgression({ method: 'double', repMin: 8, repMax: 12, incrementKg: 2, loadType: 'per_dumbbell', history: [{ at: 0, sets: [S(12, 14), S(12, 14)] }] });
    expect(r.action).toBe('increase');
    expect(r.weightKg).toBe(14);
  });
  it('small relative jump (2.5 kg on 100 kg) → increase straight away', () => {
    expect(suggestProgression({ method: 'double', repMin: 6, repMax: 8, incrementKg: 2.5, history: [{ at: 0, sets: [S(100, 8), S(100, 8)] }] }).action).toBe('increase');
  });
  it('percentage on added-weight work uses bodyweight + added', () => {
    // 80 kg body + 20 kg belt × 5 @ 0 RIR → est. 1RM 116.7; 75% = 87.5 total → entered 7.5.
    const r = suggestProgression({ method: 'percentage', percentage: 0.75, repMin: 5, repMax: 5, incrementKg: 2.5, loadType: 'bodyweight_added', bodyweightKg: 80, history: [{ at: 0, sets: [S(20, 5, 0)] }] });
    expect(r.weightKg).toBe(7.5);
  });
  it('percentage without a bodyweight → no number invented', () => {
    const r = suggestProgression({ method: 'percentage', percentage: 0.75, repMin: 5, repMax: 5, incrementKg: 2.5, loadType: 'bodyweight_added', history: [{ at: 0, sets: [S(20, 5, 0)] }] });
    expect(r.action).toBe('none');
  });
  it('bodyweight-only movement at top of range → make it harder, no weight invented', () => {
    const r = suggestProgression({ method: 'double', repMin: 8, repMax: 12, incrementKg: 2.5, loadType: 'none', history: [{ at: 0, sets: [S(null, 12), S(null, 12)] }] });
    expect(r.method).toBe('bodyweight');
    expect(r.action).toBe('harder');
    expect(r.weightKg).toBeNull();
    expect(r.reason).toMatch(/harder variation/);
  });
});

// ───────────── Per-exercise rules ─────────────

describe('next-session advice', () => {
  it('increase is offered as an option with the data used', () => {
    const r = nextSessionAdvice(ex({ history: [session(2, [set(100, 8, 2), set(100, 8, 2)])] }), { unit: 'kg' })!;
    expect(r.category).toBe('overload');
    expect(r.title).toContain('102.5 kg');
    expect(r.detail).toMatch(/Only if/);
    expect(r.inputs.find((i) => i.label.startsWith('Last time'))?.value).toBe('100 kg × 8, 8 @ 2 RIR avg');
    expect(r.inputs.some((i) => i.label === 'Rep range' && i.value === '6–8')).toBe(true);
  });
  it('inside the range → rep target (rep_range), keeps the weight', () => {
    const r = nextSessionAdvice(ex(), { unit: 'kg' })!;
    expect(r.category).toBe('rep_range');
    expect(r.detail).toContain('Keep 100 kg and aim for 8 reps');
  });
  it('low readiness holds the weight', () => {
    const r = nextSessionAdvice(ex({ history: [session(2, [set(100, 8), set(100, 8)])] }), { unit: 'kg', readiness: 30 })!;
    expect(r.category).toBe('rep_range');
    expect(r.inputs.some((i) => i.label === 'Readiness today')).toBe(true);
  });
  it('no history or not weight × reps → nothing', () => {
    expect(nextSessionAdvice(ex({ history: [] }), { unit: 'kg' })).toBeNull();
    expect(nextSessionAdvice(ex({ metric: 'duration' }), { unit: 'kg' })).toBeNull();
  });
  it('flags sets far above the range and sets far from failure', () => {
    const r = nextSessionAdvice(ex({ history: [session(2, [set(60, 14, 5), set(60, 13, 5)]), session(5, [set(60, 13, 4), set(60, 12, 4)])] }), { unit: 'kg' })!;
    expect(r.reasoning.join(' ')).toMatch(/well above the 6–8 range/);
    expect(r.reasoning.join(' ')).toMatch(/reps in reserve/);
  });
  it('labels per-side, dumbbell, assisted and lb loads', () => {
    expect(weightLabel(20, 'per_side', 'kg')).toBe('20 kg/side');
    expect(weightLabel(20, 'per_dumbbell', 'kg')).toBe('20 kg each');
    expect(weightLabel(25, 'assisted', 'kg')).toBe('25 kg assistance');
    expect(weightLabel(10, 'bodyweight_added', 'kg')).toBe('bodyweight + 10 kg');
    expect(weightLabel(45.359237, 'total', 'lb')).toBe('100 lb');
    expect(sessionLine(session(1, [set(20, 10, null, 'warmup'), set(40, 8), set(40, 8), set(35, 10)]), { loadType: 'per_dumbbell' }, 'kg')).toBe('40 kg each × 8, 8; 35 kg each × 10');
  });
});

describe('rest advice', () => {
  it('short rests on a heavy compound → suggest longer', () => {
    const r = restAdvice(ex({ repMax: 5, avgRestSec: 70, restSamples: 12 }), { goal: null, defaultSec: 120, warmupSec: 60 })!;
    expect(r.category).toBe('rest');
    expect(r.inputs[0].value).toContain('1:10');
  });
  it('very long rests → optional shorter', () => {
    expect(restAdvice(ex({ mechanic: 'isolation', repMax: 12, avgRestSec: 300, restSamples: 10 }), { goal: null, defaultSec: 120, warmupSec: 60 })?.priority).toBe('info');
  });
  it('reasonable rest or too few samples → nothing', () => {
    expect(restAdvice(ex({ avgRestSec: 150, restSamples: 12 }), { goal: null, defaultSec: 120, warmupSec: 60 })).toBeNull();
    expect(restAdvice(ex({ avgRestSec: 40, restSamples: 3 }), { goal: null, defaultSec: 120, warmupSec: 60 })).toBeNull();
  });
});

describe('plateaus and swaps', () => {
  const alts = [
    { id: 'db', name: 'Dumbbell bench', equipment: 'dumbbell' as const },
    { id: 'mach', name: 'Machine press', equipment: 'machine_selectorized' as const },
    { id: 'pu', name: 'Push-up', equipment: 'bodyweight' as const },
  ];
  it('flat est. 1RM → plateau with options; swaps limited to the gym', () => {
    const r = plateauAdvice(ex({ e1rmSeries: series([120, 121, 122, 122, 121.5, 122, 121.8]), alternatives: alts }), { unit: 'kg', available: ['machine_selectorized'] })!;
    expect(r.category).toBe('plateau');
    expect(r.priority).toBe('medium');
    expect(r.options?.length).toBeGreaterThanOrEqual(4);
    const swap = r.options!.find((o) => o.startsWith('Swap'))!;
    expect(swap).toContain('Machine press');
    expect(swap).toContain('Push-up');
    expect(swap).not.toContain('Dumbbell bench');
    expect(r.inputs[r.inputs.length - 1].value).toMatch(/^est\./);
  });
  it('falling est. 1RM → high priority', () => {
    expect(plateauAdvice(ex({ e1rmSeries: series([130, 131, 132, 132, 124, 123, 122]) }), { unit: 'kg', available: null })?.priority).toBe('high');
  });
  it('progressing or too little data → nothing', () => {
    expect(plateauAdvice(ex({ e1rmSeries: series([100, 102, 104, 106, 108, 110]) }), { unit: 'kg', available: null })).toBeNull();
    expect(plateauAdvice(ex({ e1rmSeries: series([100, 100, 100]) }), { unit: 'kg', available: null })).toBeNull();
  });
  it('alternatives: unknown equipment → all; known → filtered (bodyweight always fits)', () => {
    expect(filterAlternatives(alts, null)).toHaveLength(3);
    expect(filterAlternatives(alts, ['dumbbell']).map((a) => a.id)).toEqual(['db', 'pu']);
  });
  it('next workout needs equipment the gym lacks → swap suggestion', () => {
    const recs = substitutionAdvice(
      {
        title: 'Push',
        date: T,
        exercises: [
          { id: 'bench', name: 'Bench press', equipment: 'barbell', alternatives: alts },
          { id: 'db', name: 'Dumbbell bench', equipment: 'dumbbell', alternatives: [] },
        ],
      },
      { name: 'Hotel gym', available: ['dumbbell'] },
    );
    expect(recs).toHaveLength(1);
    expect(recs[0].detail).toContain('Dumbbell bench');
    expect(recs[0].detail).not.toContain('Machine press');
    expect(substitutionAdvice({ title: 'Push', date: T, exercises: [{ id: 'bench', name: 'Bench', equipment: 'barbell', alternatives: alts }] }, { name: 'X', available: null })).toEqual([]);
  });
});

// ───────────── Weekly summary & volume ─────────────

describe('weekly summary', () => {
  const w = (workouts: number, hardSets: number, volumeKg: number) => ({ weekStart: T, workouts, sets: hardSets + 2, hardSets, volumeKg });
  it('no workouts → not enough data', () => {
    expect(weeklySummary(data().week, null, 'kg').insufficient).toBe(true);
  });
  it('compares with last week and notes a partial week and the plan', () => {
    const r = weeklySummary({ current: w(2, 30, 8000), previous: w(4, 60, 16000), daysElapsed: 3, weekDays: 7 }, { planned: 2, completed: 2, missed: 0, pct: 1, remaining: 2 }, 'kg');
    expect(r.title).toBe('This week: 2 workouts, 30 hard sets');
    expect(r.detail).toContain('-50% vs last week');
    expect(r.detail).toContain('2 of 2 planned workouts done so far (100%), 2 still to come');
    expect(r.reasoning.join(' ')).toMatch(/not over/);
  });
});

describe('volume vs rough guides', () => {
  const muscles = (eff: Partial<Record<string, [number, number]>>): CoachMuscle[] => MUSCLES.map((m) => ({ muscle: m, label: MUSCLE_LABELS[m], directPerWeek: eff[m]?.[0] ?? 12, secondaryPerWeek: eff[m]?.[1] ?? 0 }));
  it('needs 2+ trained weeks', () => {
    expect(volumeAdvice({ muscles: muscles({}), muscleWeeks: 4, trainedWeeks: 1, experience: 'intermediate', goal: null })[0].insufficient).toBe(true);
  });
  it('flags low and high muscles, counting secondary as ½', () => {
    const recs = volumeAdvice({ muscles: muscles({ hamstrings: [4, 4], calves: [0, 0], chest: [22, 4] }), muscleWeeks: 4, trainedWeeks: 4, experience: 'intermediate', goal: 'muscle_building' });
    const low = recs.find((r) => r.id === 'volume:low')!;
    expect(low.priority).toBe('medium');
    expect(low.detail).toContain('Calves 0');
    expect(low.detail).toContain('Hamstrings 6');
    expect(recs.find((r) => r.id === 'volume:high')?.detail).toContain('Chest 24');
  });
  it('beginners use a lower floor', () => {
    const recs = volumeAdvice({ muscles: muscles({ biceps: [7, 0] }), muscleWeeks: 4, trainedWeeks: 3, experience: 'beginner', goal: null });
    expect(recs.find((r) => r.id === 'volume:low')).toBeUndefined();
  });
});

// ───────────── Recovery, goals, nutrition ─────────────

describe('recovery', () => {
  it('no check-in, sleep or score → not enough data', () => {
    expect(recoveryAdvice(data().recovery).insufficient).toBe(true);
  });
  it('low readiness → high priority, rest or light session', () => {
    const r = recoveryAdvice({ ...data().recovery, score: 32, adviceText: 'Take a rest day', reasons: ['High muscle soreness'], hasCheckin: true });
    expect(r.priority).toBe('high');
    expect(r.reasoning).toContain('High muscle soreness');
    expect(r.inputs[0].value).toMatch(/not a medical assessment/);
  });
  it('short sleep and a load spike → options', () => {
    const r = recoveryAdvice({ ...data().recovery, score: 75, sleepAvgMin: 360, sleepNights: 5, recentHardSets: 40, baselineHardSets: 140, loadRatio: 2.7 });
    expect(r.options?.join(' ')).toMatch(/sleep/);
    expect(r.options?.join(' ')).toMatch(/load jumped/);
  });
});

describe('goals', () => {
  const proj = (o: Partial<GoalProjection>): GoalProjection => ({ status: 'on_track', startKg: 90, targetKg: 80, currentKg: 85, progress: 0.5, remainingKg: 5, etaFrom: '2027-02-01', etaTo: '2027-03-01', ...o });
  const bw = (p: GoalProjection) => ({ goalType: 'fat_loss' as const, startKg: 90, targetKg: 80, projection: p, weighInsLast14: 8 });
  it.each([
    ['no_data', 'Weight goal: not enough data'],
    ['reached', 'Weight goal reached'],
    ['on_track', 'Weight goal: 50% there'],
    ['not_moving', 'Weight trend is flat'],
    ['wrong_way', 'Weight is moving away from your goal'],
  ] as const)('body weight %s', (status, title) => {
    const r = bodyweightGoalAdvice(bw(proj({ status })), 'kg')!;
    expect(r.title).toBe(title);
  });
  it('on track shows an estimated range', () => {
    expect(bodyweightGoalAdvice(bw(proj({})), 'kg')!.detail).toMatch(/est\. .* – /);
  });
  it('no goal → nothing', () => expect(bodyweightGoalAdvice(null, 'kg')).toBeNull());
  it('training goal: needs 4 sessions over 4 weeks, then reports est. 1RM change', () => {
    expect(trainingGoalAdvice('strength', [ex({ e1rmSeries: series([100, 101], 7) })], 'kg')?.insufficient).toBe(true);
    const r = trainingGoalAdvice('strength', [ex({ e1rmSeries: series([100, 100, 102, 104, 105, 106], 7) })], 'kg')!;
    expect(r.detail).toBe('Bench press +6% est. 1RM.');
    expect(trainingGoalAdvice('endurance', [], 'kg')).toBeNull();
  });
});

describe('nutrition check-in surfacing', () => {
  // Revised in 1.6 (audit NC-9): the card no longer re-runs the check-in daily. A pending check-in
  // is shown as the suggestion; otherwise the card repeats the LAST check-in's result, labelled as
  // such, with "due" only lowering its priority note. The pass-through (no new maths) is unchanged.
  it('passes a pending check-in result through without new maths', () => {
    const base = { ok: true as const, recommendedKcal: 2350, currentKcal: 2500, change: -150, capped: true, explanation: ['Weight trend is flat.'], warnings: [], from: '2026-11-19', to: '2026-12-02' };
    const r = nutritionAdvice({ ...base, due: false, pending: true })!;
    expect(r.title).toBe('Check-in: -150 kcal → 2350 kcal');
    expect(r.reasoning).toEqual(['Weight trend is flat.']);
    expect(r.inputs[2].value).toContain('capped');
    expect(r.priority).toBe('medium');
    const last = nutritionAdvice({ ...base, due: true, pending: false })!;
    expect(last.title).toMatch(/^Last check-in/);
    expect(last.title).toContain('-150 kcal → 2350');
    expect(last.detail).toContain('next weekly check-in is ready');
    expect(last.priority).toBe('low');
  });
  it('not ready → reason shown; not set up → no card', () => {
    expect(nutritionAdvice({ ok: false, reason: 'Keep logging.' })?.detail).toBe('Keep logging.');
    expect(nutritionAdvice(null)).toBeNull();
  });
});

// ───────────── Engine ─────────────

describe('engine', () => {
  it('empty data → only "not enough data"/info items, nothing invented', () => {
    const recs = runCoach(data());
    expect(recs.length).toBeGreaterThan(0);
    expect(actionable(recs)).toEqual([]);
    expect(recs.every((r) => r.insufficient || r.priority === 'info')).toBe(true);
  });
  it('is deterministic and sorted by priority', () => {
    const d = data({
      exercises: [ex({ history: [session(2, [set(100, 8), set(100, 8)])], e1rmSeries: series([130, 131, 132, 132, 124, 123, 122]) })],
      recovery: { ...data().recovery, score: 30, adviceText: 'Take a rest day', hasCheckin: true },
      readinessScore: 30,
      trainedWeeks: 4,
      muscles: MUSCLES.map((m) => ({ muscle: m, label: MUSCLE_LABELS[m], directPerWeek: 12, secondaryPerWeek: 0 })),
    });
    const a = runCoach(d);
    expect(runCoach(d)).toEqual(a);
    const order = { high: 0, medium: 1, low: 2, info: 3 };
    for (let i = 1; i < a.length; i++) expect(order[a[i].priority]).toBeGreaterThanOrEqual(order[a[i - 1].priority]);
    expect(a[0].category).toBe('recovery');
    // Readiness 30 holds the weight even though 8 × 8 earned an increase.
    expect(a.find((r) => r.exerciseId === 'bench' && r.category === 'rep_range')).toBeTruthy();
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
  });
});

describe('gathering from the database', () => {
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg' });
  });
  it('fresh install → runs and only says "not enough data"', () => {
    const recs = runCoach(gatherCoachData(T));
    expect(actionable(recs)).toEqual([]);
  });
  it('logged training → per-exercise suggestions from the real history', () => {
    const bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps'], equipment: 'barbell', loadType: 'total', mechanic: 'compound' });
    const pull = saveCustomExercise({ name: 'Assisted pull-up', primary: ['lats'], secondary: ['biceps'], equipment: 'assisted_machine', loadType: 'assisted' });
    invalidateExerciseIndex();
    logMeasurement({ kind: 'weight', value: 80, at: startOfDayMs(addDays(T, -20)) + 7 * 3600000 });
    for (let i = 0; i < 4; i++) {
      logSession({
        date: addDays(T, -14 + i * 4),
        exercises: [
          {
            id: bench,
            sets: [
              { w: 60, r: 10, type: 'warmup' },
              { w: 100, r: 12, rir: 2, rest: 150 },
              { w: 100, r: 12, rir: 2, rest: 150 },
            ],
          },
          {
            id: pull,
            sets: [
              { w: 30, r: 12, rir: 2 },
              { w: 30, r: 12, rir: 2 },
            ],
          },
        ],
      });
    }
    const d = gatherCoachData(T);
    const b = d.exercises.find((e) => e.exerciseId === bench)!;
    expect(b.history).toHaveLength(4);
    expect(b.history[0].sets.every((s) => s.setType !== undefined)).toBe(true);
    expect(d.week.current.workouts + d.week.previous.workouts).toBeGreaterThan(0);
    const recs = runCoach(d);
    const nb = recs.find((r) => r.exerciseId === bench && (r.category === 'overload' || r.category === 'rep_range'))!;
    expect(nb.inputs[0].value).toContain('100 kg × 12, 12');
    const np = recs.find((r) => r.exerciseId === pull && r.category === 'overload');
    // 30 kg assistance at the top of the range → option of less assistance.
    expect(np?.title).toContain('assistance');
  });
});

describe('coachResult (shared by Home, Progress and the coach screen)', () => {
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg' });
  });
  const fresh = () => {
    const data = gatherCoachData(T);
    return { data, recs: runCoach(data) };
  };
  const workout = (id: string, date: string) => logSession({ date, exercises: [{ id, sets: [{ w: 100, r: 8, rir: 2, rest: 150 }] }] });

  it('is computed once and reused until a coach table changes, matching a fresh computation', () => {
    const bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps'], equipment: 'barbell', loadType: 'total', mechanic: 'compound' });
    workout(bench, addDays(T, -3));
    const a = coachResult(T);
    expect(coachResult(T)).toBe(a);
    expect(a).toEqual(fresh());
    workout(bench, addDays(T, -1));
    const b = coachResult(T);
    expect(b).not.toBe(a);
    expect(b).toEqual(fresh());
    expect(b!.data.week.current.workouts + b!.data.week.previous.workouts).toBe(a!.data.week.current.workouts + a!.data.week.previous.workouts + 1);
  });

  it('recomputes for another day and for another database', async () => {
    const a = coachResult(T);
    const next = coachResult(addDays(T, 1));
    expect(next).not.toBe(a);
    expect(coachResult(addDays(T, 1))).toBe(next);
    await freshDb();
    expect(coachResult(addDays(T, 1))).not.toBe(next);
  });
});
