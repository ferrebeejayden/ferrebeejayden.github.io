/**
 * Phase 11 analytics: one load type per strength chart, machine warnings, workout length,
 * plan adherence and consistency on Progress, under-trained muscles everywhere from one rule,
 * the summary's not-compared reasons, and a long history staying quick.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { runCoach } from '@/core/coach/engine';
import { addDays, formatDay } from '@/core/dates';
import type { LoadType } from '@/core/types';
import { exerciseSeries, plannedWorkoutDays, weeklySeries, type ExercisePoint } from '@/db/repos/analytics';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { muscleActivityOverview, muscleActivityRange } from '@/db/repos/muscleActivity';
import { moveScheduled, scheduleWorkout } from '@/db/repos/programs';
import { updatePreferences } from '@/db/repos/settings';
import { comparableSeries, loadTypeChoice, loadTypeNote, mixedNote } from '@/features/analytics/exerciseChart';
import { DEFAULT_FILTERS } from '@/features/analytics/filters';
import { loadProgress } from '@/features/analytics/progressData';
import { underTrainedAt } from '@/features/analytics/underTrained';
import { gatherCoachData } from '@/features/coach/data';
import { compareExercise, notComparableText, sessionBasisText, type StatsWithEffort } from '@/features/summary/comparison';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const T = '2026-12-03';

// ───────────── Strength charts: one load type, machine warnings ─────────────

describe('comparableSeries', () => {
  let n = 0;
  const pt = (date: string, loadType: LoadType, o: Partial<ExercisePoint> = {}) => ({ date, loadType, gymId: null as string | null, equipmentId: null as string | null, id: n++, ...o });

  it('one load type only: the latest by default, the change flagged, the other one pickable', () => {
    const pts = [pt('2026-09-01', 'per_dumbbell'), pt('2026-09-08', 'per_dumbbell'), pt('2026-10-01', 'total'), pt('2026-10-08', 'total'), pt('2026-10-15', 'total')];
    const s = comparableSeries(pts);
    expect(s.loadType).toBe('total');
    expect(s.points.map((p) => p.date)).toEqual(['2026-10-01', '2026-10-08', '2026-10-15']);
    expect(s.hidden).toBe(2);
    expect(s.loadTypes).toEqual(['total', 'per_dumbbell']);
    expect(s.changes).toEqual([{ date: '2026-10-01', from: 'per_dumbbell', to: 'total' }]);
    expect(loadTypeNote(s)).toBe(`Logged as weight per dumbbell until ${formatDay('2026-10-01')}, then total weight. Showing total weight only (2 sessions left out) so the numbers compare.`);
    const old = comparableSeries(pts, { loadType: 'per_dumbbell' });
    expect(old.points).toHaveLength(2);
    expect(old.points.every((p) => p.loadType === 'per_dumbbell')).toBe(true);
    // A pick that isn't in the data falls back to the latest.
    expect(comparableSeries(pts, { loadType: 'stack' }).loadType).toBe('total');
    expect(loadTypeChoice('per_dumbbell')).toBe('Per dumbbell');
  });

  it('a single load type: nothing hidden, no note', () => {
    const s = comparableSeries([pt('2026-10-01', 'total'), pt('2026-10-08', 'total')]);
    expect(s.hidden).toBe(0);
    expect(loadTypeNote(s)).toBeNull();
    expect(comparableSeries([]).loadType).toBeNull();
  });

  it('warns when machines mix, or machine work mixes gyms; free weights at two gyms are fine', () => {
    expect(comparableSeries([pt('a', 'stack', { equipmentId: 'm1' }), pt('b', 'stack', { equipmentId: 'm2' })]).mixed).toBe('machines');
    expect(comparableSeries([pt('a', 'stack', { gymId: 'g1' }), pt('b', 'stack', { gymId: 'g2' })]).mixed).toBe('gyms');
    expect(comparableSeries([pt('a', 'total', { gymId: 'g1' }), pt('b', 'total', { gymId: 'g2' })], { equipment: 'cable' }).mixed).toBe('gyms');
    expect(comparableSeries([pt('a', 'total', { gymId: 'g1' }), pt('b', 'total', { gymId: 'g2' })], { equipment: 'barbell' }).mixed).toBeNull();
    expect(mixedNote('machines')).toContain('different machines');
    expect(mixedNote('gyms', { canFilterGym: false })).not.toContain('Filter by gym');
    expect(mixedNote(null)).toBeNull();
  });
});

// ───────────── Summary: why an exercise isn't compared ─────────────

describe('summary comparison wording', () => {
  const stats = (o: Partial<StatsWithEffort> = {}): StatsWithEffort => ({ loadType: 'total', topWeightKg: 100, topReps: 5, topLoadKg: 100, bestE1rm: 116, volumeKg: 1500, sets: 3, reps: 15, avgRir: 2, ...o }) as StatsWithEffort;
  const input = (cur: Partial<StatsWithEffort>, prev: Partial<StatsWithEffort>, o = {}) => ({ exerciseId: 'x', name: 'Press', current: stats(cur), previous: stats(prev), ...o });

  it('a load-type change and a machine change get their own reason', () => {
    const lt = compareExercise(input({ loadType: 'per_dumbbell', topWeightKg: 30 }, {}));
    expect(lt).toMatchObject({ verdict: 'not_comparable', reason: 'load_type' });
    expect(notComparableText(lt)).toEqual({ badge: 'Different load type', text: 'Last time was logged as total weight, today as weight per dumbbell, so the numbers aren’t compared.' });
    const m = compareExercise(input({}, { topWeightKg: 70 }, { machineChanged: true }));
    expect(m).toMatchObject({ verdict: 'not_comparable', reason: 'machine' });
    expect(notComparableText(m).badge).toBe('Different machine');
    expect(compareExercise(input({ topWeightKg: 105 }, {})).reason).toBeUndefined();
  });

  it('says what the whole workout is compared with', () => {
    expect(sessionBasisText('saved_workout')).toBe('the last time you did this saved workout');
    expect(sessionBasisText('similar')).toContain('similar workout');
  });
});

// ───────────── Progress: length, adherence, consistency, under-trained ─────────────

describe('Progress additions on a real database', () => {
  let bench: string;
  let row: string;
  beforeEach(async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg', week_start: 0 });
    bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps'], equipment: 'barbell', loadType: 'total' });
    row = saveCustomExercise({ name: 'Row', primary: ['upper_back', 'lats'], secondary: ['biceps'], equipment: 'cable', loadType: 'stack' });
    invalidateExerciseIndex();
  });
  const workout = (date: string, minutes = 60, gymId: string | null = null) =>
    logSession({ date, minutes, gymId, exercises: [{ id: bench, sets: [{ w: 80, r: 8, rir: 2 }, { w: 80, r: 8, rir: 2 }] }, { id: row, sets: [{ w: 50, r: 10, rir: 2 }] }] });

  it('workout length: the average of timed workouts, ignoring a timer left running', () => {
    workout(addDays(T, -2), 50);
    workout(addDays(T, -1), 70);
    workout(addDays(T, -3), 600); // 10 hours: left running, ignored
    const weeks = weeklySeries({ from: addDays(T, -6), to: T }, 0);
    expect(weeks.reduce((a, w) => a + (w.timedWorkouts ?? 0), 0)).toBe(2);
    const d = loadProgress({ ...DEFAULT_FILTERS, period: '28' }, T, 0);
    const bar = d.bars[d.bars.length - 1];
    expect(bar.workouts).toBe(3);
    expect(bar.minutes).toBe(60);
    expect(d.bars[0].minutes).toBeNull();
    // Range totals: 2 timed of 3 workouts, averaging 60 minutes.
    expect(d.length).toEqual({ avgMinutes: 60, timed: 2 });
    expect(d.cur.workouts).toBe(3);
  });

  it('adherence: planned vs done per week; rest days, breaks and future days left out; a moved workout counts on its new day', () => {
    // Mondays 16, 23, 30 Nov and Thursday 3 Dec (today, not done).
    for (const day of ['2026-11-16', '2026-11-23', '2026-11-30', T, addDays(T, 4)]) scheduleWorkout({ date: day, title: 'Push' });
    for (const day of ['2026-11-17', '2026-11-24']) scheduleWorkout({ date: day, kind: 'rest' });
    // Planned Wednesday 25 Nov, moved to (and done on) Thursday 26: its first day is no longer planned.
    moveScheduled(scheduleWorkout({ date: '2026-11-25', title: 'Pull' }), '2026-11-26');
    scheduleWorkout({ date: '2026-11-19', title: 'Legs' }); // in the break
    workout('2026-11-16');
    workout('2026-11-26');
    workout('2026-11-30');
    const d = loadProgress({ ...DEFAULT_FILTERS, period: '28' }, T, 0, { breaks: [{ from: '2026-11-18', to: '2026-11-20' }] });
    expect(d.adherence).toMatchObject({ planned: 4, done: 3, missed: 1, moved: 1, skipped: 0, excused: 1 });
    expect(d.adherence.pct).toBeCloseTo(3 / 4);
    expect(d.adherence.bars.map((b) => [b.planned, b.done])).toEqual([
      [0, 0],
      [0, 0],
      [1, 1],
      [2, 1],
      [1, 1],
    ]);
    // Rest days are never read at all.
    expect(plannedWorkoutDays('2026-11-01', T).every((r) => r.date !== '2026-11-17')).toBe(true);
  });

  it('consistency: weeks with a workout and runs', () => {
    workout('2026-11-09');
    workout('2026-11-16');
    workout(addDays(T, -1));
    const d = loadProgress({ ...DEFAULT_FILTERS, period: '28' }, T, 0);
    expect(d.consistency).toEqual({ trained: 3, total: 5, longestRun: 2, currentRun: 1 });
  });

  it('under-trained: the same muscles as the coach; gym filters apply; exercise filters hide it', () => {
    for (const day of [-20, -13, -6, -1]) workout(addDays(T, day));
    const d = loadProgress({ ...DEFAULT_FILTERS, period: '84' }, T, 0, { experience: 'intermediate' });
    const coach = gatherCoachData(T);
    const card = runCoach(coach).find((r) => r.id === 'volume:low')!;
    expect(d.underTrained.length).toBeGreaterThan(0);
    expect(card.inputs.map((i) => i.label)).toEqual(d.underTrained.map((u) => u.label));
    expect(underTrainedAt(T, { experience: 'intermediate' }).map((u) => u.muscle)).toEqual(d.underTrained.map((u) => u.muscle));
    // Quads never trained: low and no direct set. Chest, 2 sets a week but trained yesterday: low only.
    expect(d.underTrained.find((u) => u.muscle === 'quads')?.reasons).toEqual(['low_volume', 'not_recent']);
    expect(d.underTrained.find((u) => u.muscle === 'chest')?.reasons).toEqual(['low_volume']);
    expect(loadProgress({ ...DEFAULT_FILTERS, period: '84', exerciseId: bench }, T, 0).underTrained).toEqual([]);
    // Another gym with no workouts there: too little data to call anything under-trained.
    expect(loadProgress({ ...DEFAULT_FILTERS, period: '84', gymId: 'elsewhere' }, T, 0).underTrained).toEqual([]);
  });
});

// ───────────── Long history ─────────────

describe('a long history stays quick', () => {
  it('a few hundred sessions: Progress, exercise charts, muscle ranges, adherence and the coach', async () => {
    await freshDb();
    updatePreferences({ unit_weight: 'kg' });
    const ids = [
      saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps', 'front_delts'], equipment: 'barbell', loadType: 'total' }),
      saveCustomExercise({ name: 'Squat', primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'barbell', loadType: 'total' }),
      saveCustomExercise({ name: 'Row', primary: ['upper_back', 'lats'], secondary: ['biceps'], equipment: 'cable', loadType: 'stack' }),
      saveCustomExercise({ name: 'Curl', primary: ['biceps'], secondary: [], equipment: 'dumbbell', loadType: 'per_dumbbell' }),
    ];
    invalidateExerciseIndex();
    // 300 sessions over ~2 years (every 2–3 days), each planned the day before it happened.
    let day = addDays(T, -760);
    for (let i = 0; i < 300; i++) {
      scheduleWorkout({ date: day, title: 'Workout' });
      const w = 40 + (i % 40);
      logSession({ date: day, minutes: 45 + (i % 30), exercises: ids.map((id) => ({ id, sets: [{ w, r: 8, rir: 2 }, { w, r: 6, rir: 1 }] })) });
      day = addDays(day, i % 2 ? 2 : 3);
    }
    const time = (fn: () => unknown) => {
      fn(); // warm-up
      const t0 = performance.now();
      fn();
      return performance.now() - t0;
    };
    const ms = {
      progressAll: time(() => loadProgress({ ...DEFAULT_FILTERS, period: 'all' }, T, 0)),
      progress12w: time(() => loadProgress({ ...DEFAULT_FILTERS, period: '84' }, T, 0)),
      exerciseChartAll: time(() => comparableSeries(exerciseSeries(ids[0], { from: addDays(T, -800), to: T }))),
      muscleRange6m: time(() => muscleActivityRange(addDays(T, -181), T)),
      muscleOverview: time(() => muscleActivityOverview(T, 0)),
      adherenceAll: time(() => plannedWorkoutDays(addDays(T, -800), T)),
      coach: time(() => runCoach(gatherCoachData(T))),
    };
    if (process.env.FORGE_PRINT_TIMES) console.log(ms);
    const all = loadProgress({ ...DEFAULT_FILTERS, period: 'all' }, T, 0);
    expect(all.cur.workouts).toBe(300);
    expect(all.adherence.planned).toBe(300);
    expect(all.adherence.done).toBe(300);
    expect(all.consistency.trained).toBeGreaterThan(95);
    expect(all.bars.every((b) => b.minutes == null || (b.minutes >= 45 && b.minutes <= 75))).toBe(true);
    // Generous bounds for a shared CI machine (in-memory sql.js); typical runs are far below.
    for (const [k, v] of Object.entries(ms)) expect(v, k).toBeLessThan(1500);
  }, 120_000);
});
