/** Sleep records (manual + imported). A record is filed under the date you woke up. */
import { atMinutes, sleepDateFor, sleepDurationMin, type SleepNight } from '@/core/health/sleep';
import { dedupeIntervals } from '@/core/health/dedupe';
import type { DayKey } from '@/core/dates';

import { db } from '../../driver';
import { ALIVE, insert, remove, update } from '../../helpers';
import { getPreferences } from '../settings';

export interface SleepRecord {
  id: string;
  date: DayKey;
  bed_at: number | null;
  wake_at: number | null;
  duration_min: number;
  quality: number | null;
  awakenings: number | null;
  deep_min: number | null;
  rem_min: number | null;
  light_min: number | null;
  awake_min: number | null;
  source: string;
  source_id: string | null;
  notes: string | null;
}

export interface SleepInput {
  bedAt: number;
  wakeAt: number;
  quality?: number | null;
  awakenings?: number | null;
  notes?: string | null;
}

export const MAX_SLEEP_MIN = 20 * 60;

/** Returns an error message for impossible entries, else null. */
export function validateSleep(i: Pick<SleepInput, 'bedAt' | 'wakeAt'>, nowMs = Date.now()): string | null {
  if (!(i.wakeAt > i.bedAt)) return 'Wake time must be after bedtime.';
  const d = sleepDurationMin(i.bedAt, i.wakeAt);
  if (d < 10) return 'That is less than 10 minutes.';
  if (d > MAX_SLEEP_MIN) return 'That is longer than 20 hours — check the times.';
  if (i.wakeAt > nowMs + 5 * 60000) return 'Wake time is in the future.';
  return null;
}

const clamp15 = (v: number | null | undefined) => (v == null ? null : Math.max(1, Math.min(5, Math.round(v))));

export function logSleep(i: SleepInput): string {
  const err = validateSleep(i);
  if (err) throw new Error(err);
  return insert('sleep_records', {
    date: sleepDateFor(i.wakeAt),
    bed_at: i.bedAt,
    wake_at: i.wakeAt,
    duration_min: sleepDurationMin(i.bedAt, i.wakeAt),
    quality: clamp15(i.quality),
    awakenings: i.awakenings ?? null,
    notes: i.notes?.trim() || null,
    source: 'manual',
  });
}

export function updateSleep(id: string, i: Partial<SleepInput>): void {
  const cur = getSleep(id);
  if (!cur) return;
  const bedAt = i.bedAt ?? cur.bed_at;
  const wakeAt = i.wakeAt ?? cur.wake_at;
  const patch: Record<string, string | number | null> = {};
  if ((i.bedAt != null || i.wakeAt != null) && bedAt != null && wakeAt != null) {
    const err = validateSleep({ bedAt, wakeAt });
    if (err) throw new Error(err);
    Object.assign(patch, { bed_at: bedAt, wake_at: wakeAt, duration_min: sleepDurationMin(bedAt, wakeAt), date: sleepDateFor(wakeAt) });
  }
  if (i.quality !== undefined) patch.quality = clamp15(i.quality);
  if (i.awakenings !== undefined) patch.awakenings = i.awakenings;
  if (i.notes !== undefined) patch.notes = i.notes?.trim() || null;
  update('sleep_records', id, patch);
}

export const deleteSleep = (id: string) => remove('sleep_records', id);

export function getSleep(id: string): SleepRecord | null {
  return db().get<SleepRecord>(`SELECT * FROM sleep_records WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

/** All live records (every source) whose wake date is in [from, to], newest first. */
export function listSleep(from: DayKey, to: DayKey): SleepRecord[] {
  return db().all<SleepRecord>(`SELECT * FROM sleep_records WHERE ${ALIVE} AND date >= ? AND date <= ? ORDER BY date DESC, COALESCE(wake_at, 0) DESC`, [from, to]);
}

/** Interval used for overlap checks; duration-only records get a nominal 07:00 wake. */
const interval = (r: SleepRecord) => {
  const end = r.wake_at ?? atMinutes(r.date, 7 * 60);
  const start = r.bed_at ?? end - r.duration_min * 60000;
  return { id: r.id, source: r.source, start, end };
};

/** Records with overlapping duplicates from lower-priority sources removed. */
export function effectiveSleep(from: DayKey, to: DayKey, priority = getPreferences().health_priority): SleepRecord[] {
  const rows = listSleep(from, to);
  const keep = new Set(dedupeIntervals(rows.map(interval), priority).map((x) => x.id));
  return rows.filter((r) => keep.has(r.id));
}

/** One entry per wake date: total minutes; bed/wake/quality from the longest record that day. */
export function sleepNights(from: DayKey, to: DayKey, priority?: string[]): SleepNight[] {
  const byDate = new Map<DayKey, SleepRecord[]>();
  for (const r of effectiveSleep(from, to, priority)) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  return [...byDate.entries()]
    .map(([date, rs]) => {
      const main = rs.reduce((a, b) => (b.duration_min > a.duration_min ? b : a));
      return { date, bedAt: main.bed_at, wakeAt: main.wake_at, durationMin: rs.reduce((a, r) => a + r.duration_min, 0), quality: main.quality ?? rs.find((r) => r.quality != null)?.quality ?? null };
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function sleepForDate(date: DayKey, priority?: string[]): SleepNight | null {
  return sleepNights(date, date, priority)[0] ?? null;
}
