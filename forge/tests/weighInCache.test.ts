/**
 * dailyWeighIns / weighIns read the full history once and slice it, and weightTrendThrough
 * serves every day from one trend computation. Both must give exactly what the direct query
 * and trendWeight give, and must notice every change.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, startOfDayMs, type DayKey } from '@/core/dates';
import { sourceRank } from '@/core/health/source';
import { trendWeight } from '@/core/nutrition/adaptive';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { dailyWeighIns, deleteMeasurement, logMeasurement, updateMeasurement, weighIns, weightTrendThrough } from '@/db/repos/body';
import { getPreferences, updatePreferences } from '@/db/repos/settings';

import { freshDb } from './helpers/db';

/** The original (uncached) implementation. */
function reference(from?: DayKey, to?: DayKey, priority: readonly string[] = getPreferences().health_priority) {
  const rows = db().all<{ date: DayKey; kg: number; source: string; at: number }>(
    `SELECT date, value AS kg, source, measured_at AS at FROM body_measurements WHERE kind = 'weight' AND ${ALIVE} AND date >= ? AND date <= ? ORDER BY date, measured_at`,
    [from ?? '0000-00-00', to ?? '9999-12-31'],
  );
  const best = new Map<DayKey, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = best.get(r.date);
    if (!cur || sourceRank(r.source, priority) < sourceRank(cur.source, priority)) best.set(r.date, r);
  }
  return [...best.values()];
}

const T = '2026-06-30';
const at = (d: DayKey, h = 7) => startOfDayMs(d) + h * 3600000;

beforeEach(async () => {
  await freshDb();
  // Two years with gaps, two sources on some days, one non-weight reading.
  for (let i = 0; i < 730; i += i % 9 === 0 ? 3 : 1) {
    const d = addDays(T, -i);
    logMeasurement({ kind: 'weight', value: 80 + Math.sin(i / 30) * 3, at: at(d) });
    if (i % 5 === 0) logMeasurement({ kind: 'weight', value: 81 + (i % 3), at: at(d, 6), source: 'apple_health' });
  }
  logMeasurement({ kind: 'body_fat', value: 18, at: at(T) });
});

describe('dailyWeighIns (cached full history)', () => {
  it('matches the direct query for any range and priority', () => {
    for (const [from, to] of [
      [undefined, undefined],
      [undefined, T],
      [addDays(T, -100), T],
      [addDays(T, -400), addDays(T, -399)],
      ['2030-01-01', undefined],
      [T, addDays(T, -5)],
    ] as [DayKey | undefined, DayKey | undefined][]) {
      expect(dailyWeighIns(from, to)).toEqual(reference(from, to));
      expect(weighIns(from, to)).toEqual(reference(from, to).map((w) => ({ date: w.date, kg: w.kg })));
      expect(dailyWeighIns(from, to, ['apple_health', 'manual'])).toEqual(reference(from, to, ['apple_health', 'manual']));
    }
    updatePreferences({ health_priority: ['apple_health', 'manual', 'health_connect'] });
    expect(dailyWeighIns()).toEqual(reference());
  });

  it('sees every change: add, edit, delete, and writes that did not announce themselves', () => {
    expect(dailyWeighIns()).toEqual(reference());
    const id = logMeasurement({ kind: 'weight', value: 70, at: at(addDays(T, 1)) });
    expect(dailyWeighIns().at(-1)).toMatchObject({ date: addDays(T, 1), kg: 70 });
    updateMeasurement(id, { value: 71 });
    expect(dailyWeighIns().at(-1)?.kg).toBe(71);
    deleteMeasurement(id);
    expect(dailyWeighIns()).toEqual(reference());
    db().run("UPDATE body_measurements SET value = 99 WHERE kind = 'weight' AND date = ?", [T]);
    expect(dailyWeighIns(T, T)).toEqual(reference(T, T));
    expect(dailyWeighIns(T, T)[0].kg).toBe(99);
  });

  it('reads only a bounded range while nothing is cached, and stays exact either way', () => {
    // After a write the cache is stale: a bounded range is read directly, the full history fills the cache.
    const ranges: [DayKey | undefined, DayKey | undefined][] = [
      [addDays(T, -27), T],
      [addDays(T, -400), addDays(T, -380)],
      [undefined, T],
      [addDays(T, -27), T],
    ];
    for (const write of [false, true]) {
      if (write) logMeasurement({ kind: 'weight', value: 75, at: at(addDays(T, -10), 5), source: 'apple_health' });
      for (const [from, to] of ranges) expect(dailyWeighIns(from, to)).toEqual(reference(from, to));
    }
    db().run("UPDATE body_measurements SET value = 98 WHERE kind = 'weight' AND date = ?", [addDays(T, -1)]);
    expect(dailyWeighIns(addDays(T, -3), T)).toEqual(reference(addDays(T, -3), T));
    expect(dailyWeighIns(undefined, T)).toEqual(reference(undefined, T));
  });

  it('hands out fresh objects', () => {
    const a = dailyWeighIns();
    a[0].kg = -1;
    a.length = 0;
    expect(dailyWeighIns()).toEqual(reference());
  });
});

describe('weightTrendThrough', () => {
  const direct = (d: DayKey) => trendWeight(weighIns(undefined, d), 0.1, d);

  it('equals trendWeight over the full history, whatever order the days are asked in', () => {
    for (const d of [T, addDays(T, -3), addDays(T, -200), addDays(T, 10), addDays(T, -700), addDays(T, -900), T]) expect(weightTrendThrough(d)).toEqual(direct(d));
  });

  it('follows new readings and source priority', () => {
    expect(weightTrendThrough(T)).toEqual(direct(T));
    logMeasurement({ kind: 'weight', value: 60, at: at(addDays(T, -2)) });
    expect(weightTrendThrough(T)).toEqual(direct(T));
    updatePreferences({ health_priority: ['apple_health', 'manual', 'health_connect'] });
    expect(weightTrendThrough(addDays(T, -1))).toEqual(direct(addDays(T, -1)));
  });

  it('is empty without weigh-ins and hands out fresh points', async () => {
    const a = weightTrendThrough(T);
    a[0].trend = -1;
    expect(weightTrendThrough(T)).toEqual(direct(T));
    await freshDb();
    expect(weightTrendThrough(T)).toEqual([]);
  });
});
