/**
 * Bundled exercise library.
 *
 * Entries are generated from hand-written movement families (see `builder.ts`) so every
 * equipment variant shares the same vetted movement description. Ids are stable: they are
 * stored on logged sets, so never rename one; add a new entry and bump
 * EXERCISE_LIBRARY_VERSION instead.
 */
import type { ExerciseDef } from '@/core/types';

import { exerciseLibrary, exerciseLibraryProblems } from './library';

export { EXERCISE_LIBRARY_VERSION, exerciseLibrary, getExerciseDef } from './library';

/** Every built-in exercise. Importing this module builds the library (see library.ts). */
export const EXERCISES: ExerciseDef[] = exerciseLibrary();

/** Authoring problems found while building (should always be empty; checked by tests). */
export const EXERCISE_LIBRARY_PROBLEMS: readonly string[] = exerciseLibraryProblems();
