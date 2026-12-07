/**
 * Plain-language summaries for the Progress and Personal records heroes: the headline number,
 * a per-week average, and changes against the previous period. No number is invented: a change
 * is only given when there is a previous period with data to compare with.
 *
 * Pure (no React), unit tested in tests/redesignHelpers.test.ts.
 */
import { formatMinutes } from '@/core/dates';
import { MUSCLE_GROUPS, type MuscleGroup, type MuscleId } from '@/core/types';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';

import type { PeriodKey } from './filters';

/** The coarse group a muscle belongs to (for its colour), or null (neck). */
export function muscleGroupOf(m: MuscleId): MuscleGroup | null {
  for (const [g, list] of Object.entries(MUSCLE_GROUPS) as [MuscleGroup, readonly MuscleId[]][]) if (list.includes(m)) return g;
  return null;
}

export interface Totals {
  workouts: number;
  seconds: number;
  volumeKg: number;
  hardSets: number;
}

export type DeltaDirection = 'up' | 'down' | 'flat';

export interface Delta {
  /** "+12%", "−8%", "Same". */
  text: string;
  direction: DeltaDirection;
}

/** Change from `prev` to `cur`, or null when there is nothing to compare with. */
export function percentDelta(cur: number, prev: number | null | undefined): Delta | null {
  if (prev == null || !Number.isFinite(prev) || prev <= 0 || !Number.isFinite(cur)) return null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return { text: 'Same', direction: 'flat' };
  return { text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`, direction: pct > 0 ? 'up' : 'down' };
}

/** "Last 4 weeks", "All time"… (custom ranges keep their dates). */
export function periodTitle(period: PeriodKey, rangeLabel: string): string {
  switch (period) {
    case '28':
      return 'Last 4 weeks';
    case '84':
      return 'Last 12 weeks';
    case '182':
      return 'Last 6 months';
    case '365':
      return 'Last 12 months';
    case 'all':
      return 'All time';
    default:
      return rangeLabel;
  }
}

/** What "vs previous" compares with, in words. */
export function previousLabel(period: PeriodKey): string {
  switch (period) {
    case '28':
      return 'the 4 weeks before';
    case '84':
      return 'the 12 weeks before';
    case '182':
      return 'the 6 months before';
    case '365':
      return 'the year before';
    default:
      return 'the period before';
  }
}

/** "1,234", "12.5K" for big volumes. */
export const compactVolume = (v: number) => (v >= 10000 ? `${trimNumber(v / 1000, 1)}K` : Math.round(v).toLocaleString());

export interface HeroStat {
  key: 'time' | 'volume' | 'hardSets';
  label: string;
  value: string;
  delta: Delta | null;
}

export interface ProgressHero {
  workouts: number;
  workoutsDelta: Delta | null;
  /** "About 3 a week" (null for very short ranges). */
  perWeek: string | null;
  stats: HeroStat[];
}

/** Hero for the Progress dashboard: workouts in the period plus time, volume and hard sets. */
export function progressHero(cur: Totals, prev: Totals | null, days: number, u: WeightUnit): ProgressHero {
  const weeks = days / 7;
  const rate = weeks >= 1 ? cur.workouts / weeks : null;
  const perWeek = rate == null || cur.workouts === 0 ? null : `About ${trimNumber(rate, rate >= 10 ? 0 : 1)} a week`;
  return {
    workouts: cur.workouts,
    workoutsDelta: percentDelta(cur.workouts, prev?.workouts),
    perWeek,
    stats: [
      { key: 'time', label: 'Time training', value: formatMinutes(cur.seconds / 60), delta: percentDelta(cur.seconds, prev?.seconds) },
      { key: 'volume', label: `Volume (${u})`, value: compactVolume(fromKg(cur.volumeKg, u)), delta: percentDelta(cur.volumeKg, prev?.volumeKg) },
      { key: 'hardSets', label: 'Hard sets', value: trimNumber(cur.hardSets, 1), delta: percentDelta(cur.hardSets, prev?.hardSets) },
    ],
  };
}

export interface RecordLike {
  achieved_at: number;
  exercise_name?: string | null;
  kind: string;
}

export interface RecordsOverview {
  total: number;
  /** Records set in the last 30 days. */
  recent: number;
  /** Distinct exercises with a record. */
  exercises: number;
  latest: RecordLike | null;
}

/** Counts for the Personal records hero. */
export function recordsOverview(prs: RecordLike[], nowMs: number): RecordsOverview {
  const since = nowMs - 30 * 86_400_000;
  let latest: RecordLike | null = null;
  for (const p of prs) if (!latest || p.achieved_at > latest.achieved_at) latest = p;
  return {
    total: prs.length,
    recent: prs.filter((p) => p.achieved_at >= since).length,
    exercises: new Set(prs.map((p) => p.exercise_name ?? '')).size,
    latest,
  };
}
