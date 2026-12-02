import { describe, expect, it } from 'vitest';

import { baseline, loadRatio, median } from '@/core/health/baseline';
import { cardioKcalEstimate, cardioMet, speedKmh } from '@/core/health/cardio';
import { adherence, scheduleLabel, streak } from '@/core/health/habits';
import { quickAddMl } from '@/core/health/hydration';
import { atMinutes, consistencyLabel, nightFromClock, sleepStats, summarizeSleepSamples, unionMinutes } from '@/core/health/sleep';
import { formatClockMin, parseClock, toHm } from '@/core/health/time';
import { rollingAverage, weeklyRate, weightSummary } from '@/core/health/weight';
import { addDays, dayKey, WEEKDAY_SHORT } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import { CARDIO_METS, netMetKcal } from '@/core/nutrition/energy';

const H = 3600000;

describe('sleep math', () => {
  it('handles bedtimes before and after midnight', () => {
    const n = nightFromClock('2026-12-02', 23 * 60 + 30, 7 * 60);
    expect(n.durationMin).toBe(450);
    expect(dayKey(n.bedAt)).toBe('2026-12-01');
    expect(dayKey(n.wakeAt)).toBe('2026-12-02');
    const late = nightFromClock('2026-12-02', 60, 8 * 60);
    expect(late.durationMin).toBe(420);
    expect(dayKey(late.bedAt)).toBe('2026-12-02');
  });
  it('averages vs goal and bedtime consistency across midnight', () => {
    const nights = [
      { date: '2026-11-28', bedAt: atMinutes('2026-11-27', 23 * 60 + 30), wakeAt: atMinutes('2026-11-28', 7 * 60), durationMin: 450, quality: 4 },
      { date: '2026-11-29', bedAt: atMinutes('2026-11-29', 30), wakeAt: atMinutes('2026-11-29', 8 * 60 + 30), durationMin: 480, quality: 3 },
      { date: '2026-11-30', bedAt: atMinutes('2026-11-29', 23 * 60 + 45), wakeAt: atMinutes('2026-11-30', 7 * 60 + 15), durationMin: 450, quality: null },
    ];
    const s = sleepStats(nights, 480);
    expect(s.avgMin).toBe(460);
    expect(s.goalMetPct).toBeCloseTo(1 / 3, 6);
    expect(s.avgDebtMin).toBe(20);
    // 23:30, 00:30, 23:45 → mean 23:55 (not ~16:00, which a naive mean would give)
    expect(s.avgBedMin).toBe(23 * 60 + 55);
    expect(s.bedtimeSdMin).toBeLessThan(40);
    expect(consistencyLabel(s.bedtimeSdMin)).toBe('Fairly consistent');
    expect(s.avgQuality).toBe(3.5);
  });
  it('summarises overlapping stage samples into sessions', () => {
    const t0 = Date.UTC(2026, 11, 1, 23);
    const sessions = summarizeSleepSamples([
      { start: t0, end: t0 + 8 * H, stage: 'in_bed' },
      { start: t0 + 0.25 * H, end: t0 + 2 * H, stage: 'light' },
      { start: t0 + 2 * H, end: t0 + 3 * H, stage: 'deep' },
      { start: t0 + 3 * H, end: t0 + 3.5 * H, stage: 'awake' },
      { start: t0 + 3.5 * H, end: t0 + 5 * H, stage: 'rem' },
      { start: t0 + 5 * H, end: t0 + 7.5 * H, stage: 'light' },
      // a second device reporting the same deep block: counted once
      { start: t0 + 2 * H, end: t0 + 3 * H, stage: 'deep' },
      // afternoon nap, separate session
      { start: t0 + 15 * H, end: t0 + 16 * H, stage: 'asleep' },
    ]);
    expect(sessions).toHaveLength(2);
    expect(sessions[0].asleepMin).toBe(405);
    expect(sessions[0].deepMin).toBe(60);
    expect(sessions[0].remMin).toBe(90);
    expect(sessions[0].awakeMin).toBe(30);
    expect(sessions[0].inBedMin).toBe(480);
    expect(sessions[1]).toMatchObject({ asleepMin: 60, staged: false, deepMin: null });
    expect(
      unionMinutes([
        { start: 0, end: H },
        { start: 0.5 * H, end: 2 * H },
      ]),
    ).toBe(120);
  });
});

describe('clock parsing', () => {
  it('parses common formats', () => {
    expect(parseClock('23:30')).toBe(1410);
    expect(parseClock('11:30 pm')).toBe(1410);
    expect(parseClock('12am')).toBe(0);
    expect(parseClock('12:15 PM')).toBe(735);
    expect(parseClock('7')).toBe(420);
    expect(parseClock('0730')).toBe(450);
    expect(parseClock('25:00')).toBeNull();
    expect(parseClock('13pm')).toBeNull();
    expect(parseClock('abc')).toBeNull();
    expect(formatClockMin(1410)).toBe('11:30 PM');
    expect(formatClockMin(-30)).toBe('11:30 PM');
    expect(toHm(450)).toBe('07:30');
  });
});

