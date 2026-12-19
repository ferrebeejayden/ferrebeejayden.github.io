/**
 * 1.7 engine inputs from the database: workout history per exercise (how often, how recently,
 * whether it is still improving), starred exercises, the active plan's exercises (kept through a
 * rebuild) and locks, which are saved with the training preferences and never touch anything else.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, startOfDayMs } from '@/core/dates';
import { generatePlan, type GeneratorInput } from '@/core/training/planGenerator';
import { swapExercise } from '@/core/training/planEdit';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { exerciseHistory } from '@/db/repos/exerciseLog';
import { favoriteExerciseIds, seedExercises, toggleFavorite } from '@/db/repos/exercises';
import { exerciseLookup } from '@/db/repos/premade';
import { getProfile, updateProfile } from '@/db/repos/settings';
import { draftStart } from '@/features/plans/activation';
import { draftSessions, keepOf, loadBuilderEnv, saveBuilderPlan } from '@/features/plans/builder/env';

import { freshDb } from './helpers/db';
import { logSession, type TestSet } from './helpers/training';

const START = '2026-10-05';
const sets = (w: number, r: number, n = 3): TestSet[] => Array.from({ length: n }, () => ({ w, r, rir: 2 }));
const input: GeneratorInput = { daysPerWeek: 5, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar', split: 'ul_ppl' };

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

describe('exercise history', () => {
  it('counts workouts, days since, and the trend of the best estimated max', () => {
    // Bench: seven weekly workouts, stuck at 80 × 8 after the third.
    [70, 75, 80, 80, 80, 80, 80].forEach((w, n) => logSession({ date: addDays(START, n * 7), exercises: [{ id: 'bench-press-barbell', sets: sets(w, 8) }] }));
    // Squat: three workouts, still going up.
    [100, 102.5, 107.5].forEach((w, n) => logSession({ date: addDays(START, 28 + n * 7), exercises: [{ id: 'back-squat-barbell', sets: sets(w, 5) }] }));
    // Curl: warm-up sets only do not count.
    logSession({ date: addDays(START, 40), exercises: [{ id: 'biceps-curl-dumbbell', sets: [{ w: 10, r: 10, type: 'warmup' }] }] });
    // Workouts are logged at 18:00; "now" is 20:00 ten days after the last one.
    const now = startOfDayMs(addDays(START, 52)) + 20 * 3_600_000;
    const h = exerciseHistory({ now });
    expect(h.get('bench-press-barbell')).toEqual({ sessions: 7, daysAgo: 10, trend: 'flat' });
    expect(h.get('back-squat-barbell')).toEqual({ sessions: 3, daysAgo: 10, trend: 'up' });
    expect(h.has('biceps-curl-dumbbell')).toBe(false);
    // Older than the window: left out.
    expect(exerciseHistory({ now, days: 20 }).get('bench-press-barbell')).toMatchObject({ sessions: 2 });
  });
});

describe('starred exercises', () => {
  it('lists the stars, and unstarring removes one', () => {
    toggleFavorite('bench-press-dumbbell');
    toggleFavorite('leg-curl-lying');
    expect(favoriteExerciseIds()).toEqual(new Set(['bench-press-dumbbell', 'leg-curl-lying']));
    toggleFavorite('leg-curl-lying');
    expect(favoriteExerciseIds()).toEqual(new Set(['bench-press-dumbbell']));
    expect(loadBuilderEnv().favorites).toEqual(new Set(['bench-press-dumbbell']));
  });
});

describe('the current plan and locks', () => {
  it('reads the active plan back by workout name, so a rebuild keeps its exercises', () => {
    const lookup = exerciseLookup();
    expect(loadBuilderEnv().current).toBeNull();
    let draft = generatePlan(input, lookup);
    const upper = draft.sessions.find((s) => s.name === 'Upper')!;
    draft = swapExercise(draft, upper.key, 0, 'bench-press-smith', lookup);
    const today = '2026-12-16';
    saveBuilderPlan(draft, lookup, { weekStart: 0, activate: draftStart(draft, today, 0) });
    const current = loadBuilderEnv().current!;
    expect(current.sessions).toEqual(draftSessions(draft));
    // Rebuilt at 75 minutes from what is saved: the user's swap stays.
    const rebuilt = generatePlan({ ...input, sessionMinutes: 75, keep: keepOf(current.sessions, lookup), newBlock: true }, lookup);
    expect(rebuilt.sessions.find((s) => s.name === 'Upper')!.exercises.map((e) => e.exerciseId)).toContain('bench-press-smith');
  });

  it('saves locks with the training preferences, keeps the other preferences, and reads them back', () => {
    const lookup = exerciseLookup();
    updateProfile({ training_prefs: { ...getProfile().training_prefs, focus: { side_delts: 'priority' } } });
    const draft = generatePlan(input, lookup);
    const locked = [{ exerciseId: 'hack-squat-plate-loaded', session: 'Lower' }, { exerciseId: 'preacher-curl-ez-bar' }];
    saveBuilderPlan(draft, lookup, { weekStart: 0, locked });
    expect(getProfile().training_prefs).toMatchObject({ focus: { side_delts: 'priority' }, lockedExercises: [{ exerciseId: 'hack-squat-plate-loaded', session: 'Lower' }, { exerciseId: 'preacher-curl-ez-bar', session: null }] });
    expect(loadBuilderEnv().locked).toEqual([{ exerciseId: 'hack-squat-plate-loaded', session: 'Lower' }, { exerciseId: 'preacher-curl-ez-bar', session: null }]);
    // A save from a premade plan (no locks given) leaves them; clearing them is explicit.
    saveBuilderPlan(draft, lookup, { weekStart: 0, locked: null });
    expect(loadBuilderEnv().locked).toHaveLength(2);
    saveBuilderPlan(draft, lookup, { weekStart: 0, locked: [] });
    expect(loadBuilderEnv().locked).toEqual([]);
    expect(getProfile().training_prefs.focus).toEqual({ side_delts: 'priority' });
  });

  it('leaves the profile untouched when the locks have not changed', () => {
    const lookup = exerciseLookup();
    const draft = generatePlan(input, lookup);
    saveBuilderPlan(draft, lookup, { weekStart: 0, locked: [] });
    expect(getProfile().training_prefs.lockedExercises).toBeUndefined();
  });
});
