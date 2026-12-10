import { beforeEach, describe, expect, it } from 'vitest';

import { TIER_LABELS, likeForLikeNote, rankSubstitutes, type SubstituteExercise } from '@/core/training/substitutes';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import {
  alternativesFor,
  exerciseIndex,
  getExercisePrefs,
  hiddenExerciseIds,
  isExerciseHidden,
  saveCustomExercise,
  searchExercises,
  seedExercises,
  setExerciseHidden,
  setExerciseNotes,
  setExercisePrefs,
  substitutesFor,
  toggleFavorite,
} from '@/db/repos/exercises';
import { gymEquipment, gymUnavailableEquipment, saveGym, setEquipmentUnavailable, setGymUnavailableEquipment } from '@/db/repos/gyms';
import { bestRecords, exerciseHistory, listPrs } from '@/db/repos/sessions';
import { updateProfile } from '@/db/repos/settings';
import { progressionMethodsFor, progressionPrefsSummary } from '@/features/exercises/progressionPrefs';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const ex = (o: Partial<SubstituteExercise> & { id: string }): SubstituteExercise => ({
  name: o.id,
  primary: ['chest'],
  secondary: ['triceps', 'front_delts'],
  equipment: 'dumbbell',
  category: 'strength',
  pattern: 'incline_push',
  mechanic: 'compound',
  level: 'beginner',
  unilateral: false,
  family: null,
  ...o,
});

const TARGET = ex({ id: 'incline-db', name: 'Incline Press (Dumbbell)', family: 'incline-press' });
const POOL: SubstituteExercise[] = [
  ex({ id: 'incline-smith', name: 'Incline Press (Smith Machine)', equipment: 'smith_machine', family: 'incline-press' }),
  ex({ id: 'incline-machine', name: 'Incline Chest Press (Machine)', equipment: 'machine_selectorized', family: 'incline-press' }),
  ex({ id: 'incline-bb', name: 'Incline Press (Barbell)', equipment: 'barbell', family: 'incline-press' }),
  ex({ id: 'flat-db', name: 'Bench Press (Dumbbell)', pattern: 'horizontal_push', family: 'bench-press' }),
  ex({ id: 'incline-fly', name: 'Incline Fly (Dumbbell)', pattern: 'chest_fly', mechanic: 'isolation', secondary: ['front_delts'], family: 'incline-fly' }),
  ex({ id: 'pec-deck', name: 'Pec Deck', pattern: 'chest_fly', mechanic: 'isolation', secondary: ['front_delts'], equipment: 'machine_selectorized', family: 'chest-fly' }),
  ex({ id: 'one-arm', name: 'Single-Arm Incline Press (Dumbbell)', unilateral: true, family: 'incline-press' }),
  ex({ id: 'deficit-pushup', name: 'Deficit Push-Up', equipment: 'bodyweight', pattern: 'horizontal_push', level: 'advanced', family: 'push-up' }),
  ex({ id: 'curl', name: 'Biceps Curl', primary: ['biceps'], secondary: ['forearms'], pattern: 'elbow_flexion', mechanic: 'isolation', family: 'curl' }),
  ex({ id: 'chest-stretch', name: 'Doorway Chest Stretch', category: 'stretching', pattern: 'stretch', mechanic: 'isolation', equipment: 'bodyweight' }),
];

