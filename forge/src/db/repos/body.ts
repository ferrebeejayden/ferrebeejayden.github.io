/** Body measurements (weight, body fat, circumferences) and progress photos. */
import { dayKey, type DayKey } from '@/core/dates';
import { sourceRank } from '@/core/health/source';
import { trendWeight, type TrendPoint, type WeighIn } from '@/core/nutrition/adaptive';

import { tableVersion } from '../bus';
import { db, type Db } from '../driver';
import { ALIVE, insert, remove, update } from '../helpers';
import { getPreferences } from './settings';

export const MEASUREMENT_KINDS = ['weight', 'body_fat', 'waist', 'hips', 'chest', 'shoulders', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'glutes'] as const;
export type MeasurementKind = (typeof MEASUREMENT_KINDS)[number];

export const MEASUREMENT_LABELS: Record<MeasurementKind, string> = {
  weight: 'Weight',
  body_fat: 'Body fat',
  waist: 'Waist',
  hips: 'Hips',
  chest: 'Chest',
  shoulders: 'Shoulders',
  neck: 'Neck',
  arm: 'Arm',
  forearm: 'Forearm',
  thigh: 'Thigh',
  calf: 'Calf',
  glutes: 'Glutes',
};

/** Circumferences are stored in cm, weight in kg, body fat in %. */
export const MEASUREMENT_UNIT: Record<MeasurementKind, 'kg' | '%' | 'cm'> = Object.fromEntries(MEASUREMENT_KINDS.map((k) => [k, k === 'weight' ? 'kg' : k === 'body_fat' ? '%' : 'cm'])) as Record<
  MeasurementKind,
  'kg' | '%' | 'cm'
>;

/** Circumference sites (everything except weight and body fat). */
export const CIRCUMFERENCE_KINDS = MEASUREMENT_KINDS.filter((k) => k !== 'weight' && k !== 'body_fat') as Exclude<MeasurementKind, 'weight' | 'body_fat'>[];
/** Sites measured per side. */
export const SIDED_KINDS: ReadonlySet<MeasurementKind> = new Set<MeasurementKind>(['arm', 'forearm', 'thigh', 'calf']);

export const BODY_FAT_METHODS = ['estimate', 'bia', 'calipers', 'dexa', 'other'] as const;
export type BodyFatMethod = (typeof BODY_FAT_METHODS)[number];
export const BODY_FAT_METHOD_LABELS: Record<BodyFatMethod, string> = { estimate: 'Visual estimate', bia: 'Smart scale / BIA', calipers: 'Calipers', dexa: 'DEXA', other: 'Other' };

export interface Measurement {
  id: string;
  date: DayKey;
  measured_at: number;
  kind: MeasurementKind;
  value: number;
  side: 'both' | 'left' | 'right';
  method: string | null;
  source: string;
  source_id: string | null;
  notes: string | null;
}

/** Plausible ranges (canonical units) — catches unit mix-ups like entering lb as kg twice. */
export const MEASUREMENT_RANGE: Record<'kg' | '%' | 'cm', [number, number]> = { kg: [20, 400], '%': [2, 75], cm: [5, 250] };

export function validateMeasurement(kind: MeasurementKind, value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return 'Enter a number.';
  const [lo, hi] = MEASUREMENT_RANGE[MEASUREMENT_UNIT[kind]];
  return value < lo || value > hi ? `${MEASUREMENT_LABELS[kind]} looks out of range — check the unit.` : null;
}

export function logMeasurement(m: { kind: MeasurementKind; value: number; at?: number; side?: Measurement['side']; method?: string | null; source?: string; sourceId?: string | null; notes?: string | null }): string {
  const at = m.at ?? Date.now();
  return insert('body_measurements', {
    date: dayKey(at),
    measured_at: at,
    kind: m.kind,
    value: m.value,
    side: m.side ?? 'both',
    method: m.method ?? null,
    source: m.source ?? 'manual',
    source_id: m.sourceId ?? null,
    notes: m.notes ?? null,
  });
}

export function updateMeasurement(id: string, patch: Partial<Pick<Measurement, 'value' | 'notes' | 'measured_at' | 'method' | 'side'>>): void {
  const p: Record<string, string | number | null> = { ...patch };
  if (patch.measured_at) p.date = dayKey(patch.measured_at);
  update('body_measurements', id, p);
}

export const deleteMeasurement = (id: string) => remove('body_measurements', id);

