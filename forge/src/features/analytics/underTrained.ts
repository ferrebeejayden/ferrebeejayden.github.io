/**
 * Per-muscle weekly sets over the last 4 weeks and days since a direct set: the rows the coach's
 * under-trained rule reads, gathered once here so the Coach, Progress and the muscle map flag the
 * same muscles (`underTrainedMuscles` in core/coach/summary.ts holds the rule itself).
 */
import { addDays, dayKey, diffDays, type DayKey } from '@/core/dates';
import { underTrainedMuscles, type UnderTrained } from '@/core/coach/summary';
import type { CoachMuscle } from '@/core/coach/types';
import { MUSCLE_LABELS, MUSCLES, type Experience } from '@/core/types';
import { muscleLastTrained, muscleVolume, weeklySeries, type AnalyticsFilters } from '@/db/repos/analytics';

/** Weeks of sets averaged for the rule. */
export const UNDER_TRAINED_WEEKS = 4;

export interface MuscleWeekRows {
  muscles: CoachMuscle[];
  /** Calendar weeks in the window with at least one workout. */
  trainedWeeks: number;
  from: DayKey;
  to: DayKey;
}

/**
 * Average hard sets a week per muscle for the 4 weeks ending `to`, with days since the last direct
 * set (up to `to`). `dims` narrows it like Progress's gym and plan filters; dates are set here.
 */
export function muscleWeekRows(to: DayKey, o: { weekStart?: number; dims?: AnalyticsFilters } = {}): MuscleWeekRows {
  const dims = { ...(o.dims ?? {}), from: null, to: null };
  const from = addDays(to, -(UNDER_TRAINED_WEEKS * 7 - 1));
  const mv = muscleVolume({ ...dims, from, to });
  const last = muscleLastTrained({ ...dims, to });
  const muscles = MUSCLES.map((m): CoachMuscle => {
    const at = last.get(m);
    return {
      muscle: m,
      label: MUSCLE_LABELS[m],
      directPerWeek: (mv.get(m)?.direct ?? 0) / UNDER_TRAINED_WEEKS,
      secondaryPerWeek: (mv.get(m)?.secondary ?? 0) / UNDER_TRAINED_WEEKS,
      daysSinceDirect: at == null ? null : Math.max(0, diffDays(dayKey(at), to)),
    };
  });
  const trainedWeeks = weeklySeries({ ...dims, from, to }, o.weekStart ?? 0).filter((w) => w.workouts > 0).length;
  return { muscles, trainedWeeks, from, to };
}

/** Under-trained muscles as of `to` (empty with workouts in fewer than 2 of the weeks). */
export function underTrainedAt(to: DayKey, o: { experience: Experience; weekStart?: number; dims?: AnalyticsFilters }): UnderTrained[] {
  const r = muscleWeekRows(to, o);
  return underTrainedMuscles(r.muscles, { experience: o.experience, trainedWeeks: r.trainedWeeks });
}
