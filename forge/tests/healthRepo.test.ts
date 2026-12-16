import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { addDays, today } from '@/core/dates';
import { atMinutes as atMinutesSafe, nightFromClock } from '@/core/health/sleep';
import { db, setDb } from '@/db/driver';
import { insert } from '@/db/helpers';
import { migrate } from '@/db/migrations';
import { logMeasurement } from '@/db/repos/body';
import {
  deleteCheckin,
  effectiveMetric,
  getCheckin,
  habitsForDay,
  habitStats,
  incrementHabit,
  listCardio,
  listSleep,
  logSleep,
  logSupplement,
  logWater,
  readinessFor,
  saveCardio,
  saveCheckin,
  saveHabit,
  saveSupplement,
  setHabitValue,
  setManualSteps,
  sleepForDate,
  sleepNights,
  stepsSeries,
  supplementsForDay,
  todayReadiness,
  todaySummary,
  undoLastWater,
  updateSleep,
  upsertActivityDay,
  waterTotal,
  waterTotals,
} from '@/db/repos/health';
import { ensureSingletons, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(() => {
  const d = createSqlJsDb(SQL);
  migrate(d);
  setDb(d);
  ensureSingletons();
});

const D = '2026-12-02';

describe('hydration', () => {
  it('totals per day, undo last, ignores deleted', () => {
    logWater({ amountMl: 250, at: atMinutesSafe(D, 8 * 60) });
    logWater({ amountMl: 500, beverage: 'coffee', at: atMinutesSafe(D, 9 * 60) });
    logWater({ amountMl: 330, beverage: 'electrolyte', sodiumMg: 300, at: atMinutesSafe(D, 10 * 60) });
    logWater({ amountMl: 400, at: atMinutesSafe(addDays(D, -1), 12 * 60) });
    expect(waterTotal(D)).toBe(1080);
    const undone = undoLastWater(D);
    expect(undone?.amount_ml).toBe(330);
    expect(waterTotal(D)).toBe(750);
    expect(waterTotals(addDays(D, -1), D).get(addDays(D, -1))).toBe(400);
    expect(() => logWater({ amountMl: 0 })).toThrow();
  });
});

describe('steps / activity', () => {
  it('picks the effective daily value by source priority, never summing', () => {
    upsertActivityDay(D, 'apple_health', { steps: 9000, resting_hr: 55 });
    setManualSteps(D, 9500);
    upsertActivityDay(addDays(D, -1), 'apple_health', { steps: 4000 });
    upsertActivityDay(addDays(D, -1), 'health_connect', { steps: 4200 });
    const m = effectiveMetric(addDays(D, -1), D, 'steps', ['manual', 'apple_health', 'health_connect']);
    expect(m.get(D)).toEqual({ value: 9500, source: 'manual' });
    expect(m.get(addDays(D, -1))).toEqual({ value: 4000, source: 'apple_health' });
    // priority change flips the pick
    updatePreferences({ health_priority: ['apple_health', 'manual', 'health_connect'] });
    expect(stepsSeries(D, D)[0]).toEqual({ date: D, steps: 9000, source: 'apple_health' });
    // resting HR from a lower-priority source still fills in when the top one lacks it
    expect(effectiveMetric(D, D, 'resting_hr').get(D)?.value).toBe(55);
  });
  it('manual steps can be cleared and re-entered; deleted imported rows stay deleted', () => {
    setManualSteps(D, 1000);
    setManualSteps(D, null);
    expect(stepsSeries(D, D)[0].steps).toBeNull();
    setManualSteps(D, 2000);
    expect(stepsSeries(D, D)[0].steps).toBe(2000);
    upsertActivityDay(D, 'apple_health', { steps: 5 });
    db().run("UPDATE activity_days SET deleted_at = 1 WHERE source = 'apple_health'");
    expect(upsertActivityDay(D, 'apple_health', { steps: 6 })).toBe('deleted_locally');
  });
});

describe('sleep', () => {
  it('stores a night across midnight under the wake date', () => {
    const n = nightFromClock(D, 23 * 60 + 15, 6 * 60 + 45);
    const id = logSleep({ bedAt: n.bedAt, wakeAt: n.wakeAt, quality: 4 });
    const rec = listSleep(D, D)[0];
    expect(rec.id).toBe(id);
    expect(rec.date).toBe(D);
    expect(rec.duration_min).toBe(450);
    updateSleep(id, { wakeAt: atMinutesSafe(D, 7 * 60 + 15) });
    expect(sleepForDate(D)?.durationMin).toBe(480);
    expect(() => logSleep({ bedAt: n.wakeAt, wakeAt: n.bedAt })).toThrow();
  });
  it('dedupes overlapping records by priority and sums naps', () => {
    const n = nightFromClock(D, 23 * 60, 7 * 60);
    logSleep({ bedAt: n.bedAt, wakeAt: n.wakeAt });
    insert('sleep_records', { date: D, bed_at: n.bedAt + 600000, wake_at: n.wakeAt - 600000, duration_min: 440, source: 'apple_health', source_id: 'x' });
    logSleep({ bedAt: atMinutesSafe(D, 14 * 60), wakeAt: atMinutesSafe(D, 14 * 60 + 30) });
    const nights = sleepNights(D, D, ['manual', 'apple_health']);
    expect(nights[0].durationMin).toBe(480 + 30);
    expect(sleepNights(D, D, ['apple_health', 'manual'])[0].durationMin).toBe(440 + 30);
  });
});

describe('habits', () => {
  it('check-off counts, streaks and adherence', () => {
    const id = saveHabit({ name: 'Walk', target: 2, unit: 'walks' });
    // backdate creation so earlier days count
    db().run('UPDATE habits SET created_at = ? WHERE id = ?', [atMinutesSafe(addDays(D, -10), 0), id]);
    for (let i = 1; i <= 3; i++) setHabitValue(id, addDays(D, -i), 2);
    incrementHabit(id, D);
    let day = habitsForDay(D)[0];
    expect(day.value).toBe(1);
    expect(day.done).toBe(false);
    expect(day.streak.current).toBe(3);
    incrementHabit(id, D);
    day = habitsForDay(D)[0];
    expect(day.done).toBe(true);
    expect(day.streak.current).toBe(4);
    incrementHabit(id, D, -5);
    expect(habitsForDay(D)[0].value).toBe(0);
    const st = habitStats(id, D)!;
    expect(st.last7.scheduled).toBe(6); // 7-day window minus open today
    expect(st.last7.done).toBe(3);
    expect(() => saveHabit({ name: ' ' })).toThrow();
  });
  it('supplements record user doses as entered', () => {
    const id = saveSupplement({ name: 'Creatine', dose: 5, unit: 'g', times: ['08:00'] });
    logSupplement(id, D);
    const s = supplementsForDay(D)[0];
    expect(s.taken).toBe(1);
    expect(s.due).toBe(1);
    expect(s.logs[0].dose).toBe(5);
    expect(() => saveSupplement({ name: 'X', dose: -1 })).toThrow();
  });
});

describe('cardio', () => {
  it('labels estimated calories and dedupes overlapping imports', () => {
    logMeasurement({ kind: 'weight', value: 80, at: atMinutesSafe(addDays(D, -1), 7 * 60) });
    const start = atMinutesSafe(D, 18 * 60);
    const id = saveCardio({ activity: 'running', startedAt: start, durationSec: 1800, distanceM: 5000 });
    insert('cardio_sessions', { activity: 'running', date: D, started_at: start + 60000, duration_sec: 1700, kcal: 350, kcal_estimated: 0, source: 'apple_health', source_id: 'w1' });
    const manual = listCardio({ dedupe: false }).find((r) => r.id === id)!;
    expect(manual.kcal_estimated).toBe(1);
    expect(manual.avg_speed_kmh).toBe(10);
    expect(manual.kcal).toBeGreaterThan(250);
    expect(listCardio({ priority: ['apple_health', 'manual'] }).map((r) => r.source)).toEqual(['apple_health']);
    expect(listCardio({ priority: ['manual', 'apple_health'] }).map((r) => r.source)).toEqual(['manual']);
    expect(() => saveCardio({ activity: 'running', startedAt: start, durationSec: 0 })).toThrow();
  });
});

describe('recovery & dashboard summaries', () => {
  it('stores check-in with score and exposes todayReadiness', () => {
    // A full night ending at 07:00 today: pin the clock to midday, or the night is cut short when
    // the suite runs between midnight and 07:00 (and the score drops).
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(noon);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const d = today();
    const n = nightFromClock(d, 23 * 60, 7 * 60);
    logSleep({ bedAt: n.bedAt, wakeAt: Math.min(n.wakeAt, Date.now()) });
    expect(todayReadiness()).toBeNull();
    const c = saveCheckin(d, { sleepQuality: 4, soreness: 2, stress: 2, energy: 4, motivation: 4, soreMuscles: ['quads'] });
    expect(c.score).toBeGreaterThan(60);
    expect(c.recommendation).toBeTruthy();
    const r = todayReadiness()!;
    expect(r.score).toBe(readinessFor(d).score);
    expect(r.advice.length).toBeGreaterThan(5);
    expect(r.soreMuscles).toEqual(['quads']);
    expect(r.reasons.some((x) => x.includes('quads'))).toBe(true);
    // re-saving replaces (unique per day), deleting then saving revives the row
    saveCheckin(d, { energy: 1, stress: 5, soreness: 5, sleepQuality: 1 });
    expect(getCheckin(d)?.energy).toBe(1);
    deleteCheckin(d);
    expect(getCheckin(d)).toBeNull();
    saveCheckin(d, { energy: 3 });
    expect(getCheckin(d)?.energy).toBe(3);
  });
  it('todaySummary pulls every metric', () => {
    const d = today();
    setManualSteps(d, 6543);
    logWater({ amountMl: 500 });
    logMeasurement({ kind: 'weight', value: 81, at: Date.now() - 1000 });
    upsertActivityDay(d, 'apple_health', { resting_hr: 58 });
    const s = todaySummary(d);
    expect(s).toMatchObject({ steps: 6543, waterMl: 500, weightKg: 81, restingHr: 58 });
    // Phase 12 (HH-20) changed this requirement: 1.5 showed "Trend 81 kg (est.)" from this one
    // reading. A trend from a single weigh-in is just the reading, so it now stays hidden until
    // there are MIN_TREND_WEIGH_INS (5) weigh-ins and screens show the latest weigh-in instead.
    expect(s.trendKg).toBeNull();
    for (let k = 1; k <= 4; k++) logMeasurement({ kind: 'weight', value: 81, at: Date.now() - k * 86400000 });
    // Five days at 81 kg: the smoothed weight is 81 kg, whatever the smoothing factor.
    expect(todaySummary(d).trendKg).toBeCloseTo(81, 6);
    expect(s.sleepMin).toBeNull();
  });
});
