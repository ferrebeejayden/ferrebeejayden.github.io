/**
 * Muscle activity for the muscle map screen: how much and how often each muscle has been
 * trained, from logged sets. This is training activity (hard sets logged), not muscle growth
 * or recovery; the screen says so.
 *
 * Set rules are the analytics module's (`muscleSetsByDay`): completed, non-warm-up sets of
 * strength-type exercises with RIR ≤ 4 (or RPE ≥ 6, failure/AMRAP, or no effort logged); a
 * one-sided set counts ½. "Weekly sets" are effective sets: sets where the muscle is a main
 * mover, plus half the sets where it meaningfully assists, as on Progress. Weights come from the
 * one contribution model (core/training/contribution.ts); stabilisers count 0 and never appear.
 *
 * Two queries: an overview for every muscle (the map colours) and a detail for one muscle.
 * Both read only the window they need and aggregate per exercise and day in SQL.
 */
import { addDays, dayKey, diffDays, startOfDayMs, startOfWeek, type DayKey } from '@/core/dates';
import { combinedSets, roleWeight } from '@/core/training/contribution';
import { MUSCLES, type MuscleId, type TrackingMetric } from '@/core/types';

import { db, type Param } from '../driver';
import { ALIVE } from '../helpers';
import { exerciseSeries, muscleLastTrained, muscleSetsByDay, muscleVolume, type MuscleDayRow } from './analytics';
import type { PrRow } from './sessions';

/** Weeks shown in the detail chart and used for the long frequency figure. */
export const DETAIL_WEEKS = 12;
/** Weeks averaged for the map colours and the short frequency figure. */
export const RECENT_WEEKS = 4;

export interface MuscleActivitySummary {
  muscle: MuscleId;
  /** Effective sets in the current week so far. */
  thisWeek: number;
  /** Effective sets a week, averaged over the last 4 weeks (28 days to today). */
  weeklyAvg: number;
  /** Last session with a working set where it was a main mover (epoch ms), any time. */
  lastTrainedAt: number | null;
  /** The same two figures split: sets as a main mover and sets where it assisted (not halved). */
  thisWeekDirect: number;
  thisWeekSecondary: number;
  directAvg: number;
  secondaryAvg: number;
}

/** Which sets a figure counts: direct + ½ assisting (as everywhere else), direct only, or assisting only. */
export type SetCount = 'effective' | 'direct' | 'secondary';

/** One figure from direct and assisting sets, by `count`. */
export const countSets = (direct: number, secondary: number, count: SetCount) => (count === 'direct' ? direct : count === 'secondary' ? secondary : combinedSets(direct, secondary));

const effective = combinedSets;

/** Every muscle's recent activity (muscles never trained have zeros). */
export function muscleActivityOverview(today: DayKey, weekStart = 0): Map<MuscleId, MuscleActivitySummary> {
  const week = startOfWeek(today, weekStart);
  const recentFrom = addDays(today, -(RECENT_WEEKS * 7 - 1));
  const from = week < recentFrom ? week : recentFrom;
  const rows = muscleSetsByDay({ from, to: today });
  const last = muscleLastTrained({ to: today });
  const out = new Map<MuscleId, MuscleActivitySummary>(
    MUSCLES.map((m) => [m, { muscle: m, thisWeek: 0, weeklyAvg: 0, lastTrainedAt: last.get(m) ?? null, thisWeekDirect: 0, thisWeekSecondary: 0, directAvg: 0, secondaryAvg: 0 }]),
  );
  for (const r of rows) {
    const s = out.get(r.muscle);
    if (!s) continue;
    const primary = r.role === 'primary';
    const w = roleWeight(r.role) * r.sets;
    if (r.day >= week) {
      s.thisWeek += w;
      if (primary) s.thisWeekDirect += r.sets;
      else s.thisWeekSecondary += r.sets;
    }
    if (r.day >= recentFrom) {
      s.weeklyAvg += w / RECENT_WEEKS;
      if (primary) s.directAvg += r.sets / RECENT_WEEKS;
      else s.secondaryAvg += r.sets / RECENT_WEEKS;
    }
  }
  return out;
}

export interface MuscleRangeActivity {
  /** Weeks covered (days / 7, at least 1). */
  weeks: number;
  /** Average hard sets a week per muscle in the range: main mover and assisting (not halved). */
  byMuscle: Map<MuscleId, { direct: number; secondary: number }>;
}

