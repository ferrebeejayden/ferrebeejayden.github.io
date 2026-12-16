/**
 * Adaptive expenditure, 1.6 (audit NC-6 to NC-8, §3.6). No AI: a robust slope and a Kalman
 * filter.
 *
 * 1. Calibration. Days 1–10 after a diet start or a target change of 300 kcal or more are left
 *    out: early weight change is mostly water and glycogen (glycogen is stored with about 3–4
 *    parts water, Kreitzman 1992), not fat. Until a full window has passed after that, an
 *    observation more than 25 % from the current estimate is rejected, not half-counted, and
 *    the estimate never moves the way leftover water would push it: not up while eating below
 *    it, not down while eating above it (engineering default; it waits for clean data instead).
 * 2. Window. The latest 28 days after any calibration days; at least 14 complete days (and at
 *    least 60 % of the usable days) and 8 weigh-ins, or Forge says what is missing and keeps
 *    the estimate as it is.
 * 3. Intake. Mean of complete days only (marked, fasting, or automatically complete: see days.ts).
 * 4. Slope. Theil–Sen (median of pairwise slopes) of the daily weigh-ins: one salty meal or
 *    travel day can't swing it.
 * 5. Observation. expenditure = mean intake − slope × 7,700 kcal/kg, with
 *    SE² = SD_intake² ÷ n + (7,700 × SE_slope)², SE_slope = residual SD ÷ √Σ(t − t̄)².
 * 6. Kalman. State = maintenance. Starts at the formula ± 9 %; drifts by 75 kcal a week
 *    (process noise); each observation's variance is SE² × window ÷ gap (window ÷ 7 for weekly
 *    check-ins), because a weekly check-in reuses most of the previous window's days. The first
 *    observation is treated the same way, which is conservative (as in the audit's prototype).
 *
 * Pure (tests/adaptiveKalman.test.ts runs synthetic scenarios against known truths).
 */
import { addDays, diffDays, type DayKey } from '../dates';
import { countsAsComplete, dayKind, referenceDayKcal, type LoggedDay } from './days';
import { KG_PER_LB } from '../units';
import { KCAL_PER_KG } from './targets';

export interface WeighIn {
  date: DayKey;
  kg: number;
}

export const WINDOW_DAYS = 28;
export const CALIBRATION_DAYS = 10;
/** Target changes at least this big restart calibration. */
export const CALIBRATION_CHANGE_KCAL = 300;
export const MIN_COMPLETE_DAYS = 14;
export const MIN_WEIGH_INS = 8;
/** …and at least this share of the usable days complete. */
export const MIN_COMPLETE_SHARE = 0.6;
/** During calibration, observations further than this from the estimate are rejected. */
export const CALIBRATION_GATE = 0.25;
/** Maintenance can drift this much a week (process noise SD). */
export const PROCESS_SD_PER_WEEK = 75;
/** Starting uncertainty of the formula (SD as a share). */
export const FORMULA_PRIOR_SD = 0.09;
/** Floor for an observation's SE (rounding, scale resolution). */
export const MIN_OBSERVATION_SE = 60;
/** Physiological limits for an observation, × resting energy (Black et al. 1996: about 1.2–4.5). */
export const OBS_PAL_LIMITS = [1.1, 4.5] as const;
export const Z80 = 1.2816;

export type Confidence = 'low' | 'moderate' | 'high';

