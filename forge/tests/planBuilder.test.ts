import { describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, type GeneratorInput } from '@/core/training/planGenerator';
import { contextForPlan, resolvePlan } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft } from '@/core/training/planTypes';
import { recommendSplits } from '@/core/training/splits';
import type { TrainingPrefs } from '@/core/types';
import { exerciseLibrary } from '@/data/exercises';
import { getPremadePlan, getPremadeSession, PREMADE_PLANS, PREMADE_SESSION_MAP, PREMADE_SESSIONS, premadeKindOf } from '@/data/premade';
import {
  availableFor,
  cleanPrescription,
  cycleFocus,
  focusFromMuscles,
  hasPrescription,
  inputKey,
  musclesFromFocus,
  prefillAnswers,
  prefsWithPrescription,
  profilePatch,
  savedPrefs,
  setFocusLevel,
  toGeneratorInput,
  TWO_HARD_SETS,
  type BuilderAnswers,
  type ProfileFacts,
} from '@/features/plans/builder/answers';
import {
  applyChoice,
  builderContext,
  draftWithoutAvoided,
  fillAssignments,
  planSlots,
  versionOptions,
  versionRanker,
  weekCounts,
  withoutAvoided,
  type ChoiceEnv,
} from '@/features/plans/builder/slots';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;

const profile = (patch: Partial<ProfileFacts> = {}): ProfileFacts => ({
  training_days: [0, 2, 4],
  session_minutes: 60,
  experience: 'intermediate',
  equipment_access: ['commercial_gym'],
  training_prefs: null,
  ...patch,
});
const answers = (patch: Partial<BuilderAnswers> = {}): BuilderAnswers => ({ ...prefillAnswers(profile()).answers, ...patch });
const exerciseIds = (d: PlanDraft) => d.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
const snapshot = () => JSON.stringify({ sessions: PREMADE_SESSIONS, plans: PREMADE_PLANS });

describe('prefill from the profile and training preferences', () => {
  it('reuses training days, session length, experience and equipment from the profile', () => {
    const { answers: a, from } = prefillAnswers(profile({ training_days: [0, 1, 3, 4], session_minutes: 50, experience: 'advanced', equipment_access: ['dumbbells', 'bodyweight'] }));
    expect(a).toMatchObject({ days: 4, weekdays: [0, 1, 3, 4], minutes: 45, level: 'advanced', place: 'home_dumbbell', mode: 'calendar' });
    expect(from).toMatchObject({ days: 'profile', weekdays: 'profile', minutes: 'profile', level: 'profile', place: 'profile' });
  });
  it('reuses the training preferences: focus, lagging, avoid list, volume style, extras, schedule, sets and reps', () => {
    const tp: TrainingPrefs = {
      style: 'strength',
      equipmentPref: 'machines',
      schedule: 'rotation',
      restDays: [0], // Sunday (Sunday-first in the preferences)
      focus: { upper_chest: 'emphasis', side_delts: 'priority' },
      lagging: ['upper_chest'],
      avoidExercises: ['bench-press-barbell'],
      volumeStyle: 'lvhe',
      extras: { cardio: true },
      workingSets: 3,
      repRange: [6, 10],
    };
    const { answers: a, from } = prefillAnswers(profile({ training_prefs: tp }));
    expect(a).toMatchObject({
      goal: 'strength',
      style: 'machines',
      mode: 'rotation',
      restDays: [6], // Sunday, Monday-first
      focus: { upper_chest: 'emphasis', side_delts: 'priority' },
      lagging: ['upper_chest'],
      avoid: ['bench-press-barbell'],
      volumeStyle: 'lvhe',
      extras: { cardio: true, mobility: false, conditioning: false },
      workingSets: 3,
      repRange: [6, 10],
    });
    expect(from).toMatchObject({ focus: 'prefs', avoid: 'prefs', volumeStyle: 'prefs', mode: 'prefs', style: 'prefs' });
  });
  it('turns the older priority muscles into focus areas when there is no focus yet', () => {
    expect(prefillAnswers(profile({ training_prefs: { priorityMuscles: ['chest', 'lats', 'neck'] } })).answers.focus).toEqual({ chest: 'priority', lats: 'priority' });
    expect(focusFromMuscles(['upper_back', 'hip_flexors'])).toEqual({ upper_back: 'priority' });
  });
  it('prefers the builder’s own saved answers from a previous visit', () => {
    const tp: TrainingPrefs = { planBuilder: { days: 7, minutes: 90, goal: 'general', place: 'machines' } };
    const { answers: a, from } = prefillAnswers(profile({ training_prefs: tp }));
    expect(a).toMatchObject({ days: 7, minutes: 90, goal: 'general', place: 'machines' });
    expect(from).toMatchObject({ days: 'builder', minutes: 'builder', goal: 'builder', place: 'builder' });
  });
  it('falls back to sensible defaults for a new profile', () => {
    const { answers: a, from } = prefillAnswers(profile({ training_days: [], session_minutes: 0, equipment_access: [] }));
    expect(a).toMatchObject({ days: 3, minutes: 60, place: 'gym', volumeStyle: 'standard', focus: {}, avoid: [], split: null });
    expect(a.weekdays).toHaveLength(3);
    expect(from.days).toBeUndefined();
  });
  it('ignores unknown or broken saved values', () => {
    const tp = { focus: { chest: 'max', nope: 'priority', calves: 'emphasis' }, lagging: ['nope', 'calves'], repRange: [12, 6], workingSets: 9 } as unknown as TrainingPrefs;
    const a = prefillAnswers(profile({ training_prefs: tp })).answers;
    expect(a.focus).toEqual({ calves: 'emphasis' });
    expect(a.lagging).toEqual(['calves']);
    expect(a.repRange).toBeNull();
    expect(a.workingSets).toBeNull();
  });
});

