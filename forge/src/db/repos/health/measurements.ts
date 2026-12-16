/**
 * Custom measurements (HH-11): the user's own kinds (preferences.measurement_kinds_json) and
 * their readings (body_measurements with kind `custom:<id>`, canonical units).
 *
 * Removing a kind only archives it: its readings are never deleted and it can be restored.
 * A kind's unit type can't change once it has readings, so stored numbers are never
 * reinterpreted (a length in cm would otherwise turn into a plain number).
 */
import { dayKey, type DayKey } from '@/core/dates';
import { customKindKey, newKindId, validateCustomValue, validateKindName, type CustomMeasurementKind, type CustomUnitType } from '@/core/health/prefs';

import { db } from '../../driver';
import { ALIVE, insert, remove, update } from '../../helpers';
import { MEASUREMENT_LABELS } from '../body';
import { getHealthPrefs, setMeasurementKinds } from './prefs';

export interface CustomReading {
  id: string;
  date: DayKey;
  measured_at: number;
  kind: string;
  value: number;
  side: 'both' | 'left' | 'right';
  source: string;
  notes: string | null;
}

const BUILTIN_NAMES = Object.values(MEASUREMENT_LABELS);

export function listMeasurementKinds(includeArchived = false): CustomMeasurementKind[] {
  const all = getHealthPrefs().measurementKinds;
  return includeArchived ? all : all.filter((k) => !k.archived);
}

export function getMeasurementKind(id: string): CustomMeasurementKind | null {
  return getHealthPrefs().measurementKinds.find((k) => k.id === id) ?? null;
}

/** Adds a kind; throws with a user-facing message when the name is empty or taken. */
export function addMeasurementKind(input: { name: string; unit: CustomUnitType; unitLabel?: string | null; sided?: boolean }): CustomMeasurementKind {
  const all = getHealthPrefs().measurementKinds;
  const err = validateKindName(input.name, all, BUILTIN_NAMES);
  if (err) throw new Error(err);
  const name = input.name.trim().slice(0, 40);
  const kind: CustomMeasurementKind = {
    id: newKindId(name, all),
    name,
    unit: input.unit,
    unitLabel: input.unit === 'number' && input.unitLabel?.trim() ? input.unitLabel.trim().slice(0, 12) : null,
    sided: !!input.sided,
    archived: false,
  };
  setMeasurementKinds([...all, kind]);
  return kind;
}

export function readingCount(id: string): number {
  return db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM body_measurements WHERE kind = ? AND ${ALIVE}`, [customKindKey(id)])?.n ?? 0;
}

/** Renames or changes a kind. The unit type is kept once readings exist. */
export function updateMeasurementKind(id: string, patch: Partial<Pick<CustomMeasurementKind, 'name' | 'unit' | 'unitLabel' | 'sided'>>): void {
  const all = getHealthPrefs().measurementKinds;
  const cur = all.find((k) => k.id === id);
  if (!cur) throw new Error('That measurement no longer exists.');
  if (patch.name != null) {
    const err = validateKindName(patch.name, all, BUILTIN_NAMES, id);
    if (err) throw new Error(err);
  }
  const unit = patch.unit && patch.unit !== cur.unit && readingCount(id) > 0 ? cur.unit : (patch.unit ?? cur.unit);
  const next: CustomMeasurementKind = {
    ...cur,
    name: patch.name != null ? patch.name.trim().slice(0, 40) : cur.name,
    unit,
    unitLabel: unit === 'number' ? (patch.unitLabel !== undefined ? patch.unitLabel?.trim().slice(0, 12) || null : cur.unitLabel) : null,
    sided: patch.sided ?? cur.sided,
  };
  setMeasurementKinds(all.map((k) => (k.id === id ? next : k)));
}

/** Hides a kind from the list. Its readings stay, and `restoreMeasurementKind` brings it back. */
export function archiveMeasurementKind(id: string): void {
  setMeasurementKinds(getHealthPrefs().measurementKinds.map((k) => (k.id === id ? { ...k, archived: true } : k)));
}

export function restoreMeasurementKind(id: string): void {
  const all = getHealthPrefs().measurementKinds;
  const k = all.find((x) => x.id === id);
  if (!k) return;
  // A live kind took the name meanwhile: keep both, marking the restored one.
  const clash = all.some((x) => x.id !== id && !x.archived && x.name.toLowerCase() === k.name.toLowerCase());
  setMeasurementKinds(all.map((x) => (x.id === id ? { ...x, archived: false, name: clash ? `${x.name} (restored)`.slice(0, 40) : x.name } : x)));
}

export function listCustomReadings(id: string, opts: { side?: CustomReading['side']; limit?: number } = {}): CustomReading[] {
  return db().all<CustomReading>(`SELECT id, date, measured_at, kind, value, side, source, notes FROM body_measurements WHERE kind = ? AND ${ALIVE} ${opts.side ? 'AND side = ?' : ''} ORDER BY measured_at DESC LIMIT ?`, [
    customKindKey(id),
    ...(opts.side ? [opts.side] : []),
    opts.limit ?? 10000,
  ]);
}

/** Logs a reading in canonical units; throws with a user-facing message when out of range. */
export function logCustomReading(kind: CustomMeasurementKind, r: { value: number; at?: number; side?: CustomReading['side']; notes?: string | null }): string {
  const err = validateCustomValue(kind, r.value);
  if (err) throw new Error(err);
  const at = r.at ?? Date.now();
  return insert('body_measurements', {
    date: dayKey(at),
    measured_at: at,
    kind: customKindKey(kind.id),
    value: r.value,
    side: kind.sided ? (r.side ?? 'both') : 'both',
    method: null,
    source: 'manual',
    source_id: null,
    notes: r.notes?.trim() || null,
  });
}

export function updateCustomReading(kind: CustomMeasurementKind, id: string, patch: { value?: number; at?: number; side?: CustomReading['side']; notes?: string | null }): void {
  if (patch.value != null) {
    const err = validateCustomValue(kind, patch.value);
    if (err) throw new Error(err);
  }
  const p: Record<string, string | number | null> = {};
  if (patch.value != null) p.value = patch.value;
  if (patch.at != null) {
    p.measured_at = patch.at;
    p.date = dayKey(patch.at);
  }
  if (patch.side) p.side = kind.sided ? patch.side : 'both';
  if (patch.notes !== undefined) p.notes = patch.notes?.trim() || null;
  update('body_measurements', id, p);
}

export const deleteCustomReading = (id: string) => remove('body_measurements', id);
