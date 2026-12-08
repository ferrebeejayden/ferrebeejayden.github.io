/** Read-only numbers for the Profile header (all from logged data; nothing is estimated). */
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';

/** Exercises with at least one personal record. */
export function recordExerciseCount(): number {
  return db().get<{ n: number }>(`SELECT COUNT(DISTINCT exercise_id) AS n FROM personal_records WHERE ${ALIVE}`)?.n ?? 0;
}

export const PROFILE_STAT_TABLES = ['workout_sessions', 'personal_records', 'scheduled_workouts', 'profile'];
