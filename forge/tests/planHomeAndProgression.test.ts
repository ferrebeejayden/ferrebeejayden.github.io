/**
 * 1.6 plan fixes, checked independently of the generator's own bookkeeping:
 *
 *   TR-5   home places don't assume a pull-up bar; ticking it is remembered.
 *   TR-6   without a bar, band or pulldown, a pullover or another row stands in for the vertical
 *          pull and the reasons say so; when nothing fits, the reasons say that instead.
 *   TR-10  each planned exercise starts with a progression method that suits the lift, a swap
 *          keeps a method that still fits, and saved templates carry it.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, type GeneratorInput } from '@/core/training/planGenerator';
import { newPlanExercise, swapExercise } from '@/core/training/planEdit';
import { defaultProgression, progressionAfterSwap } from '@/core/training/planProgression';
import { availableFromAccess, isLightWork } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft } from '@/core/training/planTypes';
import { exerciseLibrary } from '@/data/exercises';
import { toTemplateExercises } from '@/db/repos/premade';
import { availableFor, missingFor, prefillAnswers, savedPrefs, toGeneratorInput, withAnswers, type BuilderAnswers } from '@/features/plans/builder/answers';
import { itemExclusions } from '@/features/plans/equipment';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const lifts = (d: PlanDraft) => d.sessions.filter((s) => !isRecoverySession(s)).flatMap((s) => s.exercises.filter((e) => !isLightWork(e, lookup)));
const base: GeneratorInput = { daysPerWeek: 4, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'home_dumbbell', scheduleMode: 'calendar' };
/** Needs a bar to hang from: pull-ups, chin-ups and their versions (band-assisted included; rings hang from rings). */
const hangs = (id: string) => /pull-up|chin-up/.test(id) && !/pulldown|ring/.test(id);
const STAND_IN = /^No pull-up bar or pulldown here/;

const facts = (prefs: Parameters<typeof prefillAnswers>[0]['training_prefs'] = null, access: string[] = ['dumbbells']) => ({
  training_days: [0, 2, 4, 6],
  session_minutes: 60,
  experience: 'intermediate' as const,
  equipment_access: access,
  training_prefs: prefs,
});

describe('TR-5: the pull-up bar at home', () => {
  it('is not there until the user ticks it', () => {
    const { answers } = prefillAnswers(facts());
    expect(answers.place).toBe('home_dumbbell');
    expect(answers.homeBar).toBeUndefined();
    expect(missingFor(answers)).toContain('pullup_bar');
    expect(missingFor({ ...answers, homeBar: true })).not.toContain('pullup_bar');
  });

  it('keeps gym answers as they were', () => {
    expect(missingFor({ place: 'gym', missing: undefined })).toBeUndefined();
    expect(missingFor({ place: 'gym', missing: ['leg_press'] })).toEqual(['leg_press']);
    // A bar listed as missing at home stays missing whatever else is said.
    expect(missingFor({ place: 'minimal', missing: ['pullup_bar'] })).toEqual(['pullup_bar']);
  });

  it('remembers a ticked bar for the next plan, and forgets it when unticked', () => {
    const { answers } = prefillAnswers(facts());
    const ticked = savedPrefs(null, { ...answers, homeBar: true });
    expect(ticked.planBuilder?.homeBar).toBe(true);
    expect(prefillAnswers(facts(ticked)).answers.homeBar).toBe(true);
    const unticked = savedPrefs(ticked, { ...answers, homeBar: false });
    expect(unticked.planBuilder?.homeBar).toBeUndefined();
    expect(prefillAnswers(facts(unticked)).answers.homeBar).toBeUndefined();
  });

  it('builds a home plan without hanging exercises by default, and with them once ticked', () => {
    const { answers } = prefillAnswers(facts());
    const env = { access: ['dumbbells'] };
    const without = generatePlan(toGeneratorInput(answers, env), lookup);
    expect(lifts(without).filter((e) => hangs(e.exerciseId))).toEqual([]);
    const withBar = generatePlan(toGeneratorInput({ ...answers, homeBar: true } as BuilderAnswers, env), lookup);
    expect(lifts(withBar).some((e) => hangs(e.exerciseId))).toBe(true);
    // The bar is an item, not an equipment kind: the kinds stay the same either way.
    expect([...(availableFor(answers, env) ?? [])].sort()).toEqual([...(availableFor({ ...answers, homeBar: true }, env) ?? [])].sort());
  });
});