export function getMeasurement(id: string): Measurement | null {
  return db().get<Measurement>(`SELECT * FROM body_measurements WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

export function listMeasurements(kind: MeasurementKind, opts: { from?: DayKey; to?: DayKey; limit?: number; side?: Measurement['side'] } = {}): Measurement[] {
  return db().all<Measurement>(`SELECT * FROM body_measurements WHERE kind = ? AND ${ALIVE} AND date >= ? AND date <= ? ${opts.side ? 'AND side = ?' : ''} ORDER BY measured_at DESC LIMIT ?`, [
    kind,
    opts.from ?? '0000-00-00',
    opts.to ?? '9999-12-31',
    ...(opts.side ? [opts.side] : []),
    opts.limit ?? 10000,
  ]);
}

export function latestMeasurement(kind: MeasurementKind, onOrBefore?: DayKey, side?: Measurement['side']): Measurement | null {
  return (
    db().get<Measurement>(`SELECT * FROM body_measurements WHERE kind = ? AND ${ALIVE} AND date <= ? ${side ? 'AND side = ?' : ''} ORDER BY measured_at DESC LIMIT 1`, [
      kind,
      onOrBefore ?? '9999-12-31',
      ...(side ? [side] : []),
    ]) ?? null
  );
}

export const latestWeightKg = (onOrBefore?: DayKey) => latestMeasurement('weight', onOrBefore)?.value ?? null;
export const latestBodyFat = (onOrBefore?: DayKey) => latestMeasurement('body_fat', onOrBefore)?.value ?? null;

/**
 * The reading used for each day: from the highest-priority source that weighed in that day
 * (prefs.health_priority — manual first by default, so a typed reading beats a synced duplicate),
 * and the earliest of that source's readings (the most consistent morning value).
 */
export function dailyWeighIns(from?: DayKey, to?: DayKey, priority: readonly string[] = getPreferences().health_priority): (WeighIn & { source: string; at: number })[] {
  const lo = from ?? '0000-00-00';
  const hi = to ?? '9999-12-31';
  const st = stamp(priority);
  const cached = dailyCache?.db === st.db && dailyCache.key === st.key;
  // A bounded range (e.g. the last 4 weeks) with nothing cached: read just that range, as a
  // full-history read would cost more than it saves.
  if (!cached && from) return readDaily(lo, hi, priority);
  const out: (WeighIn & { source: string; at: number })[] = [];
  for (const r of allDailyWeighIns(priority)) if (r.date >= lo && r.date <= hi) out.push({ ...r });
  return out;
}

type DailyRow = WeighIn & { source: string; at: number };

/** The best reading of each day in [lo, hi] (see dailyWeighIns), straight from the table. */
function readDaily(lo: DayKey, hi: DayKey, priority: readonly string[]): DailyRow[] {
  const rows = db().all<DailyRow>(`SELECT date, value AS kg, source, measured_at AS at FROM body_measurements WHERE kind = 'weight' AND ${ALIVE} AND date >= ? AND date <= ? ORDER BY date, measured_at`, [lo, hi]);
  const best = new Map<DayKey, DailyRow>();
  for (const r of rows) {
    const cur = best.get(r.date);
    if (!cur || sourceRank(r.source, priority) < sourceRank(cur.source, priority)) best.set(r.date, r);
  }
  return [...best.values()];
}

/** Cache stamp: same database, no writes since (emitted or not), same source priority. */
function stamp(priority: readonly string[]): { db: Db; key: string } {
  const d = db();
  const changes = d.get<{ n: number }>('SELECT total_changes() AS n')?.n ?? 0;
  return { db: d, key: `${tableVersion('body_measurements')}|${changes}|${priority.join(',')}` };
}

let dailyCache: { db: Db; key: string; rows: readonly DailyRow[] } | null = null;

/**
 * Every day's reading over the whole history, read once and kept until the data changes. Home,
 * Health, the coach and each day of the week summary all ask for (most of) the full history,
 * and a range is a contiguous slice of it (the best reading of a day only depends on that day).
 */
function allDailyWeighIns(priority: readonly string[]): readonly DailyRow[] {
  const st = stamp(priority);
  if (dailyCache?.db === st.db && dailyCache.key === st.key) return dailyCache.rows;
  dailyCache = { ...st, rows: readDaily('0000-00-00', '9999-12-31', priority) };
  return dailyCache.rows;
}

/** One weigh-in per day (see dailyWeighIns), as { date, kg } for the trend maths. */
export function weighIns(from?: DayKey, to?: DayKey): WeighIn[] {
  return dailyWeighIns(from, to).map((w) => ({ date: w.date, kg: w.kg }));
}

let trendCache: { db: Db; key: string; until: DayKey; points: readonly TrendPoint[] } | null = null;

/**
 * The smoothed weight trend over the full history through `date`, exactly
 * `trendWeight(weighIns(undefined, date), 0.1, date)` (shown on Home, Health, the week summary,
 * readiness and the coach). The trend is causal, so the points through an earlier day are a
 * prefix of a later day's: one computation serves every day up to the latest one asked for.
 */
export function weightTrendThrough(date: DayKey): TrendPoint[] {
  const priority = getPreferences().health_priority;
  const st = stamp(priority);
  if (!trendCache || trendCache.db !== st.db || trendCache.key !== st.key || trendCache.until < date) {
    const w: WeighIn[] = [];
    for (const x of allDailyWeighIns(priority)) {
      if (x.date > date) break; // rows are in date order
      w.push({ date: x.date, kg: x.kg });
    }
    trendCache = { ...st, until: date, points: trendWeight(w, 0.1, date) };
  }
  const out: TrendPoint[] = [];
  for (const p of trendCache.points) {
    if (p.date > date) break;
    out.push({ ...p });
  }
  return out;
}

export interface LatestMeasurement {
  kind: MeasurementKind;
  side: Measurement['side'];
  latest: Measurement;
  /** The reading before the latest one (same kind and side), for change display. */
  previous: Measurement | null;
}

/** Latest reading per kind and side (plus the one before it). */
export function latestByKind(): LatestMeasurement[] {
  const rows = db().all<Measurement & { rn: number }>(
    `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY kind, side ORDER BY measured_at DESC) AS rn FROM body_measurements WHERE ${ALIVE}) WHERE rn <= 2 ORDER BY kind, side, rn`,
  );
  const out: LatestMeasurement[] = [];
  for (const r of rows) {
    if (r.rn === 1) out.push({ kind: r.kind, side: r.side, latest: r, previous: null });
    else {
      const cur = out[out.length - 1];
      if (cur && cur.kind === r.kind && cur.side === r.side) cur.previous = r;
    }
  }
  return out.sort((a, b) => MEASUREMENT_KINDS.indexOf(a.kind) - MEASUREMENT_KINDS.indexOf(b.kind) || a.side.localeCompare(b.side));
}

/** All circumference readings on a day, grouped (for a "measurement session" view). */
export function measurementDays(limit = 60): { date: DayKey; count: number }[] {
  return db().all<{ date: DayKey; count: number }>(`SELECT date, COUNT(*) AS count FROM body_measurements WHERE ${ALIVE} AND kind NOT IN ('weight','body_fat') GROUP BY date ORDER BY date DESC LIMIT ?`, [limit]);
}

export function measurementsOn(date: DayKey): Measurement[] {
  return db().all<Measurement>(`SELECT * FROM body_measurements WHERE ${ALIVE} AND date = ? ORDER BY measured_at`, [date]);
}

// ───────────── Progress photos ─────────────

export const PHOTO_POSES = ['front', 'side', 'back', 'other'] as const;
export type PhotoPose = (typeof PHOTO_POSES)[number];

export interface ProgressPhoto {
  id: string;
  date: DayKey;
  uri: string;
  pose: PhotoPose;
  weight_kg: number | null;
  notes: string | null;
}

export function addPhoto(p: Omit<ProgressPhoto, 'id'>): string {
  return insert('progress_photos', { ...p });
}
export function updatePhoto(id: string, patch: Partial<Pick<ProgressPhoto, 'pose' | 'notes' | 'date' | 'weight_kg'>>): void {
  update('progress_photos', id, { ...patch });
}
export const deletePhoto = (id: string) => remove('progress_photos', id);
export function getPhoto(id: string): ProgressPhoto | null {
  return db().get<ProgressPhoto>(`SELECT * FROM progress_photos WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}
export function listPhotos(pose?: ProgressPhoto['pose']): ProgressPhoto[] {
  return db().all<ProgressPhoto>(`SELECT * FROM progress_photos WHERE ${ALIVE} ${pose ? 'AND pose = ?' : ''} ORDER BY date DESC, created_at DESC`, pose ? [pose] : []);
}
/** Every photo's id and image reference, deleted rows included (for clearing unsaved session images). */
export function allPhotoRefs(): { id: string; uri: string }[] {
  return db().all<{ id: string; uri: string }>('SELECT id, uri FROM progress_photos');
}
/** Days that have at least one photo, newest first. */
export function photoDates(): DayKey[] {
  return db()
    .all<{ date: DayKey }>(`SELECT DISTINCT date FROM progress_photos WHERE ${ALIVE} ORDER BY date DESC`)
    .map((r) => r.date);
}
