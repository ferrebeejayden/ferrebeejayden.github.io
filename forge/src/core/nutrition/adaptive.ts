import { addDays, diffDays, type DayKey } from '../dates';
import { fromKg, type WeightUnit } from '../units';
import { KCAL_PER_KG } from './targets';

/**
 * Adaptive expenditure engine (energy-balance method).
 *
 * expenditure ≈ average logged intake − (trend-weight change per day × 7,700 kcal/kg)
 *
 * Design rules:
 *  - Trend weight (EWMA) instead of raw scale weight → water/glycogen noise is damped.
 *  - Only days marked complete (or with intake ≥ 50 % of target) count toward intake;
 *    unlogged days are skipped, never treated as zero intake.
 *  - The EWMA lags behind a steady change; the weight rate is lag-corrected (see
 *    estimateExpenditure) so short histories don't under-report change.
 *  - Confidence grows with logged days, weigh-ins and window length; low-confidence
 *    estimates move the prior only slightly.
 *  - Recommended changes are capped per week; single weigh-ins never drive big changes.
 *  - Smartwatch "active calories" are never added on top — energy balance already includes them.
 *  - 7,700 kcal per kg of trend change is the classic energy density of mostly-fat tissue.
 *    Early in a diet some loss is water and glycogen (much less energy per kg), which the
 *    weekly cap and confidence damping absorb.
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

/**
 * Exponentially weighted moving average of daily weigh-ins (α per day). Several weigh-ins on
 * one day are averaged. Days without a weigh-in carry the trend forward.
 *
 * `gapAware`: after a gap of g days the next weigh-in gets the weight of g daily updates
 * (α_eff = 1 − (1 − α)^g), so the trend reacts at the same speed whether you weigh in daily
 * or twice a week. The adaptive check-in uses this; charts keep the classic behaviour.
 */
