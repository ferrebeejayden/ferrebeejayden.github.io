import { useMemo } from 'react';

import type { ProgressionState } from '@/core/progression/types';
import { PROGRESSION_TABLES } from '@/db/repos/progression';
import { useTables } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';

import { getProgression } from './state';

/**
 * Progression for today, recomputed when a table it reads changes and at midnight. Writes to
 * anything else (food, water, notes) don't touch it, and a settings write that changes nothing
 * progression uses returns the same object, so memoised consumers don't re-render. Returns the
 * state whatever the progression settings say: consumers decide what to show or hide. Null
 * before the database is open.
 */
export function useProgression(): ProgressionState | null {
  'use no memo';
  const day = useToday();
  const version = useTables(PROGRESSION_TABLES);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => getProgression(day), [day, version]);
}
