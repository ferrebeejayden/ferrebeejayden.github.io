/**
 * Daily activity aggregates: one row per (date, source). The effective value for a day is the
 * highest-priority source that has it (prefs.health_priority) — sources are never summed.
 */
import { pickDaily } from '@/core/health/dedupe';
import { addDays, range, type DayKey } from '@/core/dates';

import { emit } from '../../bus';
import { db, type Param } from '../../driver';
import { ALIVE, insert, now, update } from '../../helpers';
import { getPreferences } from '../settings';

export const ACTIVITY_METRICS = ['steps', 'distance_m', 'active_kcal', 'resting_hr', 'hrv_ms', 'flights'] as const;
export type ActivityMetric = (typeof ACTIVITY_METRICS)[number];
export type ActivityPatch = Partial<Record<ActivityMetric, number | null>>;

export interface ActivityDay {
  id: string;
  date: DayKey;
  source: string;
  steps: number | null;
  distance_m: number | null;
  active_kcal: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
  flights: number | null;
  deleted_at?: number | null;
  [k: string]: Param | undefined;
}

export type UpsertOutcome = 'inserted' | 'updated' | 'unchanged' | 'deleted_locally';

/**
 * Merges metrics into the (date, source) row. Undefined fields are left alone. A row the user
 * deleted is only brought back when `resurrect` is set (manual entry), never by a sync.
 */
export function upsertActivityDay(date: DayKey, source: string, patch: ActivityPatch, opts: { resurrect?: boolean; emit?: boolean } = {}): UpsertOutcome {
  const fields = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && (ACTIVITY_METRICS as readonly string[]).includes(k))) as ActivityPatch;
  const existing = db().get<ActivityDay>('SELECT * FROM activity_days WHERE date = ? AND source = ?', [date, source]);
  let out: UpsertOutcome;
  if (!existing) {
    insert('activity_days', { date, source, ...fields }, { emit: false });
    out = 'inserted';
  } else if (existing.deleted_at != null) {
    if (!opts.resurrect) return 'deleted_locally';
    const cleared = Object.fromEntries(ACTIVITY_METRICS.map((k) => [k, null]));
    update('activity_days', existing.id, { ...cleared, ...fields, deleted_at: null }, { emit: false });
    out = 'updated';
  } else if (Object.entries(fields).some(([k, v]) => existing[k] !== v)) {
    update('activity_days', existing.id, fields, { emit: false });
    out = 'updated';
  } else out = 'unchanged';
  if (opts.emit !== false && out !== 'unchanged') emit('activity_days');
  return out;
}

/** Plausible manual-entry ranges (canonical units) and their messages. */
export const MANUAL_RANGES: Record<ActivityMetric, { min: number; max: number; decimals: number; message: string }> = {
  steps: { min: 0, max: 200000, decimals: 0, message: 'Enter a step count between 0 and 200,000.' },
  distance_m: { min: 0, max: 500000, decimals: 0, message: 'Distance must be under 500 km.' },
  active_kcal: { min: 0, max: 10000, decimals: 0, message: 'Active energy must be between 0 and 10,000 kcal.' },
  resting_hr: { min: 25, max: 200, decimals: 0, message: 'Resting heart rate must be between 25 and 200 bpm.' },
  hrv_ms: { min: 5, max: 300, decimals: 0, message: 'HRV must be between 5 and 300 ms.' },
  flights: { min: 0, max: 1000, decimals: 0, message: 'Floors must be between 0 and 1,000.' },
};

/** Returns the first validation error for a manual patch, else null. */
export function validateManualActivity(patch: ActivityPatch): string | null {
  for (const [k, v] of Object.entries(patch) as [ActivityMetric, number | null | undefined][]) {
    if (v == null) continue;
    const r = MANUAL_RANGES[k];
    if (!r || !Number.isFinite(v) || v < r.min || v > r.max) return r?.message ?? 'Invalid value.';
  }
  return null;
}

/**
 * Sets manual values for a day: numbers are saved (rounded), null clears that metric, undefined
 * leaves it alone. When no manual metric is left the row is soft-deleted.
 */
export function setManualActivity(date: DayKey, patch: ActivityPatch): void {
  const err = validateManualActivity(patch);
  if (err) throw new Error(err);
  const rounded = Object.fromEntries(
    Object.entries(patch)
      .filter(([k]) => (ACTIVITY_METRICS as readonly string[]).includes(k))
      .map(([k, v]) => [k, v == null ? v : Number(v.toFixed(MANUAL_RANGES[k as ActivityMetric].decimals))]),
  ) as ActivityPatch;
  const row = manualActivity(date);
  const merged = { ...Object.fromEntries(ACTIVITY_METRICS.map((k) => [k, row?.[k] ?? null])), ...rounded } as Record<ActivityMetric, number | null | undefined>;
  if (ACTIVITY_METRICS.every((k) => merged[k] == null)) {
    if (!row) return;
    const t = now();
    db().run('UPDATE activity_days SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, row.id]);
    emit('activity_days');
    return;
  }
  upsertActivityDay(date, 'manual', rounded, { resurrect: true });
}

/** Manual daily steps (null clears the manual value for that day). */
export function setManualSteps(date: DayKey, steps: number | null): void {
  setManualActivity(date, { steps });
}

/** The manual row for a day, if any. */
export function manualActivity(date: DayKey): ActivityDay | null {
  return db().get<ActivityDay>(`SELECT * FROM activity_days WHERE date = ? AND source = 'manual' AND ${ALIVE}`, [date]) ?? null;
}

export function listActivity(from: DayKey, to: DayKey): ActivityDay[] {
  return db().all<ActivityDay>(`SELECT * FROM activity_days WHERE ${ALIVE} AND date >= ? AND date <= ? ORDER BY date DESC, source`, [from, to]);
}

export function effectiveMetric(from: DayKey, to: DayKey, metric: ActivityMetric, priority = getPreferences().health_priority): Map<DayKey, { value: number; source: string }> {
  return pickDaily(listActivity(from, to), metric, priority);
}

/** Every day in [from, to] with the effective step count (null when no source has one). */
export function stepsSeries(from: DayKey, to: DayKey, priority?: string[]): { date: DayKey; steps: number | null; source: string | null }[] {
  const m = effectiveMetric(from, to, 'steps', priority);
  return range(from, to).map((date) => ({ date, steps: m.get(date)?.value ?? null, source: m.get(date)?.source ?? null }));
}

/** Most recent effective value on or before `date`, looking back at most `withinDays`. */
export function latestMetric(metric: ActivityMetric, date: DayKey, withinDays = 0, priority?: string[]): { date: DayKey; value: number; source: string } | null {
  const m = effectiveMetric(addDays(date, -withinDays), date, metric, priority);
  const d = [...m.keys()].sort().pop();
  return d ? { date: d, ...m.get(d)! } : null;
}

/** Effective values for [from, to] (days without data omitted), oldest first. */
export function metricValues(metric: ActivityMetric, from: DayKey, to: DayKey, priority?: string[]): number[] {
  const m = effectiveMetric(from, to, metric, priority);
  return [...m.keys()].sort().map((d) => m.get(d)!.value);
}
