/**
 * "My workouts" data: card numbers and the day each saved workout was last done come from
 * workout history (deleted workouts stop counting), and favourites and collections survive
 * through the existing repos without touching history.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { dayKey } from '@/core/dates';
import { uuid } from '@/core/ids';
import { emptyDraft, newSet } from '@/core/workout';
import { saveCustomExercise } from '@/db/repos/exercises';
import { deleteSession, getSession, saveWorkout } from '@/db/repos/sessions';
import { moveTemplateToFolder, saveFolder, saveTemplate, setTemplateFavorite } from '@/db/repos/templates';
import { lastDoneByTemplate, listMyWorkouts } from '@/features/myworkouts/data';
import { collectionChips, filterWorkouts, folderFilter } from '@/features/myworkouts/model';

import { freshDb } from './helpers/db';

let press: string;

beforeEach(async () => {
  await freshDb();
  press = saveCustomExercise({ name: 'Test Press', primary: ['chest'], secondary: ['triceps'], equipment: 'machine_selectorized' });
});

function template(name: string, sets = 3): string {
  return saveTemplate({
    name,
    folderId: null,
    notes: null,
    warmupNotes: null,
    color: null,
    exercises: [
      {
        id: uuid(),
        exerciseId: press,
        name: 'Test Press',
        supersetGroup: null,
        repMin: 8,
        repMax: 10,
        targetRir: 1,
        restSec: 120,
        loadType: 'stack',
        progression: null,
        notes: null,
        alternatives: [],
        sets: Array.from({ length: sets }, () => ({ id: uuid(), setType: 'normal' as const, targetReps: 10, targetWeightKg: 50, targetRir: 1, targetDurationSec: null, targetDistanceM: null })),
      },
    ],
  });
}

function logFrom(templateId: string, at: number): string {
  const d = emptyDraft('Push', at);
  d.templateId = templateId;
  d.exercises.push({
    id: uuid(),
    exerciseId: press,
    name: 'Test Press',
    loadType: 'stack',
    metric: 'weight_reps',
    unilateral: false,
    mechanic: 'compound',
    category: 'strength',
    supersetGroup: null,
    restSec: 120,
    warmupRestSec: 60,
    customRest: false,
    repMin: 8,
    repMax: 10,
    targetRir: null,
    equipmentId: null,
    settings: {},
    notes: null,
    sets: [newSet({ weightKg: 50, reps: 10, completed: true, completedAt: at + 60_000 })],
  } as never);
  return saveWorkout(d, { endedAt: at + 3_600_000 }).sessionId;
}

describe('My workouts data', () => {
  it('lists cards with stats and the last day each was done', () => {
    const a = template('Push A', 4);
    const b = template('Pull A', 3);
    const day = (n: number) => new Date(2026, 10, n, 18).getTime();
    const s1 = logFrom(a, day(2));
    const s2 = logFrom(a, day(9));
    const cards = listMyWorkouts(120);
    const pa = cards.find((w) => w.id === a)!;
    expect(pa.stats.workingSets).toBe(4);
    expect(pa.stats.groups[0]).toEqual({ group: 'Chest', sets: 4 });
    expect(pa.lastDone).toBe(dayKey(day(9)));
    expect(cards.find((w) => w.id === b)!.lastDone).toBeNull();

    // Deleting the latest workout falls back to the one before; history rows stay intact.
    const before = getSession(s1);
    deleteSession(s2);
    expect(lastDoneByTemplate().get(a)).toBe(dayKey(day(2)));
    expect(getSession(s1)).toEqual(before);
  });

  it('orders favourites first and filters by collection', () => {
    const a = template('Upper A');
    const b = template('Lower A');
    const c = template('Arms');
    const f = saveFolder('Upper / Lower');
    moveTemplateToFolder(a, f);
    moveTemplateToFolder(b, f);
    setTemplateFavorite(c, true);
    const list = listMyWorkouts();
    expect(filterWorkouts(list, 'all', [{ id: f, name: 'Upper / Lower' }])[0].id).toBe(c);
    expect(filterWorkouts(list, folderFilter(f), [{ id: f, name: 'Upper / Lower' }]).map((w) => w.name).sort()).toEqual(['Lower A', 'Upper A']);
    expect(collectionChips(list, [{ id: f, name: 'Upper / Lower' }]).map((ch) => `${ch.label} ${ch.count}`)).toEqual(['All 3', 'Favourites 1', 'Upper / Lower 2', 'No collection 1']);
  });
});
