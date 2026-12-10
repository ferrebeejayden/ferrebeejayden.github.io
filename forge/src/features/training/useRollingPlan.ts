import { useEffect } from 'react';

import type { DayKey } from '@/core/dates';
import { rollActivePlan } from '@/db/repos/programs';

/**
 * When the active plan is a rotation that waits for you, moves its next workout to today (or
 * its usual day) when the screen opens and when the day changes. Does nothing for other plans.
 */
export function useRollingPlan(today: DayKey): void {
  useEffect(() => {
    try {
      rollActivePlan(today);
    } catch {
      // Never blocks the screen; the next visit tries again.
    }
  }, [today]);
}
