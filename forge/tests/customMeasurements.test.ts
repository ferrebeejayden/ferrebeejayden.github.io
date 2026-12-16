/**
 * Custom measurements (HH-11): units, display, trends (none from one reading), and the repo
 * rules: removing a kind archives it and keeps readings, a kind's unit type is locked once it
 * has readings, and readings are stored in canonical units. Values worked out by hand.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { customChangeText, customFromStored, customToStored, customTrend, customUnitSuffix, customValueText } from '@/core/health/customMeasurements';
import { parseCsv } from '@/core/data/csv';
import { db } from '@/db/driver';
import { bodyCsv } from '@/db/repos/backup';
import { listMeasurements } from '@/db/repos/body';
import {
  addMeasurementKind,
  archiveMeasurementKind,
  deleteCustomReading,
  getMeasurementKind,
  listCustomReadings,
  listMeasurementKinds,
  logCustomReading,
  readingCount,
  restoreMeasurementKind,
  updateCustomReading,
  updateMeasurementKind,
} from '@/db/repos/health';

import { freshDb } from './helpers/db';

const LEN = { unit: 'length' as const, unitLabel: null };
const PCT = { unit: 'percent' as const, unitLabel: null };
const MM = { unit: 'number' as const, unitLabel: 'mm' };
const PLAIN = { unit: 'number' as const, unitLabel: null };

describe('custom measurement units (pure)', () => {
  it('stores length in cm and shows it in the user unit', () => {
    // 15 in × 2.54 = 38.1 cm.
    expect(customToStored(LEN, 15, 'in')).toBeCloseTo(38.1, 6);
    expect(customFromStored(LEN, 38.1, 'in')).toBeCloseTo(15, 6);
    expect(customToStored(LEN, 38.1, 'cm')).toBe(38.1);
    expect(customValueText(LEN, 38.1, 'cm')).toBe('38.1 cm');
    expect(customValueText(LEN, 38.1, 'in')).toBe('15 in');
  });

  it('keeps percent and numbers as entered', () => {
    expect(customToStored(PCT, 12.5, 'in')).toBe(12.5);
    expect(customValueText(PCT, 12.5, 'in')).toBe('12.5%');
    expect(customValueText(MM, 42, 'cm')).toBe('42 mm');
    expect(customValueText(PLAIN, 7.25, 'cm')).toBe('7.25');
    expect(customUnitSuffix(LEN, 'in')).toBe('in');
    expect(customUnitSuffix(PCT, 'cm')).toBe('%');
    expect(customUnitSuffix(MM, 'cm')).toBe('mm');
    expect(customUnitSuffix(PLAIN, 'cm')).toBeUndefined();
  });

  it('shows no trend from a single reading', () => {
    expect(customTrend(LEN, [], 'cm')).toEqual({ readings: 0, change: null, firstDate: null });
    expect(customTrend(LEN, [{ date: '2026-12-01', value: 38 }], 'cm')).toEqual({ readings: 1, change: null, firstDate: '2026-12-01' });
    const t = customTrend(
      LEN,
      [
        { date: '2026-12-01', value: 38 },
        { date: '2026-12-08', value: 38.4 },
        { date: '2026-12-15', value: 39.27 },
      ],
      'in',
    );
    expect(t.readings).toBe(3);
    expect(t.firstDate).toBe('2026-12-01');
    // (39.27 − 38) / 2.54 = 0.5 in.
    expect(t.change).toBeCloseTo(0.5, 6);
  });

  it('writes the change with its sign and unit', () => {
    expect(customChangeText(LEN, 1.5, 'cm')).toBe('+1.5 cm');
    expect(customChangeText(LEN, -0.44, 'in')).toBe('−0.4 in');
    expect(customChangeText(PCT, -0.4, 'cm')).toBe('−0.4%');
    expect(customChangeText(MM, 2, 'cm')).toBe('+2 mm');
    expect(customChangeText(PLAIN, 0.004, 'cm')).toBe('No change');
  });
});

describe('custom measurements in the database', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('adds kinds, refusing built-in and duplicate names', () => {
    const calf = addMeasurementKind({ name: ' Calf (flexed) ', unit: 'length', sided: true });
    expect(calf.name).toBe('Calf (flexed)');
    expect(calf.id).toMatch(/^calf-flexed-[0-9a-z]{4}$/);
    expect(calf.sided).toBe(true);
    expect(() => addMeasurementKind({ name: 'Waist', unit: 'length' })).toThrow(/built in/);
    expect(() => addMeasurementKind({ name: 'calf (FLEXED)', unit: 'length' })).toThrow(/already have/);
    expect(() => addMeasurementKind({ name: '  ', unit: 'length' })).toThrow(/name/i);
    // The unit label only applies to plain numbers.
    expect(addMeasurementKind({ name: 'Grip', unit: 'percent', unitLabel: 'kg' }).unitLabel).toBeNull();
    expect(addMeasurementKind({ name: 'Skinfold', unit: 'number', unitLabel: ' mm ' }).unitLabel).toBe('mm');
    expect(listMeasurementKinds().map((k) => k.name)).toEqual(['Calf (flexed)', 'Grip', 'Skinfold']);
  });

  it('stores readings as custom:<id> in canonical units, apart from the built-in sites', () => {
    const k = addMeasurementKind({ name: 'Wrist', unit: 'length' });
    const at = Date.parse('2026-12-10T08:00:00');
    logCustomReading(k, { value: customToStored(k, 6.5, 'in'), at });
    const rows = listCustomReadings(k.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe(`custom:${k.id}`);
    // 6.5 in = 16.51 cm.
    expect(rows[0].value).toBeCloseTo(16.51, 6);
    expect(rows[0].side).toBe('both');
    expect(rows[0].source).toBe('manual');
    expect(listMeasurements('waist')).toEqual([]);
    // Out of range for a length (a typo or the wrong unit).
    expect(() => logCustomReading(k, { value: 400 })).toThrow(/check the unit/);
  });

  it('logs each side for a sided kind and ignores sides for others', () => {
    const sided = addMeasurementKind({ name: 'Upper arm', unit: 'length', sided: true });
    logCustomReading(sided, { value: 35, side: 'left' });
    logCustomReading(sided, { value: 35.5, side: 'right' });
    expect(
      listCustomReadings(sided.id)
        .map((r) => r.side)
        .sort(),
    ).toEqual(['left', 'right']);
    const plain = addMeasurementKind({ name: 'Neck (tensed)', unit: 'length' });
    logCustomReading(plain, { value: 40, side: 'left' });
    expect(listCustomReadings(plain.id)[0].side).toBe('both');
  });

  it('exports custom readings with their name, unit and side, not the stored id', () => {
    const arm = addMeasurementKind({ name: 'Upper arm', unit: 'length', sided: true });
    const fold = addMeasurementKind({ name: 'Skinfold', unit: 'number', unitLabel: 'mm' });
    const at = Date.parse('2026-11-03T08:00:00');
    logCustomReading(arm, { value: 35, side: 'left', at });
    logCustomReading(fold, { value: 12, at: at + 60_000 });
    const [head, ...rows] = parseCsv(bodyCsv('kg'));
    expect(head).toEqual(['Date', 'Time', 'Measurement', 'Value', 'Unit', 'Side', 'Source', 'Notes']);
    expect(rows.map((r) => r.slice(2, 6))).toEqual([
      ['Upper arm', '35', 'cm', 'left'],
      ['Skinfold', '12', 'mm', ''],
    ]);
    expect(rows.flat().join(' ')).not.toMatch(/custom:/);
  });

  it('edits and deletes a reading', () => {
    const k = addMeasurementKind({ name: 'Score', unit: 'number' });
    const id = logCustomReading(k, { value: 5, notes: ' first ' });
    expect(listCustomReadings(k.id)[0].notes).toBe('first');
    updateCustomReading(k, id, { value: -3, at: Date.parse('2026-11-02T09:00:00'), notes: '' });
    const r = listCustomReadings(k.id)[0];
    expect(r.value).toBe(-3);
    expect(r.date).toBe('2026-11-02');
    expect(r.notes).toBeNull();
    expect(() => updateCustomReading({ ...k, unit: 'percent' }, id, { value: 140 })).toThrow(/0–100/);
    deleteCustomReading(id);
    expect(listCustomReadings(k.id)).toEqual([]);
  });

  it('removing a kind archives it and keeps its readings', () => {
    const k = addMeasurementKind({ name: 'Wrist', unit: 'length' });
    logCustomReading(k, { value: 16 });
    logCustomReading(k, { value: 16.2 });
    archiveMeasurementKind(k.id);
    expect(listMeasurementKinds()).toEqual([]);
    expect(listMeasurementKinds(true).map((x) => [x.name, x.archived])).toEqual([['Wrist', true]]);
    expect(readingCount(k.id)).toBe(2);
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM body_measurements WHERE deleted_at IS NULL')?.n).toBe(2);
    // The name is free again while archived; restoring then keeps both, marked.
    addMeasurementKind({ name: 'Wrist', unit: 'length' });
    restoreMeasurementKind(k.id);
    expect(listMeasurementKinds().map((x) => x.name)).toEqual(['Wrist (restored)', 'Wrist']);
    expect(readingCount(k.id)).toBe(2);
  });

  it('locks the unit type once a kind has readings', () => {
    const k = addMeasurementKind({ name: 'Grip', unit: 'number', unitLabel: 'kg' });
    // No readings yet: the unit can change.
    updateMeasurementKind(k.id, { unit: 'percent' });
    expect(getMeasurementKind(k.id)?.unit).toBe('percent');
    expect(getMeasurementKind(k.id)?.unitLabel).toBeNull();
    logCustomReading(getMeasurementKind(k.id)!, { value: 40 });
    // With a reading: a unit change is ignored so 40 keeps meaning 40 %; the rest still applies.
    updateMeasurementKind(k.id, { unit: 'length', name: 'Grip strength', sided: true });
    const after = getMeasurementKind(k.id)!;
    expect(after.unit).toBe('percent');
    expect(after.name).toBe('Grip strength');
    expect(after.sided).toBe(true);
    expect(listCustomReadings(k.id)[0].value).toBe(40);
    expect(() => updateMeasurementKind(k.id, { name: 'Hips' })).toThrow(/built in/);
    expect(() => updateMeasurementKind('nope', { name: 'x' })).toThrow(/no longer exists/);
  });
});
