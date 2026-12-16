/**
 * Sleep records (manual, assistant, file and device imports). A record is filed under the date
 * you woke up. Naps (is_nap = 1) are kept separate from the night's sleep.
 */
import { atMinutes, combineNight, MAX_NAP_MIN, mergedPeriod, periodsOverlap, sleepDateFor, sleepDurationMin, type SleepNight } from '@/core/health/sleep';
import { dedupeIntervals, overlapMinutes } from '@/core/health/dedupe';
import { isDeviceSource, isUserSource } from '@/core/health/source';
import { dayKey, type DayKey } from '@/core/dates';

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
  /** 1 for a nap (not counted as the night's sleep). */
  is_nap: number;
}

export interface SleepInput {
  bedAt: number;
  wakeAt: number;
  quality?: number | null;
  awakenings?: number | null;
  notes?: string | null;
  isNap?: boolean;
  /** Who created it (default 'manual'; the assistant passes 'assistant'). */
  source?: 'manual' | 'assistant';
}

export const MAX_SLEEP_MIN = 20 * 60;

/** Returns an error message for impossible entries, else null. */
export function validateSleep(i: Pick<SleepInput, 'bedAt' | 'wakeAt' | 'isNap'>, nowMs = Date.now()): string | null {
  if (!(i.wakeAt > i.bedAt)) return 'Wake time must be after bedtime.';
  const d = sleepDurationMin(i.bedAt, i.wakeAt);
  if (d < 10) return 'That is less than 10 minutes.';
  if (d > MAX_SLEEP_MIN) return 'That is longer than 20 hours — check the times.';
  if (i.isNap && d >= MAX_NAP_MIN) return 'Naps are under 4 hours — log this as night sleep instead.';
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
    is_nap: i.isNap ? 1 : 0,
    source: i.source ?? 'manual',
  });
}

