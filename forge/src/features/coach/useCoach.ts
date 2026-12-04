import { actionable, runCoach } from '@/core/coach/engine';
import type { CoachData, Recommendation } from '@/core/coach/types';
import { today, type DayKey } from '@/core/dates';
import { tableVersion } from '@/db/bus';
import { db, type Db } from '@/db/driver';
import { useLive } from '@/hooks/useLive';

import { COACH_TABLES, gatherCoachData } from './data';

export interface CoachResult {
  data: CoachData;
  recs: Recommendation[];
}

let last: { db: Db; key: string; result: CoachResult | null } | null = null;

/**
 * Coach output for day `t`. The result only depends on the day and on COACH_TABLES, so it is
 * kept until one of those tables changes: Home, Progress and the coach screen all show it, and
 * gathering the data reads years of history (a few hundred ms on a phone).
 */
export function coachResult(t: DayKey): CoachResult | null {
  const key = `${t}|${COACH_TABLES.map(tableVersion).join(',')}`;
  const current = db();
  if (last?.db === current && last.key === key) return last.result;
  let result: CoachResult | null;
  try {
    const data = gatherCoachData(t);
    result = { data, recs: runCoach(data) };
  } catch {
    result = null;
  }
  last = { db: current, key, result };
  return result;
}

/** Full coach output, recomputed live when the underlying logs change. */
export function useCoach(): CoachResult | null {
  const t = today();
  return useLive(() => coachResult(t), [t], COACH_TABLES);
}

export interface CoachSummary {
  /** Actionable suggestions (excludes info and "not enough data"). */
  count: number;
  headline: string;
  top: Recommendation[];
}

export function summarize(recs: Recommendation[]): CoachSummary {
  const act = actionable(recs);
  return { count: act.length, headline: act[0]?.title ?? 'No changes suggested — keep going', top: act.slice(0, 3) };
}

export function useCoachSummary(): CoachSummary | null {
  const r = useCoach();
  return r ? summarize(r.recs) : null;
}