describe('rankSubstitutes (pure)', () => {
  it('puts the same movement on other equipment first and flies in the second tier', () => {
    const subs = rankSubstitutes(TARGET, POOL);
    const close = subs.filter((s) => s.tier === 'close').map((s) => s.id);
    const same = subs.filter((s) => s.tier === 'same_muscle').map((s) => s.id);
    expect(close.slice(0, 3).sort()).toEqual(['incline-bb', 'incline-machine', 'incline-smith']);
    expect(close).toContain('flat-db');
    expect(same).toEqual(expect.arrayContaining(['incline-fly', 'pec-deck']));
    // A fly is never a close match for a press; the upper-chest fly ranks above the flat one.
    expect(close).not.toContain('incline-fly');
    expect(same.indexOf('incline-fly')).toBeLessThan(same.indexOf('pec-deck'));
    // Different muscles and different kinds of training are not substitutes at all.
    expect(subs.map((s) => s.id)).not.toContain('curl');
    expect(subs.map((s) => s.id)).not.toContain('chest-stretch');
  });

  it('gives short plain reasons and labels the second tier as not like-for-like', () => {
    const subs = rankSubstitutes(TARGET, POOL);
    const smith = subs.find((s) => s.id === 'incline-smith')!;
    expect(smith.reasons[0]).toBe('Same incline press on a Smith machine');
    const fly = subs.find((s) => s.id === 'incline-fly')!;
    expect(fly.reasons[0]).toBe('Fly for the chest, not a press');
    expect(fly.reasons).toContain('Also biases the upper chest');
    expect(subs.find((s) => s.id === 'flat-db')!.reasons[0]).toMatch(/^Flat press: same pressing movement/);
    expect(TIER_LABELS).toEqual({ close: 'Close matches', same_muscle: 'Same muscle, different movement' });
    expect(likeForLikeNote(TARGET)).toBe('Not a like-for-like press');
    for (const s of subs) for (const r of s.reasons) expect(r.length).toBeLessThanOrEqual(70);
  });

  it('does not repeat the kind of equipment in the equipment note', () => {
    const subs = rankSubstitutes(TARGET, POOL);
    // "on a machine" already says machine, so the note is just what changes.
    expect(subs.find((s) => s.id === 'incline-machine')!.reasons).toEqual(['Same incline press on a machine', 'Fixed path']);
    expect(subs.find((s) => s.id === 'incline-smith')!.reasons).toContain('Fixed bar path, safety stops');
    // A fly reason doesn't name the equipment, so the note keeps its label.
    expect(subs.find((s) => s.id === 'pec-deck')!.reasons).toContain('Machine: fixed path');
  });

  it('leaves out or flags unavailable equipment', () => {
    const available = new Set(['dumbbell', 'barbell', 'smith_machine'] as const);
    const out = rankSubstitutes(TARGET, POOL, { available }).map((s) => s.id);
    expect(out).not.toContain('incline-machine');
    expect(out).not.toContain('pec-deck');
    expect(out).toContain('deficit-pushup'); // bodyweight is always available
    const flagged = rankSubstitutes(TARGET, POOL, { available, includeUnavailable: true, gymName: 'Home' });
    const machine = flagged.find((s) => s.id === 'incline-machine')!;
    expect(machine.flags).toContain('unavailable');
    expect(machine.reasons).toContain('Not available at Home');
    // Flagged ones drop below the available ones in their tier.
    const close = flagged.filter((s) => s.tier === 'close').map((s) => s.id);
    expect(close.indexOf('incline-machine')).toBeGreaterThan(close.indexOf('incline-smith'));
  });

  it('leaves out hidden exercises unless asked', () => {
    const hidden = new Set(['incline-smith']);
    expect(rankSubstitutes(TARGET, POOL, { hidden }).map((s) => s.id)).not.toContain('incline-smith');
    const kept = rankSubstitutes(TARGET, POOL, { hidden, includeHidden: true }).find((s) => s.id === 'incline-smith')!;
    expect(kept.flags).toContain('hidden');
  });

  it('ranks favourites and recent exercises higher', () => {
    const base = rankSubstitutes(TARGET, POOL).filter((s) => s.tier === 'close');
    const last = base[base.length - 1].id;
    const fav = rankSubstitutes(TARGET, POOL, { favorites: new Set([last]) });
    const favEntry = fav.find((s) => s.id === last)!;
    expect(favEntry.score).toBeGreaterThan(base.find((s) => s.id === last)!.score);
    expect(favEntry.reasons).toContain('One of your favourites');
    const recent = rankSubstitutes(TARGET, POOL, { recent: new Set([last]) }).find((s) => s.id === last)!;
    expect(recent.reasons).toContain('You’ve done it recently');
  });

  it('notes one-arm work and flags exercises above the level', () => {
    const subs = rankSubstitutes(TARGET, POOL);
    const oneArm = subs.find((s) => s.id === 'one-arm')!;
    expect(oneArm.flags).toContain('unilateral');
    expect(oneArm.reasons).toContain('One arm at a time');
    const hard = subs.find((s) => s.id === 'deficit-pushup')!;
    expect(hard.flags).toContain('harder');
    // An advanced lifter isn't warned about advanced exercises.
    expect(rankSubstitutes(TARGET, POOL, { level: 'advanced' }).find((s) => s.id === 'deficit-pushup')!.flags ?? []).not.toContain('harder');
    // Going back to two arms is noted too.
    const fromOneArm = rankSubstitutes({ ...TARGET, id: 'x', unilateral: true }, POOL).find((s) => s.id === 'incline-bb')!;
    expect(fromOneArm.flags).toContain('bilateral');
  });

  it('is deterministic whatever order the candidates come in', () => {
    const a = rankSubstitutes(TARGET, POOL, { limit: 20 });
    const b = rankSubstitutes(TARGET, [...POOL].reverse(), { limit: 20 });
    expect(b).toEqual(a);
    expect(rankSubstitutes(TARGET, POOL, { limit: 2 })).toEqual(a.slice(0, 2));
    const perTier = rankSubstitutes(TARGET, POOL, { limitPerTier: 1 });
    expect(perTier.map((s) => s.tier)).toEqual(['close', 'same_muscle']);
  });

  it('does not count a timed hold as a close match for reps', () => {
    const plank = ex({ id: 'plank', name: 'Plank', primary: ['abs'], secondary: [], equipment: 'bodyweight', pattern: 'core_anti_extension', metric: 'duration' });
    const rollout = ex({ id: 'rollout', name: 'Ab Wheel Rollout', primary: ['abs'], secondary: [], equipment: 'other', pattern: 'core_anti_extension', metric: 'reps_only' });
    const [s] = rankSubstitutes(plank, [rollout]);
    expect(s.tier).toBe('same_muscle');
    expect(s.reasons[0]).toBe('Rollout: like a plank, but done for reps instead of as a timed hold');
  });
});

