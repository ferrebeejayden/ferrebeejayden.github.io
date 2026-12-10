import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, startOfDayMs } from '@/core/dates';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { muscleSetsByDay } from '@/db/repos/analytics';
import { getExercise, invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { activityBucket, ACTIVITY_BUCKETS, countSets, DETAIL_WEEKS, muscleActivityDetail, muscleActivityOverview, muscleActivityRange } from '@/db/repos/muscleActivity';

import { freshDb } from './helpers/db';
import { logSession, type TestSet } from './helpers/training';

const TODAY = '2026-03-18'; // a Wednesday; weeks start on Monday (0)
const BENCH = 'bench-press-barbell';
const SQUAT = 'back-squat-barbell';

const hard = (w: number, n: number): TestSet[] => Array.from({ length: n }, () => ({ w, r: 5, rir: 2 }));

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
});

describe('muscle activity on a real database', () => {
  it('uses library exercises with the expected muscle roles', () => {
    const bench = getExercise(BENCH)!;
    expect(bench.primary).toContain('chest');
    expect(bench.secondary).toContain('triceps');
    const squat = getExercise(SQUAT)!;
    expect(squat.primary).not.toContain('chest');
    expect(squat.secondary).not.toContain('chest');
  });

  function seed() {
    // Saved oldest first, as they would be logged (PRs are detected against earlier sessions).
    // Long ago: outside every window.
    logSession({ date: '2025-10-01', exercises: [{ id: BENCH, sets: hard(70, 5) }] });
    // Inside 12 weeks but outside 4: 3 sets.
    logSession({ date: '2026-01-05', exercises: [{ id: BENCH, sets: hard(75, 3) }] });
    // Four weeks ago (still inside the 28 days to today): 2 sets.
    logSession({ date: '2026-02-20', exercises: [{ id: BENCH, sets: hard(77.5, 2) }] });
    // Last week: 4 hard sets.
    logSession({ date: '2026-03-10', exercises: [{ id: BENCH, sets: hard(80, 4) }] });
    // This week (Mon): 3 hard sets + a warm-up + an easy set (RIR 6, not hard).
    logSession({ date: '2026-03-16', exercises: [{ id: BENCH, sets: [{ w: 40, r: 10, type: 'warmup' }, ...hard(82.5, 3), { w: 50, r: 10, rir: 6 }] }, { id: SQUAT, sets: hard(100, 3) }] });
  }

  it('summarises every muscle for the map: this week, 4-week average and last trained', () => {
    seed();
    const o = muscleActivityOverview(TODAY, 0);
    const chest = o.get('chest')!;
    expect(chest.thisWeek).toBe(3);
    expect(chest.weeklyAvg).toBeCloseTo((3 + 4 + 2) / 4, 6);
    expect(chest.lastTrainedAt).toBe(startOfDayMs('2026-03-16') + 18 * 3600000);
    // Assisting sets count half.
    expect(o.get('triceps')!.thisWeek).toBe(1.5);
    expect(o.get('quads')!.thisWeek).toBe(3);
    // Untrained muscles are present with zeros.
    expect(o.get('neck')).toEqual({ muscle: 'neck', thisWeek: 0, weeklyAvg: 0, lastTrainedAt: null, thisWeekDirect: 0, thisWeekSecondary: 0, directAvg: 0, secondaryAvg: 0 });
    expect(o.size).toBeGreaterThanOrEqual(19);
  });

  it('keeps direct and assisting sets apart for the direct/assisting toggle', () => {
    seed();
    const o = muscleActivityOverview(TODAY, 0);
    expect(o.get('chest')).toMatchObject({ thisWeekDirect: 3, thisWeekSecondary: 0, directAvg: (3 + 4 + 2) / 4, secondaryAvg: 0 });
    // Triceps only assisted on bench: 3 sets this week, counted ½ in the combined figure.
    expect(o.get('triceps')).toMatchObject({ thisWeekDirect: 0, thisWeekSecondary: 3, thisWeek: 1.5 });
    expect(countSets(4, 3, 'effective')).toBe(5.5);
    expect(countSets(4, 3, 'direct')).toBe(4);
    expect(countSets(4, 3, 'secondary')).toBe(3);
  });

  it('averages any date range per week (the 12-week, 6-month and custom ranges)', () => {
    seed();
    // 28 days to today: the same figure as the 4-week overview.
    const r4 = muscleActivityRange(addDays(TODAY, -27), TODAY);
    expect(r4.weeks).toBe(4);
    expect(r4.byMuscle.get('chest')!.direct).toBeCloseTo(muscleActivityOverview(TODAY, 0).get('chest')!.directAvg, 6);
    // 12 weeks: every chest set, over 12.
    const r12 = muscleActivityRange(addDays(TODAY, -83), TODAY);
    expect(r12.byMuscle.get('chest')!.direct).toBeCloseTo((3 + 4 + 2 + 3) / 12, 6);
    // Reversed dates are put in order; empty ranges are zeros.
    expect(muscleActivityRange(TODAY, addDays(TODAY, -27)).byMuscle.get('chest')!.direct).toBeCloseTo(r4.byMuscle.get('chest')!.direct, 6);
    expect(muscleActivityRange('2020-01-01', '2020-01-07').byMuscle.get('chest')).toEqual({ direct: 0, secondary: 0 });
  });

  it('gives one muscle its weekly sets, frequency, exercises, records and trend', () => {
    seed();
    const d = muscleActivityDetail('chest', TODAY, 0);
    expect(d.weeks).toHaveLength(DETAIL_WEEKS);
    expect(d.weeks[DETAIL_WEEKS - 1].week).toBe('2026-03-16');
    expect(d.thisWeek).toMatchObject({ direct: 3, secondary: 0, effective: 3 });
    expect(d.weeks[DETAIL_WEEKS - 2]).toMatchObject({ week: '2026-03-09', direct: 4 });
    expect(d.weeks.reduce((n, w) => n + w.direct, 0)).toBe(3 + 4 + 2 + 3);
    // Days trained: 3 in the last 28 days, 4 in the last 84.
    expect(d.daysPerWeek4).toBeCloseTo(3 / 4, 6);
    expect(d.daysPerWeek12).toBeCloseTo(4 / 12, 6);
    expect(d.exercises).toEqual([expect.objectContaining({ exerciseId: BENCH, role: 'primary', sets: 12, days: 4 })]);
    expect(d.prs.length).toBeGreaterThan(0);
    expect(d.prs.every((p) => p.exercise_id === BENCH && p.achieved_at >= startOfDayMs('2025-12-24'))).toBe(true);
    expect(d.trend).not.toBeNull();
    expect(d.trend!.exerciseId).toBe(BENCH);
    expect(d.trend!.points).toHaveLength(4);
    expect(d.trend!.last).toBeGreaterThan(d.trend!.first);
    expect(d.daysSince).toBe(2);
  });

  it('keeps assisting work apart from main-mover work', () => {
    seed();
    const d = muscleActivityDetail('triceps', TODAY, 0);
    expect(d.thisWeek).toMatchObject({ direct: 0, secondary: 3, effective: 1.5 });
    expect(d.daysPerWeek4).toBe(0);
    expect(d.anyDaysPerWeek4).toBeCloseTo(3 / 4, 6);
    expect(d.exercises[0]).toMatchObject({ exerciseId: BENCH, role: 'secondary' });
    // No main-mover exercise, so no strength trend; never a main mover, so never "last trained".
    expect(d.trend).toBeNull();
    expect(d.lastTrainedAt).toBeNull();
    expect(d.daysSince).toBeNull();
  });

  it('returns an empty detail for a muscle with no logged sets', () => {
    seed();
    const d = muscleActivityDetail('neck', TODAY, 0);
    expect(d.weeks.every((w) => w.effective === 0)).toBe(true);
    expect(d.exercises).toEqual([]);
    expect(d.prs).toEqual([]);
    expect(d.trend).toBeNull();
  });

  it('follows the week-start preference', () => {
    seed();
    // Weeks starting on Sunday (6): this week began on Sunday 15 March, so it includes Monday's sets.
    const d = muscleActivityDetail('chest', TODAY, 6);
    expect(d.weeks[DETAIL_WEEKS - 1].week).toBe('2026-03-15');
    expect(d.thisWeek.direct).toBe(3);
  });

  it('limits the per-day rows to the muscles asked for', () => {
    seed();
    const rows = muscleSetsByDay({ from: '2026-03-01', to: TODAY }, ['chest']);
    expect(new Set(rows.map((r) => r.muscle))).toEqual(new Set(['chest']));
    expect(rows.reduce((n, r) => n + r.sets, 0)).toBe(7);
  });

  it('works on an empty database', () => {
    const o = muscleActivityOverview(TODAY, 0);
    expect([...o.values()].every((m) => m.thisWeek === 0 && m.weeklyAvg === 0 && m.lastTrainedAt === null)).toBe(true);
    expect(muscleActivityDetail('chest', TODAY).exercises).toEqual([]);
  });
});

describe('activity legend buckets', () => {
  it('puts each number of weekly sets in one worded bucket', () => {
    expect([0, 0.5, 4.5, 5, 9.5, 10, 19.5, 20, 40].map(activityBucket)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(activityBucket(Number.NaN)).toBe(0);
    expect(ACTIVITY_BUCKETS.map((b) => b.label)).toEqual(['None', 'Under 5 sets', '5–9 sets', '10–19 sets', '20 or more']);
  });
});
