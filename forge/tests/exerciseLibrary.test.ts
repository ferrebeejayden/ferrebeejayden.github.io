/** Exercise library visuals and personal data: pictograms, photos, and the "My gym" equipment filter. */
import { beforeEach, describe, expect, it } from 'vitest';

import { EQUIPMENT, MOVEMENT_PATTERNS } from '@/core/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { getExercise, invalidateExerciseIndex, saveCustomExercise, searchExercises, seedExercises } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { gymEquipment } from '@/features/exercises/gymEquipment';
import { exercisePhotos, isStorableExercisePhoto, MAX_EXERCISE_PHOTO_CHARS, setExercisePhoto } from '@/features/exercises/photos';
import { EQUIPMENT_GLYPHS, PATTERN_FAMILY, PATTERN_LABELS, PICTOGRAMS, pictogramFor } from '@/features/exercises/pictograms';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;

describe('pictograms', () => {
  it('every movement pattern has a drawing and a label', () => {
    for (const p of MOVEMENT_PATTERNS) {
      expect(PICTOGRAMS[PATTERN_FAMILY[p]], p).toBeDefined();
      expect(PATTERN_LABELS[p], p).toBeTruthy();
    }
    expect(pictogramFor(null)).toBe(PICTOGRAMS.stand);
  });
  it('every equipment type has a glyph', () => {
    for (const e of EQUIPMENT) expect(EQUIPMENT_GLYPHS[e]?.length, e).toBeGreaterThan(0);
  });
  it('all paths are plain SVG path data inside their grid', () => {
    const check = (d: string, max: number) => {
      expect(d).toMatch(PATH);
      expect(d.trim()[0]).toMatch(/[Mm]/);
      // Absolute coordinates stay on the grid (relative arc deltas may be negative).
      for (const n of d.match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(n))).toBeLessThanOrEqual(max);
    };
    for (const p of Object.values(PICTOGRAMS)) for (const d of [...p.strokes, ...p.fills, ...(p.motion ?? [])]) check(d, 48);
    for (const g of Object.values(EQUIPMENT_GLYPHS)) for (const d of g) check(d, 24);
  });
  it('the library uses varied drawings, not one for everything', () => {
    const families = new Set(EXERCISES.map((e) => PATTERN_FAMILY[e.pattern ?? 'other']));
    expect(families.size).toBeGreaterThanOrEqual(20);
  });
});

describe('exercise photos', () => {
  beforeEach(async () => {
    await freshDb();
  });
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

  it('accepts small image data URLs and file URIs only', () => {
    expect(isStorableExercisePhoto(jpeg)).toBe(true);
    expect(isStorableExercisePhoto('file:///data/photo.jpg')).toBe(true);
    expect(isStorableExercisePhoto(null)).toBe(true);
    expect(isStorableExercisePhoto('https://example.com/a.jpg')).toBe(false);
    expect(isStorableExercisePhoto('data:text/html;base64,PGgxPg==')).toBe(false);
    expect(isStorableExercisePhoto(`data:image/jpeg;base64,${'A'.repeat(MAX_EXERCISE_PHOTO_CHARS)}`)).toBe(false);
  });

  it('stores a photo on a custom exercise, keeps it through edits, and clears it', () => {
    const id = saveCustomExercise({ name: 'Hammer row', primary: ['lats'], equipment: 'hammer_strength', loadType: 'per_side' });
    expect(setExercisePhoto(id, jpeg)).toBe(true);
    expect(getExercise(id)?.mediaUri).toBe(jpeg);
    expect(exercisePhotos().get(id)).toBe(jpeg);
    // Editing the exercise doesn't drop its photo.
    saveCustomExercise({ name: 'Hammer row (iso)', primary: ['lats'], equipment: 'hammer_strength', loadType: 'per_side' }, id);
    expect(getExercise(id)?.mediaUri).toBe(jpeg);
    expect(setExercisePhoto(id, null)).toBe(true);
    expect(exercisePhotos().has(id)).toBe(false);
  });

  it('built-in exercises keep the library drawing', () => {
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    const builtin = db().get<{ id: string }>('SELECT id FROM exercises WHERE is_builtin = 1 LIMIT 1')!.id;
    expect(setExercisePhoto(builtin, jpeg)).toBe(false);
    expect(getExercise(builtin)?.mediaUri ?? null).toBeNull();
  });
});

describe('"My gym" equipment', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('combines the gym’s equipment, what was logged there, and bodyweight', () => {
    const home = saveGym({ name: 'Home' });
    const other = saveGym({ name: 'Other' });
    saveEquipment({ gym_id: home, name: 'Rack and bar', kind: 'barbell' });
    saveEquipment({ gym_id: home, name: 'Mystery thing', kind: 'not-a-kind' });
    saveEquipment({ gym_id: other, name: 'Cable tower', kind: 'cable' });
    const kb = saveCustomExercise({ name: 'KB swing', primary: ['glutes'], equipment: 'kettlebell', loadType: 'total' });
    logSession({ date: '2026-11-02', gymId: home, exercises: [{ id: kb, sets: [{ w: 24, r: 15 }] }] });
    expect(gymEquipment(home).sort()).toEqual(['barbell', 'bodyweight', 'kettlebell']);
    expect(gymEquipment(other).sort()).toEqual(['bodyweight', 'cable']);
  });

  it('filters the library to what the gym has', () => {
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
    const results = searchExercises({ equipment: ['barbell', 'bodyweight'] });
    expect(results.length).toBeGreaterThan(50);
    expect(results.every((r) => r.equipment === 'barbell' || r.equipment === 'bodyweight')).toBe(true);
  });
});
