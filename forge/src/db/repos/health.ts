/**
 * Health & body repository entry point. Domain modules live in ./health/*; this file re-exports
 * them and provides the summaries consumed by the Home dashboard and the training engine.
 */
import { addDays, today, type DayKey } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import type { ReadinessAdvice } from '@/core/health/readiness';
import type { MuscleId } from '@/core/types';

import { latestWeightKg, weighIns } from './body';
import { getPreferences } from './settings';
import { latestMetric, effectiveMetric } from './health/activity';
import { waterTotal } from './health/hydration';
import { readinessFor } from './health/recovery';
import { sleepForDate } from './health/sleep';

export * from './health/activity';
export * from './health/cardio';
export * from './health/habits';
export * from './health/hydration';
export * from './health/imports';
export * from './health/recovery';
export * from './health/sleep';
export * from './health/supplements';

/** Tables the health summaries read (for useLive subscriptions). */
export const HEALTH_TABLES = [
  'activity_days',
  'sleep_records',
  'hydration_logs',
  'body_measurements',
  'recovery_checkins',
  'cardio_sessions',
  'habits',
  'habit_logs',
  'supplements',
  'supplement_logs',
  'workout_sessions',
  'sets',
  'preferences',
] as const;

export interface TodaySummary {
  /** Effective steps for the day (source priority applied), null when nothing recorded. */
  steps: number | null;
  /** Total sleep filed under this day (the night you woke up from), null when none. */
  sleepMin: number | null;
  waterMl: number;
  /** Latest weigh-in on or before the day. */
  weightKg: number | null;
  /** EWMA trend weight on the day (estimate). */
  trendKg: number | null;
  /** Effective resting HR for the day, or the day before when today's isn't in yet. */
  restingHr: number | null;
}

export function todaySummary(date: DayKey = today()): TodaySummary {
  const pr = getPreferences().health_priority;
  const steps = effectiveMetric(date, date, 'steps', pr).get(date)?.value ?? null;
  const w = weighIns(addDays(date, -120), date);
  const trend = w.length ? trendWeight(w, 0.1, date) : [];
  return {
    steps,
    sleepMin: sleepForDate(date, pr)?.durationMin ?? null,
    waterMl: waterTotal(date),
    weightKg: latestWeightKg(date),
    trendKg: trend.length ? trend[trend.length - 1].trend : null,
    restingHr: latestMetric('resting_hr', date, 1, pr)?.value ?? null,
  };
}

export interface TodayReadiness {
  score: number;
  /** Human-readable recommendation (ADVICE_TEXT). */
  advice: string;
  reasons: string[];
  adviceKey: ReadinessAdvice;
  /** Muscles reported sore in today's check-in (training engine can steer away from them). */
  soreMuscles: MuscleId[];
  /** True when today's check-in was completed (otherwise only objective signals were used). */
  fromCheckin: boolean;
}

/**
 * Today's readiness estimate, or null when there isn't enough to go on (no check-in and fewer
 * than two objective signals). Recomputed on each call so late sleep/HRV imports are reflected.
 */
export function todayReadiness(date: DayKey = today()): TodayReadiness | null {
  const r = readinessFor(date);
  if (r.score == null || !r.advice) return null;
  if (!r.signals.hasCheckin && r.components.length < 2) return null;
  return { score: r.score, advice: r.adviceText ?? '', reasons: r.reasons, adviceKey: r.advice, soreMuscles: r.soreMuscles, fromCheckin: r.signals.hasCheckin };
}
