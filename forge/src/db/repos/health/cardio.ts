/** Cardio sessions (manual + imported). Calories are estimates unless provided. */
import { cardioKcalEstimate, speedKmh } from '@/core/health/cardio';
import { dedupeIntervals } from '@/core/health/dedupe';
import { isMobilityActivity, MOBILITY_SQL, validateMobility, type MobilityActivity } from '@/core/health/mobility';
import { isDeviceSource } from '@/core/health/source';
import { dayKey, type DayKey } from '@/core/dates';

import { db } from '../../driver';
import { ALIVE, insert, remove, update } from '../../helpers';
import { latestWeightKg } from '../body';
import { getPreferences } from '../settings';

export interface CardioSession {
  id: string;
  activity: string;
  date: DayKey;
  started_at: number;
  duration_sec: number;
  distance_m: number | null;
  incline_pct: number | null;
  resistance: number | null;
  avg_speed_kmh: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  zones_json: string;
  kcal: number | null;
  kcal_estimated: number;
  rpe: number | null;
  notes: string | null;
  source: string;
  source_id: string | null;
  session_id: string | null;
}

export interface CardioInput {
  activity: string;
  startedAt: number;
  durationSec: number;
  distanceM?: number | null;
  inclinePct?: number | null;
  resistance?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  rpe?: number | null;
  notes?: string | null;
  /** Calories from the user or a device. Leave empty to store an estimate. */
  kcal?: number | null;
}

/** Body weight assumed for calorie estimates when none has been logged. */
export const DEFAULT_ESTIMATE_KG = 70;

export function validateCardio(i: CardioInput): string | null {
  if (!(i.durationSec > 0)) return 'Enter a duration.';
  if (i.durationSec > 24 * 3600) return 'Duration must be under 24 hours.';
  if (i.distanceM != null && (i.distanceM < 0 || i.distanceM > 500000)) return 'Distance looks wrong.';
  for (const hr of [i.avgHr, i.maxHr]) if (hr != null && (hr < 30 || hr > 250)) return 'Heart rate must be between 30 and 250 bpm.';
  if (i.avgHr != null && i.maxHr != null && i.maxHr < i.avgHr) return 'Max heart rate is below the average.';
  if (i.rpe != null && (i.rpe < 1 || i.rpe > 10)) return 'RPE is 1–10.';
  if (i.inclinePct != null && (i.inclinePct < -10 || i.inclinePct > 40)) return 'Incline is −10 to 40 %.';
  return null;
}

/** Estimated net kcal for an input, using the latest logged weight on that day. */
export function estimateKcalFor(i: Pick<CardioInput, 'activity' | 'durationSec' | 'distanceM' | 'inclinePct' | 'startedAt'>): { kcal: number; weightKg: number; assumedWeight: boolean } {
  const w = latestWeightKg(dayKey(i.startedAt));
  const weightKg = w ?? DEFAULT_ESTIMATE_KG;
  return { kcal: cardioKcalEstimate({ ...i, weightKg }), weightKg, assumedWeight: w == null };
}

function row(i: CardioInput) {
  const provided = i.kcal != null && i.kcal >= 0;
  return {
    activity: i.activity,
    date: dayKey(i.startedAt),
    started_at: i.startedAt,
    duration_sec: Math.round(i.durationSec),
    distance_m: i.distanceM ?? null,
    incline_pct: i.inclinePct ?? null,
    resistance: i.resistance ?? null,
    avg_speed_kmh: speedKmh(i.distanceM, i.durationSec),
    avg_hr: i.avgHr ?? null,
    max_hr: i.maxHr ?? null,
    kcal: provided ? Math.round(i.kcal!) : estimateKcalFor(i).kcal,
    kcal_estimated: provided ? 0 : 1,
    rpe: i.rpe ?? null,
    notes: i.notes?.trim() || null,
  };
}

/**
 * Creates (no id) or updates a session. Sessions imported from a device only accept RPE/notes
 * edits; manual, assistant and file entries are fully editable (their source is kept).
 */
