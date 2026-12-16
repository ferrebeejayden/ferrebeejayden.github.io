/**
 * Step statistics (HH-12): calendar week / month / 90-day averages over days with data, days at
 * goal against the goal in force that day, weekly and monthly buckets, and the walking-time
 * estimate. Expected numbers are worked out by hand in the comments.
 */
import { describe, expect, it } from 'vitest';

import { addDays, range } from '@/core/dates';
import { DEFAULT_STEPS_PER_MIN, monthlyBuckets, periodStats, seriesStart, stepAverages, walkingMinutesEstimate, weeklyBuckets, type StepDay } from '@/core/health/steps';

/** 2026-12-16 is a Wednesday. */
const T = '2026-12-16';
const flat = (n: number | null) => () => n;

function series(from: string, to: string, f: (d: string, i: number) => number | null): StepDay[] {
  return range(from, to).map((date, i) => ({ date, steps: f(date, i) }));
}

describe('periodStats', () => {
  it('averages over days with data only and counts days at goal', () => {
    const s: StepDay[] = [
      { date: '2026-12-10', steps: 4000 },
      { date: '2026-12-11', steps: null },
      { date: '2026-12-12', steps: 10000 },
      { date: '2026-12-13', steps: 8000 },
    ];
    const p = periodStats(s, '2026-12-10', '2026-12-13', flat(8000));
    // (4000 + 10000 + 8000) / 3 = 7333.3; 10000 and 8000 reach 8000.
    expect(p.days).toBe(4);
    expect(p.daysWithData).toBe(3);
    expect(p.total).toBe(22000);
    expect(p.avgPerDay).toBeCloseTo(7333.33, 1);
    expect(p.daysAtGoal).toBe(2);
  });

  it('has no average with no data (not zero)', () => {
    const p = periodStats([{ date: T, steps: null }], T, T, flat(8000));
    expect(p.avgPerDay).toBeNull();
    expect(p.daysWithData).toBe(0);
    expect(p.daysAtGoal).toBe(0);
  });

  it('judges each day against the goal in force that day', () => {
    const s: StepDay[] = [
      { date: '2026-12-01', steps: 9000 },
      { date: '2026-12-02', steps: 9000 },
    ];
    // Goal was 10,000 until 2 December, then 8,000.
    const goalFor = (d: string) => (d < '2026-12-02' ? 10000 : 8000);
    expect(periodStats(s, '2026-12-01', '2026-12-02', goalFor).daysAtGoal).toBe(1);
    // A missing or zero goal never counts as reached.
    expect(periodStats(s, '2026-12-01', '2026-12-02', flat(null)).daysAtGoal).toBe(0);
    expect(periodStats(s, '2026-12-01', '2026-12-02', flat(0)).daysAtGoal).toBe(0);
  });

  it('ignores days outside the period', () => {
    const s = series('2026-12-01', '2026-12-20', () => 1000);
    const p = periodStats(s, '2026-12-05', '2026-12-07', flat(500));
    expect(p.total).toBe(3000);
    expect(p.days).toBe(3);
  });
});

describe('stepAverages', () => {
  // Every day steps = 1000 × day of month, 90+ days back.
  const s = series(addDays(T, -120), T, (d) => 1000 * Number(d.slice(8)));

  it('uses the calendar week from the chosen first day', () => {
    // Monday start: 14, 15, 16 December → (14 + 15 + 16) / 3 × 1000 = 15000.
    const mon = stepAverages(s, T, 0, flat(1));
    expect(mon.week.from).toBe('2026-12-14');
    expect(mon.week.daysWithData).toBe(3);
    expect(mon.week.avgPerDay).toBe(15000);
    // Sunday start: 13 … 16 December → (13 + 14 + 15 + 16) / 4 × 1000 = 14500.
    const sun = stepAverages(s, T, 6, flat(1));
    expect(sun.week.from).toBe('2026-12-13');
    expect(sun.week.avgPerDay).toBe(14500);
  });

  it('uses the calendar month so far and the last 90 days', () => {
    const a = stepAverages(s, T, 0, flat(1));
    // 1 … 16 December: sum 1..16 = 136 → 136000 / 16 = 8500.
    expect(a.month.from).toBe('2026-12-01');
    expect(a.month.avgPerDay).toBe(8500);
    expect(a.last90.from).toBe('2026-09-18');
    expect(a.last90.days).toBe(90);
    expect(a.last90.daysWithData).toBe(90);
  });
});

describe('weekly and monthly buckets', () => {
  it('gives 12 calendar weeks, oldest first, the last one up to today', () => {
    const s = series(addDays(T, -100), T, () => 7000);
    const w = weeklyBuckets(s, T, 0, 12, flat(7000));
    expect(w).toHaveLength(12);
    expect(w[11].from).toBe('2026-12-14');
    expect(w[11].to).toBe(T);
    expect(w[11].days).toBe(3);
    // 11 weeks before 14 December.
    expect(w[0].from).toBe('2026-09-28');
    expect(w[0].to).toBe('2026-10-04');
    expect(w[0].label).toBe('28 Sep');
    expect(w.every((b) => b.avgPerDay === 7000)).toBe(true);
    expect(w[0].daysAtGoal).toBe(7);
  });

  it('gives 12 calendar months, short months and gaps included', () => {
    // Only February 2026 has data: 3000 a day on its 28 days.
    const s = series('2025-12-01', T, (d) => (d.startsWith('2026-02') ? 3000 : null));
    const m = monthlyBuckets(s, T, 12, flat(10000));
    expect(m.map((b) => b.label)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(m[1].from).toBe('2026-02-01');
    expect(m[1].to).toBe('2026-02-28');
    expect(m[1].daysWithData).toBe(28);
    expect(m[1].avgPerDay).toBe(3000);
    expect(m[0].avgPerDay).toBeNull();
    expect(m[11].to).toBe(T);
    expect(m[11].days).toBe(16);
  });

  it('asks for a series long enough for every view', () => {
    // 12 months back from December 2026 starts on 1 January 2026, earlier than 12 weeks or 90 days.
    expect(seriesStart(T, 0, 12, 12)).toBe('2026-01-01');
    // With one month, 90 days back (18 September) is the earliest.
    expect(seriesStart(T, 0, 1, 1)).toBe('2026-09-18');
  });
});

describe('walking time estimate', () => {
  it('divides steps by an assumed pace and rounds to minutes', () => {
    expect(DEFAULT_STEPS_PER_MIN).toBe(100);
    expect(walkingMinutesEstimate(8450)).toBe(85);
    expect(walkingMinutesEstimate(8449)).toBe(84);
    expect(walkingMinutesEstimate(6000, 120)).toBe(50);
  });

  it('gives nothing without steps or a sensible pace', () => {
    expect(walkingMinutesEstimate(null)).toBeNull();
    expect(walkingMinutesEstimate(0)).toBeNull();
    expect(walkingMinutesEstimate(-5)).toBeNull();
    expect(walkingMinutesEstimate(Number.NaN)).toBeNull();
    expect(walkingMinutesEstimate(5000, 0)).toBeNull();
  });
});
