/**
 * The muscle-contribution model (1.6, TR-12): one place decides how much a set counts for a
 * muscle, and the built-in library is graded so bracing, grip and isometric holds count 0.
 *
 * Expected values are written out by hand from the rules in docs/training-volume.md, never
 * computed with the code under test.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { areaRole, combinedSets, CONTRIBUTION, exerciseContribution, muscleRole, roleWeight, SECONDARY_WEIGHT } from '@/core/training/contribution';
import type { ExerciseDef, MovementPattern, MuscleId } from '@/core/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { gradeMuscles, STABILISER_RULES } from '@/data/exercises/muscleRoles';
import { db } from '@/db/driver';
import { effectiveSets, muscleVolume } from '@/db/repos/analytics';
import { invalidateExerciseIndex, saveCustomExercise, seedExercises } from '@/db/repos/exercises';
import { muscleActivityOverview } from '@/db/repos/muscleActivity';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const byId = new Map(EXERCISES.map((e) => [e.id, e]));
const ex = (id: string): ExerciseDef => {
  const e = byId.get(id);
  if (!e) throw new Error(`missing built-in ${id}`);
  return e;
};

describe('contribution weights', () => {
  it('direct 1, meaningful secondary ½, incidental 0, warm-up 0', () => {
    expect(CONTRIBUTION).toEqual({ direct: 1, secondary: 0.5, incidental: 0, warmup: 0 });
    expect(SECONDARY_WEIGHT).toBe(0.5);
  });

  it('weighs a role, and warm-ups never count', () => {
    expect(roleWeight('primary')).toBe(1);
    expect(roleWeight('secondary')).toBe(0.5);
    expect(roleWeight('stabiliser')).toBe(0);
    expect(roleWeight(null)).toBe(0);
    expect(roleWeight('primary', 'warmup')).toBe(0);
    expect(roleWeight('secondary', 'warmup')).toBe(0);
    expect(roleWeight('primary', 'normal')).toBe(1);
  });

  it('combined total = direct + half the secondary sets', () => {
    expect(combinedSets(6, 4)).toBe(8);
    expect(combinedSets(0, 3)).toBe(1.5);
    expect(combinedSets(10, 0)).toBe(10);
  });

  it('reads an exercise’s lists: primary wins, stabilisers are left out', () => {
    const lists = { primary: ['lats'] as MuscleId[], secondary: ['biceps', 'lats'] as MuscleId[], stabilisers: ['forearms'] as MuscleId[] };
    expect(muscleRole(lists, 'lats')).toBe('primary');
    expect(muscleRole(lists, 'biceps')).toBe('secondary');
    expect(muscleRole(lists, 'forearms')).toBe('stabiliser');
    expect(muscleRole(lists, 'quads')).toBeNull();
    expect([...exerciseContribution(lists)]).toEqual([
      ['lats', 1],
      ['biceps', 0.5],
    ]);
  });

  it('credits the upper chest only through incline pressing, and never as a helper', () => {
    const flat = { primary: ['chest'] as MuscleId[], secondary: ['triceps'] as MuscleId[], pattern: 'horizontal_push' as MovementPattern };
    const incline = { ...flat, pattern: 'incline_push' as MovementPattern };
    const dip = { primary: ['triceps'] as MuscleId[], secondary: ['chest'] as MuscleId[], pattern: 'vertical_push' as MovementPattern };
    expect(areaRole(flat, 'chest')).toBe('primary');
    expect(areaRole(flat, 'upper_chest')).toBeNull();
    expect(areaRole(incline, 'upper_chest')).toBe('primary');
    expect(areaRole(dip, 'chest')).toBe('secondary');
    expect(areaRole(dip, 'upper_chest')).toBeNull();
  });
});

describe('grading the built-in library', () => {
  const TRUNK = new Set(['core_flexion', 'core_anti_extension', 'core_rotation', 'core_lateral', 'core_anti_rotation', 'carry']);
  const strength = EXERCISES.filter((e) => e.category !== 'cardio' && e.category !== 'mobility' && e.category !== 'stretching');

  it('back squat: quads drive it; glutes help; hamstrings and lower back only hold', () => {
    const e = ex('back-squat-barbell');
    expect(e.primary).toEqual(['quads']);
    expect(e.secondary).toEqual(expect.arrayContaining(['glutes', 'adductors']));
    expect(e.secondary).not.toContain('hamstrings');
    expect(e.stabilisers).toEqual(expect.arrayContaining(['hamstrings', 'lower_back']));
  });

  it('hip-dominant squats keep the glutes as a main mover', () => {
    for (const id of ['back-squat-low-bar', 'back-squat-box', 'sumo-squat-dumbbell', 'hack-squat-reverse']) expect(ex(id).primary, id).toContain('glutes');
  });

  it('leg curls no longer count for the calves', () => {
    for (const id of ['leg-curl-seated', 'leg-curl-lying']) {
      expect(ex(id).secondary, id).not.toContain('calves');
      expect(ex(id).stabilisers, id).toContain('calves');
    }
  });

  it('incline presses train the front delts directly', () => {
    for (const id of ['incline-press-dumbbell', 'incline-press-barbell']) expect(ex(id).primary, id).toEqual(['chest', 'front_delts']);
  });

  it('rows and pull-ups do not count grip as forearm training; curls still do', () => {
    expect(ex('pull-up').secondary).not.toContain('forearms');
    expect(ex('pull-up').stabilisers).toContain('forearms');
    expect(ex('biceps-curl-dumbbell').secondary).toContain('forearms');
  });

  it('no strength exercise outside trunk work and carries lists the abs as secondary', () => {
    const offenders = strength.filter((e) => !TRUNK.has(e.pattern) && e.secondary.includes('abs')).map((e) => e.id);
    expect(offenders).toEqual([]);
  });

  it('forearms are only secondary in curls, wrist work and carries', () => {
    const offenders = strength.filter((e) => e.secondary.includes('forearms') && !['elbow_flexion', 'wrist', 'carry'].includes(e.pattern)).map((e) => e.id);
    expect(offenders).toEqual([]);
  });

  it('grading never drops a muscle: every authored muscle keeps a role', () => {
    const g = gradeMuscles({ id: 'x', pattern: 'squat', category: 'strength', primary: ['quads', 'glutes'], secondary: ['adductors', 'hamstrings', 'abs', 'lower_back', 'calves'] });
    expect(g.primary).toEqual(['quads']);
    expect(g.secondary).toEqual(['glutes', 'adductors']);
    expect([...g.stabilisers].sort()).toEqual(['abs', 'calves', 'hamstrings', 'lower_back']);
    expect(g.applied).toEqual(['squat_glutes', 'bracing', 'spine', 'biarticular', 'ankle']);
  });

  it('leaves cardio and mobility entries as authored', () => {
    const g = gradeMuscles({ id: 'y', pattern: 'squat', category: 'cardio', primary: ['quads', 'glutes'], secondary: ['abs'] });
    expect(g).toEqual({ primary: ['quads', 'glutes'], secondary: ['abs'], stabilisers: [], applied: [] });
  });

  it('every rule has a summary and a reason (they feed the docs)', () => {
    for (const r of STABILISER_RULES) {
      expect(r.summary.length, r.id).toBeGreaterThan(20);
      expect(r.why.length, r.id).toBeGreaterThan(20);
    }
  });
});

describe('volume from logged sets (database)', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    invalidateExerciseIndex();
  });

  it('seeding stores stabilisers with their own role', () => {
    const rows = db().all<{ muscle: string; role: string }>('SELECT muscle, role FROM exercise_muscles WHERE exercise_id = ? ORDER BY muscle', ['back-squat-barbell']);
    expect(rows).toEqual([
      { muscle: 'adductors', role: 'secondary' },
      { muscle: 'glutes', role: 'secondary' },
      { muscle: 'hamstrings', role: 'stabiliser' },
      { muscle: 'lower_back', role: 'stabiliser' },
      { muscle: 'quads', role: 'primary' },
    ]);
  });

  it('stabiliser sets count 0; custom exercises keep their own secondary muscles at ½', () => {
    const custom = saveCustomExercise({ name: 'My squat', primary: ['quads'], secondary: ['hamstrings', 'abs'], equipment: 'barbell', pattern: 'squat' });
    invalidateExerciseIndex();
    logSession({
      date: '2026-11-03',
      exercises: [
        { id: 'back-squat-barbell', sets: [{ w: 60, r: 8, type: 'warmup' }, { w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 5 }] },
        { id: custom, sets: [{ w: 80, r: 8 }, { w: 80, r: 8 }] },
      ],
    });
    const m = muscleVolume({});
    // Back squat: 3 working sets (the warm-up never counts).
    expect(m.get('quads')).toEqual({ muscle: 'quads', direct: 5, secondary: 0 });
    expect(m.get('glutes')).toEqual({ muscle: 'glutes', direct: 0, secondary: 3 });
    // Hamstrings: only the custom exercise counts (2 secondary sets); the squat's 3 are stabiliser sets.
    expect(m.get('hamstrings')).toEqual({ muscle: 'hamstrings', direct: 0, secondary: 2 });
    expect(m.get('abs')).toEqual({ muscle: 'abs', direct: 0, secondary: 2 });
    expect(m.has('lower_back')).toBe(false);
    expect(effectiveSets(m.get('glutes'))).toBe(1.5);
    // The custom exercise was not graded: its rows are as the user saved them.
    const rows = db().all<{ muscle: string; role: string }>('SELECT muscle, role FROM exercise_muscles WHERE exercise_id = ? ORDER BY muscle', [custom]);
    expect(rows).toEqual([
      { muscle: 'abs', role: 'secondary' },
      { muscle: 'hamstrings', role: 'secondary' },
      { muscle: 'quads', role: 'primary' },
    ]);
  });

  it('the muscle map uses the same weights', () => {
    logSession({ date: '2026-11-03', exercises: [{ id: 'romanian-deadlift-barbell', sets: [{ w: 100, r: 8 }, { w: 100, r: 8 }] }] });
    const o = muscleActivityOverview('2026-11-04');
    // RDL: hamstrings and glutes direct (2 sets); adductors help (2 × ½); forearms and lower back only hold the bar.
    expect(o.get('hamstrings')?.thisWeek).toBe(2);
    expect(o.get('adductors')?.thisWeek).toBe(1);
    expect(o.get('forearms')?.thisWeek).toBe(0);
    expect(o.get('lower_back')?.thisWeek).toBe(0);
    expect(o.get('lower_back')?.thisWeekSecondary).toBe(0);
  });
});
