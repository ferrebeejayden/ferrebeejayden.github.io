/**
 * Starting a plan from the builder's last step (1.5.1): how long it runs, the day it starts and
 * its first workout. Pure, so the builder, its tests and the e2e journeys agree.
 *
 * Weekly plans (a 7-day cycle on fixed weekdays) begin on the first day of the user's week, so
 * Tuesday's workout stays on Tuesday; only the days from the chosen first day are planned. A
 * rotation simply starts its day 1 on the chosen day.
 */
import { addDays, startOfWeek, weekday, type DayKey } from '@/core/dates';
import type { PlanDraft } from '@/core/training/planTypes';
import type { PlanLength } from '@/db/repos/premade';

/** Plan length choices on the last step: repeat until stopped, a set number of weeks, or the user's own. */
export type LengthChoice = 'repeat' | 4 | 6 | 8 | 12 | 'custom';
export const LENGTH_CHOICES: readonly LengthChoice[] = ['repeat', 4, 6, 8, 12, 'custom'];
export const CUSTOM_WEEKS = { min: 1, max: 52 } as const;

/** True when the draft pins workouts to weekdays (a 7-day calendar cycle, Monday first). */
export const isWeekly = (d: Pick<PlanDraft, 'scheduleMode' | 'cycle'>): boolean => d.scheduleMode === 'calendar' && d.cycle.length === 7;

/** What the saved plan stores for a length choice. A repeating plan keeps the draft's block (and its lighter last week). */
export function planLength(choice: LengthChoice, custom: number | null, d: Pick<PlanDraft, 'lengthWeeks'>): PlanLength {
  if (choice === 'repeat') return { weeks: d.lengthWeeks, repeat: true };
  if (choice === 'custom') return { weeks: Math.max(CUSTOM_WEEKS.min, Math.min(CUSTOM_WEEKS.max, Math.round(custom ?? d.lengthWeeks))), repeat: false };
  return { weeks: choice, repeat: false };
}

/**
 * "Repeats until you stop it, in 8-week blocks; the last week of each is lighter." Without a lighter
 * week every week is the same, so blocks mean nothing to the person and aren't mentioned (the plan
 * screen says the same).
 */
export function lengthText(len: PlanLength, deload: boolean): string {
  const lighter = deload && len.weeks > 1;
  if (len.repeat) return lighter ? `Repeats until you stop it, in ${len.weeks}-week blocks; the last week of each block is lighter.` : 'Repeats until you stop it.';
  return `Ends after ${len.weeks} week${len.weeks === 1 ? '' : 's'}${lighter ? '; the last week is lighter' : ''}. You can restart or extend it then.`;
}

/** Start date (the plan's day 1) and first day to schedule for a first day chosen by the user. */
export function draftStart(d: Pick<PlanDraft, 'scheduleMode' | 'cycle'>, firstDay: DayKey, weekStart: number): { startDate: DayKey; from: DayKey } {
  return isWeekly(d) ? { startDate: startOfWeek(firstDay, weekStart), from: firstDay } : { startDate: firstDay, from: firstDay };
}

/** The session key planned on `date` for a plan started on `startDate` (null on a rest day or before the start). */
export function sessionOn(d: Pick<PlanDraft, 'scheduleMode' | 'cycle'>, startDate: DayKey, date: DayKey): string | null {
  if (date < startDate || !d.cycle.length) return null;
  if (isWeekly(d)) return d.cycle[weekday(date)] ?? null;
  let n = 0;
  for (let x = startDate; x < date; x = addDays(x, 1)) n++;
  return d.cycle[n % d.cycle.length] ?? null;
}

/** The first hard workout from `from` on (recovery days are skipped by `isHard`). */
export function firstWorkout(d: Pick<PlanDraft, 'scheduleMode' | 'cycle'>, start: { startDate: DayKey; from: DayKey }, isHard: (key: string) => boolean): { key: string; date: DayKey } | null {
  for (let i = 0; i < Math.max(7, d.cycle.length) * 2; i++) {
    const date = addDays(start.from, i);
    const key = sessionOn(d, start.startDate, date);
    if (key && isHard(key)) return { key, date };
  }
  return null;
}

/** First-day choices: today, tomorrow, the start of next week, then the next two weeks. */
export function firstDayChoices(today: DayKey, weekStart: number): { quick: DayKey[]; more: DayKey[] } {
  const nextWeek = addDays(startOfWeek(today, weekStart), 7);
  const quick = [today, addDays(today, 1)];
  if (!quick.includes(nextWeek)) quick.push(nextWeek);
  const more = Array.from({ length: 14 }, (_, i) => addDays(today, i + 2)).filter((x) => !quick.includes(x));
  return { quick, more };
}
