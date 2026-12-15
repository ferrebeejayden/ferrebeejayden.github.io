/**
 * The weekly schedule strip on the "My training plan" card: which days to show (the calendar
 * week, or the current rotation cycle), each day's state, and the week's completed vs planned
 * count. Pure (it takes calendar days already read from the database) so it is unit tested.
 */
import { addDays, diffDays, startOfWeek, WEEKDAY_LETTER, WEEKDAY_SHORT, weekday, type DayKey } from '@/core/dates';
import type { DayStatus } from '@/core/training/stats';
import { repeats, type ProgramMeta } from '@/db/repos/programs';

/** Calendar-day fields the strip needs (a CalendarDay from the programs repo fits). */
export interface StripSource {
  date: DayKey;
  status: DayStatus;
  sessions: readonly { name: string }[];
  scheduled: readonly { id?: string; kind: string; status: string; title: string | null; template_name?: string | null; is_deload?: number | boolean | null; original_date?: DayKey | null }[];
  /** Rows moved by a whole-plan shift: planned, not rescheduled (CalendarDay.shifted). */
  shifted?: readonly string[];
}

export interface StripPlan {
  startDate: DayKey | null;
  cycleDays: number;
  lengthWeeks: number;
  scheduleMode?: 'calendar' | 'rotation';
  meta?: ProgramMeta | null;
}

/**
 * A day's state on the strip. 'rescheduled': a workout the user moved to this day, still to
 * do (today shows 'today', with `rescheduled` set). Rest days are never 'missed'.
 */
export type StripState = 'done' | 'today' | 'upcoming' | 'rescheduled' | 'missed' | 'rest' | 'cardio' | 'recovery' | 'empty';

export interface StripDay {
  date: DayKey;
  /** "Mon" (weekly plans) or "Day 3" (rotations). */
  label: string;
  /** One or two characters for the narrow cell: "M" or "3". */
  short: string;
  /** The workout's name, "Rest day", or null when nothing is planned. */
  title: string | null;
  state: StripState;
  isToday: boolean;
  deload: boolean;
  /** A workout on this day was moved here from another day. */
  rescheduled: boolean;
  /** The day it was first planned for (the first moved workout), else null. */
  movedFrom: DayKey | null;
  /** Workouts planned on the day (2 or more: several sessions). */
  workouts: number;
}

export interface StripModel {
  days: StripDay[];
  /** Days with a workout on the plan. */
  planned: number;
  /** Planned workout days that were completed. */
  done: number;
  /** Workouts on days without a planned workout. */
  extra: number;
  /** The next planned workout from today on (today included), if any. */
  next: StripDay | null;
  /** "This week" for weekly plans, otherwise "This cycle". */
  scope: 'week' | 'cycle';
}

/** Longest rotation shown in full; longer cycles show a week-long window around today. */
export const MAX_CYCLE_CELLS = 10;

/** Weekly plans pinned to weekdays use the calendar week; rotations use the cycle. */
export function isWeekly(p: Pick<StripPlan, 'cycleDays' | 'scheduleMode'>): boolean {
  return p.cycleDays === 7 && p.scheduleMode !== 'rotation';
}

/**
 * Days the strip covers. Weekly plans: the calendar week containing today. Rotations: the
 * current cycle (the first cycle before the plan starts, the last one after it ends); cycles
 * longer than MAX_CYCLE_CELLS show seven days from two days before today.
 */
export function stripWindow(p: StripPlan, today: DayKey, weekStart: number): { from: DayKey; to: DayKey; scope: 'week' | 'cycle' } {
  if (isWeekly(p) || !p.startDate || p.cycleDays < 1) {
    const from = startOfWeek(today, weekStart);
    return { from, to: addDays(from, 6), scope: 'week' };
  }
  // A repeating plan has no last cycle: the current one is always today's.
  const total = repeats(p) ? Number.MAX_SAFE_INTEGER : Math.max(1, p.lengthWeeks) * p.cycleDays;
  const n = Math.min(Math.max(diffDays(p.startDate, today), 0), total - 1);
  if (p.cycleDays > MAX_CYCLE_CELLS) {
    const from = addDays(today, -2);
    return { from, to: addDays(from, 6), scope: 'cycle' };
  }
  const from = addDays(p.startDate, Math.floor(n / p.cycleDays) * p.cycleDays);
  return { from, to: addDays(from, p.cycleDays - 1), scope: 'cycle' };
}

