/**
 * Applies a parsed health/body CSV (core/health/importCsv) to the database with source 'file'.
 * Idempotent: re-importing the same file changes nothing, a row the user deleted is not brought
 * back, and readings that match an existing entry (e.g. Forge's own export) are skipped.
 */
import { IMPORT_DAILY_KINDS, type ImportDailyKind, type ImportedReading, type ImportKind } from '@/core/health/importCsv';
import type { DayKey } from '@/core/dates';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE } from '../../helpers';
import { upsertActivityDay, type ActivityMetric } from './activity';
import { upsertImported } from './imports';

export const FILE_SOURCE = 'file';
const ECHO_WINDOW_MS = 10 * 60000;

const isDaily = (k: ImportKind): k is ImportDailyKind => (IMPORT_DAILY_KINDS as readonly string[]).includes(k);
const measurementId = (r: ImportedReading) => `${r.kind}:${r.side}:${r.at}`;

/** One value per (day, metric): counters keep the day's highest reading, rates are averaged. */
function dailyValues(readings: ImportedReading[]): { date: DayKey; kind: ImportDailyKind; value: number }[] {
  const m = new Map<string, number[]>();
  for (const r of readings) if (isDaily(r.kind)) m.set(`${r.date}|${r.kind}`, [...(m.get(`${r.date}|${r.kind}`) ?? []), r.value]);
  return [...m.entries()].map(([k, vs]) => {
    const [date, kind] = k.split('|') as [DayKey, ImportDailyKind];
    const value = kind === 'resting_hr' || kind === 'hrv_ms' ? vs.reduce((a, b) => a + b, 0) / vs.length : Math.max(...vs);
    return { date, kind, value: Math.round(value) };
  });
}

/** True when an equal reading (any source) already exists within 10 minutes. */
function isEcho(r: ImportedReading): boolean {
  return !!db().get(`SELECT 1 FROM body_measurements WHERE ${ALIVE} AND kind = ? AND side = ? AND ABS(measured_at - ?) <= ? AND ABS(value - ?) < 0.05 AND NOT (source = ? AND source_id = ?) LIMIT 1`, [
    r.kind,
    r.side,
    r.at,
    ECHO_WINDOW_MS,
    r.value,
    FILE_SOURCE,
    measurementId(r),
  ]);
}

type Status = 'new' | 'same' | 'deleted';

function measurementStatus(r: ImportedReading): Status {
  const row = db().get<{ deleted_at: number | null; value: number }>('SELECT deleted_at, value FROM body_measurements WHERE source = ? AND source_id = ? ORDER BY (deleted_at IS NULL) DESC LIMIT 1', [
    FILE_SOURCE,
    measurementId(r),
  ]);
  if (row?.deleted_at != null) return 'deleted';
  if (row || isEcho(r)) return 'same';
  return 'new';
}

function dailyStatus(d: { date: DayKey; kind: ImportDailyKind; value: number }): Status {
  if (d.kind === 'sleep_min') {
    const row = db().get<{ deleted_at: number | null; duration_min: number }>('SELECT deleted_at, duration_min FROM sleep_records WHERE source = ? AND source_id = ? LIMIT 1', [FILE_SOURCE, `sleep:${d.date}`]);
    return row?.deleted_at != null ? 'deleted' : row?.duration_min === d.value ? 'same' : 'new';
  }
  const row = db().get<Record<string, number | null>>('SELECT * FROM activity_days WHERE date = ? AND source = ?', [d.date, FILE_SOURCE]);
  if (row?.deleted_at != null) return 'deleted';
  return row?.[d.kind] === d.value ? 'same' : 'new';
}

export interface HealthImportPreview {
  /** Per metric: readings that will be added or updated, and ones already present / deleted. */
  kinds: { kind: ImportKind; add: number; skip: number }[];
  add: number;
  skip: number;
  from: DayKey | null;
  to: DayKey | null;
}

/** What an import would do, without writing anything. */
export function previewHealthImport(readings: ImportedReading[]): HealthImportPreview {
  const per = new Map<ImportKind, { add: number; skip: number }>();
  const bump = (k: ImportKind, s: Status) => {
    const c = per.get(k) ?? { add: 0, skip: 0 };
    if (s === 'new') c.add++;
    else c.skip++;
    per.set(k, c);
  };
  for (const r of readings) if (!isDaily(r.kind)) bump(r.kind, measurementStatus(r));
  for (const d of dailyValues(readings)) bump(d.kind, dailyStatus(d));
  const dates = readings.map((r) => r.date).sort();
  const kinds = [...per.entries()].map(([kind, c]) => ({ kind, ...c }));
  return { kinds, add: kinds.reduce((a, k) => a + k.add, 0), skip: kinds.reduce((a, k) => a + k.skip, 0), from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

export interface HealthImportResult {
  added: number;
  updated: number;
  skipped: number;
}

/** Writes the readings (source 'file') in one transaction. */
export function applyHealthImport(readings: ImportedReading[]): HealthImportResult {
  const out: HealthImportResult = { added: 0, updated: 0, skipped: 0 };
  const tables = new Set<string>();
  const count = (o: string, table: string) => {
    if (o === 'inserted') out.added++;
    else if (o === 'updated') out.updated++;
    else out.skipped++;
    if (o === 'inserted' || o === 'updated') tables.add(table);
  };
  db().tx(() => {
    for (const r of readings) {
      if (isDaily(r.kind)) continue;
      if (isEcho(r)) {
        out.skipped++;
        continue;
      }
      const o = upsertImported('body_measurements', FILE_SOURCE, measurementId(r), {
        date: r.date,
        measured_at: r.at,
        kind: r.kind,
        value: r.value,
        side: r.side,
        method: r.kind === 'body_fat' ? 'other' : null,
        notes: null,
      });
      count(o, 'body_measurements');
    }
    for (const d of dailyValues(readings)) {
      if (d.kind === 'sleep_min') {
        const o = upsertImported('sleep_records', FILE_SOURCE, `sleep:${d.date}`, { date: d.date, bed_at: null, wake_at: null, duration_min: d.value }, { is_nap: 0 });
        count(o, 'sleep_records');
      } else {
        const o = upsertActivityDay(d.date, FILE_SOURCE, { [d.kind as ActivityMetric]: d.value }, { emit: false });
        count(o, 'activity_days');
      }
    }
  });
  if (tables.size) emit([...tables]);
  return out;
}