describe('answers → generator input', () => {
  it('maps every answer and leaves the 1.4 priorities out', () => {
    const a = answers({ days: 4, minutes: 75, goal: 'strength', level: 'advanced', place: 'gym', style: 'free_weights', focus: { upper_chest: 'emphasis' }, lagging: ['upper_chest'], volumeStyle: 'high', extras: { cardio: true, mobility: false, conditioning: true }, workingSets: 4, repRange: [5, 8], split: 'upper_lower' });
    const i = toGeneratorInput(a, { access: ['commercial_gym'] });
    expect(i).toMatchObject({
      daysPerWeek: 4,
      sessionMinutes: 75,
      goal: 'strength',
      level: 'advanced',
      equipment: 'gym',
      style: 'free_weights',
      available: null,
      focus: { upper_chest: 'emphasis' },
      lagging: ['upper_chest'],
      volumeStyle: 'high',
      extras: { cardio: true, mobility: false, conditioning: true },
      workingSets: 4,
      repRange: [5, 8],
      scheduleMode: 'calendar',
      weekdays: a.weekdays,
      split: 'upper_lower',
    });
    expect(i.priorities).toBeUndefined();
  });
  it('drops the gym style away from a full gym and weekdays in a rotation', () => {
    const i = toGeneratorInput(answers({ place: 'home_dumbbell', style: 'machines', mode: 'rotation' }), { access: [] });
    expect(i.style).toBeNull();
    expect(i.weekdays).toBeNull();
    expect(i.scheduleMode).toBe('rotation');
  });
  it('joins hidden exercises and the avoid list, and passes them to the plan and the split options', () => {
    const plain = generatePlan(toGeneratorInput(answers({ days: 3 }), { access: [] }), lookup);
    const used = [...new Set(exerciseIds(plain))];
    const hidden = used.slice(0, 2);
    const avoid = used.slice(2, 4);
    const i = toGeneratorInput(answers({ days: 3, avoid }), { access: [], hidden });
    expect([...i.avoid!].sort()).toEqual([...hidden, ...avoid].sort());
    const plan = generatePlan(i, lookup);
    for (const id of [...hidden, ...avoid]) expect(exerciseIds(plan)).not.toContain(id);
    const options = recommendSplits(i, lookup);
    expect(options.filter((r) => r.recommended)).toHaveLength(1);
    for (const r of options) for (const id of exerciseIds(generatePlan({ ...i, split: r.split }, lookup))) expect([...hidden, ...avoid]).not.toContain(id);
  });
  it('limits equipment to the profile’s kit for its own place, minus what the active gym lacks', () => {
    expect(availableFor({ place: 'home_dumbbell' }, { access: ['dumbbells'] })).toEqual(new Set(['bodyweight', 'dumbbell']));
    expect(availableFor({ place: 'gym' }, { access: ['dumbbells'] })).toBeNull(); // another place: its usual kit
    const gym = availableFor({ place: 'gym' }, { access: ['commercial_gym'], unavailable: ['smith_machine', 'bodyweight'] })!;
    expect(gym.has('smith_machine')).toBe(false);
    expect(gym.has('barbell')).toBe(true);
    expect(gym.has('bodyweight')).toBe(true);
  });
  it('builds 1-day and 7-day plans (seven = hard sessions and active-recovery days)', () => {
    const one = generatePlan(toGeneratorInput(answers({ days: 1, weekdays: [2] }), { access: [] }), lookup);
    expect(one.cycle.filter(Boolean)).toHaveLength(1);
    expect(one.cycle[2]).toBeTruthy();
    const seven = generatePlan(toGeneratorInput(answers({ days: 7 }), { access: [] }), lookup);
    const hard = seven.cycle.filter((k) => k && !isRecoverySession(seven.sessions.find((s) => s.key === k)!));
    expect(seven.cycle.every(Boolean)).toBe(true);
    expect(hard.length).toBeGreaterThanOrEqual(3);
    expect(hard.length).toBeLessThanOrEqual(6);
    expect(weekCounts(seven)).toEqual({ hard: hard.length, recovery: 7 - hard.length, rest: 0 });
    expect(weekCounts(one)).toEqual({ hard: 1, recovery: 0, rest: 6 });
    const ppl7 = generatePlan(toGeneratorInput(answers({ days: 7, split: 'ppl' }), { access: [] }), lookup);
    expect(weekCounts(ppl7)).toEqual({ hard: 6, recovery: 1, rest: 0 });
    expect(toGeneratorInput(answers({ days: 7 }), { access: [] }).weekdays).toBeNull();
  });
  it('gives the same key for the same input and a new one when an answer changes', () => {
    const k = (a: BuilderAnswers) => inputKey(toGeneratorInput(a, { access: [], hidden: new Set(['b', 'a']) }));
    expect(k(answers())).toBe(k(answers()));
    expect(k(answers({ focus: { calves: 'priority' } }))).not.toBe(k(answers()));
  });
});

