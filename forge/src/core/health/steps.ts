/**
 * Step statistics (HH-12): averages per calendar week and month, days at goal judged against the
 * goal that applied on each day, and a walking-time estimate.
 *
 * Steps are a daily count, separate from cardio sessions: a logged walk or run is a session with
 * a duration, while steps are whatever the phone, watch or user counted over the whole day.
 * Days without a value are "no data", never zero, so they are left out of every average.
 *
 * Pure: no database or React imports (tests/steps.test.ts).
 */
import { addDays, addMonths, diffDays, MONTHS_SHORT, parseDay, startOfMonth, startOfWeek, type DayKey } from '@/core/dates';

export interface StepDay {
  date: DayKey;
  steps: number | null;
}

export interface StepPeriod {
  from: DayKey;
  to: DayKey;
  /** Calendar days in the period (up to `to`). */
  days: number;
  daysWithData: number;
  total: number;
  /** Mean over days with data; null when there are none. */
  avgPerDay: number | null;
  /** Days with data that reached the goal in force that day. */
  daysAtGoal: number;
}

/**
 * Stats for [from, to] from a series. `goalFor(date)` gives the goal in force on that day (goal
 * history), so lowering a goal today doesn't change how earlier days count.
 */
export function periodStats(series: readonly StepDay[], from: DayKey, to: DayKey, goalFor: (date: DayKey) => number | null): StepPeriod {
  const inRange = series.filter((s) => s.date >= from && s.date <= to);
  const withData = inRange.filter((s): s is { date: DayKey; steps: number } => s.steps != null);
  const total = withData.reduce((a, s) => a + s.steps, 0);
  const daysAtGoal = withData.filter((s) => {
    const g = goalFor(s.date);
    return g != null && g > 0 && s.steps >= g;
  }).length;
  return {
    from,
    to,
    days: to < from ? 0 : diffDays(from, to) + 1,
    daysWithData: withData.length,
    total,
    avgPerDay: withData.length ? total / withData.length : null,
    daysAtGoal,
  };
}

export interface StepAverages {
  /** The calendar week containing `date`, up to `date`. */
  week: StepPeriod;
  /** The calendar month containing `date`, up to `date`. */
  month: StepPeriod;
  /** The 90 days ending on `date`. */
  last90: StepPeriod;
}

/** Average steps a day this week, this month and over 90 days. The series must cover 90 days. */
export function stepAverages(series: readonly StepDay[], date: DayKey, weekStart: number, goalFor: (date: DayKey) => number | null): StepAverages {
  return {
    week: periodStats(series, startOfWeek(date, weekStart), date, goalFor),
    month: periodStats(series, startOfMonth(date), date, goalFor),
    last90: periodStats(series, addDays(date, -89), date, goalFor),
  };
}

export interface StepBucket extends StepPeriod {
  label: string;
}

/**
 * The last `count` calendar weeks ending with the one containing `date`, oldest first, each
 * with its average a day. Labelled with the first day ("3 Nov").
 */
export function weeklyBuckets(series: readonly StepDay[], date: DayKey, weekStart: number, count: number, goalFor: (date: DayKey) => number | null): StepBucket[] {
  const lastStart = startOfWeek(date, weekStart);
  const out: StepBucket[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = addDays(lastStart, -7 * i);
    const to = i === 0 ? date : addDays(from, 6);
    const d = parseDay(from);
    out.push({ ...periodStats(series, from, to, goalFor), label: `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}` });
  }
  return out;
}

/** The last `count` calendar months ending with the one containing `date`, oldest first. */
export function monthlyBuckets(series: readonly StepDay[], date: DayKey, count: number, goalFor: (date: DayKey) => number | null): StepBucket[] {
  const out: StepBucket[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = addMonths(date, -i);
    const next = addMonths(date, -i + 1);
    const to = i === 0 ? date : addDays(next, -1);
    out.push({ ...periodStats(series, from, to, goalFor), label: MONTHS_SHORT[parseDay(from).getMonth()] });
  }
  return out;
}

/** The first day a series must start on to cover `weeks` weeks and `months` months back from `date`. */
export function seriesStart(date: DayKey, weekStart: number, weeks: number, months: number): DayKey {
  const byWeeks = addDays(startOfWeek(date, weekStart), -7 * (weeks - 1));
  const byMonths = addMonths(date, -(months - 1));
  const by90 = addDays(date, -89);
  return [byWeeks, byMonths, by90].sort()[0];
}

/**
 * Assumed walking pace for the time estimate, in steps a minute. Users can't walk at one steady
 * pace all day and many steps are taken in short bursts, so the result is labelled as a rough
 * estimate everywhere it shows.
 */
export const DEFAULT_STEPS_PER_MIN = 100;

/** Rough walking minutes from steps (estimate), or null with no steps. */
export function walkingMinutesEstimate(steps: number | null | undefined, stepsPerMin = DEFAULT_STEPS_PER_MIN): number | null {
  if (steps == null || !Number.isFinite(steps) || steps <= 0 || !(stepsPerMin > 0)) return null;
  return Math.round(steps / stepsPerMin);
}
