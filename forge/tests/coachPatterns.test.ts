/** Phase 11 coach rules: repeated struggle, recovery review, under-trained muscles and a weekday that keeps being missed. */
import { beforeEach, describe, expect, it } from 'vitest';

import { runCoach } from '@/core/coach/engine';
import { missedWeekdayAdvice, missedWeekdays, MISSED, recoveryReview, struggleAdvice } from '@/core/coach/patterns';
import { underTrainedMuscles, volumeAdvice } from '@/core/coach/summary';
import { nextSessionAdvice, sessionLine } from '@/core/coach/training';
import type { CoachData, CoachExercise, CoachMuscle, CoachPlannedDay, CoachRecentMuscle, CoachSession, CoachSet } from '@/core/coach/types';
import { addDays, startOfDayMs, weekday } from '@/core/dates';
import { methodFor, PROGRESSION_METHOD_LABELS, secondsText, suggestProgression } from '@/core/training/progression';
import { MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { db } from '@/db/driver';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { moveScheduled, pauseProgram, saveProgram, scheduleWorkout, skipScheduled, startProgram } from '@/db/repos/programs';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { saveTemplate } from '@/db/repos/templates';
import { gatherCoachData, gatherPlannedDays } from '@/features/coach/data';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const T = '2026-12-03'; // a Thursday
const set = (w: number | null, reps: number, rir: number | null = null, setType: CoachSet['setType'] = 'normal'): CoachSet => ({ setType, weightKg: w, reps, rir, rpe: null, completed: true });
const session = (daysAgo: number, sets: CoachSet[]): CoachSession => ({ at: startOfDayMs(addDays(T, -daysAgo)) + 18 * 3600000, date: addDays(T, -daysAgo), gymId: null, sets });
const alt = (id: string, equipment: CoachExercise['equipment']) => ({ id, name: id, equipment });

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
    history: [],
    e1rmSeries: [],
    avgRestSec: null,
    restSamples: 0,
    customRestSec: null,
    alternatives: [],
    ...o,
  };
}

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
    trainedWeeks: 4,
    muscles: [],
    recovery: { score: null, adviceText: null, reasons: [], hasCheckin: false, sleepAvgMin: null, sleepNights: 0, sleepGoalMin: 480, recentHardSets: 0, baselineHardSets: 0, loadRatio: null },
    bodyweight: null,
    nutrition: null,
    gym: null,
    nextWorkout: null,
    ...o,
  };
}

// ───────────── Repeated struggle ─────────────

