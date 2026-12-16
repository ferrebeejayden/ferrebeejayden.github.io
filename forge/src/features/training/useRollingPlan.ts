import { useEffect } from 'react';

import type { DayKey } from '@/core/dates';
import { tableVersion } from '@/db/bus';
import { db } from '@/db/driver';
import { rollActivePlan } from '@/db/repos/programs';

/** Tables whose changes can make rolling the plan do something new. */
const PLAN_TABLES = ['programs', 'program_days', 'program_blocks', 'scheduled_workouts', 'workout_sessions'];
let lastRoll: { db: unknown; day: DayKey; version: string } | null = null;

/**
 * When the active plan is a rotation that waits for you, moves its next workout to today (or
 * its usual day) when the screen opens and when the day changes. Does nothing for other plans.
 *
 * Rolling is idempotent, so when Home, Training and its week strip each ask on the same day with
 * nothing changed since the last roll, only the first one reads the plan.
 */
export function useRollingPlan(today: DayKey): void {
  useEffect(() => {
    try {
      const d = db();
      const version = PLAN_TABLES.map(tableVersion).join(',');
      if (lastRoll && lastRoll.db === d && lastRoll.day === today && lastRoll.version === version) return;
      rollActivePlan(today);
      lastRoll = { db: d, day: today, version: PLAN_TABLES.map(tableVersion).join(',') };
    } catch {
      // Never blocks the screen; the next visit tries again.
    }
  }, [today]);
}
