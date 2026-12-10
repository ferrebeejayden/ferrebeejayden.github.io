import { beforeEach, describe, expect, it } from 'vitest';

import { MUSCLE_GROUPS, MUSCLES, type MuscleId } from '@/core/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { exerciseIndex, invalidateExerciseIndex, isFavorite, searchExercises, seedExercises, setExerciseHidden, toggleFavorite } from '@/db/repos/exercises';
import {
  activeFilterCount,
  applyScope,
  EMPTY_FILTERS,
  filtersForMuscle,
  groupOf,
  muscleFilter,
  MUSCLE_SECTIONS,
  PATTERN_OPTIONS,
  sheetChips,
  toExerciseFilter,
  toggle,
  type BrowserFilters,
} from '@/features/exercises/filters';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const F = (patch: Partial<BrowserFilters>): BrowserFilters => ({ ...EMPTY_FILTERS, ...patch });

describe('filter state', () => {
  it('starts with nothing active', () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(sheetChips(EMPTY_FILTERS)).toEqual([]);
    expect(toExerciseFilter(EMPTY_FILTERS, '', null)).toEqual({
      query: '',
      muscles: undefined,
      equipment: undefined,
      categories: undefined,
      levels: undefined,
      favoritesOnly: false,
      customOnly: false,
      includeArchived: false,
      excludeHidden: true,
      sort: 'frequent',
    });
  });

  it('counts each picked value, a non-default scope, sort and archived switch', () => {
    expect(activeFilterCount(F({ group: 'Legs' }))).toBe(1);
    // Picked muscles replace the group chip in the count.
    expect(activeFilterCount(F({ group: 'Legs', muscles: ['quads', 'glutes'] }))).toBe(2);
    expect(activeFilterCount(F({ equipment: ['barbell', 'dumbbell'], categories: ['strength'], levels: ['beginner'] }))).toBe(4);
    expect(activeFilterCount(F({ scope: 'favorites', sort: 'name', showArchived: true }))).toBe(3);
  });

  it('toggles values in and out', () => {
    expect(toggle(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('opens on a muscle with its group highlighted', () => {
    expect(filtersForMuscle('quads')).toEqual(F({ group: 'Legs', muscles: ['quads'] }));
    expect(filtersForMuscle('neck')).toEqual(F({ group: null, muscles: ['neck'] }));
    expect(filtersForMuscle(null)).toBe(EMPTY_FILTERS);
    expect(groupOf('lats')).toBe('Back');
  });

  it('searches picked muscles, else the whole group', () => {
    expect(muscleFilter(F({ group: 'Arms' }))).toEqual(['biceps', 'triceps', 'forearms']);
    expect(muscleFilter(F({ group: 'Arms', muscles: ['biceps'] }))).toEqual(['biceps']);
    expect(muscleFilter(EMPTY_FILTERS)).toBeUndefined();
  });

  it('lists every muscle once in the sheet sections', () => {
    const listed = MUSCLE_SECTIONS.flatMap((s) => s.muscles);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...MUSCLES].sort());
    expect(MUSCLE_SECTIONS.map((s) => s.title)).toEqual([...Object.keys(MUSCLE_GROUPS), 'Other']);
  });

  it('shows sheet-only filters as chips that remove just themselves', () => {
    const f = F({ group: 'Legs', muscles: ['quads', 'biceps'], equipment: ['cable'], categories: ['rehab'], levels: ['advanced'], sort: 'name', showArchived: true });
    const chips = sheetChips(f);
    // Quads is visible as a header chip under Legs; biceps is not.
    expect(chips.map((c) => c.label)).toEqual(['Biceps', 'Cable', 'Rehab', 'Advanced', 'Sort: A–Z', 'Showing archived']);
    const after = chips[0].remove(f);
    expect(after.muscles).toEqual(['quads']);
    expect(after.equipment).toEqual(['cable']);
    expect(chips[4].remove(f).sort).toBe('relevance');
    expect(chips[5].remove(f).showArchived).toBe(false);
    let x = f;
    for (const c of sheetChips(f)) x = c.remove(x);
    expect(x).toEqual(F({ group: 'Legs', muscles: ['quads'] }));
  });

  it('counts and chips movement patterns and the hidden switch', () => {
    const f = F({ patterns: ['squat', 'hinge'], showHidden: true });
    expect(activeFilterCount(f)).toBe(3);
    const chips = sheetChips(f);
    expect(chips.map((c) => c.label)).toEqual(['Squat', 'Hip hinge', 'Showing hidden']);
    expect(chips[0].remove(f).patterns).toEqual(['hinge']);
    expect(chips[2].remove(f).showHidden).toBe(false);
    expect(toExerciseFilter(f, '', null)).toMatchObject({ patterns: ['squat', 'hinge'], excludeHidden: false });
    expect(PATTERN_OPTIONS.length).toBeGreaterThan(30);
    expect(PATTERN_OPTIONS.some((o) => o.value === 'other')).toBe(false);
    // Filters saved before patterns existed still work.
    const old = { ...EMPTY_FILTERS } as Partial<BrowserFilters>;
    delete old.patterns;
    expect(activeFilterCount(old as BrowserFilters)).toBe(0);
    expect(toExerciseFilter(old as BrowserFilters, '', null).patterns).toBeUndefined();
  });

  it('maps scope and sort onto the search', () => {
    expect(toExerciseFilter(F({ scope: 'favorites' }), '', null).favoritesOnly).toBe(true);
    expect(toExerciseFilter(F({ scope: 'custom' }), '', null).customOnly).toBe(true);
    expect(toExerciseFilter(F({ scope: 'recent' }), '', null).sort).toBe('recent');
    expect(toExerciseFilter(F({ scope: 'frequent' }), '', null).sort).toBe('frequent');
    expect(toExerciseFilter(F({ sort: 'name' }), '', null).sort).toBe('name');
    expect(toExerciseFilter(F({ sort: 'recent' }), '', null).sort).toBe('recent');
    // A typed query always ranks by relevance, and is trimmed.
    expect(toExerciseFilter(F({ sort: 'name', scope: 'recent' }), '  row ', null)).toMatchObject({ query: 'row', sort: 'relevance' });
  });

  it('limits equipment to what the chosen gym has', () => {
    const kit = ['barbell', 'dumbbell', 'bodyweight'] as const;
    expect(toExerciseFilter(F({ scope: 'gym' }), '', kit).equipment).toEqual(['barbell', 'dumbbell', 'bodyweight']);
    expect(toExerciseFilter(F({ scope: 'gym', equipment: ['dumbbell', 'cable'] }), '', kit).equipment).toEqual(['dumbbell']);
    // Nothing picked is at the gym: bodyweight is still possible everywhere.
    expect(toExerciseFilter(F({ scope: 'gym', equipment: ['cable'] }), '', kit).equipment).toEqual(['bodyweight']);
    // Without a gym the scope doesn't restrict equipment.
    expect(toExerciseFilter(F({ scope: 'gym' }), '', null).equipment).toBeUndefined();
    expect(toExerciseFilter(F({ equipment: ['cable'] }), '', kit).equipment).toEqual(['cable']);
  });
});

describe('filters on the real library', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
  });

  const run = (f: BrowserFilters, q = '', kit: readonly string[] | null = null) => applyScope(searchExercises(toExerciseFilter(f, q, kit as never), exerciseIndex({ includeArchived: f.showArchived })), f.scope);

  it('narrows by muscle, type, level and equipment together', () => {
    const all = run(EMPTY_FILTERS);
    expect(all.length).toBeGreaterThan(500);
    const glutes = run(F({ muscles: ['glutes'] }));
    expect(glutes.length).toBeGreaterThan(10);
    expect(glutes.length).toBeLessThan(all.length);
    expect(glutes.every((e) => e.primary.includes('glutes') || e.secondary.includes('glutes'))).toBe(true);

    const f = F({ muscles: ['glutes', 'hamstrings'], categories: ['strength'], levels: ['beginner', 'intermediate'], equipment: ['dumbbell', 'kettlebell'] });
    const narrow = run(f);
    expect(narrow.length).toBeGreaterThan(0);
    for (const e of narrow) {
      expect(['glutes', 'hamstrings'].some((m) => e.primary.includes(m as MuscleId) || e.secondary.includes(m as MuscleId))).toBe(true);
      expect(e.category).toBe('strength');
      expect(['beginner', 'intermediate']).toContain(e.level);
      expect(['dumbbell', 'kettlebell']).toContain(e.equipment);
    }
    // Adding a value to a filter widens it; adding a filter narrows.
    expect(run({ ...f, levels: [...f.levels, 'advanced'] }).length).toBeGreaterThanOrEqual(narrow.length);
    expect(run({ ...f, categories: ['rehab'] }).every((e) => e.category === 'rehab')).toBe(true);
  });

  it('keeps search working with filters on', () => {
    const rows = run(F({ equipment: ['dumbbell'] }), 'row');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((e) => e.equipment === 'dumbbell')).toBe(true);
    expect(rows[0].lname).toContain('row');
  });

  it('shows favourites, recent and most used without changing them', () => {
    toggleFavorite('goblet-squat-dumbbell');
    logSession({ date: '2026-03-01', exercises: [{ id: 'bench-press-barbell', sets: [{ w: 60, r: 8, rir: 2 }] }] });
    logSession({ date: '2026-03-03', exercises: [{ id: 'bench-press-barbell', sets: [{ w: 60, r: 8, rir: 2 }] }, { id: 'back-squat-barbell', sets: [{ w: 80, r: 5, rir: 2 }] }] });
    invalidateExerciseIndex();

    expect(run(F({ scope: 'favorites' })).map((e) => e.id)).toEqual(['goblet-squat-dumbbell']);
    expect(run(F({ scope: 'recent' })).map((e) => e.id)).toEqual(['back-squat-barbell', 'bench-press-barbell']);
    expect(run(F({ scope: 'frequent' })).map((e) => e.id)).toEqual(['bench-press-barbell', 'back-squat-barbell']);
    // Narrowing and resetting the filters leaves the favourite alone.
    expect(run(F({ scope: 'favorites', equipment: ['barbell'] }))).toEqual([]);
    expect(run(EMPTY_FILTERS).length).toBeGreaterThan(500);
    expect(isFavorite('goblet-squat-dumbbell')).toBe(true);
  });

  it('limits to the gym kit, with bodyweight always available', () => {
    const kit = ['dumbbell', 'bodyweight'] as const;
    const at = run(F({ scope: 'gym' }), '', kit);
    expect(at.length).toBeGreaterThan(0);
    expect(at.every((e) => e.equipment === 'dumbbell' || e.equipment === 'bodyweight')).toBe(true);
    const missing = run(F({ scope: 'gym', equipment: ['barbell'] }), '', kit);
    expect(missing.every((e) => e.equipment === 'bodyweight')).toBe(true);
  });

  it('narrows by movement pattern and keeps search ranking', () => {
    const squats = run(F({ patterns: ['squat'] }));
    expect(squats.length).toBeGreaterThan(20);
    expect(squats.every((e) => e.pattern === 'squat')).toBe(true);
    const hits = run(F({ patterns: ['squat'] }), 'back squat');
    expect(hits[0].id).toBe('back-squat-barbell');
    expect(hits.every((e) => e.pattern === 'squat')).toBe(true);
  });

  it('leaves hidden exercises out unless Show hidden is on', () => {
    setExerciseHidden('back-squat-barbell', true);
    expect(run(EMPTY_FILTERS, 'back squat').map((e) => e.id)).not.toContain('back-squat-barbell');
    expect(run(F({ showHidden: true }), 'back squat').map((e) => e.id)).toContain('back-squat-barbell');
    setExerciseHidden('back-squat-barbell', false);
    expect(run(EMPTY_FILTERS, 'back squat')[0].id).toBe('back-squat-barbell');
  });

  it('filters the whole library quickly', () => {
    const index = exerciseIndex();
    const f = toExerciseFilter(F({ muscles: ['glutes', 'quads'], levels: ['beginner'], equipment: ['dumbbell', 'barbell', 'cable'] }), 'squat', null);
    searchExercises(f, index);
    const t = performance.now();
    for (let i = 0; i < 20; i++) searchExercises(f, index);
    expect((performance.now() - t) / 20).toBeLessThan(25);
  });
});
