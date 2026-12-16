import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { addDays, dayKey } from '@/core/dates';
import { atMinutes } from '@/core/health/sleep';
import { db, setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { deleteMeasurement, listMeasurements, logMeasurement } from '@/db/repos/body';
import { deleteSleep, effectiveMetric, listCardio, listSleep } from '@/db/repos/health';
import { ensureSingletons } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { getConnection, removeImportedData, summarize, syncProvider } from '@/services/health/sync';
import { unavailableProvider, type Batch, type HealthProvider, type InstantSample, type SleepSample, type WorkoutSample } from '@/services/health/types';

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

const NOW = new Date(2026, 11, 2, 12, 0).getTime();
const D = dayKey(NOW);

function fake(over: Partial<{ weights: InstantSample[]; sleep: Batch<SleepSample>; workouts: WorkoutSample[]; steps: number }> = {}): HealthProvider & { state: typeof over } {
  const state = { weights: [] as InstantSample[], sleep: { samples: [] } as Batch<SleepSample>, workouts: [] as WorkoutSample[], steps: 8000, ...over };
  return {
    ...unavailableProvider('apple_health', 'Apple Health', 'ios', ''),
    state,
    isAvailable: async () => true,
    status: async () => ({ available: true }),
    readActivity: async () => [
      { date: D, steps: state.steps, distanceM: 6000, activeKcal: 300 },
      { date: addDays(D, -1), steps: 4000 },
    ],
    readRestingHr: async () => [{ date: D, value: 54.2 }],
    readHrv: async () => [{ date: D, value: 61 }],
    readSleep: async () => state.sleep,
    readWeight: async () => ({ samples: state.weights }),
    readBodyFat: async () => ({ samples: [{ id: 'bf1', at: NOW - 3600000, value: 18.5 }] }),
    readWorkouts: async () => ({ samples: state.workouts }),
  };
}

const night = (id: string, date = D): SleepSample => ({ id, start: atMinutes(addDays(date, -1), 23 * 60), end: atMinutes(date, 6 * 60 + 30), asleepMin: 420, deepMin: 80, remMin: 95, lightMin: 245, awakeMin: 30 });
const count = (table: string, where = '1=1') => db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)!.n;