describe('TR-6: no vertical pull without a bar', () => {
  const noBar = { ...base, available: availableFromAccess(['dumbbells']), unavailableExercises: itemExclusions(['pullup_bar']) };

  it('puts a pullover in its place and says so', () => {
    const d = generatePlan(noBar, lookup);
    const all = lifts(d);
    expect(all.filter((e) => hangs(e.exerciseId))).toEqual([]);
    expect(all.some((e) => lookup(e.exerciseId)?.pattern === 'pullover')).toBe(true);
    expect(d.reasons ?? []).toContain('No pull-up bar or pulldown here, so Pullover (Dumbbell) stands in for the vertical pull.');
    // Lats get at least as much direct work as from the rows alone (6 sets before 1.6).
    const lats = d.sessions
      .filter((s) => !isRecoverySession(s))
      .flatMap((s) => s.exercises.map((e) => ({ e, n: d.cycle.filter((k) => k === s.key).length })))
      .filter(({ e }) => lookup(e.exerciseId)?.primary.includes('lats'))
      .reduce((t, { e, n }) => t + e.sets * n, 0);
    expect(lats).toBeGreaterThanOrEqual(8);
  });

  it('never gives the stand-in a main lift’s heavy rep range', () => {
    const d = generatePlan(noBar, lookup);
    for (const e of lifts(d).filter((x) => lookup(x.exerciseId)?.pattern === 'pullover')) expect(e.repMin).toBeGreaterThanOrEqual(8);
  });

  it('uses a band pulldown when there are bands (minimal equipment)', () => {
    const d = generatePlan({ ...noBar, equipment: 'minimal', available: availableFromAccess(['dumbbells', 'bands']) }, lookup);
    expect(lifts(d).some((e) => lookup(e.exerciseId)?.pattern === 'vertical_pull')).toBe(true);
    expect((d.reasons ?? []).some((r) => STAND_IN.test(r))).toBe(false);
  });

  it('uses a row when there is no pullover either, and says which', () => {
    const d = generatePlan({ ...base, equipment: 'bodyweight', available: new Set(['bodyweight'] as const), unavailableExercises: itemExclusions(['pullup_bar']) }, lookup);
    expect(lifts(d).filter((e) => lookup(e.exerciseId)?.pattern === 'vertical_pull')).toEqual([]);
    const said = (d.reasons ?? []).filter((r) => STAND_IN.test(r));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/Inverted Row.* in for the vertical pull\.$/);
  });

  it('says so when nothing can stand in', () => {
    const rows = exerciseLibrary().filter((e) => e.pattern === 'horizontal_pull').map((e) => e.id);
    const d = generatePlan({ ...base, equipment: 'bodyweight', available: new Set(['bodyweight'] as const), unavailableExercises: new Set([...itemExclusions(['pullup_bar']), ...rows]) }, lookup);
    expect(lifts(d).filter((e) => ['vertical_pull', 'horizontal_pull', 'pullover'].includes(lookup(e.exerciseId)?.pattern ?? ''))).toEqual([]);
    expect((d.reasons ?? []).filter((r) => STAND_IN.test(r))).toEqual(['No pull-up bar or pulldown here, and nothing else fits, so no session has a vertical pull.']);
  });
});

