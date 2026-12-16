/**
 * Everything the Progress screen shows, for one set of filters, in a single synchronous load.
 * All heavy lifting is SQL aggregation (db/repos/analytics), so this stays fast with years of data.
 */
import { addDays, MONTHS_SHORT, parseDay, type DayKey } from '@/core/dates';
import type { UnderTrained } from '@/core/coach/summary';
import { detectPlateau, type TrendStatus } from '@/core/training/stats';
import type { Experience, MuscleId } from '@/core/types';
import {
  exerciseSeriesMany,
  firstSessionDay,
  muscleVolume,
  plannedWorkoutDays,
  rangeTotals,
  totalsFromWeeks,
  trainedExercises,
  weeklySeries,
  type MuscleVolume,
  type RangeTotals,
  type TrainedExercise,
  type WeekPoint,
} from '@/db/repos/analytics';

import { adherenceByWeek, averageMinutes, bucketAdherence, classifyPlanned, consistency, type Adherence, type AdherenceWeek, type Consistency } from './adherence';
import { dimensionFilters, resolveRange, toAnalytics, type ProgressFilters, type ResolvedRange } from './filters';
import { underTrainedAt } from './underTrained';

export type BarBucket = 'week' | 'month' | 'quarter';

export interface TrendBar {
  key: string;
  label: string;
  /** Per-week average for month/quarter buckets. */
  hardSets: number;
  volumeKg: number;
  workouts: number;
  /** Average length of the workouts with a recorded time (minutes), null when none had one. */
  minutes: number | null;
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
  exercises: TrainedExercise[];
  plateaus: PlateauRow[];
  /** Weeks with a workout in the range (gym, plan and exercise filters apply). */
  consistency: Consistency;
  /** Planned workout days vs done (plan filter applies; rest days, moved workouts and breaks left out). */
  adherence: Adherence & { bars: AdherenceWeek[] };
  /** Under-trained muscles in the 4 weeks to the range end (gym and plan filters; none with exercise filters). */
  underTrained: UnderTrained[];
  /** Workout length over the range: only workouts with a recorded time of 1 minute to 6 hours. */
  length: { avgMinutes: number | null; timed: number };
}

export interface ProgressContext {
  /** Recovery breaks: planned days inside one are never counted as missed. */
  breaks?: readonly { from: DayKey; to: DayKey | null }[];
  experience?: Experience;
}

/** Week → month/quarter buckets so long ranges stay readable on a phone. */
export function bucketWeeks(weeks: WeekPoint[]): { bucket: BarBucket; bars: TrendBar[] } {
  const bucket: BarBucket = weeks.length <= 16 ? 'week' : weeks.length <= 78 ? 'month' : 'quarter';
  if (bucket === 'week') {
    return {
      bucket,
      bars: weeks.map((w) => {
        const d = parseDay(w.week);
        // Month first, as dates read everywhere else ("Dec 14"); charts shorten them (compactWeekLabel).
        return { key: w.week, label: `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`, hardSets: w.hardSets, volumeKg: w.volumeKg, workouts: w.workouts, minutes: averageMinutes([w]) };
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
      return { key, label: g.label, hardSets: sum('hardSets') / n, volumeKg: sum('volumeKg') / n, workouts: sum('workouts') / n, minutes: averageMinutes(g.weeks) };
    }),
  };
}

/** Scale per-range hard sets to a per-week average. */
function perWeek(m: Map<MuscleId, MuscleVolume>, weeks: number): Map<MuscleId, MuscleVolume> {
  const out = new Map<MuscleId, MuscleVolume>();
  for (const [k, v] of m) out.set(k, { muscle: k, direct: v.direct / weeks, secondary: v.secondary / weeks });
  return out;
}

export function loadProgress(f: ProgressFilters, todayKey: DayKey, weekStart = 0, ctx: ProgressContext = {}): ProgressData {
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
  // Consistency: a week still in progress without a workout yet doesn't end the current run.
  const cons = consistency(weeks, range.to >= todayKey);
  // Adherence: one bounded query over the range; days still to come are left out.
  const planned = classifyPlanned(plannedWorkoutDays(range.from, range.to, f.programId), todayKey, ctx.breaks ?? []);
  const adh = adherenceByWeek(planned, range.from, range.to, weekStart);
  const adherence = { ...adh, bars: bucketAdherence(adh.weeks, bucket) };
  // Under-trained: the coach's rule on the 4 weeks to the range end (exercise filters hide it).
  const exerciseFilter = !!(dims.equipment || dims.family || dims.exerciseId);
  const underTrained = exerciseFilter ? [] : underTrainedAt(range.to, { experience: ctx.experience ?? 'intermediate', weekStart, dims: { gymId: dims.gymId, programId: dims.programId } });
  const length = { avgMinutes: averageMinutes(weeks), timed: weeks.reduce((a, w) => a + (w.timedWorkouts ?? 0), 0) };
  return { range, firstDay, cur, prev, bucket, bars, muscles7, musclesAvg, weeksInRange, exercises, plateaus, consistency: cons, adherence, underTrained, length };
}
