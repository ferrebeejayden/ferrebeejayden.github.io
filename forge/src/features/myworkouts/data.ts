/** Read-only queries for "My workouts" (no schema changes; workout history is never written). */
import type { DayKey } from '@/core/dates';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { listTemplateCards, type TemplateCard } from '@/db/repos/templates';

/**
 * The day each saved workout was last completed, from workout history, so a deleted workout
 * no longer counts and imported or restored history does.
 */
export function lastDoneByTemplate(): Map<string, DayKey> {
  const rows = db().all<{ template_id: string; date: string }>(
    `SELECT template_id, MAX(date) AS date FROM workout_sessions WHERE template_id IS NOT NULL AND ${ALIVE} GROUP BY template_id`,
  );
  return new Map(rows.map((r) => [r.template_id, r.date]));
}

export type MyWorkout = TemplateCard & { lastDone: DayKey | null };

/** Saved workouts with their card numbers and the day each was last done. */
export function listMyWorkouts(defaultRestSec?: number): MyWorkout[] {
  const done = lastDoneByTemplate();
  return listTemplateCards(defaultRestSec).map((t) => ({ ...t, lastDone: done.get(t.id) ?? null }));
}

export const MY_WORKOUT_TABLES = ['workout_templates', 'template_exercises', 'template_sets', 'template_folders', 'workout_sessions', 'exercises'];
