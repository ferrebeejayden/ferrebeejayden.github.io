/**
 * Health-data de-duplication across sources (phone, watch, manual entry...).
 *  - Daily aggregates (steps, distance, energy): take the highest-priority source that has a
 *    value for that metric and day. Never sum across sources.
 *  - Interval samples (workouts, sleep): drop a sample if it overlaps ≥ 50 % with a sample from a
 *    higher-priority source.
 * Ranking (see ./source): assistant entries rank with manual ones; sources missing from the
 * user's list are appended in the default order, so a file import never outranks a device unless
 * the user moves it up.
 */
import { sourceRank } from './source';

export type HealthSource = 'manual' | 'assistant' | 'file' | 'apple_health' | 'health_connect' | string;

export interface DailyRow {
  date: string;
  source: HealthSource;
  [metric: string]: number | string | null | undefined;
}

export function pickDaily<T extends DailyRow>(rows: T[], metric: keyof T & string, priority: HealthSource[]): Map<string, { value: number; source: HealthSource }> {
  const rank = (s: HealthSource) => sourceRank(s, priority);
  const out = new Map<string, { value: number; source: HealthSource }>();
  for (const r of rows) {
    const v = r[metric];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const cur = out.get(r.date);
    if (!cur || rank(r.source) < rank(cur.source)) out.set(r.date, { value: v, source: r.source });
  }
  return out;
}

export interface IntervalSample {
  id: string;
  source: HealthSource;
  start: number;
  end: number;
}

export function overlapFraction(a: IntervalSample, b: IntervalSample): number {
  const o = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  return shorter > 0 ? o / shorter : 0;
}

/**
 * `keepTogether(kept, sample)` lets two overlapping samples both stay (sleep keeps overlapping
 * entries the user typed in, so neither disappears; see db/repos/health/sleep).
 */
export function dedupeIntervals<T extends IntervalSample>(samples: T[], priority: HealthSource[], threshold = 0.5, keepTogether?: (kept: T, sample: T) => boolean): T[] {
  const rank = (s: HealthSource) => sourceRank(s, priority);
  const sorted = [...samples].sort((a, b) => rank(a.source) - rank(b.source) || a.start - b.start);
  const kept: T[] = [];
  for (const s of sorted) {
    if (kept.some((k) => overlapFraction(k, s) >= threshold && !keepTogether?.(k, s))) continue;
    kept.push(s);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** Minutes two intervals share (0 when they don't touch). */
export function overlapMinutes(a: { start: number; end: number }, b: { start: number; end: number }): number {
  return Math.max(0, Math.round((Math.min(a.end, b.end) - Math.max(a.start, b.start)) / 60000));
}
