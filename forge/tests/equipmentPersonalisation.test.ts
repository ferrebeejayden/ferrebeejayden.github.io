/**
 * 1.5.1 equipment personalisation: specific equipment (leg press, adjustable bench…) on top of
 * the broad places, gym profiles that remember it, and a workout trained somewhere else
 * ("Saturday at home with dumbbells").
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { cleanDayEquipment, contextForDay, fitSession, gymDayEquipment, placeAvailable, placeEquipment, sameDayEquipment } from '@/core/training/dayEquipment';
import { blocks, cleanKeys, equipmentKeyLabel, exercisesNeedingItems, splitKeys } from '@/core/training/equipmentItems';
import { generatePlan } from '@/core/training/planGenerator';
import { allowedIn } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft, PlanSession } from '@/core/training/planTypes';
import { EQUIPMENT_LABELS } from '@/core/types';
import { EXERCISES, EXERCISE_LIBRARY_VERSION, exerciseLibrary } from '@/data/exercises';
import { seedExercises } from '@/db/repos/exercises';
import { activeGymEquipment, gymMissingItems, gymMissingKeys, gymUnavailableEquipment, saveGym, setGymKeyMissing, setGymMissingKeys, setGymUnavailableEquipment } from '@/db/repos/gyms';
import { exerciseLookup, saveSessionCopy } from '@/db/repos/premade';
import { updatePreferences } from '@/db/repos/settings';
import { getTemplate } from '@/db/repos/templates';
import { availableFor, inputKey, prefillAnswers, savedPrefs, toGeneratorInput, type BuilderAnswers, type ProfileFacts } from '@/features/plans/builder/answers';
import { applyChoice, applyDayEquipment, builderContext, planSlots, sessionForChoice, type ChoiceEnv } from '@/features/plans/builder/slots';
import { dayEquipmentOptions, itemExclusions, sessionContext } from '@/features/plans/equipment';

import { freshDb } from './helpers/db';

const library = exerciseLibrary();
const byId = new Map(library.map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const ids = (d: PlanDraft) => d.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
const fact = (id: string) => {
  const e = byId.get(id);
  if (!e) throw new Error(`missing ${id}`);
  return e;
};
const profile = (patch: Partial<ProfileFacts> = {}): ProfileFacts => ({
  training_days: [0, 1, 2, 3, 4, 5],
  session_minutes: 60,
  experience: 'intermediate',
  equipment_access: ['commercial_gym'],
  training_prefs: null,
  ...patch,
});
const answers = (patch: Partial<BuilderAnswers> = {}): BuilderAnswers => ({ ...prefillAnswers(profile()).answers, ...patch });

describe('specific equipment items', () => {
  it('knows which exercises need each item', () => {
    expect(blocks('leg_press', fact('leg-press-horizontal'))).toBe(true);
    expect(blocks('leg_press', fact('leg-press-calf-raise-horizontal'))).toBe(true);
    expect(blocks('leg_press', fact('back-squat-barbell'))).toBe(false);
    expect(blocks('hack_squat', fact('hack-squat-plate-loaded'))).toBe(true);
    // A barbell hack squat needs a barbell, not the machine.
    expect(blocks('hack_squat', fact('hack-squat-barbell'))).toBe(false);
    expect(blocks('hack_squat', fact('leg-press-calf-raise-hack-squat'))).toBe(true);
    expect(blocks('pec_deck', fact('chest-fly-pec-deck'))).toBe(true);
    expect(blocks('pec_deck', fact('chest-fly-dumbbell'))).toBe(false);
    expect(blocks('leg_curl_machine', fact('leg-curl-seated'))).toBe(true);
    expect(blocks('leg_curl_machine', fact('leg-curl-dumbbell'))).toBe(false);
    expect(blocks('leg_extension_machine', fact('leg-extension'))).toBe(true);
    expect(blocks('leg_extension_machine', fact('leg-extension-band'))).toBe(false);
    expect(blocks('plate_chest_press', fact('bench-press-plate-loaded'))).toBe(true);
    expect(blocks('plate_chest_press', fact('bench-press-barbell'))).toBe(false);
    // Bench work needs the bench; a floor press and a standing press don't.
    expect(blocks('adjustable_bench', fact('bench-press-dumbbell'))).toBe(true);
    expect(blocks('adjustable_bench', fact('shoulder-press-dumbbell'))).toBe(true);
    expect(blocks('adjustable_bench', fact('floor-press-dumbbell'))).toBe(false);
    expect(blocks('adjustable_bench', fact('shoulder-press-dumbbell-standing'))).toBe(false);
    // Equipment kinds block their own kind.
    expect(blocks('barbell', fact('back-squat-barbell'))).toBe(true);
    expect(blocks('barbell', fact('goblet-squat-dumbbell'))).toBe(false);
  });

  it('cleans stored lists: known keys once, kinds then items, never bodyweight', () => {
    expect(cleanKeys(['leg_press', 'barbell', 'nope', 'bodyweight', 'barbell', 3, null])).toEqual(['barbell', 'leg_press']);
    expect(cleanKeys('barbell')).toEqual([]);
    expect(splitKeys(['pec_deck', 'cable', 'smith_machine'])).toEqual({ kinds: ['cable', 'smith_machine'], items: ['pec_deck'] });
    expect(equipmentKeyLabel('leg_press', EQUIPMENT_LABELS)).toBe('Leg press');
    expect(equipmentKeyLabel('cable', EQUIPMENT_LABELS)).toBe('Cable station');
  });

  it('finds every library exercise that needs a missing item, and only those', () => {
    const blocked = exercisesNeedingItems(['leg_press', 'leg_curl_machine'], library);
    expect(blocked.has('leg-press-horizontal')).toBe(true);
    expect(blocked.has('leg-press-hammer-strength')).toBe(true);
    expect(blocked.has('leg-curl-lying')).toBe(true);
    expect(blocked.has('leg-curl-dumbbell')).toBe(false);
    expect(blocked.has('back-squat-barbell')).toBe(false);
    // Kinds alone block nothing here (they go through the equipment filter instead).
    expect(exercisesNeedingItems(['barbell'], library).size).toBe(0);
    expect(itemExclusions(['leg_press'])).toBe(itemExclusions(['leg_press'])); // memoised
  });
});

describe('the plan builder with specific equipment', () => {
  it('a gym without barbells gets no barbell lifts, in any split', () => {
    const a = answers({ days: 4, place: 'gym', missing: ['barbell'] });
    const env = { access: ['commercial_gym'] };
    expect(availableFor(a, env)!.has('barbell')).toBe(false);
    for (const split of ['upper_lower', 'full_body', 'ppl'] as const) {
      const plan = generatePlan({ ...toGeneratorInput(a, env), split }, lookup);
      const used = ids(plan);
      expect(used.length).toBeGreaterThan(8);
      for (const id of used) expect(byId.get(id)!.equipment, `${id} in ${split}`).not.toBe('barbell');
    }
  });

  it('a gym without a leg press or hack squat gets other squats', () => {
    const a = answers({ days: 6, place: 'gym', style: 'machines', missing: ['leg_press', 'hack_squat', 'leg_curl_machine'] });
    const input = toGeneratorInput(a, { access: ['commercial_gym'] });
    expect(input.unavailableExercises?.has('leg-press-horizontal')).toBe(true);
    const plan = generatePlan(input, lookup);
    const blocked = exercisesNeedingItems(['leg_press', 'hack_squat', 'leg_curl_machine'], library);
    for (const id of ids(plan)) expect(blocked.has(id), id).toBe(false);
    // Legs days still have a squat-type lift.
    expect(ids(plan).some((id) => byId.get(id)!.pattern === 'squat')).toBe(true);
  });

  it('marks a different input key when the specific equipment changes', () => {
    const env = { access: ['commercial_gym'] };
    const k1 = inputKey(toGeneratorInput(answers({ place: 'gym' }), env));
    const k2 = inputKey(toGeneratorInput(answers({ place: 'gym', missing: ['pec_deck'] }), env));
    expect(k1).not.toBe(k2);
    expect(inputKey(toGeneratorInput(answers({ place: 'gym', missing: ['pec_deck', 'leg_press'] }), env))).toBe(inputKey(toGeneratorInput(answers({ place: 'gym', missing: ['leg_press', 'pec_deck'] }), env)));
  });

  it('prefills from the active gym profile, else the builder’s last answers, and saves them back', () => {
    const fromGym = prefillAnswers(profile(), { gymMissing: ['leg_press', 'barbell', 'junk'] });
    expect(fromGym.answers.missing).toEqual(['barbell', 'leg_press']);
    expect(fromGym.from.missing).toBe('gym');
    const saved = savedPrefs(null, { ...fromGym.answers, missing: ['pec_deck'] });
    expect(saved.planBuilder?.missing).toEqual(['pec_deck']);
    const again = prefillAnswers(profile({ training_prefs: saved }));
    expect(again.answers.missing).toEqual(['pec_deck']);
    expect(again.from.missing).toBe('builder');
    // Nothing chosen: the gym's kinds still apply the old way.
    const none = prefillAnswers(profile());
    expect(none.answers.missing).toBeUndefined();
    expect(availableFor(none.answers, { access: ['commercial_gym'], unavailable: ['smith_machine'] })!.has('smith_machine')).toBe(false);
  });
});

describe('a workout trained somewhere else', () => {
  const a6 = answers({ days: 6, mode: 'calendar', weekdays: [0, 1, 2, 3, 4, 5], split: 'ppl', place: 'gym' });
  const generated = generatePlan(toGeneratorInput(a6, { access: ['commercial_gym'] }), lookup);
  const env: ChoiceEnv = { ctx: builderContext(a6, null), lookup, avoid: new Set(['goblet-squat-dumbbell']), generated };
  const slots = planSlots(generated);
  const home = placeEquipment('home_dumbbell');

  it('stores, cleans and compares places', () => {
    expect(cleanDayEquipment(null)).toBeNull();
    expect(cleanDayEquipment({ place: 'moon' })).toBeNull();
    expect(cleanDayEquipment({ place: 'home_dumbbell', missing: ['adjustable_bench', 'x'] })).toEqual({ place: 'home_dumbbell', label: 'Home dumbbells', missing: ['adjustable_bench'] });
    const gym = gymDayEquipment({ id: 'g1', name: 'Hotel gym' }, ['leg_press']);
    expect(gym).toEqual({ place: 'gym', gymId: 'g1', label: 'Hotel gym', missing: ['leg_press'] });
    expect(sameDayEquipment(gym, { ...gym })).toBe(true);
    expect(sameDayEquipment(gym, home)).toBe(false);
    expect(sameDayEquipment(null, undefined)).toBe(true);
    expect([...placeAvailable('home_dumbbell')!].sort()).toEqual(expect.arrayContaining(['dumbbell']));
    expect(placeAvailable('home_dumbbell')!.has('barbell')).toBe(false);
    expect(placeAvailable('gym')).toBeNull();
    expect(placeAvailable('gym', ['barbell'])!.has('barbell')).toBe(false);
  });

  it('moves one workout home: only that workout changes, to dumbbells and bodyweight', () => {
    const legsB = slots.find((s) => s.name === 'Legs B')!;
    const next = applyDayEquipment(generated, legsB, { type: 'generated' }, home, env);
    const moved = next.sessions.find((s) => s.key === legsB.key)!;
    expect(moved.equipment).toEqual(home);
    expect(moved.name).toBe('Legs B');
    expect(moved.exercises.length).toBeGreaterThan(2);
    const ctx = contextForDay(home);
    for (const e of moved.exercises) {
      expect(allowedIn(e.exerciseId, ctx, lookup), e.exerciseId).toBe(true);
      expect(e.exerciseId).not.toBe('goblet-squat-dumbbell'); // avoided
    }
    for (const s of next.sessions) if (s.key !== legsB.key) expect(s).toBe(generated.sessions.find((x) => x.key === s.key));
    expect(next.cycle).toEqual(generated.cycle);

    // Another version for that workout is resolved at home too.
    const premade = sessionForChoice({ type: 'premade', id: 'legs-a' }, legsB, moved, env)!;
    expect(premade.equipment).toEqual(home);
    for (const e of premade.exercises) expect(allowedIn(e.exerciseId, ctx, lookup), e.exerciseId).toBe(true);
    const withVersion = applyChoice(next, legsB, { type: 'premade', id: 'legs-a' }, env);
    expect(withVersion.sessions.find((s) => s.key === legsB.key)!.equipment).toEqual(home);

    // Back with the rest of the plan: the gym version again, and no place of its own.
    const back = applyDayEquipment(next, legsB, { type: 'generated' }, null, env);
    const restored = back.sessions.find((s) => s.key === legsB.key)!;
    expect('equipment' in restored).toBe(false);
    expect(restored.exercises.map((e) => e.exerciseId)).toEqual(generated.sessions.find((s) => s.key === legsB.key)!.exercises.map((e) => e.exerciseId));
  });

  it('fits your own exercises to the place, keeping sets and reps', () => {
    const push = slots.find((s) => s.name === 'Push A')!;
    const session = generated.sessions.find((s) => s.key === push.key)!;
    const fitted = fitSession(session, contextForDay(home), lookup);
    expect(fitted.exercises.length).toBeGreaterThan(0);
    for (const [i, e] of fitted.exercises.entries()) {
      expect(allowedIn(e.exerciseId, contextForDay(home), lookup), e.exerciseId).toBe(true);
      if (e.exerciseId === session.exercises[i]?.exerciseId) expect(e).toBe(session.exercises[i]);
    }
    expect(fitSession(fitted, contextForDay(home), lookup)).toBe(fitted);
    // `own` choice: the slot's exercises are fitted rather than rebuilt.
    const own = applyDayEquipment(generated, push, { type: 'own' }, home, env);
    expect(own.sessions.find((s) => s.key === push.key)!.exercises.map((e) => e.exerciseId)).toEqual(fitted.exercises.map((e) => e.exerciseId));
  });

  it('a session’s own place decides its context; the plan’s machine or free-weight focus is kept at a gym', () => {
    const planCtx = builderContext(answers({ place: 'gym', style: 'machines' }), null);
    expect(sessionContext({ ...generated.sessions[0]! }, planCtx)).toBe(planCtx);
    const atHotel = sessionContext({ ...generated.sessions[0]!, equipment: gymDayEquipment({ id: 'g', name: 'Hotel' }, ['barbell', 'leg_press']) }, planCtx);
    expect(atHotel.focus).toBe(planCtx.focus);
    expect(atHotel.available!.has('barbell')).toBe(false);
    expect(atHotel.exclude!.has('leg-press-horizontal')).toBe(true);
  });

  it('offers the plan, saved gyms and the other places', () => {
    const opts = dayEquipmentOptions([{ id: 'g1', name: 'Hotel gym', missing: ['leg_press'] }], 'gym');
    expect(opts.map((o) => o.value)).toEqual(['plan', 'gym:g1', 'place:home_dumbbell', 'place:minimal', 'place:bodyweight', 'place:machines']);
    expect(opts[0]!.eq).toBeNull();
    expect(opts[1]!.eq).toEqual({ place: 'gym', gymId: 'g1', label: 'Hotel gym', missing: ['leg_press'] });
    expect(dayEquipmentOptions([], 'home_dumbbell').map((o) => o.value)).not.toContain('place:home_dumbbell');
  });
});

describe('gym profiles with specific equipment', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('keeps kinds and items in the same column without older readers noticing', () => {
    const g = saveGym({ name: 'Garage' });
    setGymKeyMissing(g, 'leg_press');
    setGymKeyMissing(g, 'barbell');
    expect(gymMissingKeys(g)).toEqual(['barbell', 'leg_press']);
    expect(gymMissingItems(g)).toEqual(['leg_press']);
    // The 1.5.0 reader sees only kinds.
    expect(gymUnavailableEquipment(g)).toEqual(['barbell']);
    // Changing kinds the 1.5.0 way keeps the items.
    setGymUnavailableEquipment(g, ['cable']);
    expect(gymMissingKeys(g)).toEqual(['cable', 'leg_press']);
    setGymKeyMissing(g, 'leg_press', false);
    expect(gymMissingKeys(g)).toEqual(['cable']);
    setGymMissingKeys(g, ['pec_deck', 'smith_machine', 'bogus']);
    expect(gymMissingKeys(g)).toEqual(['smith_machine', 'pec_deck']);
  });

  it('reads the active gym for the builder', () => {
    expect(activeGymEquipment()).toBeNull();
    const g = saveGym({ name: 'Uni gym' });
    setGymKeyMissing(g, 'hack_squat');
    updatePreferences({ active_gym_id: g });
    expect(activeGymEquipment()).toEqual({ id: g, name: 'Uni gym', missing: ['hack_squat'] });
  });

  it('a saved copy of a workout keeps its place', () => {
    const lk = exerciseLookup();
    const session: PlanSession = {
      key: 'legs',
      name: 'Saturday legs',
      group: null,
      variant: null,
      sourceId: 'legs-a',
      focus: 'Legs',
      category: 'strength',
      notes: null,
      warmupNotes: null,
      equipment: placeEquipment('home_dumbbell'),
      exercises: [{ exerciseId: 'goblet-squat-dumbbell', slot: 'squat', sets: 3, repMin: 8, repMax: 12, rir: 2, restSec: 90 }],
    };
    const id = saveSessionCopy(session, lk);
    expect(getTemplate(id)!.defaults?.equipment).toEqual(placeEquipment('home_dumbbell'));
    const { equipment: _drop, ...plainSession } = session;
    const plain = saveSessionCopy({ ...plainSession, name: 'Gym legs' }, lk);
    expect(getTemplate(plain)!.defaults).toEqual({});
  });
});