describe('the muscle focus taps', () => {
  it('cycles off → priority → extra emphasis → off, clearing lagging with the area', () => {
    let s = { focus: {}, lagging: [] } as Pick<BuilderAnswers, 'focus' | 'lagging'>;
    s = cycleFocus(s, 'upper_chest');
    expect(s.focus).toEqual({ upper_chest: 'priority' });
    s = { ...cycleFocus(s, 'upper_chest'), lagging: ['upper_chest'] };
    expect(s.focus).toEqual({ upper_chest: 'emphasis' });
    s = cycleFocus(s, 'upper_chest');
    expect(s).toEqual({ focus: {}, lagging: [] });
    expect(setFocusLevel({ focus: { calves: 'priority' }, lagging: ['calves'] }, 'calves', null)).toEqual({ focus: {}, lagging: [] });
    expect(setFocusLevel({ focus: {}, lagging: [] }, 'calves', 'emphasis').focus).toEqual({ calves: 'emphasis' });
  });
});

describe('saving answers back', () => {
  it('writes the answers to the training preferences and keeps everything else', () => {
    const prev: TrainingPrefs = { style: 'hypertrophy', restDays: [0], workingSets: 3, priorityMuscles: ['biceps'] };
    const a = answers({ days: 5, minutes: 75, goal: 'general', place: 'gym', style: 'cables', focus: { upper_chest: 'emphasis', calves: 'priority' }, lagging: ['calves'], avoid: ['x', 'x', 'y'], volumeStyle: 'lvhe', extras: { cardio: false, mobility: true, conditioning: false }, workingSets: null, repRange: [8, 12], mode: 'calendar', weekdays: [4, 0, 2, 1, 3] });
    const p = savedPrefs(prev, a);
    expect(p).toMatchObject({
      style: 'hypertrophy',
      restDays: [0],
      focus: { upper_chest: 'emphasis', calves: 'priority' },
      lagging: ['calves'],
      avoidExercises: ['x', 'y'],
      volumeStyle: 'lvhe',
      extras: { cardio: false, mobility: true, conditioning: false },
      equipmentPref: 'cables',
      schedule: 'weekdays',
      repRange: [8, 12],
      planBuilder: { days: 5, minutes: 75, goal: 'general', place: 'gym', weekdays: [0, 1, 2, 3, 4] },
    });
    expect(p.workingSets).toBeUndefined();
    expect(p.priorityMuscles).toEqual(musclesFromFocus(a.focus).slice(0, 4));
    expect(p.priorityMuscles![0]).toBe('chest'); // emphasis first
    expect(prev).toEqual({ style: 'hypertrophy', restDays: [0], workingSets: 3, priorityMuscles: ['biceps'] }); // not changed in place
  });
  it('round-trips: saved answers prefill the same answers next time', () => {
    const a = answers({ days: 6, minutes: 90, goal: 'strength', level: 'advanced', place: 'gym', style: 'machines', focus: { lats: 'emphasis' }, avoid: ['z'], volumeStyle: 'high', mode: 'rotation' });
    const patch = profilePatch({ training_prefs: null, experience: 'beginner' }, a);
    expect(patch.experience).toBe('advanced');
    const again = prefillAnswers(profile({ training_prefs: patch.training_prefs, experience: patch.experience })).answers;
    expect(again).toMatchObject({ days: 6, minutes: 90, goal: 'strength', level: 'advanced', place: 'gym', style: 'machines', focus: { lats: 'emphasis' }, avoid: ['z'], volumeStyle: 'high', mode: 'rotation' });
  });
  it('keeps the equipment preference when the plan is for another place', () => {
    expect(savedPrefs({ equipmentPref: 'machines' }, answers({ place: 'bodyweight', style: 'free_weights' })).equipmentPref).toBe('machines');
  });
});

