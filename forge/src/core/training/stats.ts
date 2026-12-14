import { addDays, diffDays, startOfWeek, type DayKey } from '../dates';

/**
 * Weekly consistency streak. A week counts if the user completed at least
 * `target(week)` workouts (defaults to 1). The current, unfinished week never breaks
 * the streak; it only adds to it once met. Planned rest days are irrelevant here,
 * so they never count as "missed".
 */
export function weeklyStreaks(workoutDays: DayKey[], todayKey: DayKey, weekStart = 0, target: (weekStartKey: DayKey) => number = () => 1): { current: number; longest: number } {
  if (!workoutDays.length) return { current: 0, longest: 0 };
  const counts = new Map<DayKey, number>();
  for (const d of workoutDays) {
    const w = startOfWeek(d, weekStart);
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const thisWeek = startOfWeek(todayKey, weekStart);
  const first = [...counts.keys()].sort()[0];
  let longest = 0;
  let run = 0;
  for (let w = first; w <= thisWeek; w = addDays(w, 7)) {
    const met = (counts.get(w) ?? 0) >= Math.max(1, target(w));
    if (met) {
      run++;
      longest = Math.max(longest, run);
    } else if (w !== thisWeek) {
      run = 0;
    }
  }
  // `run` is the streak ending at this week (or last week if this week isn't met yet).
  return { current: run, longest };
}

export interface PlannedDay {
  date: DayKey;
  kind: 'workout' | 'rest' | 'cardio' | 'active_recovery';
  status: 'planned' | 'completed' | 'skipped';
  /** The user moved it here from the day it was first planned for. */
  rescheduled?: boolean;
}

/**
 * A planned strength workout whose day has passed without a workout. Rest, cardio and active
 * recovery days are never missed, and a skipped or completed workout isn't either.
 */
export function isMissed(row: Pick<PlannedDay, 'date' | 'kind' | 'status'>, todayKey: DayKey, didWorkout = false): boolean {
  return row.kind === 'workout' && row.status === 'planned' && row.date < todayKey && !didWorkout;
}

/**
 * Planned-workout completion % over past days (today excluded unless completed). Only strength
 * workouts count: rest, cardio and active-recovery days are never missed.
 */
export function plannedCompletion(days: PlannedDay[], todayKey: DayKey): { planned: number; completed: number; missed: number; pct: number | null } {
  let planned = 0;
  let completed = 0;
  let missed = 0;
  for (const d of days) {
    if (d.kind !== 'workout') continue;
    if (d.date > todayKey) continue;
    if (d.date === todayKey && d.status !== 'completed') continue;
    planned++;
    if (d.status === 'completed') completed++;
    else missed++;
  }
  return { planned, completed, missed, pct: planned ? completed / planned : null };
}

/**
 * Status of a calendar day given its plan and what happened. 'rescheduled': a workout the user
 * moved here, still to do (today or later); the day it was moved from shows nothing.
 */
export type DayStatus = 'completed' | 'planned' | 'rescheduled' | 'missed' | 'rest' | 'cardio' | 'active_recovery' | 'unplanned_workout' | 'none';

/**
 * Only a planned strength workout can be missed (or 'completed' by any workout that day). Rest,
 * cardio and active-recovery days are never missed, whether or not anything was logged: a
 * cardio day is 'completed' once cardio is logged, and stays 'cardio' otherwise. An
 * active-recovery day stays 'active_recovery' when its light session is done (it is not a
 * workout); `didWorkout` should leave that session out, so a hard workout on the day shows as
 * an unplanned workout.
 */
export function dayStatus(date: DayKey, todayKey: DayKey, plan: PlannedDay | undefined, didWorkout: boolean, didCardio: boolean): DayStatus {
  if (plan) {
    switch (plan.kind) {
      case 'workout':
        if (plan.status === 'completed' || didWorkout) return 'completed';
        if (plan.status === 'skipped' || date < todayKey) return 'missed';
        return plan.rescheduled ? 'rescheduled' : 'planned';
      case 'rest':
        return didWorkout ? 'unplanned_workout' : 'rest';
      case 'cardio':
        if (plan.status === 'completed' || didCardio) return 'completed';
        return didWorkout ? 'unplanned_workout' : 'cardio';
      default:
        return didWorkout ? 'unplanned_workout' : 'active_recovery';
    }
  }
  if (didWorkout) return 'unplanned_workout';
  if (didCardio) return 'cardio';
  return 'none';
}

export type TrendStatus = 'progressing' | 'plateau' | 'regressing' | 'insufficient';

/**
 * Plateau detection on per-session best e1RM (most recent LAST). Compares the best of the
 * last `recent` sessions to the best before that. Needs ≥ recent + 2 sessions spanning ≥ 21 days.
 */
export function detectPlateau(points: { at: number; value: number }[], recent = 3, thresholdPct = 1): { status: TrendStatus; changePct: number | null } {
  const pts = points.filter((p) => p.value > 0);
  if (pts.length < recent + 2) return { status: 'insufficient', changePct: null };
  const span = (pts[pts.length - 1].at - pts[0].at) / 86400000;
  if (span < 21) return { status: 'insufficient', changePct: null };
  const last = pts.slice(-recent);
  const before = pts.slice(Math.max(0, pts.length - recent - 6), -recent);
  const bLast = Math.max(...last.map((p) => p.value));
  const bBefore = Math.max(...before.map((p) => p.value));
  const changePct = ((bLast - bBefore) / bBefore) * 100;
  if (changePct >= thresholdPct) return { status: 'progressing', changePct };
  if (changePct <= -3) return { status: 'regressing', changePct };
  return { status: 'plateau', changePct };
}

/** Least-squares slope (units per day) of y over time. */
export function slopePerDay(points: { at: number; value: number }[]): number | null {
  if (points.length < 2) return null;
  const xs = points.map((p) => p.at / 86400000);
  const ys = points.map((p) => p.value);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? num / den : null;
}

export function daysSince(dateKey: DayKey | null | undefined, todayKey: DayKey): number | null {
  return dateKey ? diffDays(dateKey, todayKey) : null;
}
