import { beforeEach, describe, expect, it } from 'vitest';

import { uuid } from '@/core/ids';
import { emptyDraft, newSet } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { kvSet } from '@/db/helpers';
import {
  alternativesFor,
  archiveExercise,
  deleteCustomExercise,
  duplicateExercise,
  exerciseIndex,
  exerciseUsage,
  getExercise,
  getExercisePrefs,
  isFavorite,
  saveCustomExercise,
  searchExercises,
  seedExercises,
  setExercisePrefs,
  toggleFavorite,
  type ExerciseInput,
} from '@/db/repos/exercises';
import { getEquipmentSettings, saveEquipmentSettings } from '@/db/repos/gyms';
import { bestRecords, exerciseHistory, listPrs, saveWorkout } from '@/db/repos/sessions';
import { getTemplate, saveTemplate } from '@/db/repos/templates';
import { EXERCISE_SHARE_MARKER, exerciseShareText, exportExercise, importExercise, parseExerciseShare, sanitizePayload } from '@/features/exercises/share';

import { freshDb } from './helpers/db';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 5, 1, 9);

const ISO_ROW: ExerciseInput = {
  name: 'Iso-Lateral Row (Plate-Loaded)',
  aliases: ['HS row'],
  primary: ['lats', 'upper_back'],
  secondary: ['biceps'],
  equipment: 'machine_plate',
  mechanic: 'compound',
  metric: 'weight_reps',
  loadType: 'per_side',
  instructions: ['Set the seat so the handles are at chest height.', 'Pull to the ribs.'],
  cues: ['Lead with the elbows'],
  repMin: 6,
  repMax: 10,
  restSec: 150,
  alternatives: ['seated-cable-row', 'custom-not-portable'],
};

/** Saves a finished session with completed working sets of [kg, reps]. */
function logSession(exerciseId: string, sets: [number, number][], at: number) {
  const ex = getExercise(exerciseId)!;
  const d = emptyDraft('Pull', at);
  d.exercises.push({
    id: uuid(),
    exerciseId,
    name: ex.name,
    loadType: ex.loadType,
    metric: ex.metric,
    unilateral: ex.unilateral,
    mechanic: ex.mechanic,
    category: ex.category,
    supersetGroup: null,
    restSec: 120,
    warmupRestSec: 60,
    customRest: false,
    repMin: ex.repMin,
    repMax: ex.repMax,
    targetRir: null,
    equipmentId: null,
    settings: {},
    notes: null,
    sets: sets.map(([kg, reps], i) => newSet({ weightKg: kg, reps, rir: 1, completed: true, completedAt: at + i * 120_000 })),
  });
  return saveWorkout(d, { endedAt: at + 3_600_000 });
}

function templateWith(exerciseId: string, name: string) {
  return saveTemplate({
    folderId: null,
    name: 'Back day',
    notes: null,
    warmupNotes: null,
    color: null,
    exercises: [
      {
        id: uuid(),
        exerciseId,
        name,
        supersetGroup: null,
        repMin: 6,
        repMax: 10,
        targetRir: 1,
        restSec: 150,
        loadType: 'per_side',
        progression: 'double',
        notes: null,
        alternatives: [],
        sets: [{ id: uuid(), setType: 'normal', targetReps: 8, targetWeightKg: null, targetRir: 1, targetDurationSec: null, targetDistanceM: null }],
      },
    ],
  });
}

const rows = (sql: string, params: (string | number)[] = []) => db().all<Record<string, unknown>>(sql, params);

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

