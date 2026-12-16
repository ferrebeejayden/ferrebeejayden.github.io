/**
 * Custom measurements (HH-11): units and display for the kinds a user adds themselves
 * (preferences.measurement_kinds_json, see core/health/prefs). Readings live in
 * body_measurements with kind `custom:<id>`, stored in canonical units: length in cm, percent
 * as 0–100, a plain number as entered.
 *
 * Pure: no database or React imports (tests/customMeasurements.test.ts).
 */
import { fromCm, toCm, trimNumber, type LengthUnit } from '@/core/units';

import type { CustomMeasurementKind } from './prefs';

type Kind = Pick<CustomMeasurementKind, 'unit' | 'unitLabel'>;

/** The unit shown beside the number field and values ("cm", "in", "%", "mm", or none). */
export function customUnitSuffix(kind: Kind, lu: LengthUnit): string | undefined {
  if (kind.unit === 'length') return lu;
  if (kind.unit === 'percent') return '%';
  return kind.unitLabel ?? undefined;
}

/** What the user typed (in their unit) → the stored value. */
export function customToStored(kind: Kind, entered: number, lu: LengthUnit): number {
  return kind.unit === 'length' ? toCm(entered, lu) : entered;
}

/** The stored value → the number shown in the user's unit. */
export function customFromStored(kind: Kind, stored: number, lu: LengthUnit): number {
  return kind.unit === 'length' ? fromCm(stored, lu) : stored;
}

/** "38.5 cm", "15.2 in", "12.5%", "42 mm", "7". */
export function customValueText(kind: Kind, stored: number, lu: LengthUnit): string {
  const v = customFromStored(kind, stored, lu);
  if (kind.unit === 'percent') return `${trimNumber(v, 1)}%`;
  const suffix = customUnitSuffix(kind, lu);
  return suffix ? `${trimNumber(v, kind.unit === 'length' ? 1 : 2)} ${suffix}` : trimNumber(v, 2);
}

export interface CustomTrend {
  readings: number;
  /** Change from the first to the latest reading in the user's unit; null with fewer than two. */
  change: number | null;
  firstDate: string | null;
}

/**
 * The change shown for a series of readings (oldest first). One reading is not a trend, so the
 * change is null until there are two.
 */
export function customTrend(kind: Kind, readings: readonly { date: string; value: number }[], lu: LengthUnit): CustomTrend {
  if (readings.length < 2) return { readings: readings.length, change: null, firstDate: readings[0]?.date ?? null };
  const first = readings[0];
  const last = readings[readings.length - 1];
  return { readings: readings.length, change: customFromStored(kind, last.value, lu) - customFromStored(kind, first.value, lu), firstDate: first.date };
}

/** "+1.5 cm", "−0.4%", "+2 mm", "No change". */
export function customChangeText(kind: Kind, change: number, lu: LengthUnit): string {
  const digits = kind.unit === 'number' ? 2 : 1;
  const r = Number(change.toFixed(digits));
  if (r === 0) return 'No change';
  const sign = r > 0 ? '+' : '−';
  const abs = trimNumber(Math.abs(r), digits);
  if (kind.unit === 'percent') return `${sign}${abs}%`;
  const suffix = customUnitSuffix(kind, lu);
  return suffix ? `${sign}${abs} ${suffix}` : `${sign}${abs}`;
}
