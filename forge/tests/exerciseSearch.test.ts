import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import type { EquipmentType, MuscleId } from '@/core/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION, getExerciseDef } from '@/data/exercises';
import { POPULAR_EXERCISE_IDS } from '@/data/exercises/popular';
import { emit } from '@/db/bus';
import { db } from '@/db/driver';
import { canonicalWords, editDistance, stem } from '@/db/repos/exerciseSearch';
import { archiveExercise, exerciseIdGroup, exerciseIndex, isHiddenBuiltin, saveCustomExercise, searchExercises, seedExercises, toggleFavorite } from '@/db/repos/exercises';

import { freshDb } from './helpers/db';

interface Case {
  q: string;
  /** Acceptable ids for the first result. */
  top: string[];
  /** Every one of the first three results must contain this text in its name. */
  top3?: string;
}

const CASES: Case[] = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/exercise-search-cases.json'), 'utf8'));

beforeAll(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  // 200 custom exercises, as a heavy user might have.
  const muscles: MuscleId[] = ['chest', 'lats', 'quads', 'biceps', 'glutes'];
  const equipment: EquipmentType[] = ['machine_plate', 'cable', 'dumbbell', 'other'];
  for (let i = 0; i < 200; i++) saveCustomExercise({ name: `Gym Movement ${i} ${['Press', 'Row', 'Curl', 'Squat'][i % 4]}`, primary: [muscles[i % 5]], equipment: equipment[i % 4] });
});

describe('search: real queries', () => {
  it('has at least 40 cases', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(40);
    for (const c of CASES) for (const id of c.top) expect(getExerciseDef(id), `${c.q}: ${id}`).toBeDefined();
  });

  it.each(CASES.map((c) => [c.q, c] as const))('"%s"', (_q, c) => {
    const results = searchExercises({ query: c.q, sort: 'relevance' });
    const names = results.slice(0, 3).map((r) => `${r.id} (${r.name})`);
    expect(c.top, `top 3: ${names.join(', ')}`).toContain(results[0]?.id);
    if (c.top3) for (const r of results.slice(0, 3)) expect(r.name).toContain(c.top3);
  });

  it('meets the acceptance examples', () => {
    const top = (q: string, n = 1) => searchExercises({ query: q, sort: 'relevance' }).slice(0, n);
    expect(top('lat raise', 5).every((r) => r.name.includes('Lateral Raise'))).toBe(true);
    expect(top('rdl')[0].name).toBe('Romanian Deadlift (Barbell)');
    expect(top('db bench')[0].name).toBe('Bench Press (Dumbbell)');
    expect(top('incline db')[0].name).toBe('Incline Bench Press (Dumbbell)');
    expect(top('pec dec')[0].name).toBe('Pec Deck (Machine)');
  });
});

