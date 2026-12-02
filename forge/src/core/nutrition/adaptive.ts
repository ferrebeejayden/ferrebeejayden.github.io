import { addDays, diffDays, type DayKey } from '../dates';
import { KCAL_PER_KG } from './targets';

/**
 * Adaptive expenditure engine (energy-balance method).
 *
 * expenditure ≈ average intake − (Δ trend weight × 7,700 kcal/kg) / days
 *
 * Design rules:
 *  - Trend weight (EWMA) instead of raw scale weight → water/glycogen noise is damped.
 *  - Only days marked complete (or with intake ≥ 50 % of target) count toward intake.
 *  - Confidence grows with logged days, weigh-ins and window length; low-confidence
 *    estimates move the prior only slightly.
 *  - Recommended changes are capped per week; single weigh-ins never drive big changes.
 *  - Smartwatch "active calories" are never added on top — energy balance already includes them.
 */

export interface WeighIn {
  date: DayKey;
  kg: number;
}

export interface TrendPoint {
  date: DayKey;
  raw: number | null;
  trend: number;
}

/** Exponentially weighted moving average with gap-aware smoothing (α per day). */
export function trendWeight(weighIns: WeighIn[], alpha = 0.1, until?: DayKey): TrendPoint[] {
  if (!weighIns.length) return [];
  const byDay = new Map<DayKey, number[]>();
  for (const w of weighIns) {
    const a = byDay.get(w.date) ?? [];
    a.push(w.kg);
    byDay.set(w.date, a);
  }
  const days = [...byDay.keys()].sort();
  const end = until ?? days[days.length - 1];
  const out: TrendPoint[] = [];
  let trend = avg(byDay.get(days[0])!);
  for (let d = days[0]; d <= end; d = addDays(d, 1)) {
    const vals = byDay.get(d);
    if (vals) {
      const v = avg(vals);
      trend = trend + alpha * (v - trend);
      out.push({ date: d, raw: v, trend });
    } else {
      out.push({ date: d, raw: null, trend });
    }
  }
  return out;
}

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

export interface IntakeDay {
  date: DayKey;
  kcal: number;
  /** User explicitly marked the day complete. */
  complete?: boolean;
}

export interface ExpenditureEstimate {
  tdee: number | null;
  avgIntake: number | null;
  loggedDays: number;
  weighIns: number;
  trendStart: number | null;
  trendEnd: number | null;
  kgPerWeek: number | null;
  confidence: number; // 0..1
  days: number;
}

export function estimateExpenditure(opts: { from: DayKey; to: DayKey; intake: IntakeDay[]; weighIns: WeighIn[]; targetKcal?: number | null }): ExpenditureEstimate {
  const days = diffDays(opts.from, opts.to) + 1;
  const threshold = (opts.targetKcal ?? 0) * 0.5;
  const valid = opts.intake.filter((d) => d.date >= opts.from && d.date <= opts.to && (d.complete || (d.kcal > 0 && d.kcal >= threshold)));
  const inWindow = opts.weighIns.filter((w) => w.date >= opts.from && w.date <= opts.to);
  // Build the trend with history before the window so the start value is settled.
  const trend = trendWeight(opts.weighIns.filter((w) => w.date <= opts.to), 0.1, opts.to);
  const at = (d: DayKey) => {
    let best: TrendPoint | null = null;
    for (const p of trend) if (p.date <= d) best = p;
    return best?.trend ?? null;
  };
  const trendStart = at(opts.from);
  const trendEnd = at(opts.to);
  const avgIntake = valid.length ? avg(valid.map((d) => d.kcal)) : null;
  const confidence = Math.min(1, (valid.length / days) * 0.5 + Math.min(1, inWindow.length / (days * 0.5)) * 0.3 + Math.min(1, days / 21) * 0.2) * (valid.length >= 5 && inWindow.length >= 3 ? 1 : 0.3);
  if (avgIntake == null || trendStart == null || trendEnd == null || days < 7) {
    return { tdee: null, avgIntake, loggedDays: valid.length, weighIns: inWindow.length, trendStart, trendEnd, kgPerWeek: null, confidence: 0, days };
  }
  const deltaKg = trendEnd - trendStart;
  const tdee = avgIntake - (deltaKg * KCAL_PER_KG) / days;
  return { tdee, avgIntake, loggedDays: valid.length, weighIns: inWindow.length, trendStart, trendEnd, kgPerWeek: (deltaKg / days) * 7, confidence, days };
}