describe('TR-10: progression methods', () => {
  const info = (id: string) => lookup(id)!;

  it('follows the lift', () => {
    const s = { goal: 'strength' as const, level: 'intermediate' as const, role: 'main' as const };
    expect(defaultProgression(info('back-squat-barbell'), s)).toBe('linear');
    expect(defaultProgression(info('back-squat-barbell'), { ...s, goal: 'hypertrophy' })).toBe('double');
    expect(defaultProgression(info('back-squat-barbell'), { ...s, goal: 'hypertrophy', level: 'beginner' })).toBe('linear');
    expect(defaultProgression(info('bench-press-dumbbell'), s)).toBe('double');
    expect(defaultProgression(info('push-up'), s)).toBe('bodyweight');
    expect(defaultProgression(info('plank'), s)).toBe('time');
    expect(defaultProgression(null, s)).toBe('double');
  });

  it('gives generated plans more than one method, each matching the default for its role', () => {
    const d = generatePlan({ ...base, equipment: 'gym', goal: 'strength', level: 'beginner', daysPerWeek: 3 }, lookup);
    const methods = new Set(lifts(d).map((e) => e.progression));
    expect(methods.has('linear')).toBe(true);
    expect(methods.has('double')).toBe(true);
    for (const e of lifts(d)) expect(e.progression).not.toBeUndefined();
  });

  it('keeps a method across a swap only while it still fits', () => {
    expect(progressionAfterSwap({ progression: 'linear' }, info('back-squat-barbell'))).toBe('linear');
    expect(progressionAfterSwap({ progression: 'linear' }, info('leg-press-45-degree'))).toBe('double');
    expect(progressionAfterSwap({ progression: 'double' }, info('push-up'))).toBe('bodyweight');
    expect(progressionAfterSwap({ progression: 'manual' }, info('bench-press-dumbbell'))).toBe('manual');
    expect(progressionAfterSwap({ progression: null }, info('push-up'))).toBeNull();
  });

  it('updates the method when a plan exercise is swapped with a lookup', () => {
    const d = generatePlan({ ...base, equipment: 'gym', goal: 'strength', level: 'beginner', daysPerWeek: 3 }, lookup);
    const s = d.sessions.find((x) => x.exercises.some((e) => e.progression === 'linear'))!;
    const i = s.exercises.findIndex((e) => e.progression === 'linear');
    const swapped = swapExercise(d, s.key, i, 'leg-press-45-degree', lookup);
    expect(swapped.sessions.find((x) => x.key === s.key)!.exercises[i]).toMatchObject({ exerciseId: 'leg-press-45-degree', progression: 'double' });
    // Without a lookup (older callers) the method is left alone.
    expect(swapExercise(d, s.key, i, 'leg-press-45-degree').sessions.find((x) => x.key === s.key)!.exercises[i]!.progression).toBe('linear');
  });

  it('gives an added exercise its own method, and saved templates carry it', () => {
    expect(newPlanExercise('push-up', lookup)!.progression).toBe('bodyweight');
    expect(newPlanExercise('lateral-raise-dumbbell', lookup)!.progression).toBe('double');
    const ex = [newPlanExercise('push-up', lookup)!, { ...newPlanExercise('back-squat-barbell', lookup)!, progression: 'linear' as const }, { ...newPlanExercise('lateral-raise-dumbbell', lookup)!, progression: undefined }];
    const rows = toTemplateExercises({ exercises: ex }, lookup);
    expect(rows.map((r) => r.progression)).toEqual(['bodyweight', 'linear', 'double']);
  });
});

describe('TR-17: the split step follows the answers', () => {
  const { answers } = prefillAnswers(facts());

  it('drops a picked split when the days or focus change, and keeps it otherwise', () => {
    const picked = withAnswers(answers, { split: 'ppl' });
    expect(picked.split).toBe('ppl');
    expect(withAnswers(picked, { days: 5 }).split).toBeNull();
    expect(withAnswers(picked, { focus: { side_delts: 'priority' } }).split).toBeNull();
    expect(withAnswers(picked, { lagging: ['calves'] }).split).toBeNull();
    // The same value again, or other answers, keep the pick.
    expect(withAnswers(picked, { days: picked.days }).split).toBe('ppl');
    expect(withAnswers(picked, { minutes: 75 }).split).toBe('ppl');
    expect(withAnswers(picked, { days: 5, split: 'upper_lower' }).split).toBe('upper_lower');
  });

  it('builds the suggested split for the current focus when none was picked', () => {
    const env = { access: ['commercial_gym'] };
    const gym = { ...answers, place: 'gym' as const, days: 4, split: null };
    expect(generatePlan(toGeneratorInput(gym, env), lookup).split).toBe('upper_lower');
    const focused = withAnswers(gym, { focus: { side_delts: 'priority', rear_delts: 'priority', biceps: 'emphasis', triceps: 'emphasis' } });
    expect(generatePlan(toGeneratorInput(focused, env), lookup).split).toBe('ppl_upper');
  });
});
