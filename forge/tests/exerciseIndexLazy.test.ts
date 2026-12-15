/**
 * The exercise index builds each search doc on first use. Substitutes, alternatives and id
 * lookups (the coach on Progress and Training, swap sheets) read the index without searching;
 * building ~1,000 docs there made opening Progress ~0.3 s slower on a slow phone in 1.5.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { alternativesFor, exerciseIndex, invalidateExerciseIndex, searchExercises, seedExercises, substitutesFor } from '@/db/repos/exercises';

import { freshDb } from './helpers/db';

const built = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/db/repos/exerciseSearch', async (orig) => {
  const m = await orig<typeof import('@/db/repos/exerciseSearch')>();
  return {
    ...m,
    buildSearchDoc: (...a: Parameters<typeof m.buildSearchDoc>) => {
      built.n++;
      return m.buildSearchDoc(...a);
    },
  };
});

describe('exercise index search docs', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
    built.n = 0;
  });

  it('substitutes and alternatives do not build search docs', () => {
    expect(exerciseIndex().length).toBeGreaterThan(500);
    expect(substitutesFor('bench-press-barbell').length).toBeGreaterThan(0);
    expect(alternativesFor('back-squat-barbell', 10).length).toBeGreaterThan(0);
    expect(built.n).toBe(0);
  });

  it('a search builds them, once per exercise, and still finds by name and alias', () => {
    const n = exerciseIndex().length;
    expect(searchExercises({ query: 'bench press' })[0]?.name).toMatch(/bench press/i);
    expect(built.n).toBeGreaterThan(0);
    expect(built.n).toBeLessThanOrEqual(n);
    const after = built.n;
    expect(searchExercises({ query: 'rdl' }).some((e) => /romanian deadlift/i.test(e.name))).toBe(true);
    expect(searchExercises({}).length).toBe(n);
    expect(built.n).toBe(after);
  });
});