/**
 * Every muscle's average weekly sets over any date range (the muscle map's 12-week, 6-month and
 * custom ranges). One aggregate query bounded by the dates; same set rules as the overview.
 */
export function muscleActivityRange(from: DayKey, to: DayKey): MuscleRangeActivity {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const weeks = Math.max(1, (diffDays(a, b) + 1) / 7);
  const mv = muscleVolume({ from: a, to: b });
  const byMuscle = new Map<MuscleId, { direct: number; secondary: number }>(MUSCLES.map((m) => [m, { direct: (mv.get(m)?.direct ?? 0) / weeks, secondary: (mv.get(m)?.secondary ?? 0) / weeks }]));
  return { weeks, byMuscle };
}

export interface MuscleWeek {
  /** First day of the week. */
  week: DayKey;
  /** Hard sets as a main mover. */
  direct: number;
  /** Hard sets as an assisting muscle (not weighted). */
  secondary: number;
  /** direct + ½ secondary. */
  effective: number;
}

export interface MuscleExercise {
  exerciseId: string;
  name: string;
  /** Main mover or assisting, from the exercise's muscle list. */
  role: 'primary' | 'secondary';
  /** Hard sets in the last 12 weeks. */
  sets: number;
  /** Days it was done in the last 12 weeks. */
  days: number;
  lastAt: number;
}

export type MusclePr = PrRow & { exercise_name: string; metric: TrackingMetric | null };

export interface MuscleTrend {
  exerciseId: string;
  name: string;
  /** Best estimated 1RM per session (kg, oldest first), sessions with an estimate only. */
  points: { at: number; e1rm: number }[];
  first: number;
  last: number;
  best: number;
}

export interface MuscleActivityDetail {
  muscle: MuscleId;
  /** Oldest first: the current week last. */
  weeks: MuscleWeek[];
  thisWeek: MuscleWeek;
  /** Days with a hard set as a main mover, per week: last 4 weeks and last 12 weeks. */
  daysPerWeek4: number;
  daysPerWeek12: number;
  /** As above, counting days it only assisted too. */
  anyDaysPerWeek4: number;
  anyDaysPerWeek12: number;
  /** Exercises that trained it in the last 12 weeks, main movers first, then most recent. */
  exercises: MuscleExercise[];
  /** Records on those exercises in the last 12 weeks, newest first (at most 6). */
  prs: MusclePr[];
  /** Best e1RM trend of its most-trained main-mover exercise (weight and reps only), if any. */
  trend: MuscleTrend | null;
  /** Last session with a working set as a main mover, any time (epoch ms). */
  lastTrainedAt: number | null;
  /** Whole days since that session's day (0 = today), or null. */
  daysSince: number | null;
}

/** Days with any row in [from, today], optionally main-mover rows only. */
function countDays(rows: MuscleDayRow[], from: DayKey, primaryOnly: boolean): number {
  const days = new Set<string>();
  for (const r of rows) if (r.day >= from && (!primaryOnly || r.role === 'primary')) days.add(r.day);
  return days.size;
}

