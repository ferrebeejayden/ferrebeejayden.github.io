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

export function weightSummary(weighIns: WeighIn[], today: DayKey, rateDays = 14): WeightSummary {
  const past = weighIns.filter((w) => w.date <= today);
  if (!past.length) return { latestKg: null, latestDate: null, trendKg: null, avg7Kg: null, prevAvg7Kg: null, rateKgPerWeek: null, points: [] };
  const points = trendWeight(past, 0.1, today);
  const last = [...past].sort((a, b) => (a.date < b.date ? -1 : 1))[past.length - 1];
  return {
    latestKg: last.kg,
    latestDate: last.date,
    trendKg: points.length ? points[points.length - 1].trend : null,
    avg7Kg: windowAverage(past, today),
    prevAvg7Kg: windowAverage(past, addDays(today, -7)),
    rateKgPerWeek: weeklyRate(points, rateDays),
    points,
  };
}
