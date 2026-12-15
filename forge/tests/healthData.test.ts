/**
 * Health & body data quality: migration 7, data sources and dedupe, readiness gating, sleep
 * (cross-midnight, DST, naps), hydration, cardio pace/energy, baselines, habits/supplements,
 * manual activity, CSV import and the web photo-blob migration.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { addDays, dayKey, today } from '@/core/dates';
import { baseline, loadRatio } from '@/core/health/baseline';
import { cardioKcalEstimate, paceBasis, paceSeconds, walkingKcalFromSteps } from '@/core/health/cardio';
import { dedupeIntervals, pickDaily } from '@/core/health/dedupe';
import { doseAdherence, streak } from '@/core/health/habits';
import { kindForHeader, parseCellNumber, parseHealthCsv, sideForHeader, type HealthCsvResult } from '@/core/health/importCsv';
import { readiness, type ReadinessInput } from '@/core/health/readiness';
import { atMinutes, looksLikeNap, nightFromClock } from '@/core/health/sleep';
import { normalizePriority, sourceLabel, sourceRank, sourcesSummary } from '@/core/health/source';
import { stepEnergy } from '@/core/nutrition/energy';
import { formatFluid, toKg, toMl } from '@/core/units';
import { db, setDb } from '@/db/driver';
import { currentVersion, LATEST_VERSION, migrate, MIGRATIONS } from '@/db/migrations';
import { bodyCsv } from '@/db/repos/backup';
import { addPhoto, dailyWeighIns, listMeasurements, logMeasurement, weighIns } from '@/db/repos/body';
import {
  applyHealthImport,
  getWater,
  logSleep,
  logSupplement,
  logWater,
  manualActivity,
  previewHealthImport,
  readinessFor,
  saveSupplement,
  setManualActivity,
  sleepForDate,
  sleepNights,
  supplementAdherence,
  supplementLogs,
  todayReadiness,
  todaySummary,
  updateSupplementLog,
  updateWater,
  upsertActivityDay,
  validateSleep,
  validateWater,
  waterTotal,
  waterTotals,
} from '@/db/repos/health';
import { ensureSingletons, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { formatPace } from '@/features/health/format';
import { blobUriFor, DELETED_URI, migrateInlinePhotos, type BlobBackend } from '@/features/body/photoBlobs';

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

// ───────────── Migration 7 ─────────────

describe('migration 7 (additive)', () => {
  it('migrates a v1 database with data and loses nothing', () => {
    const d = createSqlJsDb(SQL);
    MIGRATIONS[0].up(d);
    d.exec('PRAGMA user_version = 1');
    setDb(d);
    const t = Date.now();
    const ins = (sql: string, p: (string | number | null)[]) => d.run(sql, p);
    ins('INSERT INTO hydration_logs (id, date, logged_at, amount_ml, beverage, sodium_mg, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', ['h1', D, t, 500, 'tea', 120, t, t]);
    ins('INSERT INTO sleep_records (id, date, bed_at, wake_at, duration_min, quality, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', ['s1', D, t - 8 * 3600e3, t, 480, 4, 'manual', t, t]);
    ins('INSERT INTO body_measurements (id, date, measured_at, kind, value, source, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', ['b1', D, t, 'weight', 80.4, 'manual', 'Logged via assistant', t, t]);
    ins('INSERT INTO body_measurements (id, date, measured_at, kind, value, source, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', ['b2', D, t + 1, 'weight', 80.2, 'manual', 'after coffee', t, t]);
    ins('INSERT INTO body_measurements (id, date, measured_at, kind, value, source, source_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', ['b3', D, t + 2, 'weight', 80.1, 'apple_health', 'hk-1', t, t]);
    ins('INSERT INTO progress_photos (id, date, uri, pose, created_at, updated_at) VALUES (?,?,?,?,?,?)', ['p1', D, 'data:image/png;base64,iVBORw0KGgo=', 'front', t, t]);
    const before = Object.fromEntries(['hydration_logs', 'sleep_records', 'body_measurements', 'progress_photos'].map((tb) => [tb, d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tb}`)!.n]));

    expect(migrate(d)).toEqual({ from: 1, to: LATEST_VERSION });
    expect(currentVersion(d)).toBe(LATEST_VERSION);
    const after = Object.fromEntries(Object.keys(before).map((tb) => [tb, d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tb}`)!.n]));
    expect(after).toEqual(before);
    expect(d.get('SELECT amount_ml, beverage, sodium_mg, source, source_id FROM hydration_logs WHERE id = ?', ['h1'])).toEqual({ amount_ml: 500, beverage: 'tea', sodium_mg: 120, source: 'manual', source_id: null });
    expect(d.get('SELECT duration_min, quality, is_nap FROM sleep_records WHERE id = ?', ['s1'])).toEqual({ duration_min: 480, quality: 4, is_nap: 0 });
    expect(d.all('SELECT id, value, source, notes FROM body_measurements ORDER BY id')).toEqual([
      { id: 'b1', value: 80.4, source: 'assistant', notes: 'Logged via assistant' },
      { id: 'b2', value: 80.2, source: 'manual', notes: 'after coffee' },
      { id: 'b3', value: 80.1, source: 'apple_health', notes: null },
    ]);
    expect(d.get<{ uri: string }>('SELECT uri FROM progress_photos')!.uri).toMatch(/^data:image\/png/);
    // Running again is a no-op.
    expect(migrate(d)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION });
  });
});

// ───────────── Sources and dedupe ─────────────

describe('data sources', () => {
  it.each([
    ['manual', 'Manual'],
    ['assistant', 'Assistant'],
    ['file', 'File import'],
    ['apple_health', 'Apple Health'],
    ['health_connect', 'Health Connect'],
    [null, 'Unknown'],
  ] as const)('label %s → %s', (s, label) => expect(sourceLabel(s)).toBe(label));

  it('normalizes a priority list saved before file import existed', () => {
    expect(normalizePriority(['manual', 'apple_health', 'health_connect'])).toEqual(['manual', 'apple_health', 'health_connect', 'file']);
    expect(normalizePriority(['apple_health', 'assistant'])).toEqual(['apple_health', 'manual', 'health_connect', 'file']);
    expect(sourcesSummary(['apple_health', 'manual', 'manual', null])).toEqual(['Manual', 'Apple Health']);
  });

  it.each([
    // priority, sources present, expected winner
    [['manual', 'apple_health', 'health_connect'], ['apple_health', 'manual', 'file'], 'manual'],
    [['apple_health', 'manual'], ['manual', 'apple_health'], 'apple_health'],
    [['manual', 'apple_health'], ['file', 'apple_health'], 'apple_health'],
    [['manual', 'apple_health'], ['file', 'assistant'], 'assistant'],
    [['file', 'manual'], ['manual', 'file'], 'file'],
  ] as const)('daily pick with priority %j among %j → %s', (priority, sources, winner) => {
    const rows = sources.map((source, i) => ({ date: D, source, steps: 1000 * (i + 1) }));
    expect(pickDaily(rows, 'steps', [...priority]).get(D)!.source).toBe(winner);
  });

  it('assistant ranks with manual and file never outranks a device by default', () => {
    const pr = ['manual', 'apple_health', 'health_connect'];
    expect(sourceRank('assistant', pr)).toBe(sourceRank('manual', pr));
    expect(sourceRank('file', pr)).toBeGreaterThan(sourceRank('health_connect', pr));
    const kept = dedupeIntervals(
      [
        { id: 'f', source: 'file', start: 0, end: 8 * 3600e3 },
        { id: 'm', source: 'manual', start: 0.5 * 3600e3, end: 8 * 3600e3 },
      ],
      pr,
    );
    expect(kept.map((k) => k.id)).toEqual(['m']);
  });

  it('weigh-ins prefer the higher-priority source on a day, then the earliest reading', () => {
    logMeasurement({ kind: 'weight', value: 80.0, at: atMinutes(D, 7 * 60), source: 'apple_health', sourceId: 'a' });
    logMeasurement({ kind: 'weight', value: 80.4, at: atMinutes(D, 7 * 60 + 20) });
    logMeasurement({ kind: 'weight', value: 80.9, at: atMinutes(D, 20 * 60) });
    logMeasurement({ kind: 'weight', value: 79.9, at: atMinutes(addDays(D, 1), 7 * 60), source: 'apple_health', sourceId: 'b' });
    expect(weighIns()).toEqual([
      { date: D, kg: 80.4 },
      { date: addDays(D, 1), kg: 79.9 },
    ]);
    expect(dailyWeighIns().map((w) => w.source)).toEqual(['manual', 'apple_health']);
    updatePreferences({ health_priority: ['apple_health', 'manual', 'health_connect'] });
    expect(weighIns()[0].kg).toBe(80.0);
  });

  it('today summary reports where each value came from', () => {
    const t = today();
    upsertActivityDay(t, 'apple_health', { steps: 9000, resting_hr: 55 });
    logWater({ amountMl: 250 });
    logWater({ amountMl: 250, source: 'assistant' });
    logMeasurement({ kind: 'weight', value: 80, source: 'file', sourceId: 'x' });
    const s = todaySummary(t);
    expect(s.stepsSource).toBe('apple_health');
    expect(s.restingHrSource).toBe('apple_health');
    expect(s.waterSources.sort()).toEqual(['assistant', 'manual']);
    expect(s.weightSource).toBe('file');
  });
});

// ───────────── Readiness ─────────────

describe('readiness gating', () => {
  const base: ReadinessInput = { sleepGoalHours: 8 };
  it.each([
    ['nothing', {}, {}, null, ['checkin', 'sleep', 'heart', 'load_history']],
    ['one night of sleep only', { sleepHours: 7 }, { sleepNights7: 1 }, null, ['checkin', 'sleep_history', 'heart', 'load_history']],
    ['sleep + quality from the device, 1 night', { sleepHours: 7, sleepQuality: 4 }, { sleepNights7: 1, hasCheckin: false }, null, ['checkin', 'sleep_history', 'heart', 'load_history']],
    ['check-in with two light answers', { energy: 4, motivation: 4 }, {}, null, ['sleep', 'heart', 'load_history']],
    ['check-in energy + soreness + stress', { energy: 4, soreness: 2, stress: 2 }, {}, 'low', ['sleep', 'heart', 'load_history']],
    ['3 nights of sleep + HRV and RHR vs baseline', { sleepHours: 7.5, hrvMs: 60, hrvBaseline: 60, restingHr: 55, restingHrBaseline: 55 }, { sleepNights7: 3 }, 'low', ['checkin', 'load_history']],
    [
      'full check-in + heart vs baseline but no sleep: capped at medium',
      { sleepQuality: 4, soreness: 2, stress: 2, energy: 4, motivation: 4, hrvMs: 60, hrvBaseline: 60, restingHr: 55, restingHrBaseline: 55 },
      {},
      'medium',
      ['sleep', 'load_history'],
    ],
    ['everything', { sleepHours: 8, sleepQuality: 4, soreness: 2, stress: 2, energy: 4, motivation: 4, hrvMs: 60, hrvBaseline: 60, restingHr: 55, restingHrBaseline: 55, loadRatio: 1 }, { sleepNights7: 7 }, 'high', []],
  ] as const)('%s', (_name, input, ctx, confidence, gaps) => {
    const r = readiness({ ...base, ...input }, ctx);
    expect(r.confidence).toBe(confidence);
    expect(r.enough).toBe(confidence != null);
    expect(r.score == null).toBe(confidence == null);
    expect(r.gaps).toEqual(gaps);
    if (r.score == null) expect(r.advice).toBeNull();
    else expect(r.score).toBeGreaterThanOrEqual(0);
  });

  it('heart readings without a baseline are listed as a gap, not used', () => {
    const r = readiness({ sleepHours: 8, energy: 4, soreness: 2, stress: 2, hrvMs: 40 }, { sleepNights7: 1 });
    expect(r.components.map((c) => c.key)).not.toContain('hrv');
    expect(r.gaps).toContain('heart_baseline');
  });

  it('no medical or diagnostic wording in reasons', () => {
    const r = readiness({ sleepHours: 4.5, sleepQuality: 1, soreness: 5, stress: 5, energy: 1 }, {});
    const text = r.reasons.join(' ').toLowerCase();
    for (const w of ['insomnia', 'apnea', 'disorder', 'diagnos', 'illness', 'sick']) expect(text).not.toContain(w);
  });

  it('repo: sleep-only days give no score; a check-in does; the Home summary agrees', () => {
    // Last night's sleep ends at 06:30 today: pin the clock to midday, or the wake time is in the
    // future when the suite runs between midnight and 06:30.
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(noon);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const t = today();
    logSleep({ ...nightFromClock(t, 23 * 60, 6 * 60 + 30) });
    expect(readinessFor(t).score).toBeNull();
    expect(readinessFor(t).gaps).toContain('sleep_history');
    expect(todayReadiness(t)).toBeNull();
    for (const k of [1, 2]) logSleep({ ...nightFromClock(addDays(t, -k), 23 * 60, 7 * 60) });
    setManualActivity(t, { resting_hr: 56 });
    const r = readinessFor(t);
    expect(r.signals.sleepNights7).toBe(3);
    expect(r.signals.sleepSources).toEqual(['manual']);
    expect(r.signals.restingHrSource).toBe('manual');
  });
});

// ───────────── Sleep ─────────────

describe('sleep timing', () => {
  const tz = process.env.TZ;
  afterAll(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });

  it.each([
    // wake date, bed, wake, expected minutes
    ['2026-06-10', 23 * 60, 7 * 60, 480],
    ['2026-06-10', 0, 7 * 60, 420],
    ['2026-06-10', 22 * 60 + 15, 5 * 60 + 45, 450],
    ['2026-03-08', 23 * 60, 7 * 60, 420], // spring forward: an hour shorter
    ['2026-11-01', 23 * 60, 7 * 60, 540], // fall back: an hour longer
  ])('in New York, waking %s after %i → %i min', (date, bed, wake, min) => {
    process.env.TZ = 'America/New_York';
    const n = nightFromClock(date, bed, wake);
    expect(n.durationMin).toBe(min);
    expect(dayKey(n.wakeAt)).toBe(date);
    expect(new Date(n.wakeAt).getHours() * 60 + new Date(n.wakeAt).getMinutes()).toBe(wake);
    expect(new Date(n.bedAt).getHours() * 60 + new Date(n.bedAt).getMinutes()).toBe(bed);
  });

  it.each([
    ['afternoon nap', 13 * 60, 13 * 60 + 40, true],
    ['short morning nap', 10 * 60, 10 * 60 + 30, true],
    ['main night', -60, 7 * 60, false],
    ['long day sleep (night shift)', 9 * 60, 15 * 60, false],
    ['late evening doze', 20 * 60, 22 * 60, false],
  ])('looksLikeNap: %s', (_n, start, end, nap) => {
    const s = atMinutes(D, start);
    expect(looksLikeNap(s, atMinutes(D, end))).toBe(nap);
  });

  it('naps are kept out of night totals and validated', () => {
    logSleep({ ...nightFromClock(D, 23 * 60, 7 * 60) });
    logSleep({ bedAt: atMinutes(D, 13 * 60), wakeAt: atMinutes(D, 13 * 60 + 40), isNap: true });
    logSleep({ bedAt: atMinutes(addDays(D, -1), 14 * 60), wakeAt: atMinutes(addDays(D, -1), 14 * 60 + 20), isNap: true });
    const [prev, night] = sleepNights(addDays(D, -1), D);
    expect(night).toMatchObject({ date: D, durationMin: 480, napMin: 40, naps: 1 });
    expect(prev).toMatchObject({ durationMin: 0, napMin: 20, naps: 1 });
    expect(sleepForDate(addDays(D, -1))).toBeNull();
    expect(sleepForDate(D)!.durationMin).toBe(480);
    expect(validateSleep({ bedAt: atMinutes(D, 12 * 60), wakeAt: atMinutes(D, 16 * 60 + 30), isNap: true }, atMinutes(addDays(D, 1), 0))).toMatch(/under 4 hours/);
    expect(validateSleep({ bedAt: atMinutes(D, 12 * 60), wakeAt: atMinutes(D, 12 * 60 + 5) }, atMinutes(addDays(D, 1), 0))).toMatch(/10 minutes/);
  });
});

// ───────────── Hydration ─────────────

describe('hydration', () => {
  const now = atMinutes(D, 12 * 60);
  it.each([
    [{ amountMl: 250 }, null],
    [{ amountMl: 0 }, /between 1 ml/],
    [{ amountMl: 6000 }, /between 1 ml/],
    [{ amountMl: NaN }, /between 1 ml/],
    [{ amountMl: 250, at: now + 60 * 60000 }, /future/],
    [{ amountMl: 250, sodiumMg: -1 }, /Electrolytes/],
    [{ amountMl: 250, magnesiumMg: 400 }, null],
  ])('validate %j', (i, err) => {
    const r = validateWater(i, now);
    if (err) expect(r).toMatch(err);
    else expect(r).toBeNull();
  });

  it('edits re-file the day; totals in oz round-trip', () => {
    const a = logWater({ amountMl: toMl(8, 'oz'), at: atMinutes(D, 8 * 60) });
    logWater({ amountMl: toMl(8, 'oz'), at: atMinutes(D, 9 * 60), beverage: 'coffee' });
    expect(formatFluid(waterTotal(D), 'oz')).toBe('16 oz');
    updateWater(a, { at: atMinutes(addDays(D, -1), 21 * 60), amountMl: 330, beverage: 'tea' });
    expect(getWater(a)).toMatchObject({ date: addDays(D, -1), amount_ml: 330, beverage: 'tea', source: 'manual' });
    expect([...waterTotals(addDays(D, -1), D).entries()].sort()).toEqual([
      [addDays(D, -1), 330],
      [D, toMl(8, 'oz')],
    ]);
    expect(() => updateWater(a, { amountMl: 0 })).toThrow();
  });
});

// ───────────── Cardio, steps, baselines ─────────────

describe('cardio and activity estimates', () => {
  it.each([
    ['running', 5000, 25 * 60, 'km', 300, '5:00 /km'],
    ['running', 5000, 25 * 60, 'mi', 482.8, '8:03 /mi'],
    ['rowing', 2000, 8 * 60, 'km', 120, '2:00 /500 m'],
    ['rowing', 2000, 8 * 60, 'mi', 120, '2:00 /500 m'],
    ['swimming', 1500, 30 * 60, 'km', 120, '2:00 /100 m'],
    ['swimming', 1500, 30 * 60, 'mi', 109.7, '1:50 /100 yd'],
  ] as const)('pace %s %i m in %i s (%s)', (activity, m, sec, u, perUnit, text) => {
    expect(paceSeconds(activity, m, sec, u)).toBeCloseTo(perUnit, 0);
    expect(formatPace(m, sec, u, activity)).toBe(text);
  });

  it('pace is null for missing or implausible input', () => {
    expect(paceSeconds('running', null, 600, 'km')).toBeNull();
    expect(paceSeconds('running', 10, 7200, 'km')).toBeNull();
    expect(paceBasis('walking', 'mi').label).toBe('mi');
  });

  it('calorie estimates are in a sensible range', () => {
    // 60 min walking at 5 km/h, 70 kg: ACSM ≈ 3.4 MET → ≈ 175 kcal above resting.
    expect(cardioKcalEstimate({ activity: 'walking', weightKg: 70, durationSec: 3600, distanceM: 5000 })).toBeGreaterThan(160);
    expect(cardioKcalEstimate({ activity: 'walking', weightKg: 70, durationSec: 3600, distanceM: 5000 })).toBeLessThan(190);
    // Incline raises it.
    expect(cardioKcalEstimate({ activity: 'incline_walk', weightKg: 70, durationSec: 3600, distanceM: 5000, inclinePct: 10 })).toBeGreaterThan(300);
    expect(walkingKcalFromSteps(10000, 80)).toBe(280);
    expect(walkingKcalFromSteps(0, 80)).toBeNull();
    expect(walkingKcalFromSteps(8000, null)).toBeNull();
    // Maintenance counts walking the same way Health does: every step, once.
    expect(stepEnergy(10000, 80)).toBeCloseTo(walkingKcalFromSteps(10000, 80)!, 0);
    expect(stepEnergy(2000, 80)).toBeCloseTo(56, 6);
  });

  it.each([
    [[60, 62, 58, 61], null],
    [[60, 62, 58, 61, 59], 60],
    [[60, 62, 58, 61, 59, 90], 60.5],
  ])('baseline of %j is %s (median, needs 5)', (v, b) => expect(baseline(v)).toBe(b));

  it.each([
    [9, 84, 1],
    [18, 84, 2],
    [1, 10, null],
  ])('loadRatio(%i recent, %i baseline) = %s', (r, b, out) => {
    const v = loadRatio(r, b);
    if (out == null) expect(v).toBeNull();
    else expect(v).toBeCloseTo(out, 5);
  });

  it('manual activity: validate, round, clear and resurrect', () => {
    setManualActivity(D, { steps: 8000.4, active_kcal: 310 });
    expect(manualActivity(D)).toMatchObject({ steps: 8000, active_kcal: 310, source: 'manual' });
    expect(() => setManualActivity(D, { steps: -1 })).toThrow(/0 and 200,000/);
    expect(() => setManualActivity(D, { resting_hr: 300 })).toThrow(/25 and 200/);
    setManualActivity(D, { resting_hr: 54, hrv_ms: 61 });
    expect(manualActivity(D)).toMatchObject({ steps: 8000, resting_hr: 54, hrv_ms: 61 });
    setManualActivity(D, { steps: null, active_kcal: null, resting_hr: null, hrv_ms: null });
    expect(manualActivity(D)).toBeNull();
    setManualActivity(D, { steps: 500 });
    expect(manualActivity(D)).toMatchObject({ steps: 500, resting_hr: null });
  });
});

// ───────────── Habits and supplements ─────────────

describe('habits and supplements', () => {
  const every = { target: 1, days: [] as number[] };
  const map = (o: Record<string, number>) => new Map(Object.entries(o));
  it.each([
    ['three days ending yesterday, today open', map({ '2026-11-29': 1, '2026-11-30': 1, '2026-12-01': 1 }), 3, 3],
    ['today done extends it', map({ '2026-11-30': 1, '2026-12-01': 1, [D]: 1 }), 3, 3],
    ['a missed day breaks it', map({ '2026-11-28': 1, '2026-11-29': 1, '2026-12-01': 1 }), 1, 2],
    ['nothing', map({}), 0, 0],
  ])('streak: %s', (_n, values, current, longest) => expect(streak(every, values, D)).toEqual({ current, longest }));

  it('unscheduled days neither extend nor break a streak (Mon/Wed/Fri)', () => {
    // 2026-11-23 is a Monday.
    const s = { target: 1, days: [0, 2, 4] };
    const v = map({ '2026-11-23': 1, '2026-11-25': 1, '2026-11-27': 1, '2026-11-30': 1 });
    expect(streak(s, v, D)).toEqual({ current: 4, longest: 4 });
  });

  it.each([
    ['two doses a day, one missed, extra capped', { target: 2, days: [] }, { '2026-11-29': 2, '2026-11-30': 1, '2026-12-01': 3, [D]: 1 }, 6, 7],
    ['an open today never lowers adherence', { target: 2, days: [] }, { '2026-11-29': 2, '2026-11-30': 2, '2026-12-01': 2 }, 6, 6],
    ['missed days count against it', { target: 2, days: [] }, { '2026-12-01': 2 }, 2, 6],
    ['nothing logged', { target: 1, days: [] }, {}, 0, 3],
  ])('dose adherence: %s', (_n, s, values, taken, due) => {
    const from = '2026-11-29';
    const r = doseAdherence(s, map(values), from, D, D);
    expect({ taken: r.taken, due: r.due }).toEqual({ taken, due });
    expect(r.pct).toBe(due ? taken / due : null);
  });

  it('supplement doses: past-day logs land on that day; edits validate and re-file', () => {
    const id = saveSupplement({ name: 'Creatine', dose: 5, unit: 'g', days: [0, 1, 2, 3, 4, 5, 6], times: ['08:00', '20:00'], reminders: false, active: true, notes: null });
    const t = today();
    logSupplement(id, addDays(t, -1));
    const [log] = supplementLogs(addDays(t, -1));
    expect(dayKey(log.taken_at)).toBe(addDays(t, -1));
    expect(() => updateSupplementLog(log.id, { at: Date.now() + 3600e3 })).toThrow(/future/);
    expect(() => updateSupplementLog(log.id, { dose: -1 })).toThrow(/positive/);
    updateSupplementLog(log.id, { at: atMinutes(addDays(t, -2), 8 * 60), dose: 3 });
    expect(supplementLogs(addDays(t, -2))[0]).toMatchObject({ dose: 3 });
    const a = supplementAdherence(id, t, 30)!;
    expect(a.due).toBeGreaterThanOrEqual(a.taken);
  });
});

// ───────────── CSV import ─────────────

describe('health CSV import', () => {
  const prefs = { weightUnit: 'kg' as const, lengthUnit: 'cm' as const };
  const ok = (r: ReturnType<typeof parseHealthCsv>) => {
    if ('error' in r) throw new Error(r.error);
    return r as HealthCsvResult;
  };

  it.each([
    ['Weight (kg)', 'weight'],
    ['Body Weight', 'weight'],
    ['Weight trend', null],
    ['Body Fat (%)', 'body_fat'],
    ['Body fat percentage', 'body_fat'],
    ['Fat mass (kg)', null],
    ['Fat-free mass', null],
    ['Muscle mass', null],
    ['BMI', null],
    ['Water %', null],
    ['Steps', 'steps'],
    ['Active Energy (kcal)', 'active_kcal'],
    ['Resting Heart Rate', 'resting_hr'],
    ['HRV (ms)', 'hrv_ms'],
    ['Sleep (hours)', 'sleep_min'],
    ['Sleep score', null],
    ['Waist (in)', 'waist'],
    ['Hip', 'hips'],
    ['Left arm (cm)', 'arm'],
    ['Weekday', null],
  ])('header %s → %s', (h, k) => expect(kindForHeader(h)).toBe(k));

  it.each([
    ['Left arm (cm)', 'left'],
    ['Thigh (right)', 'right'],
    ['Waist', 'both'],
  ] as const)('side of %s → %s', (h, side) => expect(sideForHeader(h)).toBe(side));

  it.each([
    ['80.5', false, 80.5],
    ['80,5', false, 80.5],
    ['1,234', false, 1234],
    ['80,5 kg', true, 80.5],
    ['1.234,5', true, 1234.5],
    ['—', false, null],
    ['', false, null],
  ] as const)('number %s (decimal comma %s) → %s', (c, dc, v) => expect(parseCellNumber(c, dc)).toBe(v));

  it('wide file with units in the headers, a missing cell and a bad row', () => {
    const r = ok(parseHealthCsv('Date,Weight (lb),Body Fat (%),Steps,Sleep (h)\n2026-11-01,176.4,18.5,8500,7.5\n2026-11-02,175.0,,9000,7:15\nnot a date,1,2,3,4\n', prefs));
    expect(r.layout).toBe('wide');
    expect(r.skippedRows).toBe(1);
    const w = r.readings.filter((x) => x.kind === 'weight');
    expect(w.map((x) => x.value)).toEqual([Math.round(toKg(176.4, 'lb') * 1000) / 1000, Math.round(toKg(175, 'lb') * 1000) / 1000]);
    expect(new Date(w[0].at).getHours()).toBe(8);
    expect(r.readings.filter((x) => x.kind === 'body_fat')).toHaveLength(1);
    expect(r.readings.filter((x) => x.kind === 'sleep_min').map((x) => x.value)).toEqual([450, 435]);
  });

  it('semicolon file with decimal commas and day-first dates; unit taken from preferences', () => {
    const r = ok(parseHealthCsv('Date;Weight;Waist\n31.10.2026;80,5;84,0\n', { weightUnit: 'kg', lengthUnit: 'in' }));
    expect(r.readings.map((x) => [x.kind, x.date, x.value])).toEqual([
      ['weight', '2026-10-31', 80.5],
      ['waist', '2026-10-31', 213.36],
    ]);
    expect(r.warnings.join(' ')).toMatch(/No unit/);
  });

  it('reads a header unit only for its own metric', () => {
    const r = ok(parseHealthCsv('Date,Resting HR,Time in bed (min),Waist circumference (cm),Weight\n2026-11-01,58,450,84,80\n', { weightUnit: 'lb', lengthUnit: 'in' }));
    expect(r.columns.map((c) => [c.kind, c.unit])).toEqual([
      ['resting_hr', 'bpm'],
      ['sleep_min', 'min'],
      ['waist', 'cm'],
      ['weight', 'lb'],
    ]);
    expect(r.readings.map((x) => [x.kind, x.value])).toEqual([
      ['resting_hr', 58],
      ['sleep_min', 450],
      ['waist', 84],
      ['weight', Math.round(toKg(80, 'lb') * 1000) / 1000],
    ]);
  });

  it('rejects files it cannot use', () => {
    expect(parseHealthCsv('Weight,Steps\n80,9000', prefs)).toHaveProperty('error');
    expect(parseHealthCsv('Date,Mood\n2026-11-01,good', prefs)).toHaveProperty('error');
    expect(parseHealthCsv('', prefs)).toHaveProperty('error');
    const r = ok(parseHealthCsv('Date,Weight (kg),Resting heart rate\n2026-11-01,8000,500\n2026-11-02,80,58', prefs));
    expect(r.readings).toHaveLength(2);
    expect(r.warnings.join(' ')).toMatch(/plausible/);
  });

  it('imports idempotently with source "file", keeps deletions and skips echoes of Forge’s own export', () => {
    const csv = 'Date,Weight (kg),Waist (cm),Steps,Resting HR,Sleep (hours)\n2026-11-01,80.5,85,8000,58,7.5\n2026-11-02,80.1,,9500,57,8\n';
    const r = ok(parseHealthCsv(csv, prefs));
    expect(previewHealthImport(r.readings)).toMatchObject({ add: 9, skip: 0, from: '2026-11-01', to: '2026-11-02' });
    expect(applyHealthImport(r.readings)).toEqual({ added: 7, updated: 2, skipped: 0 });
    // second run: nothing new
    expect(previewHealthImport(r.readings).add).toBe(0);
    expect(applyHealthImport(r.readings)).toMatchObject({ added: 0, updated: 0 });
    expect(listMeasurements('weight').map((m) => m.source)).toEqual(['file', 'file']);
    expect(sleepNights('2026-11-01', '2026-11-02').map((n) => [n.durationMin, n.sources])).toEqual([
      [450, ['file']],
      [480, ['file']],
    ]);
    // a deleted imported reading stays deleted
    const w = listMeasurements('weight')[0];
    db().run('UPDATE body_measurements SET deleted_at = 1 WHERE id = ?', [w.id]);
    applyHealthImport(r.readings);
    expect(listMeasurements('weight')).toHaveLength(1);
    // manual values still win over the file for the same day
    setManualActivity('2026-11-01', { steps: 1234 });
    expect(todaySummary('2026-11-01').stepsSource).toBe('manual');
    // Forge's own body export re-imported: everything is an echo
    const exported = ok(parseHealthCsv(bodyCsv('lb'), prefs));
    expect(exported.layout).toBe('long');
    expect(previewHealthImport(exported.readings).add).toBe(0);
  });
});

// ───────────── Web photo blobs ─────────────

describe('photo blob migration', () => {
  const memory = (fail?: (id: string) => boolean): BlobBackend & { m: Map<string, Blob> } => {
    const m = new Map<string, Blob>();
    return {
      m,
      async put(id, b) {
        if (fail?.(id)) throw new Error('quota');
        m.set(id, b);
      },
      async get(id) {
        return m.get(id) ?? null;
      },
      async delete(id) {
        m.delete(id);
      },
      async clear() {
        m.clear();
      },
    };
  };
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  it('moves inline photos to the blob store, verifies, scrubs deleted ones and is idempotent', async () => {
    const a = addPhoto({ date: D, uri: PNG, pose: 'front', weight_kg: 80, notes: 'start' });
    const b = addPhoto({ date: D, uri: PNG, pose: 'side', weight_kg: null, notes: null });
    const gone = addPhoto({ date: D, uri: PNG, pose: 'back', weight_kg: null, notes: null });
    db().run('UPDATE progress_photos SET deleted_at = 1 WHERE id = ?', [gone]);
    const native = addPhoto({ date: D, uri: 'file:///x/progress-photos/1.jpg', pose: 'front', weight_kg: null, notes: null });
    const store = memory();
    expect(await migrateInlinePhotos(store)).toEqual({ migrated: 2, failed: 0, scrubbed: 1 });
    const rows = db().all<{ id: string; uri: string; notes: string | null; pose: string }>('SELECT id, uri, notes, pose FROM progress_photos ORDER BY created_at');
    expect(rows.find((r) => r.id === a)).toMatchObject({ uri: blobUriFor(a), notes: 'start', pose: 'front' });
    expect(rows.find((r) => r.id === b)!.uri).toBe(blobUriFor(b));
    expect(rows.find((r) => r.id === gone)!.uri).toBe(DELETED_URI);
    expect(rows.find((r) => r.id === native)!.uri).toMatch(/^file:/);
    const blob = store.m.get(a)!;
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(70);
    expect(await migrateInlinePhotos(store)).toEqual({ migrated: 0, failed: 0, scrubbed: 0 });
  });

  it('a failed copy leaves the row untouched and is retried later', async () => {
    const a = addPhoto({ date: D, uri: PNG, pose: 'front', weight_kg: null, notes: null });
    const broken = addPhoto({ date: D, uri: 'data:image/png;base64,@@@', pose: 'front', weight_kg: null, notes: null });
    let full = true;
    const store = memory(() => full);
    expect(await migrateInlinePhotos(store)).toEqual({ migrated: 0, failed: 2, scrubbed: 0 });
    expect(db().get<{ uri: string }>('SELECT uri FROM progress_photos WHERE id = ?', [a])!.uri).toBe(PNG);
    full = false;
    expect(await migrateInlinePhotos(store)).toEqual({ migrated: 1, failed: 1, scrubbed: 0 });
    expect(db().get<{ uri: string }>('SELECT uri FROM progress_photos WHERE id = ?', [broken])!.uri).toMatch(/^data:/);
  });
});
