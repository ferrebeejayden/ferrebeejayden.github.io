/**
 * What the photo screens show beside each day: the weight and tape measurements you logged.
 * Values come from your own entries (the latest on or before the day, within a few weeks);
 * nothing is estimated from the photos.
 */
import { diffDays, type DayKey } from '@/core/dates';
import { displayWeight, fromCm, trimNumber, type LengthUnit, type WeightUnit } from '@/core/units';
import { CIRCUMFERENCE_KINDS, latestMeasurement, MEASUREMENT_LABELS, type MeasurementKind } from '@/db/repos/body';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { shortDate } from '@/features/health/format';

import type { MeasureValue } from './photoCompare';
import { normalizePhotoSchedule, type PhotoSchedule } from './photoSchedule';

/** How far back a logged value still counts for a photo day. */
export const NEAR_DAYS = 21;

/** The latest weight on or before the day (within NEAR_DAYS). */
export function weightNear(day: DayKey): { kg: number; date: DayKey } | null {
  const m = latestMeasurement('weight', day);
  return m && diffDays(m.date, day) <= NEAR_DAYS ? { kg: m.value, date: m.date } : null;
}

/** The latest of each tape measurement on or before the day (within NEAR_DAYS). */
export function tapeNear(day: DayKey): MeasureValue[] {
  const out: MeasureValue[] = [];
  for (const kind of CIRCUMFERENCE_KINDS) {
    const m = latestMeasurement(kind, day);
    if (m && diffDays(m.date, day) <= NEAR_DAYS) out.push({ kind, value: m.value, date: m.date });
  }
  return out;
}

export const measureLabel = (kind: string) => MEASUREMENT_LABELS[kind as MeasurementKind] ?? kind;

/** "85.4 kg" (with "(Mar 3)" when it was logged on another day). */
export function weightText(w: { kg: number; date: DayKey } | null, day: DayKey, unit: WeightUnit): string | null {
  if (!w) return null;
  return `${displayWeight(w.kg, unit, 1)} ${unit}${w.date !== day ? ` (${shortDate(w.date)})` : ''}`;
}

export function measureText(m: MeasureValue, unit: LengthUnit): string {
  return `${measureLabel(m.kind)} ${trimNumber(fromCm(m.value, unit), 1)} ${unit}`;
}

/** The saved photo schedule, complete. */
export const getPhotoSchedule = (): PhotoSchedule => normalizePhotoSchedule(getPreferences().notifications.progress_photos);

/** Saves a change to the photo schedule (reminders are re-synced from preferences). */
export function setPhotoSchedule(patch: Partial<PhotoSchedule>): void {
  const n = getPreferences().notifications;
  updatePreferences({ notifications: { ...n, progress_photos: normalizePhotoSchedule({ ...normalizePhotoSchedule(n.progress_photos), ...patch }) } });
}
