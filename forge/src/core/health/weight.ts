/** Body-weight summaries on top of the EWMA trend (trend values are estimates, not readings). */
import { addDays, diffDays, type DayKey } from '../dates';
import { trendWeight, type TrendPoint, type WeighIn } from '../nutrition/adaptive';

/** Calendar rolling mean of weigh-ins in the `window` days ending on each day that has data. */
export function rollingAverage(weighIns: WeighIn[], window = 7): { date: DayKey; avg: number; n: number }[] {
  const sorted = [...weighIns].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out: { date: DayKey; avg: number; n: number }[] = [];
  for (const w of sorted) {
    if (out.length && out[out.length - 1].date === w.date) continue;
    const from = addDays(w.date, -(window - 1));
    const inWin = sorted.filter((x) => x.date >= from && x.date <= w.date);
    out.push({ date: w.date, avg: inWin.reduce((a, x) => a + x.kg, 0) / inWin.length, n: inWin.length });
  }
  return out;
}

/** Mean of weigh-ins in the `window` days ending on `day` (null when none). */
export function windowAverage(weighIns: WeighIn[], day: DayKey, window = 7): number | null {
  const from = addDays(day, -(window - 1));
  const w = weighIns.filter((x) => x.date >= from && x.date <= day);
  return w.length ? w.reduce((a, x) => a + x.kg, 0) / w.length : null;
}

/**
 * Trend change in kg per week over the last `days` days (falls back to the available span if
 * shorter). Needs at least 7 days of trend so a single weigh-in never drives the rate.
 */
export function weeklyRate(trend: TrendPoint[], days = 14): number | null {
  if (trend.length < 2) return null;
  const last = trend[trend.length - 1];
  const from = addDays(last.date, -days);
  const first = trend.find((p) => p.date >= from) ?? trend[0];
  const span = diffDays(first.date, last.date);
  if (span < 7) return null;
  return ((last.trend - first.trend) / span) * 7;
}

export interface WeightSummary {
  latestKg: number | null;
  latestDate: DayKey | null;
  trendKg: number | null;
  avg7Kg: number | null;
  prevAvg7Kg: number | null;
  rateKgPerWeek: number | null;
  points: TrendPoint[];
}

/**
 * Weigh-ins needed before a trend weight is shown. With fewer, a "trend" is little more than the
 * readings themselves, so screens show the latest weigh-in instead (HH-20).
 */
export const MIN_TREND_WEIGH_INS = 5;

/** The trend weight to show, or null until there are enough weigh-ins for one to mean anything. */
export const shownTrend = (trendKg: number | null, weighIns: number) => (weighIns >= MIN_TREND_WEIGH_INS ? trendKg : null);

export function weightSummary(weighIns: WeighIn[], today: DayKey, rateDays = 14): WeightSummary {
  const past = weighIns.filter((w) => w.date <= today);
  if (!past.length) return { latestKg: null, latestDate: null, trendKg: null, avg7Kg: null, prevAvg7Kg: null, rateKgPerWeek: null, points: [] };
  const points = trendWeight(past, 0.1, today);
  const last = [...past].sort((a, b) => (a.date < b.date ? -1 : 1))[past.length - 1];
  return {
    latestKg: last.kg,
    latestDate: last.date,
    trendKg: shownTrend(points.length ? points[points.length - 1].trend : null, new Set(past.map((w) => w.date)).size),
    avg7Kg: windowAverage(past, today),
    prevAvg7Kg: windowAverage(past, addDays(today, -7)),
    rateKgPerWeek: weeklyRate(points, rateDays),
    points,
  };
}

/**
 * One short sentence on reading the daily numbers: how far the latest weigh-in sits from the trend,
 * and that the gap is ordinary day-to-day fluctuation (water, salt, food, timing) while the trend
 * is the direction. `fmt` formats a kg difference in the person's unit. Null without a weigh-in.
 */
export function fluctuationNote(latestKg: number | null, trendKg: number | null, fmt: (kg: number) => string): string | null {
  if (latestKg == null) return null;
  if (trendKg == null) return `Daily weigh-ins go up and down with water and food. After ${MIN_TREND_WEIGH_INS} weigh-ins a trend smooths that out and shows the direction.`;
  const d = latestKg - trendKg;
  if (Math.abs(d) < 0.05) return 'Your latest weigh-in is on your trend. Daily readings move with water and food; the trend shows the direction.';
  return `Your latest weigh-in is ${fmt(Math.abs(d))} ${d > 0 ? 'above' : 'below'} your trend: normal day-to-day fluctuation (water, salt, food, timing). The trend shows the direction.`;
}

export type GoalStatus = 'reached' | 'on_track' | 'not_moving' | 'wrong_way' | 'no_data';

export interface GoalProjection {
  status: GoalStatus;
  startKg: number;
  targetKg: number;
  currentKg: number | null;
  /** Fraction of the way from start to target, clamped to 0–1. */
  progress: number;
  /** Kilograms still to go (always ≥ 0). */
  remainingKg: number;
  /** Estimated completion window. Null unless the trend is moving toward the target. */
  etaFrom: DayKey | null;
  etaTo: DayKey | null;
}

/** Slower than this (kg/week) counts as "not moving" for projection purposes. */
const MIN_RATE = 0.05;
const MAX_WEEKS = 104;

/**
 * Progress toward a target weight and a projected completion *range* (never a single date):
 * the faster and slower of the 2- and 4-week trend rates bound the window, widened by ±20%
 * when only one rate is available. Projections are estimates and are labelled as such.
 */
export function goalProjection(points: TrendPoint[], startKg: number, targetKg: number, today: DayKey): GoalProjection {
  const currentKg = points.length ? points[points.length - 1].trend : null;
  const total = Math.abs(targetKg - startKg);
  const dir = Math.sign(targetKg - startKg);
  const base = { startKg, targetKg, currentKg, etaFrom: null, etaTo: null };
  if (currentKg == null) return { ...base, status: 'no_data', progress: 0, remainingKg: total };
  const done = dir === 0 ? total : (currentKg - startKg) * dir;
  const remainingKg = Math.max(0, total - done);
  const progress = total > 0 ? Math.min(1, Math.max(0, done / total)) : 1;
  if (remainingKg <= 0.1 || (dir !== 0 && (targetKg - currentKg) * dir <= 0)) return { ...base, status: 'reached', progress: 1, remainingKg: 0 };
  const rates = [weeklyRate(points, 14), weeklyRate(points, 28)].filter((r): r is number => r != null).map((r) => r * dir);
  if (!rates.length) return { ...base, status: 'no_data', progress, remainingKg };
  const toward = rates.filter((r) => r >= MIN_RATE);
  if (!toward.length) return { ...base, status: rates.every((r) => r <= -MIN_RATE) ? 'wrong_way' : 'not_moving', progress, remainingKg };
  let fast = Math.max(...toward);
  let slow = Math.min(...toward);
  if (toward.length === 1 || fast - slow < fast * 0.2) {
    const mid = (fast + slow) / 2;
    fast = mid * 1.2;
    slow = mid * 0.8;
  }
  const weeksFast = remainingKg / fast;
  const weeksSlow = remainingKg / slow;
  if (weeksFast > MAX_WEEKS) return { ...base, status: 'not_moving', progress, remainingKg };
  return {
    ...base,
    status: 'on_track',
    progress,
    remainingKg,
    etaFrom: addDays(today, Math.max(1, Math.round(weeksFast * 7))),
    etaTo: weeksSlow > MAX_WEEKS ? null : addDays(today, Math.round(weeksSlow * 7)),
  };
}
