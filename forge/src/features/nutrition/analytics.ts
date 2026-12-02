/** Intake/target/weight summaries for the Insights screen and the Home dashboard. */
import { addDays, type DayKey } from '@/core/dates';
import { adherenceSummary, averageIntake, weeklyAverages, type AdherenceSummary, type DayIntake, type IntakeAverages, type WeekAverage } from '@/core/nutrition/adherence';
import { trendWeight, type TrendPoint } from '@/core/nutrition/adaptive';
import { weighIns } from '@/db/repos/body';
import { dailyTotals } from '@/db/repos/nutrition';
import { getProfile } from '@/db/repos/settings';

import { dayTypeFor, targetsFor, type TargetRow } from './plan';

export interface IntakeSummary {
  days: DayIntake[];
  targets: (TargetRow | null)[];
  averages: IntakeAverages;
  adherence: AdherenceSummary;
  /** Mean daily target over the range (days with a target). */
  avgTarget: { kcal: number; protein: number; carbs: number; fat: number; fiber: number } | null;
  weeks: WeekAverage[];
}

export function intakeSummary(from: DayKey, to: DayKey, weekStart = 0): IntakeSummary {
  const days = dailyTotals(from, to);
  const profile = getProfile();
  const targets = days.map((d) => targetsFor(d.date, dayTypeFor(d.date, profile)));
  const byDate = new Map(days.map((d, i) => [d.date, targets[i]]));
  const withTarget = targets.filter((t): t is TargetRow => !!t);
  const mean = (k: 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber') => withTarget.reduce((s, t) => s + t[k], 0) / withTarget.length;
  return {
    days,
    targets,
    averages: averageIntake(days),
    adherence: adherenceSummary(days, (date) => byDate.get(date) ?? null),
    avgTarget: withTarget.length ? { kcal: mean('kcal'), protein: mean('protein'), carbs: mean('carbs'), fat: mean('fat'), fiber: mean('fiber') } : null,
    weeks: weeklyAverages(days, weekStart),
  };
}

/** Trend weight for [from, to], seeded with up to 8 weeks of earlier weigh-ins. */
export function weightTrend(from: DayKey, to: DayKey): TrendPoint[] {
  const w = weighIns(addDays(from, -56), to);
  if (!w.length) return [];
  return trendWeight(w, 0.1, to).filter((p) => p.date >= from);
}