describe('habit streaks', () => {
  const daily = { target: 1, days: [] as number[] };
  const today = '2026-12-02'; // Wednesday
  it('counts consecutive scheduled days and keeps today open', () => {
    const v = new Map([
      ['2026-11-28', 1],
      ['2026-11-29', 1],
      ['2026-11-30', 1],
      ['2026-12-01', 1],
    ]);
    expect(streak(daily, v, today)).toEqual({ current: 4, longest: 4 });
    v.set(today, 1);
    expect(streak(daily, v, today).current).toBe(5);
  });
  it('a missed scheduled day breaks the streak; unscheduled days do not', () => {
    const mwf = { target: 1, days: [0, 2, 4] };
    // Mon 23, Wed 25, Fri 27, Mon 30 done; Tue/Thu/Sat/Sun unscheduled
    const v = new Map([
      ['2026-11-23', 1],
      ['2026-11-25', 1],
      ['2026-11-27', 1],
      ['2026-11-30', 1],
    ]);
    expect(streak(mwf, v, today)).toEqual({ current: 4, longest: 4 });
    v.delete('2026-11-25');
    expect(streak(mwf, v, today)).toEqual({ current: 2, longest: 2 });
  });
  it('respects targets above 1 and computes adherence', () => {
    const h = { target: 3, days: [] as number[] };
    const v = new Map([
      ['2026-11-30', 3],
      ['2026-12-01', 2],
    ]);
    expect(streak(h, v, today).current).toBe(0);
    expect(adherence(h, v, '2026-11-30', today, today)).toEqual({ done: 1, scheduled: 2, pct: 0.5 });
  });
  it('labels schedules', () => {
    expect(scheduleLabel([0, 1, 2, 3, 4], WEEKDAY_SHORT)).toBe('Weekdays');
    expect(scheduleLabel([], WEEKDAY_SHORT)).toBe('Every day');
    expect(scheduleLabel([0, 2], WEEKDAY_SHORT)).toBe('Mon, Wed');
  });
});

describe('weight summaries', () => {
  const start = '2026-11-01';
  const w = Array.from({ length: 28 }, (_, i) => ({ date: addDays(start, i), kg: 80 - i * 0.05 + (i % 2 ? 0.3 : -0.3) }));
  it('7-day rolling average and weekly rate from trend', () => {
    const ra = rollingAverage(w);
    expect(ra[6].n).toBe(7);
    expect(ra[6].avg).toBeCloseTo(w.slice(0, 7).reduce((a, x) => a + x.kg, 0) / 7, 6);
    const rate = weeklyRate(trendWeight(w), 14);
    expect(rate).toBeLessThan(0);
    expect(rate!).toBeGreaterThan(-0.6);
    expect(weeklyRate(trendWeight(w.slice(0, 3)))).toBeNull();
  });
  it('summary carries the trend to today', () => {
    const s = weightSummary(w, '2026-12-02');
    expect(s.latestDate).toBe('2026-11-28');
    expect(s.points[s.points.length - 1].date).toBe('2026-12-02');
    expect(s.trendKg).not.toBeNull();
    expect(weightSummary([], '2026-12-02').latestKg).toBeNull();
  });
});

describe('cardio estimates', () => {
  it('falls back to table METs and uses ACSM equations with speed + grade', () => {
    expect(cardioMet('rowing')).toBe(CARDIO_METS.rowing);
    const flat = cardioMet('walking', { speedKmh: 5 });
    const hill = cardioMet('incline_walk', { speedKmh: 5, inclinePct: 12 });
    expect(flat).toBeCloseTo((0.1 * 83.333 + 3.5) / 3.5, 2);
    expect(hill).toBeGreaterThan(flat * 1.8);
    expect(cardioMet('running', { speedKmh: 10 })).toBeCloseTo((0.2 * 166.667 + 3.5) / 3.5, 2);
  });
  it('kcal estimate is net of resting', () => {
    expect(cardioKcalEstimate({ activity: 'cycling', weightKg: 80, durationSec: 1800 })).toBe(Math.round(netMetKcal(7.5, 80, 30)));
    expect(speedKmh(5000, 1800)).toBe(10);
    expect(speedKmh(null, 1800)).toBeNull();
  });
});

describe('baselines', () => {
  it('median / baseline / load ratio', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(baseline([60, 61], 5)).toBeNull();
    expect(baseline([60, 61, 59, 62, 58])).toBe(60);
    expect(loadRatio(30, 140)).toBeCloseTo(30 / 15, 6);
    expect(loadRatio(10, 10)).toBeNull();
  });
  it('quick-add presets follow the fluid unit', () => {
    expect(quickAddMl('ml').map((x) => x.ml)).toEqual([250, 500, 750]);
    expect(quickAddMl('oz')[0].label).toBe('8 oz');
    expect(quickAddMl('oz')[0].ml).toBeCloseTo(236.6, 1);
  });
});
