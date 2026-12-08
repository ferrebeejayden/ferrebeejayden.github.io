import { useIsFocused } from 'expo-router';
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';

import type { DayKey } from '@/core/dates';
import type { ProgressionState } from '@/core/progression/types';
import { PROGRESSION_TABLES } from '@/db/repos/progression';
import { useTables } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';

import { getProgression, getProgressionWithEvents, lastProgression, lastProgressionWithEvents, progressionReady, subscribeProgressionReady, warmProgression } from './state';

/**
 * Set by Home: there, progression waits for the first computation, which runs just after the
 * next paint, so a long history never holds back the first frame of Home. Every other screen
 * computes at once, as before.
 */
export const ProgressionWaitsForPaint = createContext(false);

/**
 * True on Home until progression has been computed once since start-up (and schedules that
 * computation). Widgets show a placeholder meanwhile, rather than their empty state.
 */
export function useProgressionPending(): boolean {
  const waits = useContext(ProgressionWaitsForPaint);
  const ready = useSyncExternalStore(subscribeProgressionReady, progressionReady, () => true);
  useEffect(() => {
    if (waits && !ready) warmProgression();
  }, [waits, ready]);
  return waits && !ready;
}

/**
 * The shared rules of both hooks: on Home, nothing before the first computation; on a screen
 * that is hidden (Home behind the workout screen, for one), the last computed state, so ticking
 * sets doesn't recompute progression for a screen no one sees; recomputed when it is shown
 * again.
 */
function useLiveProgression(get: (day: DayKey) => ProgressionState | null, last: () => ProgressionState | null): ProgressionState | null {
  'use no memo';
  const day = useToday();
  const version = useTables(PROGRESSION_TABLES);
  const focused = useIsFocused();
  const pending = useProgressionPending();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (pending ? null : focused ? get(day) : last()), [day, version, focused, pending]);
}

/**
 * Progression for today, recomputed when a table it reads changes and at midnight. Writes to
 * anything else (food, water, notes) don't touch it, and a settings write that changes nothing
 * progression uses returns the same object, so memoised consumers don't re-render. Returns the
 * state whatever the progression settings say: consumers decide what to show or hide. Null
 * before the database is open, and on Home until the first computation (useProgressionPending).
 */
export function useProgression(): ProgressionState | null {
  'use no memo';
  return useLiveProgression(getProgression, lastProgression);
}

/**
 * Progression for today with every XP event (`state.events`), for the screens and widgets that
 * count XP by week or source (the progression screen, attribute screens, XP this week). Cached
 * in state.ts like useProgression (computed once per data change and shared by every caller),
 * so mount it only where events are shown.
 */
export function useProgressionWithEvents(): ProgressionState | null {
  'use no memo';
  return useLiveProgression(getProgressionWithEvents, lastProgressionWithEvents);
}
