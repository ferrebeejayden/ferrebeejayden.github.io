import { useEffect, useMemo, useRef, useState } from 'react';

import { listAchievements, markAchievementsSeen } from '@/db/repos/achievements';
import { PROGRESSION_TABLES } from '@/db/repos/progression';
import { levelUps, markSeen, type LevelUp } from '@/features/progression/seen';
import { getWorkoutProgress, syncProgression, type WorkoutProgress } from '@/features/progression/state';
import { useTables } from '@/hooks/useLive';

export interface WorkoutProgression {
  progress: WorkoutProgress;
  /** Level-ups not shown before this summary opened (captured once, then marked seen). */
  levelUps: LevelUp[];
  /** Achievements already in the collection before this workout's day. */
  storedBefore: ReadonlySet<string>;
}

/**
 * Progression for the workout summary: what the saved workout added (with vs without it) and
 * the level-ups to celebrate. Worked out after the first paint, so the summary itself (saved,
 * name, totals, records) appears without waiting; the section follows a moment later.
 *
 * The level-ups are read once, when the summary first has the numbers, and the levels are then
 * marked as seen straight away (whatever is switched on), so the celebration plays once and
 * never again for the same level, even if the summary is reopened. Achievements the section
 * shows are marked as seen too.
 *
 * `enabled` false (game features off, see `progressionEnabled`): nothing is worked out, read or
 * marked, and the result stays null, so the summary has no progression section.
 */
export function useWorkoutProgression(sessionId: string | undefined, date: string | undefined, showAchievements: boolean, enabled = true): WorkoutProgression | null {
  'use no memo';
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 0);
    return () => clearTimeout(t);
  }, []);
  const version = useTables(PROGRESSION_TABLES);
  const achievementsVersion = useTables(['achievements']);
  const progress = useMemo(() => {
    if (!enabled || !ready || !sessionId) return null;
    try {
      return getWorkoutProgress(sessionId);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, sessionId, version]);
  const storedBefore = useMemo(() => {
    if (!enabled || !ready || !date) return new Set<string>();
    try {
      return new Set(
        listAchievements()
          .filter((a) => a.earnedOn < date)
          .map((a) => a.id),
      );
    } catch {
      return new Set<string>();
    }
    // Read once with the numbers: what is stored later (this workout's own) must not hide it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, date]);

  const [ups, setUps] = useState<LevelUp[] | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (!progress || once.current) return;
    once.current = true;
    try {
      setUps(levelUps(progress.after));
      markSeen(progress.after);
    } catch {
      setUps([]);
    }
  }, [progress]);

  // Achievements this workout earned are on screen: store them now if the catch-up hasn't, and mark them seen.
  const earnedKey = showAchievements && progress ? progress.earned.map((e) => e.id).join(',') : '';
  useEffect(() => {
    if (!earnedKey) return;
    try {
      syncProgression();
      markAchievementsSeen(earnedKey.split(','));
    } catch {
      // Best effort: they stay "new" in the collection.
    }
  }, [earnedKey, achievementsVersion]);

  if (!enabled || !progress || !ups) return null;
  return { progress, levelUps: ups, storedBefore };
}
