import { useRef } from 'react';

import { sessionStats, type SessionStats } from '@/db/repos/analytics';
import { useTables } from '@/hooks/useLive';

const TABLES = ['workout_sessions', 'exercise_logs', 'sets', 'body_measurements', 'equipment'];

/**
 * Working sets and volume for the loaded history rows. Only rows not seen yet are queried, so
 * loading another page costs one small query; any write to the workout tables starts afresh.
 */
export function useSessionStats(ids: readonly string[]): Map<string, SessionStats> {
  'use no memo';
  const version = useTables(TABLES);
  const cache = useRef<{ version: number; map: Map<string, SessionStats> }>({ version: -1, map: new Map() });
  if (cache.current.version !== version) cache.current = { version, map: new Map() };
  const map = cache.current.map;
  const missing = ids.filter((id) => !map.has(id));
  if (missing.length) {
    const got = sessionStats(missing);
    // Sessions without working sets still get an entry, so they are not queried again.
    for (const id of missing) map.set(id, got.get(id) ?? { volumeKg: 0, sets: 0, hardSets: 0, reps: 0 });
  }
  return map;
}
