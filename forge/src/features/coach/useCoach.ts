import { actionable, runCoach } from '@/core/coach/engine';
import type { CoachData, Recommendation } from '@/core/coach/types';
import { today } from '@/core/dates';
import { useLive } from '@/hooks/useLive';

import { COACH_TABLES, gatherCoachData } from './data';

export interface CoachResult {
  data: CoachData;
  recs: Recommendation[];
}

/** Full coach output, recomputed live when the underlying logs change. */
export function useCoach(): CoachResult | null {
  const t = today();
  return useLive(
    () => {
      try {
        const data = gatherCoachData(t);
        return { data, recs: runCoach(data) };
      } catch {
        return null;
      }
    },
    [t],
    COACH_TABLES,
  );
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
