/**
 * Weekly targets (1.6, audit NC-10): training and rest days from the ACTUAL schedule, weekday
 * targets and calorie cycling with locked days. The weekly total is always kept: moving calories
 * to one day takes them from the others.
 *
 * Pure: no database, no UI.
 */
import type { DayKey } from '../dates';
import { addDays, diffDays } from '../dates';
import { fiberForKcal } from './targets';

export interface DayMacros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

// ───────────────────────── Actual training days ─────────────────────────

export type TrainingDaysSource = 'schedule' | 'logged' | 'none';

/**
 * Training days a week from what is actually planned on the calendar (the active program's
 * scheduled sessions in the 4 weeks from `from`), else from workouts logged in the 4 weeks before
 * `from`. Planned weekdays from setup are never used (a goal of six sessions isn't six sessions).
 */
export function actualTrainingDays(i: { from: DayKey; scheduled: readonly DayKey[]; logged: readonly DayKey[]; windowDays?: number }): { perWeek: number; source: TrainingDaysSource } {
  const n = i.windowDays ?? 28;
  const weeks = n / 7;
  const end = addDays(i.from, n - 1);
  const ahead = new Set(i.scheduled.filter((d) => d >= i.from && d <= end));
  if (ahead.size) return { perWeek: Math.min(7, Math.round((ahead.size / weeks) * 10) / 10), source: 'schedule' };
  const start = addDays(i.from, -n);
  const back = new Set(i.logged.filter((d) => d >= start && d < i.from));
  if (back.size) return { perWeek: Math.min(7, Math.round((back.size / weeks) * 10) / 10), source: 'logged' };
  return { perWeek: 0, source: 'none' };
}

// ───────────────────────── Weekday targets ─────────────────────────

/** Calories for one day with protein and fat kept; carbs take the difference (fat gives way only if carbs run out). */
export function macrosForDayKcal(base: DayMacros, kcal: number, minFat = 0): DayMacros {
  let carbs = base.carbs + (kcal - base.kcal) / 4;
  let fat = base.fat;
  if (carbs < 0) {
    fat = Math.max(minFat, fat + (carbs * 4) / 9);
    carbs = Math.max(0, (kcal - base.protein * 4 - fat * 9) / 4);
  }
  const c = Math.round(carbs);
  return { kcal, protein: base.protein, carbs: c, fat: Math.round(fat), fiber: fiberForKcal(kcal, c) };
}

export interface WeekPlanInput {
  /** Weekly total to keep (normally 7 × the daily target). */
  weeklyKcal: number;
  /** Each weekday's calories, Monday first (null = share the rest evenly). */
  days: readonly (number | null)[];
  /** Days the person locked: they keep their number exactly. */
  locked: readonly boolean[];
  /** No unlocked day goes below this. */
  floorKcal?: number;
}

export interface WeekPlan {
  days: number[];
  /** The week adds up to `weeklyKcal` exactly. */
  total: number;
  /** Locked days left too little for the others (each unlocked day would fall under the floor). */
  infeasible: boolean;
}

/**
 * Spreads a weekly total over 7 days. Locked days keep their calories; the remainder goes to the
 * unlocked days in proportion to their current numbers (evenly when unset). Rounded to 10 kcal,
 * with the rounding put on the largest unlocked day so the week adds up exactly.
 */
export function distributeWeek(i: WeekPlanInput): WeekPlan {
  const floor = i.floorKcal ?? 0;
  const days = Array.from({ length: 7 }, (_, d) => i.days[d] ?? null);
  const locked = Array.from({ length: 7 }, (_, d) => !!i.locked[d] && days[d] != null);
  const lockedSum = days.reduce<number>((t, v, d) => t + (locked[d] ? (v as number) : 0), 0);
  const open = days.map((_, d) => d).filter((d) => !locked[d]);
  if (!open.length) {
    const total = lockedSum;
    return { days: days.map((v) => v as number), total, infeasible: Math.round(total) !== Math.round(i.weeklyKcal) };
  }
  const remainder = i.weeklyKcal - lockedSum;
  const even = remainder / open.length;
  const weights = open.map((d) => days[d] ?? even);
  const wSum = weights.reduce((t, w) => t + w, 0);
  const raw = open.map((_, k) => (wSum > 0 ? (remainder * weights[k]) / wSum : even));
  const infeasible = raw.some((v) => v < floor);
  const rounded = raw.map((v) => Math.round(Math.max(floor, v) / 10) * 10);
  const out = days.map((v, d) => (locked[d] ? (v as number) : 0));
  open.forEach((d, k) => (out[d] = rounded[k]));
  // Put the rounding difference on the largest open day so the week is exact.
  const diff = Math.round(i.weeklyKcal - out.reduce((t, v) => t + v, 0));
  if (diff !== 0 && !infeasible) {
    const big = open.reduce((b, d) => (out[d] > out[b] ? d : b), open[0]);
    out[big] += diff;
  }
  return { days: out, total: out.reduce((t, v) => t + v, 0), infeasible };
}

/** Average of 7 daily numbers. */
export const weeklyAverage = (days: readonly number[]): number => (days.length ? days.reduce((t, v) => t + v, 0) / days.length : 0);

/** Days in a date range (inclusive). */
export const daysBetween = (from: DayKey, to: DayKey): number => diffDays(from, to) + 1;