describe('custom exercises: editing keeps the past intact', () => {
  it('renaming and changing muscles leaves logged names, sets and PRs untouched', () => {
    const id = saveCustomExercise(ISO_ROW);
    logSession(
      id,
      [
        [40, 8],
        [40, 8],
      ],
      T0,
    );
    logSession(
      id,
      [
        [45, 8],
        [45, 7],
      ],
      T0 + 3 * DAY,
    );
    const logsBefore = rows('SELECT * FROM exercise_logs WHERE exercise_id = ? ORDER BY performed_at', [id]);
    const setsBefore = rows('SELECT * FROM sets WHERE exercise_id = ? ORDER BY performed_at', [id]);
    const prsBefore = rows('SELECT * FROM personal_records WHERE exercise_id = ? ORDER BY id', [id]);
    expect(logsBefore).toHaveLength(2);
    expect(prsBefore.length).toBeGreaterThan(0);

    saveCustomExercise({ ...ISO_ROW, name: 'Hammer Strength Row', primary: ['lats'], secondary: ['rear_delts'], loadType: 'total', metric: 'weight_reps' }, id);

    expect(getExercise(id)!.name).toBe('Hammer Strength Row');
    expect(getExercise(id)!.primary).toEqual(['lats']);
    expect(rows('SELECT * FROM exercise_logs WHERE exercise_id = ? ORDER BY performed_at', [id])).toEqual(logsBefore);
    expect(rows('SELECT * FROM sets WHERE exercise_id = ? ORDER BY performed_at', [id])).toEqual(setsBefore);
    expect(rows('SELECT * FROM personal_records WHERE exercise_id = ? ORDER BY id', [id])).toEqual(prsBefore);
    expect(logsBefore.every((l) => l.exercise_name === 'Iso-Lateral Row (Plate-Loaded)' && l.load_type === 'per_side')).toBe(true);
    // History and records still read under the new name.
    expect(exerciseHistory(id, 10)).toHaveLength(2);
    expect(Object.keys(bestRecords(id)).length).toBeGreaterThan(0);
    expect(listPrs({ exerciseId: id })[0].exercise_name).toBe('Hammer Strength Row');
  });

  it('keeps archive state and preferences when edited', () => {
    const id = saveCustomExercise(ISO_ROW);
    archiveExercise(id, true);
    setExercisePrefs(id, { rest_sec: 200 });
    saveCustomExercise({ ...ISO_ROW, name: 'Iso Row v2' }, id);
    expect(getExercise(id)!.archived).toBe(true);
    expect(getExercisePrefs(id)?.rest_sec).toBe(200);
  });

  it('refuses to turn a built-in into a custom exercise', () => {
    const before = getExercise('bench-press-barbell');
    expect(() => saveCustomExercise({ ...ISO_ROW, name: 'Hacked' }, 'bench-press-barbell')).toThrow(/Built-in/);
    expect(() => archiveExercise('bench-press-barbell')).toThrow(/Built-in/);
    expect(() => deleteCustomExercise('bench-press-barbell')).toThrow(/Built-in/);
    expect(getExercise('bench-press-barbell')).toEqual(before);
  });
});

describe('custom exercises: duplicate', () => {
  it('copies a built-in with the user’s preferences, without aliases', () => {
    setExercisePrefs('bench-press-dumbbell', { rep_min: 5, rep_max: 7, rest_sec: 210 });
    const id = duplicateExercise('bench-press-dumbbell');
    const copy = getExercise(id)!;
    const src = getExercise('bench-press-dumbbell')!;
    expect(id).toMatch(/^custom-/);
    expect(copy).toMatchObject({
      name: 'Bench Press (Dumbbell) copy',
      isBuiltin: false,
      primary: src.primary,
      secondary: src.secondary,
      equipment: src.equipment,
      metric: src.metric,
      loadType: src.loadType,
      repMin: 5,
      repMax: 7,
      restSec: 210,
      instructions: src.instructions,
      aliases: [],
    });
    expect(copy.alternatives[0]).toBe('bench-press-dumbbell');
    expect(getExercise(duplicateExercise('bench-press-dumbbell'))!.name).toBe('Bench Press (Dumbbell) copy 2');
    // The library entry is untouched and still ranks first for its own name.
    expect(searchExercises({ query: 'db bench', sort: 'relevance' })[0].id).toBe('bench-press-dumbbell');
  });

  it('copies a custom exercise and accepts overrides', () => {
    const id = saveCustomExercise(ISO_ROW);
    const copy = getExercise(duplicateExercise(id, { name: 'Iso Row (Low Handles)' }))!;
    expect(copy.name).toBe('Iso Row (Low Handles)');
    expect(copy.cues).toEqual(ISO_ROW.cues);
    expect(copy.alternatives[0]).toBe(id);
  });
});

