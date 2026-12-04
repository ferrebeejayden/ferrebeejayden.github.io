/**
 * The bundled exercise library is built on first use, and start-up paths only read the cheap
 * per-id metadata (library.ts). This file runs in its own module graph, so nothing has built
 * the library before the first test.
 */
import { describe, expect, it } from 'vitest';

import { builtinMeta, EXERCISE_LIBRARY_VERSION, exerciseLibrary, getExerciseDef, hiddenDuplicatesOf, isLibraryBuilt } from '@/data/exercises/library';
import { kvSet } from '@/db/helpers';
import { exerciseIdGroup, isHiddenBuiltin, seedExercises } from '@/db/repos/exercises';
import { ensureSingletons } from '@/db/repos/settings';

import { freshDb } from './helpers/db';

describe('lazy exercise library', () => {
  it('a normal start (library already seeded) and id lookups do not build it', async () => {
    const db = await freshDb();
    kvSet('exercise_library_version', EXERCISE_LIBRARY_VERSION);
    let calls = 0;
    db.tx(() => {
      ensureSingletons();
      expect(
        seedExercises(() => {
          calls++;
          return exerciseLibrary();
        }, EXERCISE_LIBRARY_VERSION),
      ).toEqual({ seeded: false, count: 0 });
    });
    expect(calls).toBe(0);
    expect(isHiddenBuiltin('bench-press-barbell')).toBe(false);
    expect(exerciseIdGroup('bench-press-barbell')[0]).toBe('bench-press-barbell');
    expect(isLibraryBuilt()).toBe(false);
  });

  it('seeding a new version builds it once and seeds every entry', async () => {
    await freshDb();
    let calls = 0;
    const r = seedExercises(() => {
      calls++;
      return exerciseLibrary();
    }, EXERCISE_LIBRARY_VERSION);
    expect(calls).toBe(1);
    expect(r).toEqual({ seeded: true, count: exerciseLibrary().length });
    expect(isLibraryBuilt()).toBe(true);
    expect(exerciseLibrary()).toBe(exerciseLibrary());
  });

  it('the cheap metadata matches the built library exactly (ids, order, pattern, canonical)', () => {
    const lib = exerciseLibrary();
    expect(lib.map((e) => [e.id, builtinMeta(e.id)])).toEqual(lib.map((e) => [e.id, { pattern: e.pattern, ...(e.canonicalId ? { canonicalId: e.canonicalId } : {}) }]));
    expect(builtinMeta('not-a-builtin')).toBeUndefined();
    for (const e of lib) expect(hiddenDuplicatesOf(e.id)).toEqual(lib.filter((x) => x.canonicalId === e.id).map((x) => x.id));
    for (const e of lib.slice(0, 50)) expect(getExerciseDef(e.id)).toBe(e);
  });

  it('the eager module still exports the same library for existing callers', async () => {
    const index = await import('@/data/exercises');
    expect(index.EXERCISES).toBe(exerciseLibrary());
    expect(index.getExerciseDef).toBe(getExerciseDef);
  });
});
