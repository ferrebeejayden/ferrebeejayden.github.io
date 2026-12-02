/**
 * Bundled exercise library.
 *
 * Entries are generated from hand-written movement families (see `builder.ts`) so every
 * equipment variant shares the same vetted movement description. Ids are stable: they are
 * stored on logged sets, so never rename one; add a new entry and bump
 * EXERCISE_LIBRARY_VERSION instead.
 */
import type { ExerciseDef } from '@/core/types';
import { buildLibrary } from './builder';
import { ARMS } from './arms';
import { BACK } from './back';
import { CALISTHENICS } from './calisthenics';
import { CARDIO } from './cardio';
import { CHEST } from './chest';
import { CORE } from './core';
import { LEGS } from './legs';
import { MOBILITY } from './mobility';
import { OLYMPIC } from './olympic';
import { PLYOMETRIC } from './plyometric';
import { REHAB } from './rehab';
import { SHOULDERS } from './shoulders';
import { STRETCHING } from './stretching';
import { STRONGMAN } from './strongman';

/** Bump whenever entries are added or changed so the app can re-seed its exercise table. */
export const EXERCISE_LIBRARY_VERSION = 1;

const built = buildLibrary([
  ...CHEST,
  ...BACK,
  ...SHOULDERS,
  ...ARMS,
  ...LEGS,
  ...CORE,
  ...OLYMPIC,
  ...STRONGMAN,
  ...PLYOMETRIC,
  ...CALISTHENICS,
  ...CARDIO,
  ...MOBILITY,
  ...STRETCHING,
  ...REHAB,
]);

export const EXERCISES: ExerciseDef[] = built.exercises;

/** Authoring problems found while building (should always be empty; checked by tests). */
export const EXERCISE_LIBRARY_PROBLEMS: readonly string[] = built.problems;

const BY_ID = new Map<string, ExerciseDef>(EXERCISES.map((exercise) => [exercise.id, exercise]));

export function getExerciseDef(id: string): ExerciseDef | undefined {
  return BY_ID.get(id);
}