export function saveCardio(i: CardioInput, id?: string, opts: { source?: 'manual' | 'assistant' } = {}): string {
  const err = validateCardio(i);
  if (err) throw new Error(err);
  // Mobility, stretching and yoga (e.g. from the assistant) are stored without a calorie estimate.
  const fields = isMobilityActivity(i.activity) ? { ...row({ ...i, kcal: 0 }), kcal: null, kcal_estimated: 0 } : row(i);
  if (!id) return insert('cardio_sessions', { ...fields, source: opts.source ?? 'manual' });
  const cur = getCardio(id);
  if (!cur) throw new Error('Session not found.');
  if (isDeviceSource(cur.source)) update('cardio_sessions', id, { rpe: i.rpe ?? null, notes: i.notes?.trim() || null });
  else update('cardio_sessions', id, fields);
  return id;
}

export const deleteCardio = (id: string) => remove('cardio_sessions', id);

export function getCardio(id: string): CardioSession | null {
  return db().get<CardioSession>(`SELECT * FROM cardio_sessions WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

/**
 * Sessions newest first; overlapping duplicates from lower-priority sources are hidden.
 * Mobility, stretching and yoga are left out unless `mobility` is 'include' or 'only'.
 */
export function listCardio(opts: { from?: DayKey; to?: DayKey; limit?: number; dedupe?: boolean; priority?: string[]; mobility?: 'exclude' | 'include' | 'only' } = {}): CardioSession[] {
  const which = opts.mobility ?? 'exclude';
  const kind = which === 'exclude' ? ` AND activity NOT IN (${MOBILITY_SQL})` : which === 'only' ? ` AND activity IN (${MOBILITY_SQL})` : '';
  const rows = db().all<CardioSession>(`SELECT * FROM cardio_sessions WHERE ${ALIVE}${kind} AND date >= ? AND date <= ? ORDER BY started_at DESC LIMIT ?`, [
    opts.from ?? '0000-00-00',
    opts.to ?? '9999-12-31',
    opts.limit ?? 1000,
  ]);
  if (opts.dedupe === false) return rows;
  const keep = new Set(
    dedupeIntervals(
      rows.map((r) => ({ id: r.id, source: r.source, start: r.started_at, end: r.started_at + r.duration_sec * 1000 })),
      opts.priority ?? getPreferences().health_priority,
    ).map((x) => x.id),
  );
  return rows.filter((r) => keep.has(r.id));
}

/** Cardio totals for a period (mobility, stretching and yoga are not cardio and are left out). */
export function cardioTotals(from: DayKey, to: DayKey): { sessions: number; minutes: number; distanceM: number; kcal: number; anyEstimated: boolean } {
  const rows = listCardio({ from, to });
  return {
    sessions: rows.length,
    minutes: Math.round(rows.reduce((a, r) => a + r.duration_sec, 0) / 60),
    distanceM: rows.reduce((a, r) => a + (r.distance_m ?? 0), 0),
    kcal: rows.reduce((a, r) => a + (r.kcal ?? 0), 0),
    anyEstimated: rows.some((r) => r.kcal_estimated === 1),
  };
}

// ───────────── Mobility, stretching and yoga (HH-17) ─────────────

export interface MobilityInput {
  activity: MobilityActivity;
  startedAt: number;
  durationMin: number;
  rpe?: number | null;
  notes?: string | null;
}

/**
 * Logs (no id) or edits a mobility session. No calorie estimate is stored: these sessions
 * aren't counted as cardio or energy. Imported sessions only accept notes and RPE edits.
 */
export function saveMobility(i: MobilityInput, id?: string): string {
  const err = validateMobility(i);
  if (err) throw new Error(err);
  if (i.rpe != null && (i.rpe < 1 || i.rpe > 10)) throw new Error('RPE is 1–10.');
  const fields = {
    activity: i.activity,
    date: dayKey(i.startedAt),
    started_at: i.startedAt,
    duration_sec: Math.round(i.durationMin * 60),
    kcal: null,
    kcal_estimated: 0,
    rpe: i.rpe ?? null,
    notes: i.notes?.trim() || null,
  };
  if (!id) return insert('cardio_sessions', { ...fields, source: 'manual' });
  const cur = getCardio(id);
  if (!cur || !isMobilityActivity(cur.activity)) throw new Error('Session not found.');
  if (isDeviceSource(cur.source)) update('cardio_sessions', id, { rpe: fields.rpe, notes: fields.notes });
  else update('cardio_sessions', id, fields);
  return id;
}

export const listMobility = (opts: { from?: DayKey; to?: DayKey; limit?: number } = {}) => listCardio({ ...opts, mobility: 'only' });