describe('substitutesFor (library)', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('offers incline Smith, machine and barbell presses as close matches for an incline dumbbell press', () => {
    const subs = substitutesFor('incline-press-dumbbell', { limit: 30, limitPerTier: 12 });
    const close = subs.filter((s) => s.tier === 'close').map((s) => s.id);
    expect(close).toEqual(expect.arrayContaining(['incline-press-smith', 'incline-press-selectorized', 'incline-press-barbell']));
    const same = subs.filter((s) => s.tier === 'same_muscle').map((s) => s.id);
    expect(same).toEqual(expect.arrayContaining(['incline-fly-dumbbell', 'incline-fly-cable']));
    for (const s of subs) expect(s.reasons.length).toBeGreaterThan(0);
  });

  it('never offers a fly as a close match for any press', () => {
    const presses = exerciseIndex().filter((e) => ['horizontal_push', 'incline_push', 'decline_push'].includes(e.pattern));
    const flies = new Set(exerciseIndex().filter((e) => e.pattern === 'chest_fly').map((e) => e.id));
    expect(presses.length).toBeGreaterThan(20);
    for (const p of presses.slice(0, 40)) {
      for (const s of substitutesFor(p.id, { limit: 40 })) if (s.tier === 'close') expect(flies.has(s.id), `${s.id} for ${p.id}`).toBe(false);
    }
  });

  it('leaves out equipment marked unavailable at the gym, or flags it', () => {
    const gym = saveGym({ name: 'Garage' });
    setEquipmentUnavailable(gym, 'smith_machine');
    setEquipmentUnavailable(gym, 'machine_selectorized');
    const ids = substitutesFor('incline-press-dumbbell', { gymId: gym, limit: 30 }).map((s) => s.id);
    expect(ids).not.toContain('incline-press-smith');
    expect(ids).not.toContain('incline-press-selectorized');
    expect(ids).toContain('incline-press-barbell');
    const flagged = substitutesFor('incline-press-dumbbell', { gymId: gym, limit: 30, includeUnavailable: true });
    const smith = flagged.find((s) => s.id === 'incline-press-smith')!;
    expect(smith.flags).toContain('unavailable');
    expect(smith.reasons).toContain('Not available at Garage');
  });

  it('leaves out hidden exercises and boosts favourites', () => {
    setExerciseHidden('incline-press-smith', true);
    expect(substitutesFor('incline-press-dumbbell', { limit: 30 }).map((s) => s.id)).not.toContain('incline-press-smith');
    const before = substitutesFor('incline-press-dumbbell', { limit: 30 });
    const target = before.filter((s) => s.tier === 'close').at(-1)!;
    toggleFavorite(target.id);
    const after = substitutesFor('incline-press-dumbbell', { limit: 30 });
    const moved = after.find((s) => s.id === target.id)!;
    expect(moved.score).toBeGreaterThan(target.score);
    expect(moved.reasons).toContain('One of your favourites');
  });

  it('flags harder exercises for a beginner but not for an advanced lifter', () => {
    updateProfile({ experience: 'beginner' });
    const flagged = substitutesFor('plank', { limit: 30 }).filter((s) => s.flags?.includes('harder'));
    expect(flagged.length).toBeGreaterThan(0);
    updateProfile({ experience: 'advanced' });
    expect(substitutesFor('plank', { limit: 30 }).some((s) => s.flags?.includes('harder'))).toBe(false);
  });

  it('describes only the given ids with `only`, keeping hidden ones flagged', () => {
    setExerciseHidden('incline-fly-cable', true);
    const subs = substitutesFor('incline-press-dumbbell', { only: ['incline-press-barbell', 'incline-fly-cable', 'biceps-curl-dumbbell'] });
    expect(subs.map((s) => s.id)).toEqual(['incline-press-barbell', 'incline-fly-cable']);
    expect(subs[1].flags).toContain('hidden');
  });

  it('keeps alternativesFor working with the same signature', () => {
    const alts = alternativesFor('incline-press-dumbbell', 5);
    expect(alts).toHaveLength(5);
    expect(alts[0].name).toBeTruthy();
    expect(alts.map((a) => a.id)).toContain('incline-press-barbell');
    setExerciseHidden('incline-press-barbell', true);
    expect(alternativesFor('incline-press-dumbbell', 5).map((a) => a.id)).not.toContain('incline-press-barbell');
  });

  it('never changes logged sets or records when substitutes are looked up, hidden or swapped in', () => {
    logSession({ date: '2026-11-02', exercises: [{ id: 'incline-press-dumbbell', sets: [{ w: 30, r: 8 }, { w: 30, r: 7 }] }] });
    const count = () => db().get<{ n: number }>('SELECT COUNT(*) AS n FROM sets')!.n;
    const sets = count();
    const history = exerciseHistory('incline-press-dumbbell');
    const records = bestRecords('incline-press-dumbbell');
    const prs = listPrs({ exerciseId: 'incline-press-dumbbell' });
    const gym = saveGym({ name: 'Hotel' });

    substitutesFor('incline-press-dumbbell', { gymId: gym, includeUnavailable: true, includeHidden: true });
    alternativesFor('incline-press-dumbbell', 8);
    setExerciseHidden('incline-press-dumbbell', true);
    setEquipmentUnavailable(gym, 'dumbbell');
    // The person swaps to the Smith press next time: it gets its own history and records.
    logSession({ date: '2026-11-09', exercises: [{ id: 'incline-press-smith', sets: [{ w: 60, r: 8 }] }] });

    expect(count()).toBe(sets + 1);
    expect(exerciseHistory('incline-press-dumbbell')).toEqual(history);
    expect(bestRecords('incline-press-dumbbell')).toEqual(records);
    expect(listPrs({ exerciseId: 'incline-press-dumbbell' })).toEqual(prs);
    expect(exerciseHistory('incline-press-smith')).toHaveLength(1);
  });
});

