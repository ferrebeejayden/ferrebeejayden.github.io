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

/** Manual daily steps (null clears the manual value for that day). */
export function setManualSteps(date: DayKey, steps: number | null): void {
  if (steps != null && (!Number.isFinite(steps) || steps < 0 || steps > 200000)) throw new Error('Enter a step count between 0 and 200,000.');
  if (steps == null) {
    const row = db().get<ActivityDay>(`SELECT * FROM activity_days WHERE date = ? AND source = 'manual' AND ${ALIVE}`, [date]);
    if (!row) return;
    const others = ACTIVITY_METRICS.some((k) => k !== 'steps' && row[k] != null);
    if (others) update('activity_days', row.id, { steps: null });
    else {
      const t = now();
      db().run('UPDATE activity_days SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, row.id]);
      emit('activity_days');
    }
    return;
  }
  upsertActivityDay(date, 'manual', { steps: Math.round(steps) }, { resurrect: true });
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
