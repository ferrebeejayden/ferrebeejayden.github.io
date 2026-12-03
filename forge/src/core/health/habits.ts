/**
 * Habit / supplement schedule maths. Days use ISO weekday indices (0 = Monday … 6 = Sunday).
 *  - Only scheduled days count; unscheduled days neither extend nor break a streak.
 *  - Today never breaks a streak while it is still open; it adds once the target is met.
 */
import { addDays, weekday, type DayKey } from '../dates';

export interface Schedule {
  /** Count needed for the day to be "done" (≥ 1). */
  target: number;
  /** Scheduled ISO weekdays; empty means every day. */
  days: number[];
}

export const isScheduled = (s: Schedule, date: DayKey) => !s.days.length || s.days.includes(weekday(date));
export const isDone = (s: Schedule, value: number | undefined) => (value ?? 0) >= Math.max(1, s.target);

export interface StreakResult {
  current: number;
  longest: number;
}

/**
 * @param values count per day
 * @param since first day to consider (e.g. when the habit was created); defaults to the first log
 */
export function streak(s: Schedule, values: Map<DayKey, number>, today: DayKey, since?: DayKey): StreakResult {
  const logged = [...values.entries()]
    .filter(([, v]) => v > 0)
    .map(([d]) => d)
    .sort();
  const start = [since, logged[0]].filter((x): x is DayKey => !!x).sort()[0];
  if (!start || start > today) return { current: 0, longest: 0 };
  let run = 0;
  let longest = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(s, d)) continue;
    if (isDone(s, values.get(d))) {
      run++;
      longest = Math.max(longest, run);
    } else if (d !== today) run = 0;
  }
  return { current: run, longest };
}

/** Completed ÷ scheduled days in [from, to]; today only counts once done. */
export function adherence(s: Schedule, values: Map<DayKey, number>, from: DayKey, to: DayKey, today: DayKey): { done: number; scheduled: number; pct: number | null } {
  let done = 0;
  let scheduled = 0;
  for (let d = from; d <= to && d <= today; d = addDays(d, 1)) {
    if (!isScheduled(s, d)) continue;
    const ok = isDone(s, values.get(d));
    if (d === today && !ok) continue;
    scheduled++;
    if (ok) done++;
  }
  return { done, scheduled, pct: scheduled ? done / scheduled : null };
}

/**
 * Dose-level adherence for schedules with several doses a day: doses taken (capped at the
 * target per day) ÷ doses due, over scheduled days in [from, to]. Today only counts the doses
 * already taken, so an open day never lowers the figure. Extra doses never push it above 100%.
 */
export function doseAdherence(s: Schedule, values: Map<DayKey, number>, from: DayKey, to: DayKey, today: DayKey): { taken: number; due: number; pct: number | null } {
  const target = Math.max(1, s.target);
  let taken = 0;
  let due = 0;
  for (let d = from; d <= to && d <= today; d = addDays(d, 1)) {
    if (!isScheduled(s, d)) continue;
    const v = Math.min(target, values.get(d) ?? 0);
    taken += v;
    due += d === today ? v : target;
  }
  return { taken, due, pct: due ? taken / due : null };
}

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function scheduleLabel(days: number[], short: readonly string[]): string {
  const d = [...new Set(days)].sort();
  if (!d.length || d.length === 7) return 'Every day';
  if (d.join() === '0,1,2,3,4') return 'Weekdays';
  if (d.join() === '5,6') return 'Weekends';
  return d.map((i) => short[i]).join(', ');
}