describe('hidden exercises and notes (exercise_prefs)', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('round-trips the hidden flag without touching other preferences', () => {
    setExerciseNotes('plank', 'Elbows under shoulders');
    expect(isExerciseHidden('plank')).toBe(false);
    setExerciseHidden('plank', true);
    expect(isExerciseHidden('plank')).toBe(true);
    expect(hiddenExerciseIds().has('plank')).toBe(true);
    expect(getExercisePrefs('plank')?.notes).toBe('Elbows under shoulders');
    expect(exerciseIndex().find((e) => e.id === 'plank')?.hidden).toBe(true);
    setExerciseHidden('plank', false);
    expect(hiddenExerciseIds().has('plank')).toBe(false);
    expect(getExercisePrefs('plank')?.notes).toBe('Elbows under shoulders');
    // Unhiding something never hidden writes nothing.
    setExerciseHidden('crunch', false);
    expect(getExercisePrefs('crunch')).toBeNull();
  });

  it('keeps hidden exercises out of search unless asked, and out of the default index filter', () => {
    setExerciseHidden('plank', true);
    expect(searchExercises({ query: 'plank', excludeHidden: true }).map((e) => e.id)).not.toContain('plank');
    expect(searchExercises({ query: 'plank' }).map((e) => e.id)).toContain('plank');
  });

  it('summarises progression settings, with defaults when nothing is set', () => {
    expect(progressionPrefsSummary(null, 'kg')).toEqual({ method: 'Double progression (default)', step: 'Usual step for the equipment', effort: 'Set by the workout or plan', custom: false });
    setExercisePrefs('plank', { progression: 'linear', increment_kg: 2.5, target_rir: 1 });
    expect(progressionPrefsSummary(getExercisePrefs('plank'), 'kg')).toEqual({ method: 'Linear', step: '2.5 kg steps', effort: '1 rep in reserve', custom: true });
    expect(progressionPrefsSummary({ progression: 'bogus', increment_kg: 2.26796, target_rir: 2 }, 'lb')).toMatchObject({ method: 'Double progression (default)', step: '5 lb steps', effort: '2 reps in reserve' });
  });

  it('offers the progression methods that fit how the exercise is tracked and names the one used', () => {
    expect(progressionMethodsFor()).toEqual(['double', 'linear', 'percentage', 'manual']);
    expect(progressionMethodsFor({ metric: 'reps_only' })).toEqual(['reps', 'bodyweight', 'manual']);
    expect(progressionMethodsFor({ metric: 'weight_reps', loadType: 'none' })).toEqual(['reps', 'bodyweight', 'manual']);
    expect(progressionMethodsFor({ metric: 'duration' })).toEqual(['time', 'manual']);
    expect(progressionMethodsFor({ metric: 'distance_duration' })).toEqual(['distance', 'manual']);
    // A timed plank: the default and a saved weight method both progress time, as the workout does.
    expect(progressionPrefsSummary(null, 'kg', { metric: 'duration' }).method).toBe('Time (default)');
    expect(progressionPrefsSummary({ progression: 'linear' }, 'kg', { metric: 'duration' }).method).toBe('Time');
    expect(progressionPrefsSummary({ progression: 'manual' }, 'kg', { metric: 'duration' }).method).toBe('Manual');
    // Every method the workout knows can be saved and read back.
    setExercisePrefs('plank', { progression: 'bodyweight' });
    expect(getExercisePrefs('plank')?.progression).toBe('bodyweight');
  });

  it('saves, trims and clears notes for built-in and custom exercises', () => {
    const id = saveCustomExercise({ name: 'Band Pull-Apart Hold', primary: ['rear_delts'], equipment: 'band' });
    setExerciseNotes(id, '  Thumbs back  ');
    expect(getExercisePrefs(id)?.notes).toBe('Thumbs back');
    setExerciseNotes(id, '');
    expect(getExercisePrefs(id)?.notes ?? null).toBeNull();
    setExerciseNotes('plank', 'x'.repeat(3000));
    expect(getExercisePrefs('plank')?.notes).toHaveLength(2000);
  });
});

