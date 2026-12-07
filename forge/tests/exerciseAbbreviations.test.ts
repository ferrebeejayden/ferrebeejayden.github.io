/** Gym abbreviations find the right exercises in the real library. */
import { beforeAll, describe, expect, it } from 'vitest';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { canonicalWords } from '@/db/repos/exerciseSearch';
import { searchExercises, seedExercises } from '@/db/repos/exercises';

import { freshDb } from './helpers/db';

beforeAll(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

const top = (q: string, n = 3) =>
  searchExercises({ query: q, sort: 'relevance' })
    .slice(0, n)
    .map((r) => r.name);

/** [query, text every one of the top results must contain] */
const CASES: [string, string][] = [
  ['rdl', 'Romanian Deadlift'],
  ['ohp', 'Overhead Press'],
  ['sldl', 'Stiff'],
  ['cgbp', 'Close-Grip Bench Press'],
  ['db bench', 'Dumbbell'],
  ['bb row', 'Barbell'],
  ['bp', 'Bench Press'],
  ['lpd', 'Lat Pulldown'],
  ['csr', 'Chest-Supported'],
  ['tbdl', 'Deadlift (Trap Bar)'],
  ['hlr', 'Hanging Leg Raise'],
  ['t2b', 'Toes-to-Bar'],
  ['ttb', 'Toes-to-Bar'],
  ['gm', 'Good Morning'],
  ['pc', 'Power Clean'],
  ['hpc', 'Hang Power Clean'],
  ['lp', 'Leg Press'],
  ['fsq', 'Front Squat'],
  ['ohs', 'Overhead Squat'],
  ['ssb squat', 'Safety Bar Squat'],
  ['cg lpd', 'Close-Grip Lat Pulldown'],
  ['wg lpd', 'Wide-Grip Lat Pulldown'],
  ['facepull', 'Face Pull'],
];

describe('abbreviation search', () => {
  it.each(CASES)('"%s" → %s', (q, text) => {
    const names = top(q, 1);
    expect(names.length, q).toBeGreaterThan(0);
    for (const n of names) expect(n, `${q}: ${names.join(', ')}`).toContain(text);
  });

  it('abbreviations expand the same way in names and queries', () => {
    expect(canonicalWords('BP')).toEqual(canonicalWords('bench press'));
    expect(canonicalWords('cg bp')).toEqual(canonicalWords('close grip bench press'));
    expect(canonicalWords('mp')).toEqual(canonicalWords('overhead press'));
  });

  it('common words are not swallowed by abbreviations', () => {
    expect(top('leg press', 1)[0]).toContain('Leg Press');
    expect(top('power clean', 1)[0]).toContain('Power Clean');
    expect(top('bench', 1)[0]).toContain('Bench');
  });
});
