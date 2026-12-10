/**
 * The week at a glance for Home: which days were trained, planned, missed or rest, how many
 * planned workouts are done, and the next rest day. Pure; takes calendar days (see
 * calendarRange in db/repos/programs).
 */
import type { DayKey } from '@/core/dates';
import type { DayStatus } from '@/core/training/stats';

export type WeekDayState = 'done' | 'planned' | 'missed' | 'rest' | 'cardio' | 'recovery' | 'none';

export interface WeekDayInput {
  date: DayKey;
  status: DayStatus;
  scheduled: readonly { kind: 'workout' | 'rest' | 'cardio' | 'active_recovery'; status: 'planned' | 'completed' | 'skipped' }[];
}

export interface WeekDay {
  date: DayKey;
  state: WeekDayState;
  isToday: boolean;
  /** A workout (strength session) was planned for the day. */
  plannedWorkout: boolean;
}

export interface WeekOverview {
  days: WeekDay[];
  /** Days trained this week (planned or not). */
  done: number;
  /** Days with a planned workout. */
  planned: number;
  /** Planned workout days that were done. */
  plannedDone: number;
  /** Planned workout days in the past that weren't done (or were skipped). */
  missed: number;
  /** Planned workout days from today on that aren't done yet. */
  remaining: number;
  /** Workouts on days with no workout planned. */
  extra: number;
  restDays: DayKey[];
  /** First planned rest day from today on (null if none this week). */
  nextRest: DayKey | null;
  /** Planned workouts, or the weekly goal from setup when nothing is planned. */
  target: number;
  /** True when anything is on the calendar this week. */
  hasPlan: boolean;
}

const STATE: Record<DayStatus, WeekDayState> = {
  completed: 'done',
  unplanned_workout: 'done',
  planned: 'planned',
  // A workout moved to this day is still a planned workout on Home.
  rescheduled: 'planned',
  missed: 'missed',
  rest: 'rest',
  cardio: 'cardio',
  active_recovery: 'recovery',
  none: 'none',
};

/** `weeklyGoal`: training days a week from setup, used as the target when nothing is planned. */
export function weekOverview(days: readonly WeekDayInput[], today: DayKey, weeklyGoal = 0): WeekOverview {
  const out: WeekDay[] = days.map((d) => ({ date: d.date, state: STATE[d.status], isToday: d.date === today, plannedWorkout: d.scheduled.some((s) => s.kind === 'workout') }));
  const planned = out.filter((d) => d.plannedWorkout);
  const plannedDone = planned.filter((d) => d.state === 'done').length;
  const missed = planned.filter((d) => d.state === 'missed').length;
  const remaining = planned.filter((d) => d.state === 'planned' && d.date >= today).length;
  const done = out.filter((d) => d.state === 'done').length;
  const restDays = out.filter((d) => d.state === 'rest').map((d) => d.date);
  const hasPlan = days.some((d) => d.scheduled.length > 0);
  return {
    days: out,
    done,
    planned: planned.length,
    plannedDone,
    missed,
    remaining,
    extra: out.filter((d) => d.state === 'done' && !d.plannedWorkout).length,
    restDays,
    nextRest: restDays.find((d) => d >= today) ?? null,
    target: planned.length || Math.max(0, Math.round(weeklyGoal)),
    hasPlan,
  };
}

/** "3 of 4 planned workouts done", "2 workouts · goal 3", "No workouts yet this week". */
export function weekHeadline(w: Pick<WeekOverview, 'done' | 'planned' | 'plannedDone' | 'extra' | 'target'>): string {
  if (w.planned) {
    const base = `${w.plannedDone} of ${w.planned} planned workout${w.planned === 1 ? '' : 's'} done`;
    return w.extra ? `${base} · +${w.extra} extra` : base;
  }
  if (w.target) return `${w.done} of ${w.target} workout${w.target === 1 ? '' : 's'} · weekly goal`;
  return w.done ? `${w.done} workout${w.done === 1 ? '' : 's'} this week` : 'No workouts yet this week';
}