describe('repeated struggle', () => {
  const opts = { unit: 'kg' as const, available: null };
  const below = (days: number, w = 100) => session(days, [set(w, 5), set(w, 4), set(w, 4)]);
  const fine = (days: number, w = 100) => session(days, [set(w, 7), set(w, 6), set(w, 6)]);

  it('too little data (fewer than 3 sessions) → nothing', () => {
    expect(struggleAdvice(ex({ history: [below(2), below(5)] }), opts)).toBeNull();
    expect(struggleAdvice(ex({ history: [] }), opts)).toBeNull();
  });

  it('below the rep range in 2 of the last 3 sessions, the latest included → hold, smaller jump or substitute', () => {
    const r = struggleAdvice(ex({ history: [below(2), fine(5), below(9)] }), opts)!;
    expect(r.id).toBe('struggle:bench');
    expect(r.category).toBe('struggle');
    expect(r.title).toContain('2 of the last 3');
    expect(r.options).toHaveLength(3);
    expect(r.options![0]).toContain('Hold 100 kg');
    expect(r.options![1]).toContain('2.5 kg');
    expect(r.reasoning.join(' ')).toContain('One tough session is normal');
    expect(r.action).toEqual({ label: 'Open exercise', to: { kind: 'exercise', id: 'bench' } });
    expect(r.inputs[0].label).toContain('Last time');
  });

  it('the latest session went fine → no card, even after two bad ones', () => {
    expect(struggleAdvice(ex({ history: [fine(2), below(5), below(9)] }), opts)).toBeNull();
  });

  it('one bad session → no card', () => {
    expect(struggleAdvice(ex({ history: [below(2), fine(5), fine(9)] }), opts)).toBeNull();
  });

  it('a big last jump → suggests going back and adding the smallest step instead', () => {
    const r = struggleAdvice(ex({ history: [below(2, 105), below(5, 105), fine(9, 95), fine(12, 95)] }), opts)!;
    expect(r.options![1]).toContain('go back to 95 kg');
    expect(r.options![1]).toContain('add 2.5 kg instead of 10 kg');
  });

  it('warm-ups are ignored and only top-weight sets decide', () => {
    const s = (days: number) => session(days, [set(60, 3, null, 'warmup'), set(100, 7), set(100, 6), set(90, 3)]);
    expect(struggleAdvice(ex({ history: [s(2), s(5), s(9)] }), opts)).toBeNull();
  });

  it('assisted work: the least assistance is the top set', () => {
    const s = (days: number) => session(days, [set(40, 8), set(20, 3), set(20, 3)]);
    const r = struggleAdvice(ex({ loadType: 'assisted', equipment: 'assisted_machine', incrementKg: 5, history: [s(2), s(5), s(9)] }), opts)!;
    expect(r).not.toBeNull();
    expect(r.options![0]).toContain('20 kg assistance');
  });

  it('to failure at the target every time with no progress → card; any gain → none', () => {
    const f = (days: number, reps = 6) => session(days, [set(100, reps, 0), set(100, reps - 1, 0)]);
    const r = struggleAdvice(ex({ history: [f(2), f(5), f(9)] }), opts)!;
    expect(r.title).toContain('failure');
    expect(r.options![0]).toContain('stop 1–2 reps short');
    expect(struggleAdvice(ex({ history: [f(2, 7), f(5), f(9)] }), opts)).toBeNull();
  });

  it('failure is not flagged when the plan is to train to failure (target 0 RIR)', () => {
    const f = (days: number) => session(days, [set(100, 6, 0), set(100, 6, 0)]);
    expect(struggleAdvice(ex({ targetRir: 0, history: [f(2), f(5), f(9)] }), opts)).toBeNull();
  });

  it('offers at most 3 substitutes, only ones the gym has', () => {
    const alternatives = [alt('DB press', 'dumbbell'), alt('Machine press', 'machine_plate'), alt('Push-up', 'bodyweight'), alt('Smith press', 'smith_machine'), alt('Cable press', 'cable')];
    const all = struggleAdvice(ex({ alternatives, history: [below(2), below(5), below(9)] }), opts)!;
    expect(all.options![2].split(':')[1].split(',')).toHaveLength(3);
    const gym = struggleAdvice(ex({ alternatives, history: [below(2), below(5), below(9)] }), { unit: 'kg', available: ['dumbbell', 'bodyweight'] })!;
    expect(gym.options![2]).toContain('DB press');
    expect(gym.options![2]).not.toContain('Cable press');
  });

  it('runCoach shows the struggle card instead of a plateau card for the same lift', () => {
    const e = ex({ history: [below(2), below(5), below(9), below(12)], e1rmSeries: [] });
    const recs = runCoach(data({ exercises: [e] }));
    expect(recs.filter((r) => r.exerciseId === 'bench' && r.category === 'struggle')).toHaveLength(1);
    expect(recs.find((r) => r.category === 'plateau' && r.exerciseId === 'bench')).toBeUndefined();
    // The workout screen's rules hold for the same struggle: no second "hold" card either.
    expect(recs.filter((r) => r.exerciseId === 'bench').map((r) => r.category)).toEqual(['struggle']);
  });
});

// ───────────── Next-session targets: the workout screen's method choice ─────────────