export function trendWeight(weighIns: WeighIn[], alpha = 0.1, until?: DayKey, opts: { gapAware?: boolean } = {}): TrendPoint[] {
  if (!weighIns.length) return [];
  const byDay = new Map<DayKey, number[]>();
  for (const w of weighIns) {
    if (!Number.isFinite(w.kg) || w.kg <= 0) continue;
    const a = byDay.get(w.date) ?? [];
    a.push(w.kg);
    byDay.set(w.date, a);
  }
  if (!byDay.size) return [];
  const days = [...byDay.keys()].sort();
  const end = until ?? days[days.length - 1];
  const out: TrendPoint[] = [];
  let trend = avg(byDay.get(days[0])!);
  let gap = 0;
  for (let d = days[0]; d <= end; d = addDays(d, 1)) {
    const vals = byDay.get(d);
    gap++;
    if (vals) {
      const v = avg(vals);
      const a = opts.gapAware && gap > 1 ? 1 - Math.pow(1 - alpha, gap) : alpha;
      trend = trend + a * (v - trend);
      gap = 0;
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
  /** Days between the two trend values compared. */
  spanDays?: number;
  /** Trend change between the two dates, kg (before lag correction). */
  trendChangeKg?: number | null;
  /** Share of a steady change the smoothed trend has caught up with (1 = fully settled). */
  trendResponse?: number | null;
  /** Energy stored (+) or released (−) per day, kcal. */
  storedKcalPerDay?: number | null;
  /** Enough logged days and weigh-ins for the check-in to use this estimate at all. */
  sufficient?: boolean;
  /** What is missing for a usable estimate (plain language), empty when sufficient. */
  missing?: string[];
}

/** Smoothing used by the check-in's trend (per day). */
export const CHECKIN_ALPHA = 0.1;

/** A check-in only uses logged intake with at least this many counted days… */
export const MIN_LOGGED_DAYS = 7;
/** …and this many weigh-ins in the window. */
export const MIN_WEIGH_INS = 3;
/** An observation further than this from the current estimate is treated with extra caution. */
export const IMPLAUSIBLE_FRACTION = 0.25;

export type ConfidenceLevel = 'none' | 'low' | 'moderate' | 'high';

/** Words for a confidence value: under 0.4 low, under 0.7 moderate, else high (0 = none). */
export function confidenceLevel(confidence: number): ConfidenceLevel {
  if (!(confidence > 0)) return 'none';
  return confidence < 0.4 ? 'low' : confidence < 0.7 ? 'moderate' : 'high';
}

/** Whether an estimate has enough data to be used, and what is missing. */
export function dataSufficiency(e: Pick<ExpenditureEstimate, 'loggedDays' | 'weighIns' | 'tdee'>): { sufficient: boolean; missing: string[] } {
  const missing: string[] = [];
  if (e.loggedDays < MIN_LOGGED_DAYS) missing.push(`${MIN_LOGGED_DAYS - e.loggedDays} more fully logged day${MIN_LOGGED_DAYS - e.loggedDays === 1 ? '' : 's'}`);
  if (e.weighIns < MIN_WEIGH_INS) missing.push(`${MIN_WEIGH_INS - e.weighIns} more weigh-in${MIN_WEIGH_INS - e.weighIns === 1 ? '' : 's'}`);
  return { sufficient: missing.length === 0 && e.tdee != null, missing };
}

function trendAt(pts: readonly TrendPoint[], d: DayKey): number | null {
  let best: TrendPoint | null = null;
  for (const p of pts) {
    if (p.date > d) break;
    best = p;
  }
  return best?.trend ?? null;
}

/**
 * Energy-balance expenditure over [from, to]:
 *
 *   rate (kg/day) = Δ trend weight ÷ trend response (lag-corrected, below)
 *   expenditure   = average intake on counted days − rate × 7,700 kcal/kg
 *
 * Only days with real logging count toward intake (marked complete, or ≥ 50 % of the
 * calorie target); unlogged days are skipped, never treated as zero. The trend is
 * gap-aware, and because an EWMA lags behind a steady change (and starts flat at the first
 * weigh-in) the trend change is divided by how far the same filter moves for a steady
 * 1 kg/day change on the same weigh-in days. Without this, a first check-in under-reports
 * the weight change by up to half and underestimates expenditure by ~250 kcal a day.
 */
export function estimateExpenditure(opts: { from: DayKey; to: DayKey; intake: IntakeDay[]; weighIns: WeighIn[]; targetKcal?: number | null; alpha?: number }): ExpenditureEstimate {
  const alpha = opts.alpha ?? CHECKIN_ALPHA;
  const days = diffDays(opts.from, opts.to) + 1;
  const threshold = (opts.targetKcal ?? 0) * 0.5;
  const valid = opts.intake.filter((d) => d.date >= opts.from && d.date <= opts.to && Number.isFinite(d.kcal) && (d.complete || (d.kcal > 0 && d.kcal >= threshold)));
  const usable = opts.weighIns.filter((w) => w.date <= opts.to && Number.isFinite(w.kg) && w.kg > 0);
  const inWindow = usable.filter((w) => w.date >= opts.from);
  const avgIntake = valid.length ? avg(valid.map((d) => d.kcal)) : null;
  const empty: ExpenditureEstimate = {
    tdee: null,
    avgIntake,
    loggedDays: valid.length,
    weighIns: inWindow.length,
    trendStart: null,
    trendEnd: null,
    kgPerWeek: null,
    confidence: 0,
    days,
    sufficient: false,
    missing: dataSufficiency({ loggedDays: valid.length, weighIns: inWindow.length, tdee: 1 }).missing,
  };

  // History before the window settles the start value.
  const trend = trendWeight(usable, alpha, opts.to, { gapAware: true });
  if (!trend.length) return empty;
  // Compare from the window start, or from the first weigh-in when history begins later.
  const start = trend[0].date > opts.from ? trend[0].date : opts.from;
  const trendStart = trendAt(trend, start);
  const trendEnd = trendAt(trend, opts.to);
  const span = diffDays(start, opts.to);
  if (avgIntake == null || trendStart == null || trendEnd == null || days < 7 || span < 6) {
    return { ...empty, trendStart, trendEnd, spanDays: span };
  }

  // Response of the same filter to a steady 1 kg/day ramp sampled on the same days.
  const first = trend[0].date;
  const ramp = trendWeight(
    usable.map((w) => ({ date: w.date, kg: 1000 + diffDays(first, w.date) })),
    alpha,
    opts.to,
    { gapAware: true },
  );
  const gain = (trendAt(ramp, opts.to) ?? 0) - (trendAt(ramp, start) ?? 0);
  const response = span > 0 ? Math.max(0, Math.min(1, gain / span)) : 0;
  const change = trendEnd - trendStart;
  // Below ~35 % the correction would mostly amplify noise: no estimate yet.
  if (!(gain > 0) || response < 0.35) return { ...empty, trendStart, trendEnd, spanDays: span, trendChangeKg: change, trendResponse: response };

  const kgPerDay = change / gain;
  const stored = kgPerDay * KCAL_PER_KG;
  const tdee = avgIntake - stored;
  const enough = valid.length >= 5 && inWindow.length >= 3;
  const confidence = Math.min(1, (valid.length / days) * 0.5 + Math.min(1, inWindow.length / (days * 0.5)) * 0.3 + Math.min(1, days / 21) * 0.2) * (enough ? 1 : 0.3) * (0.5 + 0.5 * response);
  const suff = dataSufficiency({ loggedDays: valid.length, weighIns: inWindow.length, tdee });
  return {
    sufficient: suff.sufficient,
    missing: suff.missing,
    tdee,
    avgIntake,
    loggedDays: valid.length,
    weighIns: inWindow.length,
    trendStart,
    trendEnd,
    kgPerWeek: kgPerDay * 7,
    confidence,
    days,
    spanDays: span,
    trendChangeKg: change,
    trendResponse: response,
    storedKcalPerDay: stored,
  };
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
  /**
   * Goal target for a maintenance estimate with all safety limits applied (calorieTarget).
   * When given it replaces `newTdee + goalAdjustment`, so deficit caps use the NEW estimate.
   */
  targetFor?: (tdee: number) => { kcal: number; adjustment: number; warnings?: string[] };
  /** Plain-language goal name for the explanation, e.g. "Moderate fat loss". */
  goalLabel?: string;
  /** Unit for weights in the explanation (the person's weight unit). Default kg. */
  weightUnit?: WeightUnit;
}

export interface CheckinResult {
  newTdee: number;
  recommendedKcal: number;
  change: number;
  capped: boolean;
  explanation: string[];
  /** Goal target before the weekly cap. */
  idealKcal?: number;
  warnings?: string[];
  /** Confidence actually used for the blend (0 when the data wasn't enough, halved for an implausible estimate). */
  confidenceUsed?: number;
  confidenceLevel?: ConfidenceLevel;
  /** The logged data was used to move maintenance (false: not enough data yet). */
  usedObservation?: boolean;
  /** The observation was far (> 25 %) from the current estimate, often missed logging. */
  implausible?: boolean;
  /** The check-in never changes targets by itself: a person must apply it. */
  requiresConfirmation?: true;
}

const fmt = (v: number) => Math.round(v).toLocaleString('en-US');
/** Estimates (maintenance, adjustments) are shown to the nearest 10 kcal, like everywhere else. */
const fmt10 = (v: number) => (Math.round(v / 10) * 10).toLocaleString('en-US');
const signedWeight = (kg: number, u: WeightUnit) => `${kg >= 0 ? '+' : '−'}${Math.abs(fromKg(kg, u)).toFixed(2)} ${u}`;

export function weeklyCheckin(i: CheckinInput): CheckinResult {
  const maxChange = i.maxWeeklyChange ?? 150;
  const e = i.estimate;
  // Only enough logged days and weigh-ins move maintenance; a far-off result moves it half as much.
  const suff = dataSufficiency(e);
  const implausible = suff.sufficient && e.tdee != null && Math.abs(e.tdee - i.priorTdee) > i.priorTdee * IMPLAUSIBLE_FRACTION;
  const used = suff.sufficient ? (implausible ? e.confidence * 0.5 : e.confidence) : 0;
  const newTdee = blendTdee(i.priorTdee, suff.sufficient ? e.tdee : null, used);
  const goal = i.targetFor ? i.targetFor(newTdee) : null;
  const adjustment = goal ? goal.adjustment : i.goalAdjustment;
  const rawIdeal = goal ? goal.kcal : newTdee + i.goalAdjustment;
  const ideal = Math.max(i.floorKcal, rawIdeal);
  let change = Math.round((ideal - i.currentTargetKcal) / 10) * 10;
  let capped = false;
  if (Math.abs(change) > maxChange) {
    change = Math.sign(change) * maxChange;
    capped = true;
  }
  // Ignore tiny adjustments (noise).
  if (Math.abs(change) < 30) change = 0;
  const recommendedKcal = Math.max(i.floorKcal, i.currentTargetKcal + change);

  const u = i.weightUnit ?? 'kg';
  const ex: string[] = [];
  if (e.avgIntake != null) ex.push(`Average logged intake: ${fmt(e.avgIntake)} kcal over ${e.loggedDays} of ${e.days} days (days you didn’t log are left out, not counted as zero).`);
  if (e.kgPerWeek != null) {
    const lag =
      e.trendResponse != null && e.trendResponse < 0.95 && e.trendChangeKg != null ? ` The smoothed trend itself moved ${signedWeight(e.trendChangeKg, u)}; it lags behind real change, so Forge corrects for that.` : '';
    ex.push(`Trend weight changed ${signedWeight(e.kgPerWeek, u)} a week (${e.weighIns} weigh-ins).${lag}`);
  }
  if (e.tdee != null && e.avgIntake != null && e.storedKcalPerDay != null) {
    const loss = e.storedKcalPerDay <= 0;
    ex.push(
      `${loss ? 'Losing' : 'Gaining'} that much is about ${fmt(Math.abs(e.storedKcalPerDay))} kcal a day (${u === 'lb' ? 'about 3,500 kcal per lb' : '7,700 kcal per kg'}), so expenditure ≈ ${fmt(e.avgIntake)} ${loss ? '+' : '−'} ${fmt(Math.abs(e.storedKcalPerDay))} = ${fmt(e.tdee)} kcal/day.`,
    );
  } else if (e.tdee != null) ex.push(`That implies expenditure of about ${fmt(e.tdee)} kcal/day.`);
  if (e.tdee != null && suff.sufficient) {
    const k = Math.round(0.6 * Math.max(0, Math.min(1, used)) * 100);
    if (implausible)
      ex.push(
        `That is more than 25% away from your current estimate (${fmt(i.priorTdee)} kcal). This often means some food wasn’t logged, so Forge counts it at half weight until more weeks agree.`,
      );
    ex.push(`Confidence ${Math.round(used * 100)}% (${confidenceLevel(used)}), so your maintenance estimate moves ${k}% of the way from ${fmt(i.priorTdee)} toward ${fmt(e.tdee)}: now about ${fmt10(newTdee)} kcal.`);
  } else if (!suff.sufficient && suff.missing.length) {
    ex.push(`Not enough data yet (Forge needs ${MIN_LOGGED_DAYS} fully logged days and ${MIN_WEIGH_INS} weigh-ins; ${suff.missing.join(' and ')} to go), so your maintenance estimate stays at ${fmt(i.priorTdee)} kcal.`);
  } else ex.push(`Confidence ${Math.round(used * 100)}%, so your maintenance estimate stays at ${fmt(i.priorTdee)} kcal.`);
  if (suff.sufficient && used < 0.4) ex.push('Not enough complete logging or weigh-ins this period, so the estimate barely moved. Log consistently and weigh in 3+ times a week for better accuracy.');
  const goalName = i.goalLabel ? `${i.goalLabel}: ` : 'Your goal: ';
  const atFloor = rawIdeal < i.floorKcal;
  ex.push(
    `${goalName}${adjustment === 0 ? 'eat at maintenance' : `${adjustment > 0 ? '+' : '−'}${fmt10(Math.abs(adjustment))} kcal vs maintenance`} → ${fmt(ideal)} kcal${atFloor ? ' (the lowest target Forge suggests for you)' : ''}.`,
  );
  if (change === 0) ex.push(Math.abs(ideal - i.currentTargetKcal) < 30 ? 'That’s within 30 kcal of your current target, so nothing changes this week.' : 'No change to your target this week.');
  else
    ex.push(
      `Recommended ${change > 0 ? 'increase' : 'decrease'} of ${Math.abs(change)} kcal${capped ? ` (capped at ${maxChange} kcal per week to avoid drastic swings)` : ''}: ${fmt(i.currentTargetKcal)} → ${fmt(recommendedKcal)} kcal. Nothing changes until you apply it.`,
    );
  return {
    newTdee,
    recommendedKcal,
    change: recommendedKcal - i.currentTargetKcal,
    capped,
    explanation: ex,
    idealKcal: ideal,
    warnings: goal?.warnings ?? [],
    confidenceUsed: used,
    confidenceLevel: confidenceLevel(used),
    usedObservation: suff.sufficient && used > 0,
    implausible,
    requiresConfirmation: true,
  };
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