/** Blends a new observation into the prior estimate according to confidence. */
export function blendTdee(prior: number, observed: number | null, confidence: number): number {
  if (observed == null || !Number.isFinite(observed)) return prior;
  const k = 0.6 * Math.max(0, Math.min(1, confidence));
  return prior + k * (observed - prior);
}

export interface CheckinInput {
  priorTdee: number;
  currentTargetKcal: number;
  goalAdjustment: number; // e.g. −500 for moderate deficit
  estimate: ExpenditureEstimate;
  floorKcal: number;
  maxWeeklyChange?: number; // kcal
}

export interface CheckinResult {
  newTdee: number;
  recommendedKcal: number;
  change: number;
  capped: boolean;
  explanation: string[];
}

export function weeklyCheckin(i: CheckinInput): CheckinResult {
  const maxChange = i.maxWeeklyChange ?? 150;
  const e = i.estimate;
  const newTdee = blendTdee(i.priorTdee, e.tdee, e.confidence);
  const ideal = Math.max(i.floorKcal, newTdee + i.goalAdjustment);
  let change = Math.round((ideal - i.currentTargetKcal) / 10) * 10;
  let capped = false;
  if (Math.abs(change) > maxChange) {
    change = Math.sign(change) * maxChange;
    capped = true;
  }
  // Ignore tiny adjustments (noise).
  if (Math.abs(change) < 30) change = 0;
  const recommendedKcal = Math.max(i.floorKcal, i.currentTargetKcal + change);
  const ex: string[] = [];
  if (e.avgIntake != null) ex.push(`Average logged intake: ${Math.round(e.avgIntake)} kcal over ${e.loggedDays} of ${e.days} days.`);
  if (e.kgPerWeek != null) ex.push(`Trend weight changed ${e.kgPerWeek >= 0 ? '+' : ''}${e.kgPerWeek.toFixed(2)} kg/week (${e.weighIns} weigh-ins).`);
  if (e.tdee != null) ex.push(`That implies expenditure of about ${Math.round(e.tdee)} kcal/day.`);
  ex.push(`Confidence ${Math.round(e.confidence * 100)}% → estimate updated from ${Math.round(i.priorTdee)} to ${Math.round(newTdee)} kcal.`);
  if (e.confidence < 0.4) ex.push('Not enough complete logging or weigh-ins this period, so the estimate barely moved. Log consistently and weigh in 3+ times a week for better accuracy.');
  if (change === 0) ex.push('No change to your target this week.');
  else ex.push(`Recommended target ${change > 0 ? 'increase' : 'decrease'} of ${Math.abs(change)} kcal${capped ? ` (capped at ${maxChange} kcal per week to avoid drastic swings)` : ''}.`);
  return { newTdee, recommendedKcal, change: recommendedKcal - i.currentTargetKcal, capped, explanation: ex };
}

/**
 * Goal ETA range from current trend rate. Returns null if moving away from the goal or
 * too slow to project. Range reflects ±35 % rate uncertainty.
 */
export function projectGoal(currentKg: number, goalKg: number, kgPerWeek: number | null, from: DayKey): { earliest: DayKey; latest: DayKey; weeks: number } | null {
  if (kgPerWeek == null || Math.abs(kgPerWeek) < 0.05) return null;
  const diff = goalKg - currentKg;
  if (Math.sign(diff) !== Math.sign(kgPerWeek) || diff === 0) return null;
  const weeks = diff / kgPerWeek;
  if (weeks > 260) return null;
  const fast = weeks / 1.35;
  const slow = weeks / 0.65;
  return { earliest: addDays(from, Math.round(fast * 7)), latest: addDays(from, Math.round(slow * 7)), weeks };
}
