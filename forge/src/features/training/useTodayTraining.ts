/** The live today model for Home's tile and the today card (see today.ts). */
import type { DayKey } from '@/core/dates';
import { useLive } from '@/hooks/useLive';
import { useWorkout } from '@/state/workout';

import { TODAY_TABLES, todayTraining, type TodayTraining } from './today';

/** The live today model (re-reads on workout, calendar and saved-workout changes). */
export function useTodayTraining(date: DayKey): TodayTraining {
  const hasDraft = useWorkout((s) => !!s.draft);
  const data = useLive(() => todayTraining(date, false), [date], TODAY_TABLES);
  // The draft lives in memory, not the database: apply it on top without re-querying.
  return hasDraft ? { ...data, kind: 'in_progress' } : data;
}