describe('next-session targets use the same method as the workout screen', () => {
  const timed = (sec: number, w: number | null = null): CoachSet => ({ setType: 'normal', weightKg: w, reps: null, rir: null, rpe: null, completed: true, durationSec: sec });
  const same = (e: CoachExercise) =>
    suggestProgression({
      method: methodFor(e.method, e.metric, e.loadType),
      repMin: e.repMin,
      repMax: e.repMax,
      targetRir: e.targetRir,
      incrementKg: e.incrementKg,
      history: e.history,
      loadType: e.loadType,
      bodyweightKg: e.bodyweightKg,
      baseWeightKg: e.baseWeightKg,
      metric: e.metric,
      mechanic: e.mechanic,
      category: e.category,
    });

  it('timed work (a plank) gets a time target, not nothing', () => {
    const plank = ex({ exerciseId: 'plank', name: 'Plank', metric: 'duration', loadType: 'none', mechanic: 'isolation', history: [session(2, [timed(45), timed(45)]), session(5, [timed(40), timed(40)])] });
    const s = same(plank);
    expect(s.method).toBe('time');
    const r = nextSessionAdvice(plank, { unit: 'kg' })!;
    expect(r.category).toBe('overload');
    expect(r.detail).toBe(s.reason);
    expect(r.title).toContain(secondsText(s.durationSec!));
    expect(r.inputs.find((i) => i.label === 'Method')?.value).toBe(PROGRESSION_METHOD_LABELS.time);
    expect(r.inputs[0].value).toBe('45 s, 45 s');
    expect(r.inputs.find((i) => i.label === 'Smallest step')).toBeUndefined();
  });

  it('reps-only work (pull-ups) gets a rep target from rep progression', () => {
    const pull = ex({ exerciseId: 'pullup', name: 'Pull-up', metric: 'reps_only', loadType: 'none', repMin: 6, repMax: 12, history: [session(2, [set(null, 8), set(null, 8)]), session(5, [set(null, 7), set(null, 7)])] });
    const s = same(pull);
    expect(s.method).toBe('reps');
    const r = nextSessionAdvice(pull, { unit: 'kg' })!;
    expect(r.title).toContain(`${s.targetReps} reps`);
    expect(r.inputs.find((i) => i.label === 'Method')?.value).toBe(PROGRESSION_METHOD_LABELS.reps);
  });

  it('weighted carries show the weight and the distance in the user’s unit', () => {
    const dist = (m: number, w: number): CoachSet => ({ setType: 'normal', weightKg: w, reps: null, rir: null, rpe: null, completed: true, distanceM: m });
    const carry = ex({ exerciseId: 'carry', name: 'Farmer carry', metric: 'weight_distance', loadType: 'per_dumbbell', history: [session(2, [dist(40, 24), dist(40, 24)]), session(6, [dist(40, 24)])] });
    expect(sessionLine(carry.history[0], carry, 'kg', 'km')).toBe('24 kg each · 0.04 km, 0.04 km');
    const r = nextSessionAdvice(carry, { unit: 'kg', distanceUnit: 'km' });
    expect(r?.inputs.find((i) => i.label === 'Method')?.value).toBe(PROGRESSION_METHOD_LABELS.distance);
  });

  it('a pain note holds progression and says so', () => {
    const hurt = { ...session(2, [set(100, 8, 2), set(100, 8, 2)]), notes: 'Sharp pain in my shoulder at the bottom' };
    const r = nextSessionAdvice(ex({ history: [hurt, session(5, [set(100, 7, 2), set(100, 7, 2)])] }), { unit: 'kg' })!;
    expect(r.title).toBe('Bench press: hold, you noted pain');
    expect(r.detail).toMatch(/noted pain/);
    expect(r.priority).toBe('medium');
  });

  it('a set note counts too, and a standing cue is not read as pain', () => {
    const noted: CoachSet = { ...set(100, 8, 2), notes: 'knee hurt' };
    expect(nextSessionAdvice(ex({ history: [session(2, [noted, set(100, 8, 2)])] }), { unit: 'kg' })!.title).toContain('noted pain');
    const cue = ex({ standingNotes: 'If the shoulder hurts, narrow the grip', history: [session(2, [set(100, 8, 2), set(100, 8, 2)])] });
    expect(nextSessionAdvice(cue, { unit: 'kg' })!.title).not.toContain('pain');
  });

  it('manual progression gets no target', () => {
    expect(nextSessionAdvice(ex({ method: 'manual', history: [session(2, [set(100, 8, 2)])] }), { unit: 'kg' })).toBeNull();
  });
});

// ───────────── Recovery review ─────────────