/** One muscle's activity over the last 12 weeks, plus its last-trained time. */
export function muscleActivityDetail(muscle: MuscleId, today: DayKey, weekStart = 0): MuscleActivityDetail {
  const current = startOfWeek(today, weekStart);
  const firstWeek = addDays(current, -7 * (DETAIL_WEEKS - 1));
  const from12 = addDays(today, -(DETAIL_WEEKS * 7 - 1));
  const from4 = addDays(today, -(RECENT_WEEKS * 7 - 1));
  const from = firstWeek < from12 ? firstWeek : from12;
  const rows = muscleSetsByDay({ from, to: today }, [muscle]);

  const weeks: MuscleWeek[] = Array.from({ length: DETAIL_WEEKS }, (_, i) => ({ week: addDays(firstWeek, 7 * i), direct: 0, secondary: 0, effective: 0 }));
  for (const r of rows) {
    const i = Math.floor(diffDays(firstWeek, r.day) / 7);
    const w = weeks[i];
    if (!w) continue;
    if (r.role === 'primary') w.direct += r.sets;
    else w.secondary += r.sets;
  }
  for (const w of weeks) w.effective = effective(w.direct, w.secondary);

  // Exercises in the 12-week window (rows before it only fill the first chart week).
  const recent = rows.filter((r) => r.day >= from12);
  const byEx = new Map<string, { role: 'primary' | 'secondary'; sets: number; days: Set<string>; lastAt: number }>();
  for (const r of recent) {
    const e = byEx.get(r.exerciseId) ?? { role: r.role, sets: 0, days: new Set<string>(), lastAt: 0 };
    e.sets += r.sets;
    e.days.add(r.day);
    e.lastAt = Math.max(e.lastAt, r.lastAt);
    byEx.set(r.exerciseId, e);
  }
  const ids = [...byEx.keys()];
  const info = new Map<string, { name: string; metric: TrackingMetric | null }>();
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    for (const r of db().all<{ id: string; name: string; metric: TrackingMetric | null }>(
      `SELECT l.exercise_id AS id, COALESCE(MAX(e.name), MAX(l.exercise_name)) AS name, COALESCE(MAX(e.metric), MAX(l.metric)) AS metric
       FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id WHERE l.exercise_id IN (${marks}) AND l.${ALIVE} GROUP BY l.exercise_id`,
      ids as Param[],
    ))
      info.set(r.id, { name: r.name, metric: r.metric });
  }
  const exercises: MuscleExercise[] = ids
    .map((id) => {
      const e = byEx.get(id)!;
      return { exerciseId: id, name: info.get(id)?.name ?? id, role: e.role, sets: e.sets, days: e.days.size, lastAt: e.lastAt };
    })
    .sort((a, b) => (a.role === b.role ? b.lastAt - a.lastAt : a.role === 'primary' ? -1 : 1));

  const fromMs = startOfDayMs(from12);
  const prs: MusclePr[] = ids.length
    ? db().all<MusclePr>(
        `SELECT p.*, COALESCE(e.name, (SELECT exercise_name FROM exercise_logs WHERE exercise_id = p.exercise_id LIMIT 1)) AS exercise_name, e.metric AS metric
         FROM personal_records p JOIN workout_sessions s ON s.id = p.session_id AND s.${ALIVE} LEFT JOIN exercises e ON e.id = p.exercise_id
         WHERE p.${ALIVE} AND p.exercise_id IN (${ids.map(() => '?').join(',')}) AND p.achieved_at >= ? ORDER BY p.achieved_at DESC LIMIT 6`,
        [...(ids as Param[]), fromMs],
      )
    : [];

  // The main-mover exercise with the most sets (weight and reps only), for an e1RM trend.
  const top = exercises.filter((e) => e.role === 'primary' && (info.get(e.exerciseId)?.metric ?? 'weight_reps') === 'weight_reps').sort((a, b) => b.sets - a.sets || b.lastAt - a.lastAt)[0];
  let trend: MuscleTrend | null = null;
  if (top) {
    const points = exerciseSeries(top.exerciseId, { from: from12, to: today })
      .filter((p) => p.bestE1rm > 0)
      .map((p) => ({ at: p.at, e1rm: p.bestE1rm }));
    if (points.length >= 2) trend = { exerciseId: top.exerciseId, name: top.name, points, first: points[0].e1rm, last: points[points.length - 1].e1rm, best: Math.max(...points.map((p) => p.e1rm)) };
  }

  const lastTrainedAt = muscleLastTrained({ to: today }).get(muscle) ?? null;
  return {
    muscle,
    weeks,
    thisWeek: weeks[weeks.length - 1],
    daysPerWeek4: countDays(rows, from4, true) / RECENT_WEEKS,
    daysPerWeek12: countDays(rows, from12, true) / DETAIL_WEEKS,
    anyDaysPerWeek4: countDays(rows, from4, false) / RECENT_WEEKS,
    anyDaysPerWeek12: countDays(rows, from12, false) / DETAIL_WEEKS,
    exercises,
    prs,
    trend,
    lastTrainedAt,
    daysSince: lastTrainedAt == null ? null : Math.max(0, diffDays(dayKey(lastTrainedAt), today)),
  };
}

/** Legend buckets for the map colours, in words (colour is never the only signal). */
export const ACTIVITY_BUCKETS = [
  { min: 0, max: 0, label: 'None' },
  { min: 0.01, max: 4.99, label: 'Under 5 sets' },
  { min: 5, max: 9.99, label: '5–9 sets' },
  { min: 10, max: 19.99, label: '10–19 sets' },
  { min: 20, max: Infinity, label: '20 or more' },
] as const;

/** Bucket index (0–4) for a number of weekly sets. */
export function activityBucket(sets: number): number {
  if (!(sets > 0)) return 0;
  if (sets < 5) return 1;
  if (sets < 10) return 2;
  if (sets < 20) return 3;
  return 4;
}