/** Confidence from the 80 % half-width: under 150 kcal high, under 300 moderate, else low. */
export function confidenceFromHalfWidth(half: number): Confidence {
  return half < 150 ? 'high' : half < 300 ? 'moderate' : 'low';
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = { low: 'Low', moderate: 'Moderate', high: 'High' };

// ───────────────────────── Statistics ─────────────────────────

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Theil–Sen slope: the median of every pairwise slope (x must differ). 0 with fewer than two points. */
export function theilSen(xs: readonly number[], ys: readonly number[]): number {
  const s: number[] = [];
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (xs[j] !== xs[i]) s.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
  return s.length ? median(s) : 0;
}

/** Robust line and its slope SE (residuals around the Theil–Sen line). */
export function robustTrend(xs: readonly number[], ys: readonly number[]): { slope: number; intercept: number; seSlope: number; residualSd: number } {
  const slope = theilSen(xs, ys);
  const intercept = median(ys.map((y, i) => y - slope * xs[i]));
  const n = xs.length;
  const res = ys.map((y, i) => y - (intercept + slope * xs[i]));
  const residualSd = n > 2 ? Math.sqrt(res.reduce((s, r) => s + r * r, 0) / (n - 2)) : 0;
  const xm = n ? mean(xs) : 0;
  const sxx = xs.reduce((s, x) => s + (x - xm) ** 2, 0);
  return { slope, intercept, seSlope: sxx > 0 ? residualSd / Math.sqrt(sxx) : Infinity, residualSd };
}

/** One Kalman update for a scalar state. */
export function kalmanStep(prior: { mean: number; variance: number }, obs: { value: number; variance: number }): { mean: number; variance: number; gain: number } {
  const gain = prior.variance / (prior.variance + obs.variance);
  return { mean: prior.mean + gain * (obs.value - prior.mean), variance: (1 - gain) * prior.variance, gain };
}

// ───────────────────────── Calibration ─────────────────────────

/**
 * Days that start calibration: the diet start (first target, or a goal with a deficit or
 * surplus) and every target change of 300 kcal or more. `targets` are all-day targets oldest first.
 */
export function calibrationStarts(targets: readonly { effective_from: DayKey; kcal: number }[], dietStart?: DayKey | null): DayKey[] {
  const out = new Set<DayKey>();
  if (dietStart) out.add(dietStart);
  const sorted = [...targets].sort((a, b) => (a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : 0));
  if (sorted.length) out.add(sorted[0].effective_from);
  for (let i = 1; i < sorted.length; i++) if (Math.abs(sorted[i].kcal - sorted[i - 1].kcal) >= CALIBRATION_CHANGE_KCAL) out.add(sorted[i].effective_from);
  return [...out].sort();
}

export interface CalibrationState {
  /** Latest start on or before the window end (null: none). */
  start: DayKey | null;
  /** Last day left out (start + 9). */
  excludedUntil: DayKey | null;
  /** Inside the first 10 + 28 days after a start: observations far from the estimate are rejected. */
  calibrating: boolean;
  /** First day with a full clean window. */
  endsOn: DayKey | null;
}

export function calibrationState(starts: readonly DayKey[], to: DayKey): CalibrationState {
  const start = [...starts].filter((s) => s <= to).sort().pop() ?? null;
  if (!start) return { start: null, excludedUntil: null, calibrating: false, endsOn: null };
  const excludedUntil = addDays(start, CALIBRATION_DAYS - 1);
  const endsOn = addDays(start, CALIBRATION_DAYS + WINDOW_DAYS - 1);
  return { start, excludedUntil, calibrating: to < endsOn, endsOn };
}

// ───────────────────────── Observation ─────────────────────────

export interface Observation {
  from: DayKey;
  to: DayKey;
  /** Mean intake on complete days. */
  meanIntake: number;
  intakeSd: number;
  completeDays: number;
  /** Days in the usable span. */
  spanDays: number;
  weighIns: number;
  /** Theil–Sen slope, kg a day. */
  slopeKgPerDay: number;
  /** Energy stored (+) or released (−) a day. */
  storedKcalPerDay: number;
  tdee: number;
  se: number;
}

export interface ObservationInput {
  to: DayKey;
  days: readonly LoggedDay[];
  weighIns: readonly WeighIn[];
  starts: readonly DayKey[];
  windowDays?: number;
}

export type ObservationResult = { ok: true; observation: Observation; calibration: CalibrationState; completeShare: number } | { ok: false; missing: string[]; calibration: CalibrationState; completeShare: number; completeDays: number; weighIns: number; spanDays: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The observation for the window ending `to`, or what is still missing. */
export function observe(i: ObservationInput): ObservationResult {
  const windowDays = i.windowDays ?? WINDOW_DAYS;
  const cal = calibrationState(i.starts, i.to);
  const windowStart = addDays(i.to, -(windowDays - 1));
  const from = cal.excludedUntil && cal.excludedUntil >= windowStart ? addDays(cal.excludedUntil, 1) : windowStart;
  const spanDays = from <= i.to ? diffDays(from, i.to) + 1 : 0;
  const inSpan = i.days.filter((d) => d.date >= from && d.date <= i.to);
  // The reference day for automatic completeness comes from the whole window (calibration days included).
  const ref = referenceDayKcal(i.days.filter((d) => d.date >= windowStart && d.date <= i.to));
  const counted = inSpan.filter((d) => countsAsComplete(dayKind(d, ref)));
  const windowDaysAll = i.days.filter((d) => d.date >= windowStart && d.date <= i.to);
  const completeShare = windowDays > 0 ? windowDaysAll.filter((d) => countsAsComplete(dayKind(d, ref))).length / windowDays : 0;
  const byDay = new Map<DayKey, number[]>();
  for (const w of i.weighIns) {
    if (w.date < from || w.date > i.to || !Number.isFinite(w.kg) || w.kg <= 0) continue;
    const a = byDay.get(w.date) ?? [];
    a.push(w.kg);
    byDay.set(w.date, a);
  }
  const wDays = [...byDay.keys()].sort();
  const missing: string[] = [];
  if (spanDays < MIN_COMPLETE_DAYS && cal.excludedUntil && cal.excludedUntil >= windowStart) {
    const wait = MIN_COMPLETE_DAYS - spanDays;
    missing.push(`${plural(wait, 'more day')} after the first ${CALIBRATION_DAYS} days of your new target (early weight change is mostly water and glycogen, so those days are left out)`);
  }
  if (counted.length < MIN_COMPLETE_DAYS) missing.push(`${plural(MIN_COMPLETE_DAYS - counted.length, 'more complete day')} of logging`);
  else if (spanDays > 0 && counted.length / spanDays < MIN_COMPLETE_SHARE)
    missing.push(`complete logging on at least ${Math.round(MIN_COMPLETE_SHARE * 100)}% of days (${Math.round((counted.length / spanDays) * 100)}% of the last ${spanDays} days so far)`);
  if (wDays.length < MIN_WEIGH_INS) missing.push(`${plural(MIN_WEIGH_INS - wDays.length, 'more weigh-in')}`);
  if (missing.length) return { ok: false, missing, calibration: cal, completeShare, completeDays: counted.length, weighIns: wDays.length, spanDays };

  const xs = wDays.map((d) => diffDays(from, d));
  const ys = wDays.map((d) => mean(byDay.get(d)!));
  const t = robustTrend(xs, ys);
  const intake = counted.map((d) => d.kcal);
  const m = mean(intake);
  const sd = intake.length > 1 ? Math.sqrt(intake.reduce((s, v) => s + (v - m) ** 2, 0) / (intake.length - 1)) : 0;
  const stored = t.slope * KCAL_PER_KG;
  const se = Math.max(MIN_OBSERVATION_SE, Math.sqrt(sd ** 2 / intake.length + (KCAL_PER_KG * t.seSlope) ** 2));
  return {
    ok: true,
    calibration: cal,
    completeShare,
    observation: { from, to: i.to, meanIntake: m, intakeSd: sd, completeDays: counted.length, spanDays, weighIns: wDays.length, slopeKgPerDay: t.slope, storedKcalPerDay: stored, tdee: m - stored, se: Number.isFinite(se) ? se : 1e6 },
  };
}

// ───────────────────────── Estimate ─────────────────────────

/** The filter's state, stored with each check-in (details_json). */
export interface KalmanState {
  mean: number;
  variance: number;
  /** Date the state refers to (the window end). */
  date: DayKey;
  /** Window end of the last observation that was used (for the overlap correction). */
  lastObservation: DayKey | null;
}

export interface AdaptiveInput extends ObservationInput {
  /** Formula maintenance (the initial estimate). */
  formula: number;
  /** Previous state; null = start from the formula ± 9 %. */
  state: KalmanState | null;
  /** Resting energy, for the physiological limits (0 = skip). */
  rmr?: number;
  /** Unit for the trend in the explanation (default kg). */
  weightUnit?: 'kg' | 'lb';
}

export type RejectReason = 'calibration_gate' | 'calibration_direction' | 'implausible';

export interface AdaptiveEstimate {
  /** The formula estimate the filter started from. */
  initial: number;
  /** Estimate before this window (with drift added). */
  prior: { mean: number; sd: number };
  observation: Observation | null;
  /** Why an observation was not used. */
  rejected: RejectReason | null;
  /** The observation moved the estimate. */
  used: boolean;
  gain: number;
  estimate: number;
  sd: number;
  interval80: { low: number; high: number };
  halfWidth80: number;
  confidence: Confidence;
  trendKgPerWeek: number | null;
  avgIntake: number | null;
  completeShare: number;
  completeDays: number;
  weighIns: number;
  calibration: CalibrationState;
  /** What is still missing when no observation was possible. */
  missing: string[];
  state: KalmanState;
  explanation: string[];
}

const f0 = (v: number) => Math.round(v).toLocaleString('en-US');
const deficitText = (intake: number, estimate: number) => (intake < estimate ? 'raise the estimate while you eat below it' : 'lower the estimate while you eat above it');
const f10 = (v: number) => (Math.round(v / 10) * 10).toLocaleString('en-US');

/** Runs one check-in's worth of the filter. Never throws; refuses honestly when data is short. */
export function adaptiveEstimate(i: AdaptiveInput): AdaptiveEstimate {
  const windowDays = i.windowDays ?? WINDOW_DAYS;
  const start: KalmanState = i.state ?? { mean: i.formula, variance: (FORMULA_PRIOR_SD * i.formula) ** 2, date: i.to, lastObservation: null };
  const weeks = Math.max(0, diffDays(start.date, i.to)) / 7;
  const prior = { mean: start.mean, variance: start.variance + PROCESS_SD_PER_WEEK ** 2 * weeks };
  const r = observe(i);
  const ex: string[] = [];
  let rejected: RejectReason | null = null;
  let post = { mean: prior.mean, variance: prior.variance, gain: 0 };
  let lastObservation = start.lastObservation;
  if (r.ok) {
    const o = r.observation;
    const rmr = i.rmr ?? 0;
    if (rmr > 0 && (o.tdee < OBS_PAL_LIMITS[0] * rmr || o.tdee > OBS_PAL_LIMITS[1] * rmr)) rejected = 'implausible';
    else if (r.calibration.calibrating && Math.abs(o.tdee - prior.mean) > CALIBRATION_GATE * prior.mean) rejected = 'calibration_gate';
    if (!rejected) {
      // The first observation counts like a weekly one: conservative, as in the audit prototype.
      const gap = lastObservation ? diffDays(lastObservation, i.to) : 7;
      const inflate = windowDays / Math.max(7, Math.min(windowDays, gap));
      const next = kalmanStep(prior, { value: o.tdee, variance: o.se ** 2 * inflate });
      // While calibrating, a deficit's water loss makes expenditure look higher (a surplus's
      // refill, lower): a move that way waits for clean data.
      const deficit = o.meanIntake < prior.mean;
      if (r.calibration.calibrating && (deficit ? next.mean > prior.mean : next.mean < prior.mean)) rejected = 'calibration_direction';
      else {
        post = next;
        lastObservation = i.to;
      }
    }
  }
  const sd = Math.sqrt(post.variance);
  const half = Z80 * sd;
  const o = r.ok ? r.observation : null;
  const state: KalmanState = { mean: post.mean, variance: post.variance, date: i.to, lastObservation };

  // Explanation.
  if (!i.state) ex.push(`Starting point: the formula estimate, ${f10(i.formula)} kcal (likely within ±${f0(Z80 * FORMULA_PRIOR_SD * 100)}%).`);
  else ex.push(`Starting point: your last estimate, ${f10(start.mean)} kcal${weeks >= 1 ? `, allowing ${f0(PROCESS_SD_PER_WEEK)} kcal of drift a week since then` : ''}.`);
  if (r.calibration.start && r.calibration.excludedUntil && r.calibration.excludedUntil >= addDays(i.to, -(windowDays - 1)))
    ex.push(`The first ${CALIBRATION_DAYS} days after your target changed are left out: early weight change is mostly water and glycogen, not fat.`);
  if (o) {
    ex.push(`Average intake on ${o.completeDays} complete days: ${f0(o.meanIntake)} kcal (${Math.round(r.completeShare * 100)}% of the last ${windowDays} days were complete; other days are left out, not counted as zero).`);
    ex.push(
      `Weight trend: ${o.slopeKgPerDay >= 0 ? '+' : '−'}${(Math.abs(o.slopeKgPerDay * 7) / (i.weightUnit === 'lb' ? KG_PER_LB : 1)).toFixed(2)} ${i.weightUnit ?? 'kg'} a week from ${o.weighIns} weigh-ins (a robust slope, so one odd weigh-in can’t swing it).`,
    );
    ex.push(
      `${o.storedKcalPerDay <= 0 ? 'Losing' : 'Gaining'} that is about ${f0(Math.abs(o.storedKcalPerDay))} kcal a day, so this window says ${f0(o.meanIntake)} ${o.storedKcalPerDay <= 0 ? '+' : '−'} ${f0(Math.abs(o.storedKcalPerDay))} ≈ ${f10(o.tdee)} kcal (± ${f0(Z80 * o.se)}).`,
    );
    if (rejected === 'implausible') ex.push('That is outside what bodies burn, which usually means food was missed. It isn’t used; the estimate stays as it was.');
    else if (rejected === 'calibration_direction')
      ex.push(
        `That would ${deficitText(o.meanIntake, prior.mean)}, the way leftover water and glycogen change can mislead in the first weeks of a new target. Forge waits for clean data before moving that way.`,
      );
    else if (rejected === 'calibration_gate')
      ex.push(`That is more than ${Math.round(CALIBRATION_GATE * 100)}% from the current estimate while your new target settles in, so it isn’t used yet. Water shifts and logging gaps can do this.`);
    else ex.push(`Forge weighs it against the estimate by how certain each is: it moves ${Math.round(post.gain * 100)}% of the way, to ${f10(post.mean)} kcal.`);
  } else if (!r.ok) ex.push(`Not enough data to update the estimate yet: ${r.missing.join(', ')}. It stays at ${f10(prior.mean)} kcal.`);
  ex.push(`Likely between ${f10(post.mean - half)} and ${f10(post.mean + half)} kcal (80% range). Confidence: ${CONFIDENCE_LABEL[confidenceFromHalfWidth(half)].toLowerCase()}.`);

  return {
    initial: i.formula,
    prior: { mean: prior.mean, sd: Math.sqrt(prior.variance) },
    observation: o,
    rejected,
    used: !!o && !rejected,
    gain: post.gain,
    estimate: post.mean,
    sd,
    interval80: { low: post.mean - half, high: post.mean + half },
    halfWidth80: half,
    confidence: confidenceFromHalfWidth(half),
    trendKgPerWeek: o ? o.slopeKgPerDay * 7 : null,
    avgIntake: o ? o.meanIntake : null,
    completeShare: r.completeShare,
    completeDays: o ? o.completeDays : r.ok ? 0 : r.completeDays,
    weighIns: o ? o.weighIns : r.ok ? 0 : r.weighIns,
    calibration: r.calibration,
    missing: r.ok ? [] : r.missing,
    state,
    explanation: ex,
  };
}
