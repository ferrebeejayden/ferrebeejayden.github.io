/** Plan adherence, consistency and session length for Progress (features/analytics/adherence.ts). */
import { describe, expect, it } from 'vitest';

import { addDays } from '@/core/dates';
import type { CoachPlannedDay } from '@/core/coach/types';
import type { PlannedWorkoutRow } from '@/db/repos/analytics';
import { adherenceByWeek, averageMinutes, bucketAdherence, classifyPlanned, consistency } from '@/features/analytics/adherence';

const T = '2026-12-03'; // Thursday
let n = 0;
const row = (date: string, o: Partial<PlannedWorkoutRow> = {}): PlannedWorkoutRow => ({
  id: `w${n++}`,
  date,
  status: 'planned',
  original_date: null,
  program_id: 'p1',
  title: null,
  template_name: 'Push',
  trained: 0,
  plan_active: 1,
  ...o,
});

describe('classifyPlanned', () => {
  it('done, missed (skipped included) and break, as the calendar shows them; days to come left out', () => {
    const rows = [
      row(addDays(T, -9), { status: 'completed' }),
      row(addDays(T, -8), { trained: 1 }),
      row(addDays(T, -7)),
      row(addDays(T, -6), { status: 'skipped' }),
      row(addDays(T, -5), { status: 'rescheduled' }),
      row(addDays(T, -4), { original_date: addDays(T, -5) }),
      row(addDays(T, -3)),
      row(T),
      row(addDays(T, 1)),
    ];
    const days = classifyPlanned(rows, T, [{ from: addDays(T, -3), to: addDays(T, -3) }]);
    expect(days.map((d) => d.status)).toEqual(['done', 'done', 'missed', 'missed', 'missed', 'missed', 'break']);
    expect(days.map((d) => !!d.skipped)).toEqual([false, false, false, true, false, false, false]);
    expect(days.map((d) => !!d.moved)).toEqual([false, false, false, false, true, true, false]);
    expect(days[0].title).toBe('Push');
  });

  it('today counts once it is done', () => {
    expect(classifyPlanned([row(T, { trained: 1 })], T).map((d) => d.status)).toEqual(['done']);
  });

  it('a moved workout is judged on its new day: done when trained then, missed when not', () => {
    const [done] = classifyPlanned([row(addDays(T, -2), { original_date: addDays(T, -3), trained: 1 })], T);
    expect(done).toMatchObject({ status: 'done', moved: true });
    const [missed] = classifyPlanned([row(addDays(T, -2), { original_date: addDays(T, -3) })], T);
    expect(missed).toMatchObject({ status: 'missed', moved: true });
    // Moved back to its first day: an ordinary planned day again.
    expect(classifyPlanned([row(addDays(T, -2), { original_date: addDays(T, -2) })], T)[0].moved).toBeUndefined();
  });

  it('a skipped workout that was trained anyway is done, not skipped', () => {
    const [d] = classifyPlanned([row(addDays(T, -2), { status: 'skipped', trained: 1 })], T);
    expect(d.status).toBe('done');
    expect(d.skipped).toBeUndefined();
  });

  it('flags workouts of a plan that is no longer active', () => {
    expect(classifyPlanned([row(addDays(T, -2), { plan_active: 0 })], T)[0].inactive).toBe(true);
    expect(classifyPlanned([row(addDays(T, -2))], T)[0].inactive).toBeUndefined();
  });

  it('an ongoing break covers every day from its start', () => {
    expect(classifyPlanned([row(addDays(T, -1))], T, [{ from: addDays(T, -10), to: null }])[0].status).toBe('break');
  });
});

describe('adherenceByWeek', () => {
  it('planned vs done per week; moved counted on the new day, skipped as missed, break days left out; empty weeks kept', () => {
    // Weeks starting Monday: 16 Nov, 23 Nov, 30 Nov.
    const days: CoachPlannedDay[] = [
      { date: '2026-11-16', status: 'done' as const },
      { date: '2026-11-18', status: 'missed' as const, skipped: true },
      { date: '2026-11-30', status: 'done' as const, moved: true },
      { date: '2026-12-01', status: 'missed' as const, moved: true },
      { date: '2026-12-02', status: 'break' as const },
    ].map((d) => ({ ...d, programId: null, title: 'W' }));
    const a = adherenceByWeek(days, '2026-11-16', T, 0);
    expect(a.weeks.map((w) => [w.key, w.planned, w.done])).toEqual([
      ['2026-11-16', 2, 1],
      ['2026-11-23', 0, 0],
      ['2026-11-30', 2, 1],
    ]);
    expect(a).toMatchObject({ planned: 4, done: 2, missed: 2, moved: 2, skipped: 1, excused: 1 });
    expect(a.pct).toBeCloseTo(2 / 4);
  });

  it('nothing planned → no percentage', () => {
    expect(adherenceByWeek([], '2026-11-16', T).pct).toBeNull();
  });

  it('groups weeks by month on long ranges', () => {
    const weeks = [
      { key: '2026-10-26', label: '', planned: 3, done: 2 },
      { key: '2026-11-02', label: '', planned: 3, done: 3 },
      { key: '2026-11-09', label: '', planned: 2, done: 1 },
    ];
    expect(bucketAdherence(weeks, 'month').map((w) => [w.label, w.planned, w.done])).toEqual([
      ['Oct', 3, 2],
      ['Nov', 5, 4],
    ]);
  });
});

describe('consistency', () => {
  const w = (...xs: number[]) => xs.map((workouts) => ({ workouts }));
  it('weeks trained, longest and current run', () => {
    expect(consistency(w(1, 2, 0, 1, 1, 1, 0))).toEqual({ trained: 5, total: 7, longestRun: 3, currentRun: 3 });
  });
  it('a finished week without a workout ends the run', () => {
    expect(consistency(w(1, 1, 0), false).currentRun).toBe(0);
  });
  it('empty', () => {
    expect(consistency([])).toEqual({ trained: 0, total: 0, longestRun: 0, currentRun: 0 });
  });
});

describe('averageMinutes', () => {
  it('only timed workouts count', () => {
    expect(averageMinutes([{ timedWorkouts: 2, timedSeconds: 7200 }, { timedWorkouts: 1, timedSeconds: 1800 }, {}])).toBe(50);
    expect(averageMinutes([{ timedWorkouts: 0, timedSeconds: 0 }])).toBeNull();
  });
});