describe('custom exercises: alternatives', () => {
  it('suggests common staples for the main muscle when the movement pattern is unknown', () => {
    const id = saveCustomExercise({ name: 'Gym X Row', primary: ['lats'], equipment: 'machine_plate' });
    const alts = alternativesFor(id, 6).map((e) => e.id);
    expect(alts).toHaveLength(6);
    expect(alts).toContain('lat-pulldown-wide-grip');
    expect(alts).toContain('pull-up');
  });

  it('keeps archived exercises out of suggestions', () => {
    const id = saveCustomExercise({ name: 'Gym Y Pulldown', primary: ['lats'], pattern: 'vertical_pull', equipment: 'cable' });
    archiveExercise(id, true);
    expect(alternativesFor('lat-pulldown-wide-grip', 8).some((e) => e.id === id)).toBe(false);
  });
});

describe('custom exercises: archive and delete', () => {
  it('hides archived exercises from pickers but keeps history and records visible', () => {
    const id = saveCustomExercise(ISO_ROW);
    logSession(id, [[40, 8]], T0);
    logSession(id, [[50, 8]], T0 + DAY);
    archiveExercise(id, true);
    expect(exerciseIndex().some((e) => e.id === id)).toBe(false);
    expect(searchExercises({ query: 'iso lateral row' }).some((e) => e.id === id)).toBe(false);
    expect(exerciseIndex({ includeArchived: true }).find((e) => e.id === id)?.archived).toBe(true);
    expect(exerciseHistory(id, 10)).toHaveLength(2);
    expect(listPrs({ exerciseId: id }).length).toBeGreaterThan(0);
    archiveExercise(id, false);
    expect(searchExercises({ query: 'iso lateral row' })[0].id).toBe(id);
  });

  it('deletes an unused exercise with its favourite, preferences and machine settings', () => {
    const id = saveCustomExercise(ISO_ROW);
    toggleFavorite(id);
    setExercisePrefs(id, { rest_sec: 90 });
    saveEquipmentSettings(id, null, { values: { seat: '4' } });
    expect(exerciseUsage(id).inUse).toBe(false);
    expect(deleteCustomExercise(id)).toBe('deleted');
    expect(exerciseIndex({ includeArchived: true }).some((e) => e.id === id)).toBe(false);
    expect(db().get<{ deleted_at: number | null }>('SELECT deleted_at FROM exercises WHERE id = ?', [id])!.deleted_at).not.toBeNull();
    expect(isFavorite(id)).toBe(false);
    expect(getExercisePrefs(id)).toBeNull();
    expect(getEquipmentSettings(id, null)).toBeNull();
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercise_muscles WHERE exercise_id = ?', [id])!.n).toBe(0);
  });

  it('archives instead of deleting when history, a template or the current workout uses it', () => {
    const logged = saveCustomExercise(ISO_ROW);
    logSession(logged, [[40, 8]], T0);
    expect(exerciseUsage(logged)).toMatchObject({ logs: 1, sets: 1, inUse: true });
    expect(deleteCustomExercise(logged)).toBe('archived');
    expect(getExercise(logged)!.archived).toBe(true);
    expect(exerciseHistory(logged, 10)).toHaveLength(1);

    const planned = saveCustomExercise({ ...ISO_ROW, name: 'Planned Row' });
    const tpl = templateWith(planned, 'Planned Row');
    expect(deleteCustomExercise(planned)).toBe('archived');
    expect(getTemplate(tpl)!.exercises[0].exerciseId).toBe(planned);

    const active = saveCustomExercise({ ...ISO_ROW, name: 'Active Row' });
    kvSet('active_workout', { id: 'w1', exercises: [{ exerciseId: active, sets: [] }] });
    expect(deleteCustomExercise(active)).toBe('archived');
  });
});