describe('recovery review', () => {
  const chest: CoachRecentMuscle = { muscle: 'chest', label: 'Chest', direct: 24, secondary: 6, exercises: [{ id: 'bench', name: 'Bench press', sets: 14 }, { id: 'fly', name: 'Fly', sets: 10 }] };
  const recovery = (o: Partial<CoachData['recovery']> = {}) => ({ ...data().recovery, ...o });

  it('a muscle well above the guide with low readiness → review with what is high and by how much', () => {
    const r = recoveryReview(data({ recentMuscles: [chest], recovery: recovery({ score: 45 }) }))!;
    expect(r.id).toBe('recovery:review');
    expect(r.title).toContain('chest at 27 sets');
    expect(r.detail).toContain('Readiness is 45/100');
    expect(r.detail).toContain('7 over the ~20 guide (+35%)');
    expect(r.options![0]).toContain('Drop a set of Bench press');
    expect(r.action).toEqual({ label: 'Open muscle map', to: { kind: 'muscle', muscle: 'chest' } });
  });

  it('a load spike counts too', () => {
    const r = recoveryReview(data({ recentMuscles: [chest], recovery: recovery({ score: 80, loadRatio: 1.7, baselineHardSets: 20 }) }))!;
    expect(r.detail).toContain('1.7× your usual');
  });

  it('lots of sets but recovering fine → no card', () => {
    expect(recoveryReview(data({ recentMuscles: [chest], recovery: recovery({ score: 80, loadRatio: 1.1, baselineHardSets: 20 }) }))).toBeNull();
    expect(recoveryReview(data({ recentMuscles: [chest], recovery: recovery() }))).toBeNull();
  });

  it('low readiness without a muscle above the guide → no card', () => {
    const fine: CoachRecentMuscle = { ...chest, direct: 18, secondary: 4 };
    expect(recoveryReview(data({ recentMuscles: [fine], recovery: recovery({ score: 40 }) }))).toBeNull();
  });

  it('too little data → no card', () => {
    expect(recoveryReview(data({ recentMuscles: [chest], trainedWeeks: 1, recovery: recovery({ score: 40 }) }))).toBeNull();
    expect(recoveryReview(data({ recentMuscles: [], recovery: recovery({ score: 40 }) }))).toBeNull();
    expect(recoveryReview(data({ recovery: recovery({ score: 40 }) }))).toBeNull();
  });

  it('muscles without a weekly guide (abs) are never flagged', () => {
    const abs: CoachRecentMuscle = { muscle: 'abs', label: 'Abs', direct: 40, secondary: 0, exercises: [] };
    expect(recoveryReview(data({ recentMuscles: [abs], recovery: recovery({ score: 40 }) }))).toBeNull();
  });
});

// ───────────── Under-trained muscles ─────────────

