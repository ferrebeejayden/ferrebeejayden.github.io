/**
 * Health & body repository entry point. Domain modules live in ./health/*; this file re-exports
 * them and provides the summaries consumed by the Home dashboard and the training engine.
 */
import { today, type DayKey } from '@/core/dates';
import type { ReadinessAdvice, ReadinessConfidence } from '@/core/health/readiness';
import { shownTrend } from '@/core/health/weight';
import type { MuscleId } from '@/core/types';

import { dailyWeighIns, latestMeasurement, weightTrendThrough } from './body';
import { getPreferences } from './settings';
import { latestMetric, effectiveMetric } from './health/activity';
import { listWater, waterTotal } from './health/hydration';
import { readinessFor } from './health/recovery';
import { sleepForDate } from './health/sleep';

export * from './health/activity';
export * from './health/appleImport';
export * from './health/fileImport';
export * from './health/cardio';
export * from './health/habits';
export * from './health/hydration';
export * from './health/imports';
export * from './health/measurements';
export * from './health/prefs';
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
  /** EWMA trend weight on the day (estimate); null until there are a few weigh-ins (MIN_TREND_WEIGH_INS). */
  trendKg: number | null;
  /** Effective resting HR for the day, or the day before when today's isn't in yet. */
  restingHr: number | null;
  /** Where each value came from (see core/health/source), null when there is no value. */
  stepsSource: string | null;
  sleepSources: string[];
  waterSources: string[];
  weightSource: string | null;
  restingHrSource: string | null;
}

export function todaySummary(date: DayKey = today()): TodaySummary {
  const pr = getPreferences().health_priority;
  const steps = effectiveMetric(date, date, 'steps', pr).get(date) ?? null;
  // Full history, like the Weight screen, so the trend (an EMA) shows the same number everywhere.
  const trend = weightTrendThrough(date);
  const night = sleepForDate(date, pr);
  const weight = latestMeasurement('weight', date);
  const rhr = latestMetric('resting_hr', date, 1, pr);
  return {
    steps: steps?.value ?? null,
    sleepMin: night?.durationMin ?? null,
    waterMl: waterTotal(date),
    weightKg: weight?.value ?? null,
    trendKg: trend.length ? shownTrend(trend[trend.length - 1].trend, dailyWeighIns(undefined, date, pr).length) : null,
    restingHr: rhr?.value ?? null,
    stepsSource: steps?.source ?? null,
    sleepSources: night?.sources ?? [],
    waterSources: [...new Set(listWater(date).map((l) => l.source))],
    weightSource: weight?.source ?? null,
    restingHrSource: rhr?.source ?? null,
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
  /** How much of the possible input was available. */
  confidence: ReadinessConfidence;
}

/**
 * Today's readiness estimate, or null when there isn't enough to go on (see the rules in
 * core/health/readiness: a check-in, or several nights of sleep plus another signal).
 * Recomputed on each call so late sleep/HRV imports are reflected.
 */
export function todayReadiness(date: DayKey = today()): TodayReadiness | null {
  const r = readinessFor(date);
  if (r.score == null || !r.advice || !r.enough || !r.confidence) return null;
  return { score: r.score, advice: r.adviceText ?? '', reasons: r.reasons, adviceKey: r.advice, soreMuscles: r.soreMuscles, fromCheckin: r.signals.hasCheckin, confidence: r.confidence };
}