export function updateSleep(id: string, i: Partial<SleepInput>): void {
  const cur = getSleep(id);
  if (!cur) return;
  const bedAt = i.bedAt ?? cur.bed_at;
  const wakeAt = i.wakeAt ?? cur.wake_at;
  const isNap = i.isNap ?? cur.is_nap === 1;
  const patch: Record<string, string | number | null> = {};
  if ((i.bedAt != null || i.wakeAt != null || i.isNap != null) && bedAt != null && wakeAt != null) {
    const err = validateSleep({ bedAt, wakeAt, isNap });
    if (err) throw new Error(err);
    if (i.bedAt != null || i.wakeAt != null) Object.assign(patch, { bed_at: bedAt, wake_at: wakeAt, duration_min: sleepDurationMin(bedAt, wakeAt), date: sleepDateFor(wakeAt) });
  }
  if (i.isNap != null) patch.is_nap = i.isNap ? 1 : 0;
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
export const sleepInterval = (r: Pick<SleepRecord, 'id' | 'source' | 'date' | 'bed_at' | 'wake_at' | 'duration_min'>) => {
  const end = r.wake_at ?? atMinutes(r.date, 7 * 60);
  const start = r.bed_at ?? end - r.duration_min * 60000;
  return { id: r.id, source: r.source, start, end };
};

/**
 * Two overlapping entries that the user typed in are both kept (neither disappears; the time they
 * share is counted once). Between other sources the higher-priority one wins.
 */
const keepTogether = (a: { source: string }, b: { source: string }) => isUserSource(a.source) && isUserSource(b.source);

/** Ids of the records that count, from all records in a range. */
function countedIds(rows: SleepRecord[], priority: string[]): Set<string> {
  return new Set(dedupeIntervals(rows.map(sleepInterval), priority, 0.5, keepTogether).map((x) => x.id));
}

/** Records with overlapping duplicates from lower-priority sources removed. */
export function effectiveSleep(from: DayKey, to: DayKey, priority = getPreferences().health_priority): SleepRecord[] {
  const rows = listSleep(from, to);
  const keep = countedIds(rows, priority);
  return rows.filter((r) => keep.has(r.id));
}

/**
 * One entry per wake date: main-sleep minutes (naps excluded and reported separately; periods
 * that overlap count their shared time once), bedtime from the earliest period and wake time from
 * the latest, quality from the longest. A date with only naps has durationMin 0.
 */
export function sleepNights(from: DayKey, to: DayKey, priority?: string[]): SleepNight[] {
  const byDate = new Map<DayKey, SleepRecord[]>();
  for (const r of effectiveSleep(from, to, priority)) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  return [...byDate.entries()]
    .map(([date, all]) => {
      const rs = all.filter((r) => r.is_nap !== 1);
      const naps = all.filter((r) => r.is_nap === 1);
      const night = combineNight(rs.map((r) => ({ bedAt: r.bed_at, wakeAt: r.wake_at, durationMin: r.duration_min, quality: r.quality })));
      return {
        date,
        bedAt: night.bedAt,
        wakeAt: night.wakeAt,
        durationMin: night.durationMin,
        quality: night.quality,
        napMin: naps.reduce((a, r) => a + r.duration_min, 0),
        naps: naps.length,
        sources: [...new Set(rs.map((r) => r.source))],
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** How a record in the History list relates to the others. */
export interface SleepRecordStatus {
  /** Counted in totals and averages. */
  counted: boolean;
  /** Other records it overlaps (by at least a minute), with the shared minutes and whether they count. */
  overlaps: { record: SleepRecord; minutes: number; counted: boolean }[];
  /** When not counted: the higher-priority record that is used instead. */
  replacedBy: SleepRecord | null;
}

/**
 * Every record in [from, to] (newest first, nothing hidden) with whether it counts and what it
 * overlaps, so the History list can show an entry that a higher-priority source replaced.
 */
export function sleepHistory(from: DayKey, to: DayKey, priority = getPreferences().health_priority): { record: SleepRecord; status: SleepRecordStatus }[] {
  const rows = listSleep(from, to);
  const keep = countedIds(rows, priority);
  const iv = new Map(rows.map((r) => [r.id, sleepInterval(r)]));
  return rows.map((r) => {
    const a = iv.get(r.id)!;
    const overlaps = rows
      .filter((o) => o.id !== r.id && periodsOverlap(a, iv.get(o.id)!))
      .map((o) => ({ record: o, minutes: overlapMinutes(a, iv.get(o.id)!), counted: keep.has(o.id) }))
      .sort((x, y) => y.minutes - x.minutes);
    const counted = keep.has(r.id);
    return { record: r, status: { counted, overlaps, replacedBy: counted ? null : (overlaps.find((o) => keep.has(o.record.id))?.record ?? null) } };
  });
}

/**
 * Records that a new or edited period (bed → wake) would overlap, excluding `excludeId` (the
 * record being edited). Looks a day either side of the wake date, so a night that crosses
 * midnight is compared with its neighbours.
 */
export function overlappingSleep(bedAt: number, wakeAt: number, excludeId?: string | null): SleepRecord[] {
  const d = sleepDateFor(wakeAt);
  const rows = listSleep(dayKey(bedAt - 86400000), dayKey(wakeAt + 86400000)).filter((r) => r.id !== excludeId);
  return rows.filter((r) => periodsOverlap({ start: bedAt, end: wakeAt }, sleepInterval(r)) && (r.date === d || r.bed_at != null));
}

/** Whether `r` can absorb another period in a merge: typed-in records with times. */
export const canMergeInto = (r: SleepRecord) => !isDeviceSource(r.source) && r.source !== 'file' && r.bed_at != null && r.wake_at != null;

/**
 * Merges a period into an existing record: the record then runs from the earlier bedtime to the
 * later wake time. Its own rating and notes win; the period's fill in what it lacks. With
 * `removeId` (the record being edited), that record is deleted afterwards. Throws when the merge
 * isn't possible or the result fails validation (for example longer than 20 hours).
 */
export function mergeSleep(intoId: string, period: Pick<SleepInput, 'bedAt' | 'wakeAt' | 'quality' | 'notes'>, removeId?: string | null): void {
  const target = getSleep(intoId);
  if (!target || !canMergeInto(target)) throw new Error('That entry can’t be merged.');
  const m = mergedPeriod({ start: target.bed_at!, end: target.wake_at! }, { start: period.bedAt, end: period.wakeAt });
  if (!m) throw new Error('These periods don’t overlap, so there is nothing to merge.');
  const err = validateSleep({ bedAt: m.start, wakeAt: m.end, isNap: target.is_nap === 1 && sleepDurationMin(m.start, m.end) < MAX_NAP_MIN });
  if (err) throw new Error(err);
  const notes = [target.notes, period.notes?.trim() && period.notes.trim() !== target.notes ? period.notes.trim() : null].filter(Boolean).join(' · ') || null;
  db().tx(() => {
    updateSleep(intoId, {
      bedAt: m.start,
      wakeAt: m.end,
      quality: target.quality ?? period.quality ?? null,
      notes,
      isNap: target.is_nap === 1 && sleepDurationMin(m.start, m.end) < MAX_NAP_MIN,
    });
    if (removeId && removeId !== intoId) deleteSleep(removeId);
  });
}

/** The night ending on `date` (null when no main sleep was logged; naps alone don't count). */
export function sleepForDate(date: DayKey, priority?: string[]): SleepNight | null {
  const n = sleepNights(date, date, priority)[0];
  return n && n.durationMin > 0 ? n : null;
}

/** Nap count and average length over [from, to]. */
export function napStats(from: DayKey, to: DayKey, priority?: string[]): { naps: number; totalMin: number; avgMin: number | null } {
  const n = sleepNights(from, to, priority);
  const naps = n.reduce((a, x) => a + (x.naps ?? 0), 0);
  const totalMin = n.reduce((a, x) => a + (x.napMin ?? 0), 0);
  return { naps, totalMin, avgMin: naps ? totalMin / naps : null };
}
