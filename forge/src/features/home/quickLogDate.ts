/**
 * The day Quick log saves to (pure, for tests). The sheet opens on today; "Yesterday" and
 * "Earlier" move every entry (water, weight, steps, sleep, food) to that day. Starting a workout
 * is always now: for an earlier day the workout action becomes "Log past workout" (the Training
 * calendar's flow), which saves the workout on that day.
 */
import { addDays, type DayKey } from '@/core/dates';

export type QuickLogDay = 'today' | 'yesterday' | 'earlier';

export const QUICK_LOG_DAYS: readonly { value: QuickLogDay; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'earlier', label: 'Earlier' },
];

/** How far back "Earlier" goes (a year, like the Health screens' history). */
export const QUICK_LOG_MAX_DAYS_BACK = 365;

/** The latest day "Earlier" can be (the day before yesterday): the three choices never overlap. */
export const latestEarlierDay = (today: DayKey): DayKey => addDays(today, -2);
export const earliestQuickLogDay = (today: DayKey): DayKey => addDays(today, -QUICK_LOG_MAX_DAYS_BACK);

/** The day an "Earlier" choice starts on, kept between the two ends. */
export function clampEarlier(day: DayKey | null | undefined, today: DayKey): DayKey {
  const hi = latestEarlierDay(today);
  const lo = earliestQuickLogDay(today);
  if (!day || day > hi) return hi;
  return day < lo ? lo : day;
}

/** The day entries go to for a choice. `earlier` is the day picked under "Earlier". */
export function quickLogDate(choice: QuickLogDay, today: DayKey, earlier?: DayKey | null): DayKey {
  if (choice === 'today') return today;
  if (choice === 'yesterday') return addDays(today, -1);
  return clampEarlier(earlier, today);
}

export type QuickWorkout = 'resume' | 'start_planned' | 'freestyle' | 'log_past';

/**
 * The workout action: an open workout is always resumed (a second one can't start); for today
 * the planned workout or a freestyle one; for an earlier day, the past-workout flow.
 */
export function quickWorkout(o: { date: DayKey; today: DayKey; inProgress: boolean; plannedTemplate: boolean }): QuickWorkout {
  if (o.inProgress) return 'resume';
  if (o.date < o.today) return 'log_past';
  return o.plannedTemplate ? 'start_planned' : 'freestyle';
}
