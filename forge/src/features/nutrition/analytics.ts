/**
 * Intake/target/weight summaries for the Insights screen.
 *
 * 1.6 (audit NU-4): callers pass a range that ends yesterday, so a half-logged today never pulls
 * the averages down (`todaySoFar` gives today on its own). When any day in the range is marked
 * complete on "Was this day fully logged?", averages and adherence use complete days only, the
 * same rule as the weekly check-in; days marked "not fully" are always left out, and counted.
 */
import { addDays, type DayKey } from '@/core/dates';
import {
  adherenceSummary,
  averageIntake,
  insightDays,
  lowIntakeSplit,
  weeklyAverages,
  type AdherenceSummary,
  type DayIntake,
  type InsightBasis,
  type IntakeAverages,
  type LowIntakeSplit,
  type WeekAverage,
} from '@/core/nutrition/adherence';
import { trendWeight, type TrendPoint } from '@/core/nutrition/adaptive';
import { completeness, referenceDayKcal, type DayKind } from '@/core/nutrition/days';
import { WINDOW_DAYS } from '@/core/nutrition/expenditure';
import { weighIns } from '@/db/repos/body';
import { dailyTotals, loggedDays } from '@/db/repos/nutrition';
import { getProfile } from '@/db/repos/settings';

import { dayTypeFor, targetsFor, type TargetRow } from './plan';

export interface LoggingCounts {
  /** Marked complete. */
  complete: number;
  /** Not marked, but looks complete (≥ 90 % of a usual day, food in 3+ meals). */
  auto: number;
  fasting: number;
  /** Marked not fully logged. */
  incomplete: number;
  /** Not marked and looks lighter than usual. */
  partial: number;
  unlogged: number;
}

export interface IntakeSummary {
  /** Every day in the range (for the chart). */
  days: DayIntake[];
  targets: (TargetRow | null)[];
  /** Averages over the days used (see `basis`). */
  averages: IntakeAverages;
  adherence: AdherenceSummary;
  /** Mean daily target over the range (days with a target). */
  avgTarget: { kcal: number; protein: number; carbs: number; fat: number; fiber: number } | null;
  weeks: WeekAverage[];
  basis: InsightBasis;
  /** Logged days left out because they are not complete (basis 'complete'). */
  leftOut: number;
  kinds: Map<DayKey, DayKind>;
  logging: LoggingCounts;
  /** Under target: real low intake vs possibly incomplete logging. */
  lowIntake: LowIntakeSplit;
}

/** How each day in [from, to] counts; the "usual day" comes from at least the last 28 days. */
export function dayKinds(from: DayKey, to: DayKey): { kinds: Map<DayKey, DayKind>; logging: LoggingCounts } {
  const refFrom = addDays(to, -(WINDOW_DAYS - 1)) < from ? addDays(to, -(WINDOW_DAYS - 1)) : from;
  const all = loggedDays(refFrom, to);
  const c = completeness(
    all.filter((d) => d.date >= from),
    referenceDayKcal(all),
  );
  return {
    kinds: new Map(c.days.map((d) => [d.date, d.kind])),
    logging: { complete: c.complete, auto: c.auto, fasting: c.fasting, incomplete: c.incomplete, partial: c.partial, unlogged: c.unlogged },
  };
}

export function intakeSummary(from: DayKey, to: DayKey, weekStart = 0): IntakeSummary {
  const days = dailyTotals(from, to);
  const profile = getProfile();
  const targets = days.map((d) => targetsFor(d.date, dayTypeFor(d.date, profile)));
  const byDate = new Map(days.map((d, i) => [d.date, targets[i]]));
  const { kinds, logging } = dayKinds(from, to);
  const kindOf = (date: DayKey): DayKind => kinds.get(date) ?? 'unlogged';
  const pick = insightDays(days, kindOf);
  const usedDates = new Set(pick.used.map((d) => d.date));
  const withTarget = targets.filter((t): t is TargetRow => !!t);
  const mean = (k: 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber') => withTarget.reduce((s, t) => s + t[k], 0) / withTarget.length;
  const targetFor = (date: DayKey) => byDate.get(date) ?? null;
  return {
    days,
    targets,
    averages: averageIntake(pick.used),
    adherence: adherenceSummary(
      days.filter((d) => usedDates.has(d.date)),
      targetFor,
    ),
    avgTarget: withTarget.length ? { kcal: mean('kcal'), protein: mean('protein'), carbs: mean('carbs'), fat: mean('fat'), fiber: mean('fiber') } : null,
    weeks: weeklyAverages(pick.used, weekStart),
    basis: pick.basis,
    leftOut: pick.leftOut,
    kinds,
    logging,
    lowIntake: lowIntakeSplit(days, targetFor, kindOf),
  };
}

/** Today's intake so far, shown on its own (never averaged in while the day is still going). */
export function todaySoFar(date: DayKey): { intake: DayIntake; target: TargetRow | null } {
  const intake = dailyTotals(date, date)[0];
  return { intake, target: targetsFor(date, dayTypeFor(date, getProfile())) };
}

/** Trend weight for [from, to], seeded with up to 8 weeks of earlier weigh-ins. */
export function weightTrend(from: DayKey, to: DayKey): TrendPoint[] {
  const w = weighIns(addDays(from, -56), to);
  if (!w.length) return [];
  return trendWeight(w, 0.1, to).filter((p) => p.date >= from);
}