describe('gym equipment marked unavailable', () => {
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  });

  it('stores, toggles and subtracts unavailable kinds; bodyweight is always there', () => {
    const gym = saveGym({ name: 'Home' });
    logSession({ date: '2026-11-02', gymId: gym, exercises: [{ id: 'incline-press-dumbbell', sets: [{ w: 20, r: 10 }] }, { id: 'incline-press-smith', sets: [{ w: 40, r: 10 }] }] });
    expect(gymEquipment(gym)).toEqual(expect.arrayContaining(['dumbbell', 'smith_machine', 'bodyweight']));
    setEquipmentUnavailable(gym, 'smith_machine');
    setEquipmentUnavailable(gym, 'bodyweight');
    expect(gymUnavailableEquipment(gym)).toEqual(['smith_machine']);
    expect(gymEquipment(gym)).not.toContain('smith_machine');
    expect(gymEquipment(gym)).toContain('bodyweight');
    setEquipmentUnavailable(gym, 'smith_machine', false);
    expect(gymUnavailableEquipment(gym)).toEqual([]);
    setGymUnavailableEquipment(gym, ['cable', 'cable', 'sled']);
    expect(gymUnavailableEquipment(gym)).toEqual(['cable', 'sled']);
  });

  it('reads old gyms (no column value) and junk safely', () => {
    const gym = saveGym({ name: 'Old' });
    expect(gymUnavailableEquipment(gym)).toEqual([]);
    db().run('UPDATE gyms SET unavailable_json = ? WHERE id = ?', ['{not json', gym]);
    expect(gymUnavailableEquipment(gym)).toEqual([]);
    db().run('UPDATE gyms SET unavailable_json = ? WHERE id = ?', ['["cable","laser"]', gym]);
    expect(gymUnavailableEquipment(gym)).toEqual(['cable']);
    expect(gymUnavailableEquipment(null)).toEqual([]);
  });
});