describe('day slots and versions', () => {
  const a6 = answers({ days: 6, mode: 'calendar', weekdays: [0, 1, 2, 3, 4, 5], split: 'ppl' });
  const input6: GeneratorInput = toGeneratorInput(a6, { access: [] });
  const generated = generatePlan(input6, lookup);
  const ctx = builderContext(a6, null);
  const env: ChoiceEnv = { ctx, lookup, avoid: new Set(), generated };
  const rank = versionRanker(a6, ctx, lookup);

  it('lists a 6-day push/pull/legs plan as Push A, Pull A, Legs A, Push B, Pull B, Legs B', () => {
    const slots = planSlots(generated);
    expect(slots.map((s) => s.name)).toEqual(['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B']);
    expect(slots.map((s) => s.kind)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs']);
    expect(slots.map((s) => s.nth)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(slots[0]!.days).toEqual([generated.cycle.indexOf(slots[0]!.key)]);
  });
  it('“Fill every day” gives A and B different versions of each kind', () => {
    const slots = planSlots(generated);
    const fill = fillAssignments(slots, rank, { hasGenerated: () => true });
    for (const kind of ['push', 'pull', 'legs'] as const) {
      const ids = slots.filter((s) => s.kind === kind).map((s) => fill[s.key]);
      expect(ids.every((c) => c?.type === 'premade')).toBe(true);
      expect(new Set(ids.map((c) => (c?.type === 'premade' ? c.id : null))).size).toBe(2);
      for (const c of ids) if (c?.type === 'premade') expect(premadeKindOf(getPremadeSession(c.id)!)).toBe(kind);
    }
  });
  it('fills a 7-day plan, keeping active recovery an easy day', () => {
    const a7 = answers({ days: 7 });
    const g7 = generatePlan(toGeneratorInput(a7, { access: [] }), lookup);
    const slots = planSlots(g7);
    const fill = fillAssignments(slots, versionRanker(a7, builderContext(a7, null), lookup), { hasGenerated: () => true });
    expect(slots.filter((s) => s.recovery)).toHaveLength(1);
    expect(Object.keys(fill)).toHaveLength(slots.length);
    const rec = slots.find((s) => s.recovery)!;
    expect(fill[rec.key]).toEqual({ type: 'premade', id: 'active-recovery' });
  });
  it('choosing a version changes only that slot and keeps its name and days', () => {
    const before = snapshot();
    const slots = planSlots(generated);
    const pushB = slots[3]!;
    const option = versionOptions(pushB, { ranked: rank('push'), generated: generated.sessions.find((s) => s.key === pushB.key) }).find((o) => o.choice.type === 'premade')!;
    const next = applyChoice(generated, pushB, option.choice, env);
    const changed = next.sessions.find((s) => s.key === pushB.key)!;
    expect(changed.name).toBe('Push B');
    expect(changed.sourceId).toBe(option.choice.type === 'premade' ? option.choice.id : null);
    expect(next.cycle).toEqual(generated.cycle);
    for (const s of next.sessions) if (s.key !== pushB.key) expect(s).toBe(generated.sessions.find((x) => x.key === s.key));
    // Editing the copy never reaches the library.
    changed.exercises[0]!.sets = 99;
    changed.exercises.push({ ...changed.exercises[0]! });
    expect(snapshot()).toBe(before);
  });
  it('offers the built session first, then ranked versions with reasons, then your own exercises', () => {
    const slot = planSlots(generated)[0]!;
    const opts = versionOptions(slot, { ranked: rank('push'), generated: generated.sessions[0], allowOwn: true });
    expect(opts[0]!.choice).toEqual({ type: 'generated' });
    expect(opts.at(-1)!.choice).toEqual({ type: 'own' });
    expect(opts.filter((o) => o.choice.type === 'premade').length).toBeGreaterThanOrEqual(4);
    expect(opts.some((o) => o.reasons.length > 0)).toBe(true);
    const own = applyChoice(generated, slot, { type: 'own' }, env);
    expect(own.sessions.find((s) => s.key === slot.key)!.exercises).toEqual([]);
  });
  it('ranks upper-chest versions first for an upper-chest focus', () => {
    const a = answers({ days: 6, focus: { upper_chest: 'emphasis' } });
    const r = versionRanker(a, builderContext(a, null), lookup)('push');
    expect(r[0]!.session.emphasis).toContain('upper_chest');
  });
  it('a premade plan’s slots offer its own session as written', () => {
    const plan = getPremadePlan('ppl-6')!;
    const draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    const slots = planSlots(draft);
    expect(slots).toHaveLength(6);
    expect(slots.map((s) => s.kind)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs']);
    const opts = versionOptions(slots[0]!, { ranked: rank('push'), planSourceId: draft.sessions[0]!.sourceId });
    expect(opts[0]!.label).toBe('As in the plan');
    expect(opts.filter((o) => o.choice.type === 'premade' && o.choice.id === draft.sessions[0]!.sourceId)).toHaveLength(1);
  });
  it('replaces avoided or hidden exercises in premade sessions with another fit for the same movement', () => {
    const before = snapshot();
    const plan = getPremadePlan('ppl-6')!;
    const draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    const first = draft.sessions[0]!.exercises[0]!;
    const avoid = new Set([first.exerciseId]);
    const clean = draftWithoutAvoided(draft, contextForPlan('gym'), lookup, avoid);
    expect(exerciseIds(clean)).not.toContain(first.exerciseId);
    expect(clean.sessions[0]!.exercises[0]!.slot).toBe(first.slot);
    expect(clean.sessions[0]!.exercises).toHaveLength(draft.sessions[0]!.exercises.length);
    expect(withoutAvoided(draft.sessions[1]!, contextForPlan('gym'), lookup, new Set())).toBe(draft.sessions[1]);
    expect(snapshot()).toBe(before);
  });
});

describe('sets, reps and effort preferences', () => {
  const custom = { compoundReps: [6, 8] as [number, number], isolationReps: [8, 15] as [number, number], compoundRir: 1, isolationRir: 1, lastSetHarder: true, compoundRestSec: 180, isolationRestSec: 120, warmups: 'compounds' as const };

  it('start automatic and are read back from the training preferences', () => {
    expect(prefillAnswers(profile()).answers.prescription).toEqual({});
    const { answers: a, from } = prefillAnswers(profile({ training_prefs: { workingSets: 2, prescription: custom } }));
    expect(a.prescription).toEqual(custom);
    expect(a.workingSets).toBe(2);
    expect(from.prescription).toBe('prefs');
    // Hand-edited or older data: only valid fields survive.
    const odd = prefillAnswers(profile({ training_prefs: { prescription: { compoundReps: [8, 6], compoundRir: 9, isolationRestSec: 'long', warmups: 'sometimes', lastSetHarder: 'yes' } as never } })).answers.prescription;
    expect(odd).toEqual({});
  });

  it('keep an older usual rep range until compound reps are chosen', () => {
    const a = prefillAnswers(profile({ training_prefs: { repRange: [8, 12] } })).answers;
    expect(a.repRange).toEqual([8, 12]);
    expect(toGeneratorInput(a, { access: [] }).repRange).toEqual([8, 12]);
    const b = { ...a, prescription: { compoundReps: [6, 8] as [number, number] } };
    expect(toGeneratorInput(b, { access: [] }).repRange).toBeNull();
    expect(prefillAnswers(profile({ training_prefs: { repRange: [8, 12], prescription: { compoundReps: [5, 8] } } })).answers.repRange).toBeNull();
  });

  it('reach the generator and are saved back, with compound reps standing in for the usual rep range', () => {
    const a = answers({ workingSets: 2, prescription: custom });
    const input = toGeneratorInput(a, { access: [] });
    expect(input.prescription).toEqual(custom);
    expect(toGeneratorInput(answers(), { access: [] }).prescription).toBeNull();
    // A different prescription is a different plan.
    expect(inputKey(input)).not.toBe(inputKey(toGeneratorInput(answers({ workingSets: 2 }), { access: [] })));
    const p = savedPrefs({ style: 'hypertrophy' }, a);
    expect(p.prescription).toEqual(custom);
    expect(p.workingSets).toBe(2);
    expect(p.repRange).toEqual([6, 8]);
    expect(p.style).toBe('hypertrophy');
    // Back to automatic: the fields go.
    const q = savedPrefs(p, answers({ workingSets: null, prescription: {}, repRange: null }));
    expect(q.prescription).toBeUndefined();
    expect(q.workingSets).toBeUndefined();
    expect(q.repRange).toBeUndefined();
  });

  it('are edited the same way in Settings', () => {
    const p = prefsWithPrescription({ style: 'strength', workingSets: 4 }, { workingSets: null, prescription: { isolationRir: 0 }, legacyReps: [8, 12] });
    expect(p).toEqual({ style: 'strength', prescription: { isolationRir: 0 }, repRange: [8, 12] });
    const q = prefsWithPrescription(p, { workingSets: 2, prescription: { ...TWO_HARD_SETS.prescription }, legacyReps: null });
    expect(q.repRange).toEqual([6, 8]);
    expect(q.workingSets).toBe(2);
    expect(hasPrescription(q.prescription)).toBe(true);
    expect(cleanPrescription(q.prescription)).toEqual(TWO_HARD_SETS.prescription);
  });
});
