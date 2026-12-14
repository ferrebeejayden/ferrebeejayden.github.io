import { beforeEach, describe, expect, it } from 'vitest';

import { generatePlan } from '@/core/training/planGenerator';
import { renameSession, setSets } from '@/core/training/planEdit';
import { resolvePlan } from '@/core/training/planResolve';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { getPremadePlan, PREMADE_PLANS, PREMADE_SESSION_MAP, PREMADE_SESSIONS } from '@/data/premade';
import { deleteAllData, exportBackup, parseBackup, restoreBackup } from '@/db/repos/backup';
import { seedExercises, setExerciseHidden } from '@/db/repos/exercises';
import { exerciseLookup } from '@/db/repos/premade';
import { getProgram } from '@/db/repos/programs';
import { getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { listTemplates } from '@/db/repos/templates';
import { getGym, saveGym, setGymUnavailableEquipment } from '@/db/repos/gyms';
import { prefillAnswers, savedPrefs, toGeneratorInput } from '@/features/plans/builder/answers';
import { loadBuilderEnv, saveBuilderPlan } from '@/features/plans/builder/env';
import { applyChoice, builderContext, fillAssignments, planSlots, versionRanker } from '@/features/plans/builder/slots';

import { freshDb } from './helpers/db';

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

const snapshot = () => JSON.stringify({ sessions: PREMADE_SESSIONS, plans: PREMADE_PLANS });

describe('saving a built plan', () => {
  it('saves new workouts and a draft plan, never changes premade data, and remembers answers only when asked', () => {
    const before = snapshot();
    updateProfile({ training_days: [0, 2, 4], session_minutes: 45, experience: 'beginner', equipment_access: ['commercial_gym'] });
    const env = loadBuilderEnv();
    const a = { ...prefillAnswers(env.facts).answers, days: 6, weekdays: [0, 1, 2, 3, 4, 5], split: 'ppl' as const, focus: { upper_chest: 'emphasis' as const }, level: 'intermediate' as const };
    const lookup = exerciseLookup();
    const generated = generatePlan(toGeneratorInput(a, { access: env.facts.equipment_access, hidden: env.hidden }), lookup);
    const ctx = builderContext(a, null);
    const slots = planSlots(generated);
    const fill = fillAssignments(slots, versionRanker(a, ctx, lookup), { hasGenerated: () => true });
    let draft = generated;
    for (const slot of slots) draft = applyChoice(draft, slot, fill[slot.key]!, { ctx, lookup, avoid: env.hidden, generated });
    // Edits to the copies.
    draft = setSets(draft, slots[0]!.key, 0, 5);
    draft = renameSession(draft, slots[1]!.key, 'My pull');

    const r = saveBuilderPlan(draft, lookup, { weekStart: 0, remember: null });
    expect(getProgram(r.programId)!.status).toBe('draft');
    expect(listTemplates().map((t) => t.name)).toContain('My pull');
    expect(snapshot()).toBe(before);
    // Not remembered: the profile is as it was.
    expect(getProfile()).toMatchObject({ experience: 'beginner', session_minutes: 45, training_days: [0, 2, 4] });
    expect(getProfile().training_prefs.planBuilder).toBeUndefined();

    saveBuilderPlan(draft, lookup, { weekStart: 0, remember: a });
    const p = getProfile();
    expect(p.experience).toBe('intermediate');
    expect(p.session_minutes).toBe(45); // nutrition reads these: never changed by the builder
    expect(p.training_days).toEqual([0, 2, 4]);
    expect(p.training_prefs).toMatchObject({ focus: { upper_chest: 'emphasis' }, planBuilder: { days: 6, weekdays: [0, 1, 2, 3, 4, 5] } });
    expect(snapshot()).toBe(before);
  });
  it('saving a customised premade plan leaves the premade plan as written', () => {
    const before = snapshot();
    const lookup = exerciseLookup();
    const plan = getPremadePlan('ppl-6')!;
    let draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    draft = setSets(draft, draft.sessions[0]!.key, 0, 6);
    draft.sessions[1]!.exercises.pop();
    saveBuilderPlan(draft, lookup, { weekStart: 0 });
    expect(snapshot()).toBe(before);
  });
  it('reads hidden exercises and the active gym’s missing equipment', () => {
    setExerciseHidden('bench-press-barbell', true);
    const gym = saveGym({ name: 'Home' });
    setGymUnavailableEquipment(gym, ['smith_machine']);
    updatePreferences({ active_gym_id: gym });
    const env = loadBuilderEnv();
    expect(env.hidden.has('bench-press-barbell')).toBe(true);
    expect(env.unavailable).toEqual(['smith_machine']);
    expect(env.gymName).toBe(getGym(gym)!.name);
    const i = toGeneratorInput(prefillAnswers(env.facts).answers, { access: env.facts.equipment_access, hidden: env.hidden, unavailable: env.unavailable });
    expect(i.avoid!.has('bench-press-barbell')).toBe(true);
    expect(i.available!.has('smith_machine')).toBe(false);
  });
});

describe('training preferences in backups', () => {
  it('round-trips the builder’s answers through export, delete and restore', () => {
    const a = { ...prefillAnswers(getProfile()).answers, days: 7, minutes: 90, focus: { upper_chest: 'emphasis' as const, calves: 'priority' as const }, lagging: ['calves' as const], avoid: ['bench-press-barbell'], volumeStyle: 'lvhe' as const, extras: { cardio: true, mobility: true, conditioning: false } };
    const prefs = savedPrefs(getProfile().training_prefs, a);
    updateProfile({ training_prefs: prefs });
    const b = parseBackup(JSON.stringify(exportBackup()));
    if ('error' in b) throw new Error(b.error);
    deleteAllData();
    expect(getProfile().training_prefs.focus).toBeUndefined();
    restoreBackup(b);
    expect(getProfile().training_prefs).toEqual(prefs);
    expect(prefillAnswers(getProfile()).answers).toMatchObject({ days: 7, minutes: 90, focus: a.focus, lagging: ['calves'], avoid: ['bench-press-barbell'], volumeStyle: 'lvhe', extras: a.extras });
  });
});
