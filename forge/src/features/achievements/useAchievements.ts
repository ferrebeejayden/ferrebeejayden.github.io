import { useMemo } from 'react';

import type { Achievement, AchievementProgress } from '@/core/progression/achievements';
import type { ProgressionState } from '@/core/progression/types';
import { achievementBoard, upcomingAchievements } from '@/db/repos/achievements';
import { useProgression } from '@/features/progression/useProgression';
import { useTables } from '@/hooks/useLive';

import type { BoardEntry } from './model';

export interface AchievementsData {
  state: ProgressionState;
  /** The whole catalogue with what's earned and the progress toward the rest. */
  board: BoardEntry[];
  /** The next few to aim for (not earned yet), most of the way there first. */
  upcoming: { achievement: Achievement; progress: AchievementProgress }[];
}

/**
 * The achievements collection, live: recomputed when progression's tables or the stored
 * achievements change. Null before the database is open. Returns the data whatever the
 * settings say: callers hide it when achievements are switched off.
 */
export function useAchievements(upcomingLimit = 3): AchievementsData | null {
  'use no memo';
  const state = useProgression();
  const version = useTables(['achievements']);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (state ? { state, board: achievementBoard(state), upcoming: upcomingAchievements(state, upcomingLimit) } : null), [state, version, upcomingLimit]);
}