describe('health import', () => {
  it('is idempotent across repeat syncs', async () => {
    const p = fake({
      weights: [{ id: 'w1', at: NOW - 7200000, value: 80.4 }],
      sleep: { samples: [night('s1')] },
      workouts: [{ id: 'run1', activity: 'running', start: NOW - 5 * 3600000, end: NOW - 4.5 * 3600000, distanceM: 5000, kcal: 320 }],
    });
    const r1 = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r1.errors).toEqual([]);
    expect(summarize(r1).added).toBeGreaterThan(0);
    const r2 = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(summarize(r2).added).toBe(0);
    expect(count('body_measurements', "kind='weight'")).toBe(1);
    expect(count('body_measurements', "kind='body_fat'")).toBe(1);
    expect(count('sleep_records')).toBe(1);
    expect(count('cardio_sessions')).toBe(1);
    expect(count('activity_days')).toBe(2);
    expect(effectiveMetric(D, D, 'steps').get(D)).toEqual({ value: 8000, source: 'apple_health' });
    expect(effectiveMetric(D, D, 'hrv_ms').get(D)?.value).toBe(61);
    // updated source values replace in place
    p.state.steps = 9100;
    p.state.weights = [{ id: 'w1', at: NOW - 7200000, value: 80.2 }];
    const r3 = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r3.counts.activity.updated).toBe(1);
    expect(listMeasurements('weight')[0].value).toBe(80.2);
    expect(listSleep(D, D)[0]).toMatchObject({ duration_min: 420, deep_min: 80, source: 'apple_health', source_id: 's1' });
    expect(listCardio()[0]).toMatchObject({ kcal: 320, kcal_estimated: 0, avg_speed_kmh: 10 });
    expect(getConnection('apple_health').lastSyncAt).toBe(NOW);
  });

  it('never resurrects rows the user deleted, and applies source deletions', async () => {
    const p = fake({ weights: [{ id: 'w1', at: NOW - 7200000, value: 80.4 }], sleep: { samples: [night('s1'), night('s2', addDays(D, -1))] } });
    await syncProvider(p, { nowMs: NOW, days: 7 });
    deleteMeasurement(listMeasurements('weight')[0].id);
    deleteSleep(listSleep(D, D)[0].id);
    const r = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r.counts.weight.skipped).toBe(1);
    expect(listMeasurements('weight')).toHaveLength(0);
    expect(listSleep(D, D)).toHaveLength(0);
    p.state.sleep = { samples: [], deletedIds: ['s2'] };
    const r2 = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r2.counts.sleep.deleted).toBe(1);
    expect(listSleep(addDays(D, -1), addDays(D, -1))).toHaveLength(0);
  });

  it('skips echoes of manual entries and samples Forge wrote', async () => {
    logMeasurement({ kind: 'weight', value: 79.9, at: NOW - 3600000 });
    const p = fake({
      weights: [
        { id: 'echo', at: NOW - 3600000 + 120000, value: 79.92 },
        { id: 'mine', at: NOW - 1800000, value: 79.9, fromThisApp: true },
        { id: 'real', at: NOW - 86400000, value: 80.6 },
      ],
      workouts: [{ id: 'own', activity: 'cycling', start: NOW - 7200000, end: NOW - 3600000, fromThisApp: true }],
    });
    const r = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r.counts.weight).toMatchObject({ inserted: 1, skipped: 2 });
    expect(
      listMeasurements('weight')
        .map((m) => m.source)
        .sort(),
    ).toEqual(['apple_health', 'manual']);
    expect(r.counts.workouts.skipped).toBe(1);
    expect(count('cardio_sessions')).toBe(0);
  });

  it('a weigh-in already brought in from an Apple Health export file is not synced again (HH-16)', async () => {
    // The export file has no HealthKit ids, so the file import's row ("ahx:…") can only be matched
    // as the same weigh-in: 3 minutes apart, 0.02 kg apart.
    logMeasurement({ kind: 'weight', value: 80.4, at: NOW - 3600000, source: 'apple_health', sourceId: 'ahx:weight:1:8040' });
    const p = fake({
      weights: [
        { id: 'hk-uuid', at: NOW - 3600000 + 180000, value: 80.42 },
        { id: 'other', at: NOW - 86400000, value: 80.9 },
      ],
    });
    const r = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r.counts.weight).toMatchObject({ inserted: 1, skipped: 1 });
    expect(listMeasurements('weight')).toHaveLength(2);
  });

  it('estimates calories for imported workouts without energy', async () => {
    const p = fake({ workouts: [{ id: 'walk', activity: 'walking', start: NOW - 7200000, end: NOW - 3600000 }] });
    await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(listCardio()[0]).toMatchObject({ kcal_estimated: 1 });
    expect(listCardio()[0].kcal).toBeGreaterThan(0);
  });

  it('removing imported data allows a clean re-import later', async () => {
    const p = fake({ weights: [{ id: 'w1', at: NOW - 7200000, value: 80.4 }], sleep: { samples: [night('s1')] } });
    await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(removeImportedData('apple_health')).toBeGreaterThan(0);
    expect(count('body_measurements')).toBe(0);
    expect(count('tombstones', "table_name='sleep_records'")).toBe(1);
    const r = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r.counts.weight.inserted).toBe(1);
    expect(r.counts.sleep.inserted).toBe(1);
  });

  it('reports unavailable providers without writing anything', async () => {
    const r = await syncProvider(unavailableProvider('health_connect', 'Health Connect', 'android', 'nope'), { nowMs: NOW });
    expect(r.errors.length).toBe(1);
    expect(count('activity_days')).toBe(0);
  });

  it('a failing section does not stop the others', async () => {
    const p = fake({ weights: [{ id: 'w1', at: NOW - 7200000, value: 80.4 }] });
    p.readSleep = async () => {
      throw new Error('denied');
    };
    const r = await syncProvider(p, { nowMs: NOW, days: 7 });
    expect(r.errors).toEqual(['sleep: denied']);
    expect(r.counts.weight.inserted).toBe(1);
  });
});
