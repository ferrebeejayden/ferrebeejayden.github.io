/**
 * Everything the Progress screen shows, for one set of filters, in a single synchronous load.
 * All heavy lifting is SQL aggregation (db/repos/analytics), so this stays fast with years of data.
 */
import { addDays, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';
import { detectPlateau, type TrendStatus } from '@/core/training/stats';
import type { MuscleId } from '@/core/types';
import {
  exerciseSeriesMany,
  firstSessionDay,
  muscleLastTrained,
  muscleVolume,
  rangeTotals,
  totalsFromWeeks,
  trainedExercises,
  weeklySeries,
  type MuscleVolume,
  type RangeTotals,
  type TrainedExercise,
  type WeekPoint,
} from '@/db/repos/analytics';

import { dimensionFilters, resolveRange, toAnalytics, type ProgressFilters, type ResolvedRange } from './filters';

export type BarBucket = 'week' | 'month' | 'quarter';

export interface TrendBar {
  key: string;
  label: string;
  /** Per-week average for month/quarter buckets. */
  hardSets: number;
  volumeKg: number;
  workouts: number;
}

export interface PlateauRow {
  exerciseId: string;
  name: string;
  status: TrendStatus;
  changePct: number | null;
  sessions: number;
}

export interface ProgressData {
  range: ResolvedRange;
  firstDay: DayKey | null;
  cur: RangeTotals;
  prev: RangeTotals | null;
  bucket: BarBucket;
  bars: TrendBar[];
  /** Hard sets per muscle in the last 7 days of the range. */
  muscles7: Map<MuscleId, MuscleVolume>;
  /** Average hard sets per muscle per week over the whole range. */
  musclesAvg: Map<MuscleId, MuscleVolume>;
  weeksInRange: number;
  lastTrained: Map<MuscleId, number>;
  exercises: TrainedExercise[];
  plateaus: PlateauRow[];
}

/** Week → month/quarter buckets so long ranges stay readable on a phone. */
export function bucketWeeks(weeks: WeekPoint[]): { bucket: BarBucket; bars: TrendBar[] } {
  const bucket: BarBucket = weeks.length <= 16 ? 'week' : weeks.length <= 78 ? 'month' : 'quarter';
  if (bucket === 'week') {
    return {
      bucket,
      bars: weeks.map((w) => {
        const d = parseDay(w.week);
        return { key: w.week, label: weeks.length > 8 ? `${d.getDate()}` : `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`, hardSets: w.hardSets, volumeKg: w.volumeKg, workouts: w.workouts };
      }),
    };
  }
  const groups = new Map<string, { label: string; weeks: WeekPoint[] }>();
  for (const w of weeks) {
    const d = parseDay(w.week);
    const q = Math.floor(d.getMonth() / 3);
    const key = bucket === 'month' ? w.week.slice(0, 7) : `${d.getFullYear()}-Q${q + 1}`;
    const label = bucket === 'month' ? (d.getMonth() === 0 ? `${MONTHS_SHORT[0]} ’${String(d.getFullYear()).slice(2)}` : MONTHS_SHORT[d.getMonth()]) : `Q${q + 1} ’${String(d.getFullYear()).slice(2)}`;
    const g = groups.get(key) ?? { label, weeks: [] };
    g.weeks.push(w);
    groups.set(key, g);
  }
  return {
    bucket,
    bars: [...groups.entries()].map(([key, g]) => {
      const n = g.weeks.length;
      const sum = (k: 'hardSets' | 'volumeKg' | 'workouts') => g.weeks.reduce((a, w) => a + w[k], 0);
      return { key, label: g.label, hardSets: sum('hardSets') / n, volumeKg: sum('volumeKg') / n, workouts: sum('workouts') / n };
    }),
  };
}

/** Scale per-range hard sets to a per-week average. */
function perWeek(m: Map<MuscleId, MuscleVolume>, weeks: number): Map<MuscleId, MuscleVolume> {
  const out = new Map<MuscleId, MuscleVolume>();
  for (const [k, v] of m) out.set(k, { muscle: k, direct: v.direct / weeks, secondary: v.secondary / weeks });
  return out;
}

export function loadProgress(f: ProgressFilters, todayKey: DayKey, weekStart = 0): ProgressData {
  const dims = dimensionFilters(f);
  const firstDay = firstSessionDay(dims);
  const range = resolveRange(f, todayKey, firstDay);
  const af = toAnalytics(f, range);
  const weeks = weeklySeries({ ...af, from: range.from, to: range.to }, weekStart);
  // Same filters and dates → the weekly rows add up to the range totals exactly.
  const cur = totalsFromWeeks(weeks);
  const prev = range.prev ? rangeTotals(toAnalytics(f, range.prev)) : null;
  const { bucket, bars } = bucketWeeks(weeks);
  // Weeks actually covered by the range (partial first/last weeks count proportionally).
  const weeksInRange = Math.max(1, range.days / 7);
  const last7From = addDays(range.to, -6) < range.from ? range.from : addDays(range.to, -6);
  const muscles7 = muscleVolume({ ...dims, from: last7From, to: range.to });
  const musclesAvg = perWeek(muscleVolume(af), weeksInRange);
  const lastTrained = muscleLastTrained({ ...dims, to: range.to });
  const exercises = trainedExercises(af, 12).filter((e) => e.metric === 'weight_reps');
  // Plateau check: last ~4 months of each frequently trained lift (ending at the range end).
  const check = exercises.slice(0, 6);
  const series = exerciseSeriesMany(
    check.map((e) => e.exerciseId),
    { ...dims, exerciseId: null, family: null, equipment: null, from: addDays(range.to, -119), to: range.to },
  );
  const plateaus = check.map((e) => {
    const pts = series.get(e.exerciseId) ?? [];
    const r = detectPlateau(pts.map((p) => ({ at: p.at, value: p.bestE1rm })));
    return { exerciseId: e.exerciseId, name: e.name, status: r.status, changePct: r.changePct, sessions: pts.length };
  });
  return { range, firstDay, cur, prev, bucket, bars, muscles7, musclesAvg, weeksInRange, lastTrained, exercises, plateaus };
}
