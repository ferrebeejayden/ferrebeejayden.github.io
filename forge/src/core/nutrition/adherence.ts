/**
 * Intake summaries: averages over logged days and target adherence.
 *
 * A day is "on target" when calories are within ±10 % of the calorie target AND protein
 * reaches at least 90 % of the protein target. Days with nothing logged are excluded
 * (missing data is not the same as eating nothing). When any day in the range has an answer to
 * "Was this day fully logged?", only complete days are judged (see `insightDays`).
 */
import { startOfWeek, type DayKey } from '../dates';

import { countsAsComplete, type DayKind } from './days';

export const KCAL_TOLERANCE = 0.1;
export const PROTEIN_MIN_FRACTION = 0.9;

export interface DayIntake {
  date: DayKey;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  entries: number;
}

export interface DayTarget {
  kcal: number;
  protein: number;
}

export interface DayAdherence {
  date: DayKey;
  logged: boolean;
  kcalOk: boolean;
  proteinOk: boolean;
  onTarget: boolean;
  /** intake / target (1 = exactly on target). */
  kcalRatio: number | null;
}

export function dayAdherence(d: DayIntake, t: DayTarget | null): DayAdherence {
  const logged = d.entries > 0;
  if (!logged || !t || !(t.kcal > 0)) return { date: d.date, logged, kcalOk: false, proteinOk: false, onTarget: false, kcalRatio: null };
  const ratio = d.kcal / t.kcal;
  const kcalOk = Math.abs(ratio - 1) <= KCAL_TOLERANCE + 1e-9;
  const proteinOk = !(t.protein > 0) || d.protein >= t.protein * PROTEIN_MIN_FRACTION - 1e-9;
  return { date: d.date, logged, kcalOk, proteinOk, onTarget: kcalOk && proteinOk, kcalRatio: ratio };
}

export interface AdherenceSummary {
  days: DayAdherence[];
  logged: number;
  onTarget: number;
  kcalOk: number;
  proteinOk: number;
  /** onTarget / logged days with a target, null when nothing to judge. */
  rate: number | null;
}

export function adherenceSummary(days: readonly DayIntake[], targetFor: (date: DayKey) => DayTarget | null): AdherenceSummary {
  const res = days.map((d) => dayAdherence(d, targetFor(d.date)));
  const judged = res.filter((r) => r.kcalRatio != null);
  const onTarget = judged.filter((r) => r.onTarget).length;
  return {
    days: res,
    logged: res.filter((r) => r.logged).length,
    onTarget,
    kcalOk: judged.filter((r) => r.kcalOk).length,
    proteinOk: judged.filter((r) => r.proteinOk).length,
    rate: judged.length ? onTarget / judged.length : null,
  };
}

export interface IntakeAverages {
  days: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/** Means over logged days only; zeros with days = 0 when nothing was logged. */
export function averageIntake(days: readonly DayIntake[]): IntakeAverages {
  const logged = days.filter((d) => d.entries > 0);
  const n = logged.length;
  const mean = (k: 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber') => (n ? logged.reduce((s, d) => s + d[k], 0) / n : 0);
  return { days: n, kcal: mean('kcal'), protein: mean('protein'), carbs: mean('carbs'), fat: mean('fat'), fiber: mean('fiber') };
}

export interface WeekAverage extends IntakeAverages {
  weekStart: DayKey;
}

/** Groups days into calendar weeks (weekStart: 0 = Monday … 6 = Sunday), newest first. */
export function weeklyAverages(days: readonly DayIntake[], weekStart = 0): WeekAverage[] {
  const groups = new Map<DayKey, DayIntake[]>();
  for (const d of days) {
    const k = startOfWeek(d.date, weekStart);
    const g = groups.get(k);
    if (g) g.push(d);
    else groups.set(k, [d]);
  }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, g]) => ({ weekStart: k, ...averageIntake(g) }));
}

// ───────────────────────── Which days Insights judge (1.6, audit NU-4) ─────────────────────────

/**
 * - `complete`: at least one day in the range is marked complete (or fasting), so averages and
 *   adherence use complete days only: marked, fasting, or looking complete (the same rule as the
 *   weekly check-in).
 * - `logged`: nothing is marked complete, so every day with food counts (the 1.5 rule), except
 *   days marked "not fully logged".
 */
export type InsightBasis = 'complete' | 'logged';

export interface InsightDays {
  basis: InsightBasis;
  /** Days with food that the averages and adherence use (averages stay "per logged day"). */
  used: DayIntake[];
  /** Logged days left out because they are not complete. */
  leftOut: number;
}

export function insightDays(days: readonly DayIntake[], kindOf: (date: DayKey) => DayKind): InsightDays {
  const logged = days.filter((d) => d.entries > 0);
  const anyComplete = days.some((d) => {
    const k = kindOf(d.date);
    return k === 'complete' || k === 'fasting';
  });
  const keep = anyComplete ? (d: DayIntake) => countsAsComplete(kindOf(d.date)) : (d: DayIntake) => kindOf(d.date) !== 'incomplete';
  const used = logged.filter(keep);
  return { basis: anyComplete ? 'complete' : 'logged', used, leftOut: logged.length - used.length };
}

export interface LowIntakeSplit {
  /** Complete days more than 10 % under the calorie target: intake really was low. */
  low: number;
  /** Logged days under target that may just be incomplete logging. */
  maybeIncomplete: number;
}

/**
 * Separates eating less than the target from logging less than was eaten: a day under target
 * counts as low intake only when it is complete (marked, fasting, or looking complete).
 */
export function lowIntakeSplit(days: readonly DayIntake[], targetFor: (date: DayKey) => DayTarget | null, kindOf: (date: DayKey) => DayKind): LowIntakeSplit {
  const out: LowIntakeSplit = { low: 0, maybeIncomplete: 0 };
  for (const d of days) {
    if (!(d.entries > 0)) continue;
    const t = targetFor(d.date);
    if (!t || !(t.kcal > 0) || d.kcal >= t.kcal * (1 - KCAL_TOLERANCE) - 1e-9) continue;
    if (countsAsComplete(kindOf(d.date))) out.low++;
    else out.maybeIncomplete++;
  }
  return out;
}
