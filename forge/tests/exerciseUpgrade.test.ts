/**
 * Upgrading an existing database from library v1 (962 exercises, old names) to the current
 * library with history, templates, PRs, favourites, preferences, machine settings and custom
 * exercises in place. The v1 library is rebuilt from the frozen v1 id list and v1 names.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { uuid } from '@/core/ids';
import type { ExerciseDef } from '@/core/types';
import { emptyDraft, newSet } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { LEGACY_NAMES } from '@/data/exercises/legacyNames';
import { db } from '@/db/driver';
import { kvGet } from '@/db/helpers';
import { archiveExercise, exerciseIndex, getExercise, saveCustomExercise, searchExercises, seedExercises, setExercisePrefs, toggleFavorite } from '@/db/repos/exercises';
import { saveEquipmentSettings } from '@/db/repos/gyms';
import { exerciseHistory, listPrs, saveWorkout } from '@/db/repos/sessions';
import { getTemplate, listTemplates, saveTemplate } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

const V1_IDS: string[] = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/exercise-ids-v1.json'), 'utf8'));
const V1_LIBRARY: ExerciseDef[] = EXERCISES.filter((e) => V1_IDS.includes(e.id)).map((e) => ({ ...e, name: LEGACY_NAMES[e.id] ?? e.name, aliases: e.aliases.filter((a) => a !== LEGACY_NAMES[e.id]) }));
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5, 18);

const USER_TABLES = ['workout_sessions', 'exercise_logs', 'sets', 'personal_records', 'workout_templates', 'template_exercises', 'template_sets', 'exercise_favorites', 'exercise_prefs', 'equipment_settings'];
const snapshot = () => Object.fromEntries([...USER_TABLES.map((t) => [t, db().all(`SELECT * FROM ${t} ORDER BY id`)]), ['custom_exercises', db().all('SELECT * FROM exercises WHERE is_builtin = 0 ORDER BY id')]]);

function logSession(entries: { id: string; sets: [number, number][] }[], at: number) {
  const d = emptyDraft('Upper', at);
  for (const { id, sets } of entries) {
    const ex = getExercise(id)!;
    d.exercises.push({
      id: uuid(),
      exerciseId: id,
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
      sets: sets.map(([kg, reps], i) => newSet({ weightKg: kg, reps, rir: 2, completed: true, completedAt: at + i * 150_000 })),
    });
  }
  saveWorkout(d, { endedAt: at + 3_600_000 });
}

let before: ReturnType<typeof snapshot>;
let customRow: string;
let customArchived: string;
let customLikeNewBuiltin: string;
let templateId: string;

beforeAll(async () => {
  await freshDb();
  expect(seedExercises(V1_LIBRARY, 1)).toEqual({ seeded: true, count: 962 });
  expect(getExercise('bench-press-barbell')!.name).toBe('Barbell Bench Press');

  customRow = saveCustomExercise({ name: 'MTS Row', primary: ['lats'], secondary: ['biceps'], equipment: 'mts', loadType: 'per_side' });
  customArchived = saveCustomExercise({ name: 'Old Machine Press', primary: ['chest'], equipment: 'machine_selectorized', loadType: 'stack' });
  // The user had made their own version of a machine that the new library now includes.
  customLikeNewBuiltin = saveCustomExercise({ name: 'Hip Thrust (Machine)', primary: ['glutes'], equipment: 'machine_selectorized', loadType: 'stack' });
  archiveExercise(customArchived, true);
  toggleFavorite('bench-press-barbell');
  toggleFavorite(customRow);
  setExercisePrefs('incline-press-dumbbell', { rep_min: 6, rep_max: 8, rest_sec: 150, notes: 'Bench on notch 3' });
  saveEquipmentSettings('hack-squat-plate-loaded', null, { values: { shoulder_pads: '3' } });
  templateId = saveTemplate({
    folderId: null,
    name: 'Upper A',
    notes: null,
    warmupNotes: null,
    color: null,
    exercises: ['bench-press-barbell', 'incline-press-dumbbell', customRow].map((exerciseId) => ({
      id: uuid(),
      exerciseId,
      name: getExercise(exerciseId)!.name,
      supersetGroup: null,
      repMin: 6,
      repMax: 10,
      targetRir: 1,
      restSec: 150,
      loadType: getExercise(exerciseId)!.loadType,
      progression: 'double' as const,
      notes: null,
      alternatives: [],
      sets: [{ id: uuid(), setType: 'normal' as const, targetReps: 8, targetWeightKg: null, targetRir: 1, targetDurationSec: null, targetDistanceM: null }],
    })),
  });
  logSession(
    [
      {
        id: 'bench-press-barbell',
        sets: [
          [80, 8],
          [80, 7],
        ],
      },
      { id: 'incline-press-dumbbell', sets: [[30, 10]] },
      { id: customRow, sets: [[40, 10]] },
      { id: customArchived, sets: [[50, 10]] },
    ],
    T0,
  );
  logSession(
    [
      {
        id: 'bench-press-barbell',
        sets: [
          [85, 6],
          [82.5, 6],
        ],
      },
      { id: customRow, sets: [[45, 9]] },
    ],
    T0 + 4 * DAY,
  );
  before = snapshot();

  // The app starts after an update: bootstrap seeds the new library version.
  expect(seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION)).toEqual({ seeded: true, count: EXERCISES.length });
});

describe('exercise library upgrade v1 → current', () => {
  it('records the new version and skips re-seeding afterwards', () => {
    expect(kvGet('exercise_library_version', 0)).toBe(EXERCISE_LIBRARY_VERSION);
    expect(seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION).seeded).toBe(false);
  });

  it('leaves every user table and every custom exercise exactly as it was', () => {
    expect(snapshot()).toEqual(before);
  });

  it('keeps all v1 ids, renames them and adds the new exercises', () => {
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM exercises WHERE is_builtin = 1')!.n).toBe(EXERCISES.length);
    for (const id of V1_IDS) expect(getExercise(id), id).not.toBeNull();
    expect(getExercise('bench-press-barbell')!.name).toBe('Bench Press (Barbell)');
    expect(getExercise('bench-press-barbell')!.aliases).toContain('Barbell Bench Press');
    expect(getExercise('hip-thrust-selectorized')!.name).toBe('Hip Thrust (Machine)');
  });

  it('keeps history under the old names and resolves it under the new ones', () => {
    const logs = db().all<{ exercise_id: string; exercise_name: string }>('SELECT exercise_id, exercise_name FROM exercise_logs WHERE exercise_id = ?', ['bench-press-barbell']);
    expect(logs.map((l) => l.exercise_name)).toEqual(['Barbell Bench Press', 'Barbell Bench Press']);
    expect(exerciseHistory('bench-press-barbell', 10)).toHaveLength(2);
    expect(exerciseHistory(customArchived, 10)).toHaveLength(1);
    const prs = listPrs({ exerciseId: 'bench-press-barbell' });
    expect(prs.length).toBeGreaterThan(0);
    expect(prs.every((p) => p.exercise_name === 'Bench Press (Barbell)')).toBe(true);
  });

  it('keeps templates, favourites and preferences pointing at the same exercises', () => {
    const t = getTemplate(templateId)!;
    expect(t.exercises.map((e) => e.exerciseId)).toEqual(['bench-press-barbell', 'incline-press-dumbbell', customRow]);
    expect(listTemplates().find((x) => x.id === templateId)!.exercise_names).toBe('Bench Press (Barbell), Incline Bench Press (Dumbbell), MTS Row');
    const index = exerciseIndex();
    expect(index.find((e) => e.id === 'bench-press-barbell')!.favorite).toBe(true);
    expect(index.find((e) => e.id === customRow)!.favorite).toBe(true);
    expect(index.find((e) => e.id === 'bench-press-barbell')!.uses).toBe(2);
  });

  it('keeps custom exercises (archived ones hidden) next to the new built-ins', () => {
    expect(getExercise(customArchived)!.archived).toBe(true);
    expect(exerciseIndex().some((e) => e.id === customArchived)).toBe(false);
    const hits = searchExercises({ query: 'hip thrust machine', sort: 'relevance' }).map((e) => e.id);
    expect(hits).toContain(customLikeNewBuiltin);
    expect(hits).toContain('hip-thrust-selectorized');
  });

  it('still finds exercises by their v1 names', () => {
    const top = (q: string) => searchExercises({ query: q, sort: 'relevance' })[0]?.id;
    expect(top('Barbell Bench Press')).toBe('bench-press-barbell');
    expect(top('Incline Dumbbell Press')).toBe('incline-press-dumbbell');
    let misses = 0;
    for (const id of V1_IDS)
      if (
        LEGACY_NAMES[id] &&
        !searchExercises({ query: LEGACY_NAMES[id], sort: 'relevance' })
          .slice(0, 3)
          .some((e) => e.id === id)
      )
        misses++;
    expect(misses).toBe(0);
  });
});