describe('search: behaviour', () => {
  const ids = (q: string) => searchExercises({ query: q, sort: 'relevance' }).map((r) => r.id);

  it('ignores word order and plurals', () => {
    expect(ids('press bench dumbbell')[0]).toBe('bench-press-dumbbell');
    expect(ids('curls hammer')[0]).toBe('hammer-curl-dumbbell');
  });

  it('matches partial words while typing', () => {
    expect(ids('bul')).toContain('bulgarian-split-squat-dumbbell');
    expect(['incline-press-barbell', 'incline-press-dumbbell']).toContain(ids('incl bench pr')[0]);
  });

  it('tolerates small typos but not nonsense', () => {
    expect(ids('dumbel bench')[0]).toBe('bench-press-dumbbell');
    expect(ids('tricep pushdwn')[0]).toMatch(/^triceps-pushdown/);
    expect(ids('zzqx')).toEqual([]);
  });

  it('finds custom exercises by name and keeps them out of unrelated queries', () => {
    expect(ids('gym movement 17')[0]).toBe(exerciseIndex().find((e) => e.name === 'Gym Movement 17 Row')!.id);
    expect(ids('pec deck').some((id) => id.startsWith('custom-'))).toBe(false);
  });

  it('ranks by the user’s own usage and favourites within a tier', () => {
    const before = ids('preacher curl');
    const target = before[3];
    toggleFavorite(target);
    expect(ids('preacher curl').indexOf(target)).toBeLessThan(3);
    toggleFavorite(target);
  });

  it('hides archived custom exercises unless asked', () => {
    const id = saveCustomExercise({ name: 'Zottman Wobble Press', primary: ['chest'], equipment: 'dumbbell' });
    expect(ids('wobble')).toContain(id);
    archiveExercise(id, true);
    expect(ids('wobble')).not.toContain(id);
    expect(searchExercises({ query: 'wobble', includeArchived: true }, exerciseIndex({ includeArchived: true })).map((r) => r.id)).toContain(id);
    expect(searchExercises({ archivedOnly: true }, exerciseIndex({ includeArchived: true })).map((r) => r.id)).toEqual([id]);
    archiveExercise(id, false);
    expect(ids('wobble')).toContain(id);
  });

  it('keeps hidden built-in duplicates out of the index and groups their history', () => {
    const hidden = EXERCISES.filter((e) => e.canonicalId);
    const index = new Set(exerciseIndex().map((e) => e.id));
    for (const e of hidden) {
      expect(isHiddenBuiltin(e.id)).toBe(true);
      expect(index.has(e.id)).toBe(false);
      expect(exerciseIdGroup(e.canonicalId!)).toContain(e.id);
    }
    expect(exerciseIdGroup('bench-press-barbell')).toEqual(['bench-press-barbell', ...hidden.filter((e) => e.canonicalId === 'bench-press-barbell').map((e) => e.id)]);
    expect(isHiddenBuiltin('bench-press-barbell')).toBe(false);
  });

  it('lists only real ids as popular', () => {
    expect(POPULAR_EXERCISE_IDS.filter((id) => !getExerciseDef(id))).toEqual([]);
    expect(new Set(POPULAR_EXERCISE_IDS).size).toBe(POPULAR_EXERCISE_IDS.length);
  });

  it('applies filters with and without a query', () => {
    const cable = searchExercises({ query: 'curl', equipment: ['cable'] });
    expect(cable.length).toBeGreaterThan(3);
    expect(cable.every((r) => r.equipment === 'cable')).toBe(true);
    const chest = searchExercises({ muscles: ['chest'], sort: 'name' });
    expect(chest.every((r) => r.primary.includes('chest') || r.secondary.includes('chest'))).toBe(true);
    expect(chest.map((r) => r.name)).toEqual([...chest.map((r) => r.name)].sort((a, b) => a.localeCompare(b)));
  });
});

describe('search: text normalisation', () => {
  it('folds plurals without mangling words', () => {
    expect(['squats', 'presses', 'flies', 'lunges', 'press', 'abs', 'crunches', 'raises'].map(stem)).toEqual(['squat', 'press', 'fly', 'lunge', 'press', 'abs', 'crunch', 'raise']);
  });

  it('rewrites slang on both sides', () => {
    expect(canonicalWords('RDL')).toEqual(['romanian', 'deadlift']);
    expect(canonicalWords('sl dl')).toEqual(['stiff', 'leg', 'deadlift']);
    expect(canonicalWords('SL RDL')).toEqual(['single', 'leg', 'romanian', 'deadlift']);
    expect(canonicalWords('pec dec')).toEqual(['pec', 'deck']);
    expect(canonicalWords('dec bench')).toEqual(['decline', 'bench']);
    expect(canonicalWords('Pull-Ups')).toEqual(['pull', 'up']);
    expect(canonicalWords('lat raise')).toEqual(['lateral', 'raise']);
    expect(canonicalWords("Farmer's Walk")).toEqual(['farmer', 'carry']);
  });

  it('measures edit distance with transpositions', () => {
    expect(editDistance('bulgarain', 'bulgarian', 2)).toBe(1);
    expect(editDistance('latteral', 'lateral', 1)).toBe(1);
    expect(editDistance('squat', 'press', 1)).toBeGreaterThan(1);
  });
});

describe('search: speed', () => {
  it('answers in well under a frame over the library plus 200 custom exercises', () => {
    emit('exercises');
    const t0 = performance.now();
    const index = exerciseIndex();
    const rebuildMs = performance.now() - t0;
    const times: number[] = [];
    for (let rep = 0; rep < 10; rep++) {
      for (const c of CASES) {
        const t = performance.now();
        searchExercises({ query: c.q, sort: 'relevance' }, index);
        times.push(performance.now() - t);
      }
    }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(times.length * 0.5)];
    const p95 = times[Math.floor(times.length * 0.95)];
    console.info(`exercise search: ${index.length} items, ${times.length} queries, p50 ${p50.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, index rebuild ${rebuildMs.toFixed(1)} ms`);
    expect(index.length).toBeGreaterThan(1150);
    // Generous bounds so slow CI machines pass; typical numbers are recorded in docs/qa/findings-exercises.md.
    expect(p95).toBeLessThan(16);
    expect(rebuildMs).toBeLessThan(400);
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises WHERE is_builtin = 0')!.n).toBeGreaterThanOrEqual(200);
  });
});
