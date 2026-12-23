/**
 * Daily series and monthly averages for water and sleep (1.8): a day with nothing logged is "no
 * data", never 0, so it is left out of every average and drawn as a marker, not a zero-height bar.
 * Also: a night that starts before midnight is filed under the wake-up date, and the Weight screen's
 * one sentence on daily fluctuation vs the trend.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { dayKey, type DayKey } from '@/core/dates';
import { averageOver, dailySeries, monthlyAverages, monthsStart } from '@/core/health/periods';
import { atMinutes, nightFromClock, sleepDateFor } from '@/core/health/sleep';
import { fluctuationNote } from '@/core/health/weight';
import { logSleep, logWater, sleepNights, waterTotals } from '@/db/repos/health';

import { freshDb } from './helpers/db';

describe('daily series', () => {
  it('keeps every day, with null where nothing was logged (and for 0 or junk by default)', () => {
    const v = new Map<DayKey, number>([
      ['2026-03-01', 1500],
      ['2026-03-03', 0],
      ['2026-03-04', Number.NaN],
    ]);
    expect(dailySeries('2026-03-01', '2026-03-04', v)).toEqual([
      { date: '2026-03-01', value: 1500 },
      { date: '2026-03-02', value: null },
      { date: '2026-03-03', value: null },
      { date: '2026-03-04', value: null },
    ]);
    // A caller can count zeros when they are real values.
    expect(dailySeries('2026-03-03', '2026-03-03', v, (x) => x >= 0)).toEqual([{ date: '2026-03-03', value: 0 }]);
  });

  it('averages over days with data only: a missing day never counts as 0', () => {
    const s = dailySeries('2026-03-01', '2026-03-10', new Map([['2026-03-02', 2000], ['2026-03-05', 1000]] as [DayKey, number][]));
    expect(averageOver(s, '2026-03-01', '2026-03-10')).toEqual({ avg: 1500, daysWithData: 2 });
    expect(averageOver(s, '2026-03-06', '2026-03-10')).toEqual({ avg: null, daysWithData: 0 });
  });
});

describe('monthly averages', () => {
  it('gives the last 12 calendar months, oldest first, the current one up to today', () => {
    const today = '2026-12-23';
    const start = monthsStart(today);
    expect(start).toBe('2026-01-01');
    const values = new Map<DayKey, number>([
      ['2026-01-10', 2000],
      ['2026-01-11', 1000],
      ['2026-06-30', 3000],
      ['2026-12-23', 500],
      ['2026-12-24', 9999], // tomorrow: never counted
    ]);
    const m = monthlyAverages(dailySeries(start, today, values), today);
    expect(m).toHaveLength(12);
    expect(m.map((x) => x.label)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(m[0]).toEqual({ from: '2026-01-01', to: '2026-01-31', label: 'Jan', daysWithData: 2, avg: 1500 });
    expect(m[1]).toMatchObject({ from: '2026-02-01', to: '2026-02-28', daysWithData: 0, avg: null });
    expect(m[5]).toMatchObject({ to: '2026-06-30', daysWithData: 1, avg: 3000 });
    expect(m[11]).toEqual({ from: '2026-12-01', to: today, label: 'Dec', daysWithData: 1, avg: 500 });
  });

  it('crosses the year boundary', () => {
    const m = monthlyAverages([], '2026-02-10', 3);
    expect(m.map((x) => [x.from, x.to])).toEqual([
      ['2025-12-01', '2025-12-31'],
      ['2026-01-01', '2026-01-31'],
      ['2026-02-01', '2026-02-10'],
    ]);
    expect(m.every((x) => x.avg == null && x.daysWithData === 0)).toBe(true);
  });
});

describe('water and sleep from the database', () => {
  const T = '2026-12-23';
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${T}T12:00:00`));
  });
  afterAll(() => vi.useRealTimers());
  beforeEach(async () => {
    await freshDb();
  });

  it('a month of water averages only the days with drinks logged', () => {
    logWater({ amountMl: 1000, at: atMinutes('2026-11-02', 9 * 60) });
    logWater({ amountMl: 1000, at: atMinutes('2026-11-02', 15 * 60) });
    logWater({ amountMl: 1000, at: atMinutes('2026-11-20', 9 * 60) });
    const from = monthsStart(T);
    const m = monthlyAverages(dailySeries(from, T, waterTotals(from, T)), T);
    expect(m[10]).toMatchObject({ label: 'Nov', daysWithData: 2, avg: 1500 });
    expect(m[11]).toMatchObject({ label: 'Dec', daysWithData: 0, avg: null });
  });

  it('files a night that starts before midnight under the wake-up date', () => {
    // 23:30 on the 21st to 07:00 on the 22nd.
    const n = nightFromClock('2026-12-22', 23 * 60 + 30, 7 * 60);
    expect(dayKey(n.bedAt)).toBe('2026-12-21');
    expect(sleepDateFor(n.wakeAt)).toBe('2026-12-22');
    expect(n.durationMin).toBe(450);
    logSleep({ bedAt: n.bedAt, wakeAt: n.wakeAt });
    const nights = sleepNights('2026-12-21', '2026-12-22');
    expect(nights.map((x) => [x.date, x.durationMin])).toEqual([['2026-12-22', 450]]);
  });

  it('a night with only a nap, or nothing, is missing from the averages, never 0', () => {
    const night = (wake: DayKey, min: number) => {
      const wakeAt = atMinutes(wake, 7 * 60);
      logSleep({ bedAt: wakeAt - min * 60_000, wakeAt });
    };
    night('2026-12-01', 480);
    night('2026-12-03', 420);
    // A nap on the 2nd: that date has no night.
    logSleep({ bedAt: atMinutes('2026-12-02', 14 * 60), wakeAt: atMinutes('2026-12-02', 14 * 60 + 40), isNap: true });
    const from = monthsStart(T);
    const nights = sleepNights(from, T);
    expect(nights.find((x) => x.date === '2026-12-02')?.durationMin ?? 0).toBe(0);
    const by = new Map(nights.map((x) => [x.date, x.durationMin]));
    const series = dailySeries(from, T, by);
    expect(series.find((x) => x.date === '2026-12-02')?.value).toBeNull();
    expect(monthlyAverages(series, T)[11]).toMatchObject({ daysWithData: 2, avg: 450 });
  });
});

describe('weight: daily fluctuation vs the trend', () => {
  const kg = (v: number) => `${v.toFixed(1)} kg`;
  it('says how far the latest weigh-in is from the trend, and that the gap is normal', () => {
    expect(fluctuationNote(81.4, 80.8, kg)).toBe('Your latest weigh-in is 0.6 kg above your trend: normal day-to-day fluctuation (water, salt, food, timing). The trend shows the direction.');
    expect(fluctuationNote(80.1, 80.8, kg)).toMatch(/^Your latest weigh-in is 0\.7 kg below your trend/);
    expect(fluctuationNote(80.82, 80.8, kg)).toMatch(/is on your trend/);
  });

  it('before there is a trend, explains what the trend will do; nothing without a weigh-in', () => {
    expect(fluctuationNote(80, null, kg)).toMatch(/After 5 weigh-ins a trend smooths that out/);
    expect(fluctuationNote(null, 80, kg)).toBeNull();
  });

  it('never estimates body fat', () => {
    for (const t of [fluctuationNote(81.4, 80.8, kg), fluctuationNote(80, null, kg)]) expect(t).not.toMatch(/body fat|fat loss|% fat/i);
  });
});