function stateOf(d: StripSource, today: DayKey): StripState {
  switch (d.status) {
    case 'completed':
    case 'unplanned_workout':
      return 'done';
    case 'missed':
      return 'missed';
    case 'rest':
      return 'rest';
    case 'cardio':
      return 'cardio';
    case 'active_recovery':
      return 'recovery';
    case 'planned':
      return d.date === today ? 'today' : 'upcoming';
    case 'rescheduled':
      return d.date === today ? 'today' : 'rescheduled';
    default:
      return 'empty';
  }
}

function titleOf(d: StripSource): string | null {
  const w = d.scheduled.find((s) => s.kind === 'workout') ?? d.scheduled[0];
  if (w) {
    if (w.kind === 'rest') return d.sessions[0]?.name ?? 'Rest day';
    if (w.kind === 'cardio') return w.title ?? 'Cardio';
    if (w.kind === 'active_recovery') return w.title ?? 'Active recovery';
    return w.template_name ?? w.title ?? d.sessions[0]?.name ?? 'Workout';
  }
  return d.sessions[0]?.name ?? null;
}

/** Builds the strip for the given days (already limited to the window). */
export function planStrip(days: readonly StripSource[], today: DayKey, p: StripPlan): StripModel {
  const weekly = isWeekly(p) || !p.startDate;
  const out: StripDay[] = days.map((d) => {
    const cycleIdx = p.startDate && p.cycleDays > 0 ? (((diffDays(p.startDate, d.date) % p.cycleDays) + p.cycleDays) % p.cycleDays) + 1 : null;
    const wd = weekday(d.date);
    const moved = d.scheduled.find((s) => s.kind === 'workout' && !!s.original_date && s.original_date !== d.date && !(s.id && d.shifted?.includes(s.id)));
    return {
      date: d.date,
      label: weekly || cycleIdx == null ? WEEKDAY_SHORT[wd] : `Day ${cycleIdx}`,
      short: weekly || cycleIdx == null ? WEEKDAY_LETTER[wd] : String(cycleIdx),
      title: titleOf(d),
      state: stateOf(d, today),
      isToday: d.date === today,
      deload: d.scheduled.some((s) => !!s.is_deload),
      rescheduled: !!moved,
      movedFrom: moved?.original_date ?? null,
      workouts: d.scheduled.filter((s) => s.kind === 'workout').length,
    };
  });
  let planned = 0;
  let done = 0;
  let extra = 0;
  days.forEach((d, i) => {
    const hasWorkout = d.scheduled.some((s) => s.kind === 'workout');
    if (hasWorkout) {
      planned++;
      if (out[i].state === 'done') done++;
    } else if (d.sessions.length) extra++;
  });
  const next = out.find((d, i) => d.date >= today && (d.state === 'today' || d.state === 'upcoming' || d.state === 'rescheduled') && days[i].scheduled.some((s) => s.kind === 'workout')) ?? null;
  return { days: out, planned, done, extra, next, scope: weekly ? 'week' : 'cycle' };
}

const STATE_WORDS: Record<StripState, string> = {
  done: 'done',
  today: 'planned for today',
  upcoming: 'planned',
  rescheduled: 'rescheduled',
  missed: 'missed',
  rest: 'rest day',
  cardio: 'cardio',
  recovery: 'active recovery',
  empty: 'nothing planned',
};

/** One sentence per day for screen readers ("Mon, Upper A, done. Tue, rest day."). */
export function stripSummary(model: Pick<StripModel, 'days'>): string {
  return model.days
    .map((d) => {
      const name = d.title && d.state !== 'rest' ? `${d.title}, ` : '';
      const more = d.workouts > 1 ? `, ${d.workouts} workouts` : '';
      const moved = d.rescheduled && d.state !== 'rescheduled' && d.state !== 'done' ? ', rescheduled' : '';
      return `${d.label}${d.isToday ? ' (today)' : ''}, ${name}${STATE_WORDS[d.state]}${moved}${more}${d.deload ? ', deload' : ''}.`;
    })
    .join(' ');
}

/** "2 of 4 workouts done" (+ "· 1 extra"). */
export function progressText(m: Pick<StripModel, 'planned' | 'done' | 'extra'>): string {
  const base = m.planned ? `${m.done} of ${m.planned} workout${m.planned === 1 ? '' : 's'} done` : m.done || m.extra ? '' : 'No workouts planned';
  const extra = m.extra ? `${m.extra} extra workout${m.extra === 1 ? '' : 's'}` : '';
  return [base, extra].filter(Boolean).join(' · ');
}
