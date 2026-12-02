import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { atMinutes } from '@/core/health/sleep';
import { weightSummary } from '@/core/health/weight';
import { toKg } from '@/core/units';
import { setDb } from '@/db/driver';
import { migrate } from '@/db/migrations';
import {
  addPhoto,
  deleteMeasurement,
  deletePhoto,
  latestByKind,
  latestWeightKg,
  listMeasurements,
  listPhotos,
  logMeasurement,
  measurementsOn,
  photoDates,
  updateMeasurement,
  updatePhoto,
  validateMeasurement,
  weighIns,
} from '@/db/repos/body';
import { ensureSingletons } from '@/db/repos/settings';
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

describe('weight', () => {
  it('one weigh-in per day (earliest), edits and deletes', () => {
    logMeasurement({ kind: 'weight', value: 80.6, at: atMinutes('2026-12-01', 21 * 60) });
    const morning = logMeasurement({ kind: 'weight', value: 80.0, at: atMinutes('2026-12-01', 7 * 60) });
    logMeasurement({ kind: 'weight', value: 79.8, at: atMinutes('2026-12-02', 7 * 60) });
    expect(weighIns()).toEqual([
      { date: '2026-12-01', kg: 80.0 },
      { date: '2026-12-02', kg: 79.8 },
    ]);
    updateMeasurement(morning, { value: 80.1 });
    expect(weighIns()[0].kg).toBe(80.1);
    deleteMeasurement(morning);
    expect(weighIns()[0].kg).toBe(80.6);
    expect(latestWeightKg('2026-12-01')).toBe(80.6);
    expect(listMeasurements('weight')).toHaveLength(2);
  });
  it('lb entries keep full precision and summary works off weigh-ins', () => {
    logMeasurement({ kind: 'weight', value: toKg(176, 'lb'), at: atMinutes('2026-11-20', 7 * 60) });
    logMeasurement({ kind: 'weight', value: toKg(175, 'lb'), at: atMinutes('2026-12-02', 7 * 60) });
    const s = weightSummary(weighIns(), '2026-12-02');
    expect(s.latestKg! / 0.45359237).toBeCloseTo(175, 9);
    expect(s.rateKgPerWeek).toBeLessThan(0);
  });
  it('validates plausible ranges', () => {
    expect(validateMeasurement('weight', 80)).toBeNull();
    expect(validateMeasurement('weight', 800)).toMatch(/out of range/);
    expect(validateMeasurement('body_fat', 18)).toBeNull();
    expect(validateMeasurement('waist', 1)).toMatch(/out of range/);
    expect(validateMeasurement('arm', null)).toBe('Enter a number.');
  });
});

describe('circumferences', () => {
  it('latest per kind and side with the previous reading', () => {
    logMeasurement({ kind: 'arm', side: 'left', value: 36, at: atMinutes('2026-11-01', 8 * 60) });
    logMeasurement({ kind: 'arm', side: 'left', value: 36.5, at: atMinutes('2026-12-01', 8 * 60) });
    logMeasurement({ kind: 'arm', side: 'right', value: 37, at: atMinutes('2026-12-01', 8 * 60) });
    logMeasurement({ kind: 'waist', value: 84, at: atMinutes('2026-12-01', 8 * 60) });
    logMeasurement({ kind: 'body_fat', value: 17.5, method: 'bia', at: atMinutes('2026-12-01', 8 * 60) });
    const l = latestByKind();
    expect(l.map((x) => `${x.kind}:${x.side}`)).toEqual(['body_fat:both', 'waist:both', 'arm:left', 'arm:right']);
    const left = l.find((x) => x.kind === 'arm' && x.side === 'left')!;
    expect(left.latest.value).toBe(36.5);
    expect(left.previous?.value).toBe(36);
    expect(l.find((x) => x.kind === 'body_fat')!.latest.method).toBe('bia');
    expect(measurementsOn('2026-12-01')).toHaveLength(4);
  });
});

describe('progress photos', () => {
  it('CRUD with pose tags', () => {
    const a = addPhoto({ date: '2026-11-01', uri: 'file:///doc/progress-photos/a.jpg', pose: 'front', weight_kg: 81, notes: null });
    addPhoto({ date: '2026-12-01', uri: 'file:///doc/progress-photos/b.jpg', pose: 'side', weight_kg: 80, notes: null });
    expect(listPhotos()).toHaveLength(2);
    expect(listPhotos('front')).toHaveLength(1);
    updatePhoto(a, { pose: 'back' });
    expect(listPhotos('back')[0].id).toBe(a);
    expect(photoDates()).toEqual(['2026-12-01', '2026-11-01']);
    deletePhoto(a);
    expect(listPhotos()).toHaveLength(1);
  });
});
