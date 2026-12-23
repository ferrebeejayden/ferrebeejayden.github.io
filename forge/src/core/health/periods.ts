/**
 * Daily series and monthly averages for water and sleep (1.8), the same way Steps works them out
 * (core/health/steps): a day without a value is "no data", never zero, so it is left out of every
 * average and drawn as a gap, not a zero-height bar.
 *
 * Pure: no database or React imports (tests/healthPeriods.test.ts).
 */
import { addDays, addMonths, MONTHS_SHORT, parseDay, range, type DayKey } from '@/core/dates';

export interface DayValue {
  date: DayKey;
  /** null = nothing logged that day. */
  value: number | null;
}

/**
 * Every day in [from, to] with its value from `values`. A day missing from the map, or whose value
 * `counts` rejects (by default anything that isn't a positive number), is null.
 */
export function dailySeries(from: DayKey, to: DayKey, values: ReadonlyMap<DayKey, number>, counts: (v: number) => boolean = (v) => v > 0): DayValue[] {
  return range(from, to).map((date) => {
    const v = values.get(date);
    return { date, value: v != null && Number.isFinite(v) && counts(v) ? v : null };
  });
}

export interface MonthAverage {
  /** First day of the month. */
  from: DayKey;
  /** Last day counted (today for the current month). */
  to: DayKey;
  /** "Mar". */
  label: string;
  daysWithData: number;
  /** Mean over days with data; null when there are none. */
  avg: number | null;
}

/** Mean of the days with data in [from, to], and how many there were. */
export function averageOver(series: readonly DayValue[], from: DayKey, to: DayKey): { avg: number | null; daysWithData: number } {
  const v = series.filter((s) => s.date >= from && s.date <= to && s.value != null).map((s) => s.value!);
  return { avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, daysWithData: v.length };
}

/** The last `count` calendar months ending with the one containing `date`, oldest first. */
export function monthlyAverages(series: readonly DayValue[], date: DayKey, count = 12): MonthAverage[] {
  const out: MonthAverage[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = addMonths(date, -i);
    const to = i === 0 ? date : addDays(addMonths(date, -i + 1), -1);
    out.push({ from, to, label: MONTHS_SHORT[parseDay(from).getMonth()], ...averageOver(series, from, to) });
  }
  return out;
}

/** First day a series must start on to cover `months` calendar months back from `date`. */
export const monthsStart = (date: DayKey, months = 12): DayKey => addMonths(date, -(months - 1));