describe('sharing exercises', () => {
  it('exports a portable payload and readable share text', () => {
    const id = saveCustomExercise(ISO_ROW);
    const p = exportExercise(id)!;
    expect(p).toMatchObject({ format: 'forge.exercise', v: 1, exercise: { name: ISO_ROW.name, primary: ['lats', 'upper_back'], loadType: 'per_side', repMin: 6, repMax: 10 } });
    expect(p.builtinId).toBeUndefined();
    expect(p.exercise.alternatives).toEqual(['seated-cable-row']);
    expect(JSON.stringify(p)).not.toContain(id);
    const text = exerciseShareText(id)!;
    expect(text.split('\n')[0]).toBe(ISO_ROW.name);
    expect(text).toContain('Primary: Lats, Upper back');
    expect(text).toContain('1. Set the seat');
    expect(text).toContain(EXERCISE_SHARE_MARKER);
    expect(parseExerciseShare(text)).toEqual(p);
    expect(exportExercise('bench-press-barbell')!.builtinId).toBe('bench-press-barbell');
    expect(exportExercise('nope')).toBeNull();
  });

  it('imports on another device and dedupes repeat imports', async () => {
    const text = exerciseShareText(saveCustomExercise(ISO_ROW))!;
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    const first = importExercise(text);
    expect(first.status).toBe('created');
    if (first.status !== 'created') return;
    expect(getExercise(first.id)).toMatchObject({ name: ISO_ROW.name, isBuiltin: false, equipment: 'machine_plate', loadType: 'per_side', cues: ISO_ROW.cues });
    expect(importExercise(text)).toEqual({ status: 'existing', id: first.id, name: ISO_ROW.name, restored: false });
    // Same exercise under slightly different spelling, from bare JSON.
    const variant = { ...parseExerciseShare(text)!, exercise: { ...parseExerciseShare(text)!.exercise, name: 'iso lateral rows (plate loaded)' } };
    expect(importExercise(JSON.stringify(variant))).toMatchObject({ status: 'existing', id: first.id });
    archiveExercise(first.id, true);
    expect(importExercise(text)).toMatchObject({ status: 'existing', id: first.id, restored: true });
    expect(getExercise(first.id)!.archived).toBe(false);
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises WHERE is_builtin = 0')!.n).toBe(1);
    // Different equipment is a different exercise.
    expect(importExercise({ ...variant, exercise: { ...variant.exercise, equipment: 'cable' } }).status).toBe('created');
  });

  it('resolves shared built-ins to the local library entry', () => {
    const before = db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises')!.n;
    expect(importExercise(exerciseShareText('romanian-deadlift-dumbbell')!)).toEqual({ status: 'builtin', id: 'romanian-deadlift-dumbbell', name: 'Romanian Deadlift (Dumbbell)' });
    // A built-in this library does not know (newer app version) becomes a custom exercise.
    const future = { ...exportExercise('romanian-deadlift-dumbbell')!, builtinId: 'some-future-exercise', exercise: { ...exportExercise('romanian-deadlift-dumbbell')!.exercise, name: 'Future Lift (Dumbbell)' } };
    expect(importExercise(future).status).toBe('created');
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises')!.n).toBe(before + 1);
  });

  it('treats the payload as untrusted input', () => {
    expect(importExercise('hello there')).toMatchObject({ status: 'invalid' });
    expect(importExercise('{"format":"something.else","exercise":{}}')).toMatchObject({ status: 'invalid' });
    expect(importExercise({ format: 'forge.exercise', v: 1, exercise: { name: 'No Muscles', primary: ['wings'] } })).toMatchObject({ status: 'invalid' });
    const p = sanitizePayload({
      format: 'forge.exercise',
      v: 99,
      extra: 'ignored',
      exercise: {
        name: `  ${'x'.repeat(200)}\u0000 `,
        primary: ['chest', 'chest', 'wings'],
        secondary: ['chest', 'triceps'],
        equipment: 'laser',
        metric: 'vibes',
        loadType: 'stack',
        repMin: -5,
        repMax: 9999,
        restSec: 1e9,
        instructions: ['ok', 3, '', 'fine'],
        unilateral: 'yes',
        alternatives: ['bench-press-barbell', 'custom-x'],
      },
    })!;
    expect(p.exercise.name).toHaveLength(80);
    expect(p.exercise).toMatchObject({
      primary: ['chest'],
      secondary: ['triceps'],
      equipment: 'other',
      metric: 'weight_reps',
      loadType: 'stack',
      repMin: 1,
      repMax: 100,
      restSec: 900,
      instructions: ['ok', 'fine'],
      unilateral: false,
      alternatives: ['bench-press-barbell'],
    });
    // Curly quotes from messaging apps are tolerated.
    const text = exerciseShareText(saveCustomExercise(ISO_ROW))!.replace(/"/g, (_m, i: number) => (i % 2 ? '“' : '”'));
    expect(parseExerciseShare(text)?.exercise.name).toBe(ISO_ROW.name);
  });
});
