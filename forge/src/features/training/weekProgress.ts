/**
 * "2 of 4 this week": planned strength workouts done this week. Pure; takes calendar days (see
 * calendarRange). Only hard workouts count: rest, cardio and active-recovery days never do, and
 * the light session of a recovery day isn't a workout. A workout done on a day with one planned
 * (started from the plan or not) ticks that one off; anything beyond the plan is extra. A
 * skipped workout leaves the count: skipping is a choice, not a miss.
 */
import type { DayKey } from '@/core/dates';

export interface WeekProgressDay {
  date: DayKey;
  sessions: readonly { id: string; scheduled_id?: string | null }[];
  scheduled: readonly { id: string; kind: string; status: string }[];
}

export interface WeekProgress {
  /** Planned strength workouts this week (skipped ones left out). */
  planned: number;
  /** Of those, done. */
  done: number;
  /** Workouts logged beyond the plan. */
  extra: number;
  /** Hard workouts logged this week (planned or not). */
  logged: number;
}

export function weekProgress(days: readonly WeekProgressDay[]): WeekProgress {
  const rows = days.flatMap((d) => d.scheduled);
  const workoutIds = new Set(rows.filter((r) => r.kind === 'workout').map((r) => r.id));
  const lightIds = new Set(rows.filter((r) => r.kind !== 'workout').map((r) => r.id));
  let planned = 0;
  let done = 0;
  let extra = 0;
  let logged = 0;
  for (const d of days) {
    const workouts = d.scheduled.filter((r) => r.kind === 'workout' && r.status !== 'skipped');
    const completed = workouts.filter((r) => r.status === 'completed').length;
    const open = workouts.length - completed;
    const hard = d.sessions.filter((s) => !s.scheduled_id || !lightIds.has(s.scheduled_id));
    // Sessions started from a planned workout are already counted by that row's status.
    const unlinked = hard.filter((s) => !s.scheduled_id || !workoutIds.has(s.scheduled_id)).length;
    const fill = Math.min(unlinked, open);
    planned += workouts.length;
    done += completed + fill;
    extra += unlinked - fill;
    logged += hard.length;
  }
  return { planned, done, extra, logged };
}

/**
 * The progress line: "2 of 4 this week" (+ "· 1 extra"), "1 of 3 this week" against the weekly
 * goal from setup when nothing is planned, or "2 workouts this week". Null for an empty week
 * with no plan and no goal.
 */
export function weekProgressText(p: WeekProgress, weeklyGoal = 0): string | null {
  if (p.planned) return `${p.done} of ${p.planned} this week${p.extra ? ` · ${p.extra} extra` : ''}`;
  if (weeklyGoal > 0) return `${p.logged} of ${weeklyGoal} this week`;
  return p.logged ? `${p.logged} workout${p.logged === 1 ? '' : 's'} this week` : null;
}
