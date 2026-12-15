/**
 * 1.5.1 substitution audit: each test pins one finding (see docs/qa/phase11.1-equipment-discovery.md).
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { loadsComparable } from '@/core/training/builderSlots';
import { placeAvailable, placeEquipment } from '@/core/training/dayEquipment';
import { BLOCKING_FLAGS, rankSubstitutes, tooHardFor, type SubstituteExercise } from '@/core/training/substitutes';
import { EXERCISES, EXERCISE_LIBRARY_VERSION, exerciseLibrary } from '@/data/exercises';
import { blockedSwaps, exerciseIndex, getExercise, seedExercises, substituteEquipment, substitutesFor } from '@/db/repos/exercises';
import { saveGym, setGymKeyMissing, setEquipmentUnavailable } from '@/db/repos/gyms';
import { updateProfile } from '@/db/repos/settings';
import { getTemplate, saveTemplate, type TemplateExercise } from '@/db/repos/templates';
import { restoreSavedWorkout, swapInSavedWorkout } from '@/features/workout/swap';

import { freshDb } from './helpers/db';

const library = new Map(exerciseLibrary().map((e) => [e.id, e]));
const te = (o: Partial<TemplateExercise> & Pick<TemplateExercise, 'id' | 'exerciseId' | 'name'>): TemplateExercise => ({
  supersetGroup: null,
  repMin: 8,
  repMax: 12,
  targetRir: 2,
  restSec: 120,
  loadType: null,
  progression: 'double',
  notes: null,
  alternatives: [],
  sets: [1, 2, 3].map((i) => ({ id: `${o.id}-s${i}`, setType: 'normal' as const, targetReps: 10, targetWeightKg: 32, targetRir: 2, targetDurationSec: null, targetDistanceM: null })),
  ...o,
});
const eq = (id: string) => library.get(id)!.equipment;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

describe('finding 1: close matches are genuine equivalents', () => {
  it('a family name alone is not enough: no main muscle in common means no close match', () => {
    const quads = substitutesFor('foam-roll-quads', { limit: 60 });
    expect(quads.map((s) => s.id)).not.toContain('foam-roll-lats');
    const t: SubstituteExercise = {
      id: 't',
      name: 'T',
      primary: ['quads'],
      secondary: [],
      equipment: 'other',
      category: 'mobility',
      pattern: 'mobility',
      mechanic: 'isolation',
      level: 'beginner',
      unilateral: false,
      family: 'foam-roll',
    };
    const lats = { ...t, id: 'l', primary: ['lats' as const] };
    const glutesAndQuads = { ...t, id: 'g', primary: ['glutes' as const, 'quads' as const] };
    const r = rankSubstitutes(t, [lats, glutesAndQuads]);
    expect(r.map((s) => [s.id, s.tier])).toEqual([['g', 'close']]);
    // A custom exercise with no muscles recorded still matches its family.
    expect(rankSubstitutes({ ...t, primary: [] }, [lats])[0]?.tier).toBe('close');
  });

  it('across the library, every close match shares the pattern group or family and a main muscle', () => {
    const items = exerciseIndex().filter((e) => e.isBuiltin);
    let checked = 0;
    for (const e of items.filter((_, i) => i % 7 === 0)) {
      for (const s of substitutesFor(e.id, { limit: 20 })) {
        if (s.tier !== 'close') continue;
        const c = library.get(s.id);
        if (!c || !e.primary.length || !c.primary.length) continue;
        expect(
          c.primary.some((m) => e.primary.includes(m)),
          `${s.id} for ${e.id}`,
        ).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });
});

describe('finding 2: equipment is respected without a gym', () => {
  it('uses the profile’s equipment answers when no gym is known', () => {
    updateProfile({ equipment_access: ['dumbbells'] });
    const subs = substitutesFor('bench-press-barbell', { limit: 30 });
    expect(subs.length).toBeGreaterThan(3);
    for (const s of subs) expect(['dumbbell', 'bodyweight'], s.id).toContain(eq(s.id));
    const flagged = substitutesFor('bench-press-barbell', { limit: 30, includeUnavailable: true }).find((s) => eq(s.id) === 'smith_machine')!;
    expect(flagged.flags).toContain('unavailable');
    expect(flagged.reasons).toContain('Not in your equipment');
    expect(substituteEquipment().kinds).toEqual(new Set(['bodyweight', 'dumbbell']));
  });

  it('a gym, when given, wins over the profile answers', () => {
    updateProfile({ equipment_access: ['dumbbells'] });
    const gym = saveGym({ name: 'Big gym' });
    const ids = substitutesFor('bench-press-dumbbell', { gymId: gym, limit: 30 }).map((s) => s.id);
    expect(ids).toContain('bench-press-barbell');
  });
});

describe('finding 3: experience level', () => {
  it('a beginner is not offered advanced variations of a lift; an intermediate one still is, flagged', () => {
    updateProfile({ experience: 'beginner' });
    const ids = substitutesFor('deadlift-barbell', { limit: 40 }).map((s) => s.id);
    for (const hard of ['deadlift-deficit', 'deadlift-paused', 'deadlift-snatch-grip']) expect(ids).not.toContain(hard);
    expect(ids).toContain('trap-bar-deadlift');
    // Asked for (or described with `only`): kept and flagged.
    const kept = substitutesFor('deadlift-barbell', { only: ['deadlift-deficit'] })[0]!;
    expect(kept.flags).toEqual(expect.arrayContaining(['harder', 'too_hard']));
    updateProfile({ experience: 'intermediate' });
    const mid = substitutesFor('deadlift-barbell', { limit: 40 });
    const deficit = mid.find((s) => s.id === 'deadlift-deficit')!;
    expect(deficit.flags).toContain('harder');
    expect(deficit.flags).not.toContain('too_hard');
    // An equally good fit at the person's level ranks first.
    expect(mid.findIndex((s) => s.id === 'deadlift-dumbbell')).toBeLessThan(mid.findIndex((s) => s.id === 'deadlift-deficit'));
  });

  it('never blocks an exercise as hard as the one being replaced', () => {
    expect(tooHardFor('beginner', 'advanced', 'intermediate')).toBe(true);
    expect(tooHardFor('beginner', 'advanced', 'advanced')).toBe(false);
    expect(tooHardFor('intermediate', 'advanced', 'beginner')).toBe(false);
    expect(tooHardFor(null, 'advanced', 'beginner')).toBe(false);
  });
});

describe('finding 4: the avoid list', () => {
  it('leaves avoided exercises out of substitutes, and flags them when described', () => {
    updateProfile({ training_prefs: { avoidExercises: ['incline-press-barbell'] } });
    expect(substitutesFor('incline-press-dumbbell', { limit: 40 }).map((s) => s.id)).not.toContain('incline-press-barbell');
    const d = substitutesFor('incline-press-dumbbell', { only: ['incline-press-barbell'] })[0]!;
    expect(d.flags).toContain('avoided');
    expect(d.reasons).toContain('On your avoid list');
    expect(blockedSwaps('incline-press-dumbbell', ['incline-press-barbell', 'incline-press-smith'])).toEqual(new Set(['incline-press-barbell']));
  });
});

describe('finding 5: specific machines at the gym', () => {
  it('a gym without a leg press is not offered leg presses', () => {
    const gym = saveGym({ name: 'Small gym' });
    const before = substitutesFor('hack-squat-plate-loaded', { gymId: gym, limit: 40 }).map((s) => s.id);
    expect(before.some((id) => id.startsWith('leg-press'))).toBe(true);
    setGymKeyMissing(gym, 'leg_press');
    const after = substitutesFor('hack-squat-plate-loaded', { gymId: gym, limit: 40 });
    expect(after.some((s) => s.id.startsWith('leg-press'))).toBe(false);
    const flagged = substitutesFor('hack-squat-plate-loaded', { gymId: gym, limit: 60, includeUnavailable: true }).find((s) => s.id === 'leg-press-horizontal')!;
    expect(flagged.flags).toContain('unavailable');
    expect(flagged.reasons).toContain('Not available at Small gym');
  });
});

describe('finding 6: a workout’s own place', () => {
  it('a saved workout trained at home only gets swaps you can do at home', () => {
    const gym = saveGym({ name: 'Main gym' });
    const tpl = saveTemplate({
      name: 'Saturday legs',
      folderId: null,
      notes: null,
      warmupNotes: null,
      color: null,
      favorite: false,
      defaults: { equipment: placeEquipment('home_dumbbell') },
      exercises: [te({ id: 'te1', exerciseId: 'goblet-squat-dumbbell', name: 'Goblet squat' })],
    });
    const subs = substitutesFor('goblet-squat-dumbbell', { gymId: gym, templateId: tpl, limit: 30 });
    expect(subs.length).toBeGreaterThan(2);
    const home = placeAvailable('home_dumbbell')!;
    for (const s of subs) expect(home.has(eq(s.id)) || eq(s.id) === 'bodyweight', s.id).toBe(true);
    expect(home.has('barbell')).toBe(false);
    const flagged = substitutesFor('goblet-squat-dumbbell', { gymId: gym, templateId: tpl, limit: 40, includeUnavailable: true }).find((s) => eq(s.id) === 'barbell')!;
    expect(flagged.reasons).toContain('Needs more than home dumbbells');
    // Without the place, the gym applies.
    expect(substitutesFor('goblet-squat-dumbbell', { gymId: gym, limit: 30 }).some((s) => eq(s.id) === 'barbell' || eq(s.id) === 'smith_machine')).toBe(true);
    // The template editor's movement picks are filtered the same way.
    // (1.5.1: "Home dumbbells" means dumbbells and a bench, as the place says; kettlebells and bands
    // are the "Minimal equipment" place.)
    expect(blockedSwaps('goblet-squat-dumbbell', ['back-squat-barbell', 'goblet-squat-kettlebell', 'bulgarian-split-squat-dumbbell'], { templateId: tpl })).toEqual(new Set(['back-squat-barbell', 'goblet-squat-kettlebell']));
    expect(blockedSwaps('goblet-squat-dumbbell', ['back-squat-barbell'], { anyEquipment: true }).size).toBe(0);
  });
});

describe('finding 7: planned weights after "Also change" the saved workout', () => {
  it('keeps them only for a comparable lift', () => {
    const f = (id: string) => getExercise(id)!;
    expect(loadsComparable(f('bench-press-dumbbell'), f('chest-fly-dumbbell'))).toBe(false);
    expect(loadsComparable(f('bench-press-dumbbell'), f('bench-press-barbell'))).toBe(false);
    expect(loadsComparable(f('deadlift-barbell'), f('deadlift-paused'))).toBe(true);
    expect(loadsComparable(f('leg-curl-seated'), f('leg-curl-lying'))).toBe(true);
    expect(loadsComparable(null, f('leg-curl-lying'))).toBe(false);
  });

  it('a dumbbell press swapped for a dumbbell fly loses the press weights; undo restores them', () => {
    const tpl = saveTemplate({
      name: 'Push',
      folderId: null,
      notes: null,
      warmupNotes: null,
      color: null,
      favorite: false,
      defaults: {},
      exercises: [te({ id: 'te1', exerciseId: 'bench-press-dumbbell', name: 'Dumbbell bench press' })],
    });
    const saved = getTemplate(tpl)!.exercises[0]!;
    const res = swapInSavedWorkout(tpl, saved.id, 'chest-fly-dumbbell')!;
    const after = getTemplate(tpl)!.exercises[0]!;
    expect(after.exerciseId).toBe('chest-fly-dumbbell');
    expect(after.sets.every((s) => s.targetWeightKg == null && s.targetReps === 10)).toBe(true);
    expect(after.alternatives).toContain('bench-press-dumbbell');
    restoreSavedWorkout(res.before);
    expect(getTemplate(tpl)!.exercises[0]!.sets[0]!.targetWeightKg).toBe(32);
  });
});

describe('the blocking flags list', () => {
  it('names every flag that means "do not offer"', () => {
    expect([...BLOCKING_FLAGS].sort()).toEqual(['avoided', 'hidden', 'too_hard', 'unavailable']);
  });
  it('gym kinds marked unavailable still block, as before', () => {
    const gym = saveGym({ name: 'Garage' });
    setEquipmentUnavailable(gym, 'smith_machine');
    expect(blockedSwaps('incline-press-dumbbell', ['incline-press-smith', 'incline-press-barbell'], { gymId: gym })).toEqual(new Set(['incline-press-smith']));
  });
});
