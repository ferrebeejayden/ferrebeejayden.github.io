/**
 * Where Friends gets the user's OWN progression. Everything Friends shares, compares or ranks
 * goes through `localProgression()`; nothing else in src/features/social reads progression.
 *
 * ┌──────────────────────────────────────────────────────────────────────────────────────────┐
 * │ INTEGRATION POINT (Phase 10 engine): wire `engineProgression` below to the engine, e.g.  │
 * │   computeProgression(loadProgressionData(today()), { events: true })                     │
 * │ It must be computed WITH events: the weekly counts for leaderboards and challenges are   │
 * │ counted from them (training_day / plan / record / improvement events, and sessionId on    │
 * │ working_sets events for the workout count). Return null when progression is unavailable. │
 * └──────────────────────────────────────────────────────────────────────────────────────────┘
 * Until it is wired, it returns null: Friends then shares no progression numbers, shows none of
 * yours, and says so. It never shows sample numbers.
 *
 * Test seam: a web build made with EXPO_PUBLIC_SOCIAL_STUB=1 (the stand-in Friends server, for
 * screenshots and browser tests) reads `globalThis.__FORGE_PROGRESSION_STATE__` when a test page
 * sets it. Production builds never set that variable.
 */
import type { AvatarFigure } from '@/core/avatar/figure';
import type { ProgressionState } from '@/core/progression/types';
import { db, hasDb } from '@/db/driver';
import { getProfile } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';

import type { SharedAchievement } from './types';

/** INTEGRATION POINT: replace the body with the engine call described above. */
let engineProgression: () => ProgressionState | null = () => null;

/** For the integration (and tests): installs the function that computes the local state. */
export function setProgressionSource(fn: (() => ProgressionState | null) | null): void {
  engineProgression = fn ?? (() => null);
}

/** The user's own progression (with events), or null when it isn't available. Never throws. */
export function localProgression(): ProgressionState | null {
  if (process.env.EXPO_PUBLIC_SOCIAL_STUB === '1') {
    const g = globalThis as { __FORGE_PROGRESSION_STATE__?: ProgressionState };
    if (g.__FORGE_PROGRESSION_STATE__) return g.__FORGE_PROGRESSION_STATE__;
  }
  try {
    return engineProgression();
  } catch {
    return null;
  }
}

/** Tables the progression engine reads; screens re-read the state when any of them changes. */
export const PROGRESSION_TABLES = [
  'workout_sessions',
  'exercise_logs',
  'sets',
  'personal_records',
  'cardio_sessions',
  'habit_logs',
  'activity_days',
  'sleep_records',
  'recovery_checkins',
  'preferences',
  'achievements',
] as const;

/** React: the local state, kept current. */
export function useLocalProgression(): ProgressionState | null {
  return useLive(() => localProgression(), [], PROGRESSION_TABLES) ?? null;
}

/** Pinned achievements (table `achievements`, migration v10), in the order they were pinned. */
export function pinnedAchievements(limit = 12): SharedAchievement[] {
  if (!hasDb()) return [];
  try {
    return db().all<SharedAchievement>('SELECT id, earned_on FROM achievements WHERE pinned_at IS NOT NULL AND deleted_at IS NULL ORDER BY pinned_at ASC LIMIT ?', [limit]);
  } catch {
    return [];
  }
}

/** The drawn avatar, only while it is the profile picture (a photo is never shared). */
export function localFigure(): AvatarFigure | null {
  if (!hasDb()) return null;
  const a = getProfile().avatar;
  return a?.kind === 'figure' && a.figure ? a.figure : null;
}