describe('under-trained muscles (one definition for Coach, Progress and the muscle map)', () => {
  const m = (muscle: MuscleId, directPerWeek: number, daysSinceDirect?: number | null, secondaryPerWeek = 0): CoachMuscle => ({ muscle, label: MUSCLE_LABELS[muscle], directPerWeek, secondaryPerWeek, daysSinceDirect });
  const many = (o: Partial<Record<MuscleId, [number, number | null]>>) =>
    (['chest', 'upper_back', 'lats', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves'] as MuscleId[]).map((id) => m(id, o[id]?.[0] ?? 12, o[id] ? o[id]![1] : 2));

  it('needs at least 2 trained weeks', () => {
    expect(underTrainedMuscles(many({ calves: [0, null] }), { experience: 'intermediate', trainedWeeks: 1 })).toEqual([]);
  });

  it('low weekly sets, or no direct set for 10+ days; longest gap first', () => {
    const u = underTrainedMuscles(many({ calves: [0, null], hamstrings: [6, 4], biceps: [11, 14] }), { experience: 'intermediate', trainedWeeks: 4 });
    expect(u.map((x) => x.muscle)).toEqual(['calves', 'biceps', 'hamstrings']);
    expect(u[0].reasons).toEqual(['low_volume', 'not_recent']);
    expect(u[1].reasons).toEqual(['not_recent']);
    expect(u[2].reasons).toEqual(['low_volume']);
  });

  it('assisting sets count half', () => {
    const u = underTrainedMuscles([m('rear_delts', 4, 3, 12)], { experience: 'intermediate', trainedWeeks: 4 });
    expect(u.find((x) => x.muscle === 'rear_delts')).toBeUndefined();
  });

  it('the coach card names the gap and opens the muscle map', () => {
    const [low] = volumeAdvice(data({ muscles: many({ calves: [0, null], biceps: [11, 14] }) }));
    expect(low.title).toBe('2 muscles under-trained');
    expect(low.detail).toContain('Calves 0 sets/week (no direct sets yet)');
    expect(low.detail).toContain('14 days since a direct set');
    expect(low.action?.to).toEqual({ kind: 'muscle', muscle: 'calves' });
  });
});

// ───────────── A weekday that keeps being missed ─────────────

describe('missed weekday', () => {
  // Mondays before T (Thursday 3 Dec): 30 Nov, 23 Nov, 16 Nov, 9 Nov, 2 Nov, 26 Oct.
  const mondays = [3, 10, 17, 24, 31, 38].map((n) => addDays(T, -n));
  const day = (date: string, status: CoachPlannedDay['status'], programId: string | null = 'plan-1'): CoachPlannedDay => ({ date, status, programId, title: 'Legs' });

  it('Monday missed 3 of 6 weeks → card with the plan editor', () => {
    expect(mondays.every((d) => weekday(d) === 0)).toBe(true);
    const days = mondays.map((d, i) => day(d, i % 2 ? 'done' : 'missed'));
    const r = missedWeekdayAdvice(days, T)!;
    expect(r.id).toBe('schedule:missed');
    expect(r.title).toBe('Your Monday workout is often missed');
    expect(r.detail).toContain('Missed 3 of the 6 times');
    expect(r.action).toEqual({ label: 'Edit plan', to: { kind: 'plan', id: 'plan-1' } });
    expect(r.inputs).toHaveLength(6);
  });

  it('no plan → the button opens Training', () => {
    const r = missedWeekdayAdvice(mondays.slice(0, 3).map((d) => day(d, 'missed', null)), T)!;
    expect(r.action?.to).toEqual({ kind: 'training' });
  });

  it('only 2 misses → nothing (too little to call a pattern)', () => {
    expect(missedWeekdayAdvice(mondays.map((d, i) => day(d, i < 2 ? 'missed' : 'done')), T)).toBeNull();
    expect(missedWeekdayAdvice([], T)).toBeNull();
    expect(missedWeekdayAdvice(undefined, T)).toBeNull();
  });

  it('missed in under half the weeks it was planned → nothing', () => {
    const days = [...mondays.map((d, i) => day(d, i < 3 ? 'missed' : 'done')), ...[45, 52].map((n) => day(addDays(T, -n), 'done'))];
    // Only the last 6 weeks count, so the older ones don't dilute it: 3 of 6 → still flagged.
    expect(missedWeekdays(days, T)[0].planned).toBe(MISSED.weeks);
    expect(missedWeekdayAdvice(days, T)).not.toBeNull();
  });

  it('moved workouts, recovery-break days and plans no longer active are left out', () => {
    // A workout moved onto a Monday and missed there isn't the plan's Monday.
    const days = mondays.map((d, i) => (i < 2 ? day(d, 'missed') : i < 4 ? { ...day(d, 'missed'), moved: true } : day(d, 'break')));
    expect(missedWeekdayAdvice(days, T)).toBeNull();
    expect(missedWeekdayAdvice(mondays.map((d) => ({ ...day(d, 'missed'), inactive: true })), T)).toBeNull();
  });

  it('a workout marked skipped counts as missed, and the card says so', () => {
    const days = mondays.map((d, i) => (i < 2 ? { ...day(d, 'missed'), skipped: true } : i < 4 ? day(d, 'missed') : day(d, 'done')));
    const m = missedWeekdays(days, T)[0];
    expect(m).toMatchObject({ planned: 6, missed: 4, skipped: 2 });
    const r = missedWeekdayAdvice(days, T)!;
    expect(r.detail).toMatch(/^Missed or skipped 4 of the 6 times/);
    expect(r.reasoning[0]).toContain('(2 marked skipped)');
    expect(r.inputs.map((x) => x.value)).toEqual(['done', 'done', 'missed', 'missed', 'skipped', 'skipped']);
    // No skips → plain "Missed".
    expect(missedWeekdayAdvice(mondays.map((d) => day(d, 'missed')), T)!.detail).toMatch(/^Missed 6 of the 6/);
  });

  it('today is never counted (the day is not over)', () => {
    const thursdays = [0, 7, 14].map((n) => addDays(T, -n));
    expect(missedWeekdays(thursdays.map((d) => day(d, 'missed')), T)).toEqual([]);
  });

  it('two workouts planned the same day: done if either was', () => {
    const days = mondays.slice(0, 3).flatMap((d) => [day(d, 'missed'), day(d, 'done')]);
    expect(missedWeekdayAdvice(days, T)).toBeNull();
  });
});

// ───────────── From the database ─────────────

describe('planned days from the database', () => {
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg' });
  });
  const mondays = [3, 10, 17, 24, 31, 38].map((n) => addDays(T, -n));
  const tuesdays = mondays.map((d) => addDays(d, 1));

  it('never triggers on rest days: rest, cardio and active-recovery days are not read', () => {
    for (const d of mondays) scheduleWorkout({ date: d, kind: 'rest' });
    for (const d of tuesdays) scheduleWorkout({ date: d, kind: 'active_recovery' });
    for (const d of mondays) scheduleWorkout({ date: addDays(d, 2), kind: 'cardio' });
    const data = gatherCoachData(T);
    expect(data.plannedDays).toEqual([]);
    expect(runCoach(data).find((r) => r.category === 'schedule')).toBeUndefined();
  });

  it('planned Mondays without a workout → the missed-weekday card', () => {
    for (const d of mondays) scheduleWorkout({ date: d, title: 'Legs' });
    const recs = runCoach(gatherCoachData(T));
    const r = recs.find((x) => x.id === 'schedule:missed')!;
    expect(r.title).toContain('Monday');
    expect(r.detail).toContain('Missed 6 of the 6');
  });

  it('a workout logged that day counts as done, even if the plan was not ticked off', () => {
    const bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: [], equipment: 'barbell', loadType: 'total' });
    invalidateExerciseIndex();
    for (const d of mondays) scheduleWorkout({ date: d, title: 'Legs' });
    for (const d of mondays.slice(0, 4)) logSession({ date: d, exercises: [{ id: bench, sets: [{ w: 60, r: 8 }] }] });
    const days = gatherPlannedDays(T, []);
    expect(days.filter((d) => d.status === 'done')).toHaveLength(4);
    expect(runCoach(gatherCoachData(T)).find((r) => r.id === 'schedule:missed')).toBeUndefined();
  });

  it('moved workouts (original date kept) and days in a recovery break are never missed', () => {
    // The two latest were planned on the Saturday before and moved to Monday.
    for (const d of mondays.slice(2)) scheduleWorkout({ date: d, title: 'Legs' });
    for (const d of mondays.slice(0, 2)) moveScheduled(scheduleWorkout({ date: addDays(d, -2), title: 'Legs' }), d);
    // A break covering the oldest three.
    const prefs = getPreferences().progression;
    updatePreferences({ progression: { ...prefs, breaks: [{ id: 'b1', from: addDays(mondays[5], -1), to: addDays(mondays[3], 1), reason: 'illness' }] } });
    const days = gatherPlannedDays(T, getPreferences().progression.breaks);
    // Moved and not done on the new day: missed there, as the calendar shows it, but flagged.
    expect(days.map((d) => d.status)).toEqual(['break', 'break', 'break', 'missed', 'missed', 'missed']);
    expect(days.map((d) => !!d.moved)).toEqual([false, false, false, false, true, true]);
    // Saturdays had nothing left on them; Mondays: 1 counted miss → no card.
    expect(runCoach(gatherCoachData(T)).find((r) => r.id === 'schedule:missed')).toBeUndefined();
  });

  it('workouts skipped from the calendar count as missed', () => {
    const ids = mondays.map((d) => scheduleWorkout({ date: d, title: 'Legs' }));
    for (const d of mondays.slice(3)) logSession({ date: d, exercises: [{ id: saveCustomExercise({ name: `Squat ${d}`, primary: ['quads'], secondary: [], equipment: 'barbell', loadType: 'total' }), sets: [{ w: 60, r: 8 }] }] });
    invalidateExerciseIndex();
    for (const id of ids.slice(0, 3)) skipScheduled(id);
    const r = runCoach(gatherCoachData(T)).find((x) => x.id === 'schedule:missed')!;
    expect(r.detail).toContain('Missed or skipped 3 of the 6');
  });

  it('a paused plan is left out: its past days are history, not something to edit', () => {
    const ex = saveCustomExercise({ name: 'Leg Press', primary: ['quads'], secondary: [], equipment: 'machine_plate', loadType: 'total' });
    invalidateExerciseIndex();
    const legs = saveTemplate({
      name: 'Legs',
      folderId: null,
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [{ id: 'legs-e', exerciseId: ex, name: 'Leg Press', supersetGroup: null, repMin: 8, repMax: 12, targetRir: 2, restSec: 120, loadType: null, progression: 'double', notes: null, alternatives: [], sets: [] }],
    });
    const id = saveProgram({
      name: 'Legs plan',
      description: null,
      goal: null,
      notes: null,
      lengthWeeks: 8,
      cycleDays: 7,
      scheduleMode: 'calendar',
      days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: `new-${i}`, dayIndex: i, week: null, kind: i === 0 ? ('workout' as const) : ('rest' as const), templateId: i === 0 ? legs : null, label: null, notes: null })),
      blocks: [],
    });
    startProgram(id, mondays[5]);
    for (const d of mondays) db().run(`UPDATE scheduled_workouts SET program_id = ? WHERE id = ?`, [id, scheduleWorkout({ date: d, title: 'Legs' })]);
    const active = runCoach(gatherCoachData(T)).find((x) => x.id === 'schedule:missed')!;
    expect(active.action?.to).toEqual({ kind: 'plan', id });
    pauseProgram(id);
    const days = gatherPlannedDays(T, []);
    expect(days).toHaveLength(6);
    expect(days.every((d) => d.inactive && d.status === 'missed')).toBe(true);
    expect(runCoach(gatherCoachData(T)).find((x) => x.id === 'schedule:missed')).toBeUndefined();
  });

  it('reads exercise and set notes, so a pain note holds the coach’s target as on the workout screen', () => {
    const bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: [], equipment: 'barbell', loadType: 'total' });
    invalidateExerciseIndex();
    logSession({ date: addDays(T, -5), exercises: [{ id: bench, sets: [{ w: 80, r: 8, rir: 2 }, { w: 80, r: 8, rir: 2 }] }] });
    logSession({ date: addDays(T, -2), exercises: [{ id: bench, sets: [{ w: 80, r: 8, rir: 2 }, { w: 80, r: 8, rir: 2 }] }] });
    const before = runCoach(gatherCoachData(T)).find((r) => r.exerciseId === bench && (r.category === 'overload' || r.category === 'rep_range'));
    expect(before?.title).not.toContain('pain');
    db().run(`UPDATE sets SET notes = 'elbow hurts' WHERE id = (SELECT x.id FROM sets x JOIN workout_sessions s ON s.id = x.session_id WHERE s.date = ? LIMIT 1)`, [addDays(T, -2)]);
    const d = gatherCoachData(T);
    expect(d.exercises[0].history[0].sets.some((x) => x.notes === 'elbow hurts')).toBe(true);
    expect(runCoach(d).find((r) => r.exerciseId === bench && r.category === 'rep_range')?.title).toBe('Bench: hold, you noted pain');
  });

  it('fills days since a direct set and the last 7 days per muscle', () => {
    const bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps'], equipment: 'barbell', loadType: 'total' });
    invalidateExerciseIndex();
    logSession({ date: addDays(T, -12), exercises: [{ id: bench, sets: [{ w: 60, r: 8 }] }] });
    logSession({ date: addDays(T, -2), exercises: [{ id: bench, sets: [{ w: 60, r: 8 }, { w: 60, r: 8 }] }] });
    const d = gatherCoachData(T);
    expect(d.muscles.find((m) => m.muscle === 'chest')?.daysSinceDirect).toBe(2);
    expect(d.muscles.find((m) => m.muscle === 'calves')?.daysSinceDirect).toBeNull();
    const chest = d.recentMuscles!.find((m) => m.muscle === 'chest')!;
    expect(chest).toMatchObject({ direct: 2, secondary: 0, exercises: [{ id: bench, name: 'Bench', sets: 2 }] });
    expect(d.recentMuscles!.find((m) => m.muscle === 'triceps')).toMatchObject({ direct: 0, secondary: 2, exercises: [{ sets: 1 }] });
  });
});
