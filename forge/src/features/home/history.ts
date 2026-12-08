/**
 * Small pure helpers for the history strips on expanded Home widgets. Days without a value
 * stay null (drawn as an empty track), never filled in.
 */
import { addDays, type DayKey } from '@/core/dates';

/** The `n` days ending on `date`, oldest first. */
export function lastDays(date: DayKey, n: number): DayKey[] {
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(date, i - n + 1));
}

/** Values for `days` from a map (missing days are null). */
export function valuesFor(days: readonly DayKey[], byDay: ReadonlyMap<DayKey, number>): (number | null)[] {
  return days.map((d) => {
    const v = byDay.get(d);
    return v == null || !Number.isFinite(v) ? null : v;
  });
}

/**
 * Bar heights from 0 to 1: scaled to the goal, or to the highest day when that is higher, so
 * a bar reaching the top means "goal met". Missing and zero values give 0.
 */
export function barHeights(values: readonly (number | null)[], goal: number | null): number[] {
  const max = Math.max(goal && goal > 0 ? goal : 0, ...values.map((v) => (v != null && v > 0 ? v : 0)));
  return values.map((v) => (v != null && v > 0 && max > 0 ? Math.min(1, v / max) : 0));
}

/** "4 of 7 days" style count of days with a value. */
export function loggedDays(values: readonly (number | null)[]): number {
  return values.filter((v) => v != null).length;
}
