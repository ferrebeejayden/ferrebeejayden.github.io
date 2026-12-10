import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, today } from '@/core/dates';
import { generatePlan, isRecoverySession } from '@/core/training/planGenerator';
import { cyclesFor, resolvePlan, resolveStandalone, contextForPlan } from '@/core/training/planResolve';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { getPremadePlan, getPremadeSession, PREMADE_SESSION_MAP } from '@/data/premade';
import { db } from '@/db/driver';
import { seedExercises } from '@/db/repos/exercises';
import { copiesOfSession, exerciseLookup, savedSources, savePlanCopy, saveSessionCopy, toTemplateExercises, uniqueName, userEquipmentContext } from '@/db/repos/premade';
import { getProgram, isRotation, listPrograms, listScheduled, pauseProgram, programsFromSource, resumeTrainingPlan, startProgram } from '@/db/repos/programs';
import { updateProfile } from '@/db/repos/settings';
import { getTemplate, listFolders, listTemplates, listVariants, saveTemplate } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

const exerciseRows = () => db().get<{ n: number }>('SELECT COUNT(*) AS n FROM exercises')!.n;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

describe('saving premade plans', () => {
  it('creates saved workouts and a draft training plan without new exercise records', () => {
    const before = exerciseRows();
    const lookup = exerciseLookup();
    const plan = getPremadePlan('ppl-6')!;
    const draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    const r = savePlanCopy(draft, lookup, { weekStart: 0 });

    const p = getProgram(r.programId)!;
    expect(p.status).toBe('draft');
    expect(p.name).toBe(plan.name);
    expect(p.sourceId).toBe('ppl-6');
    expect(p.scheduleMode).toBe('calendar');
    expect(p.goal).toBe('hypertrophy');
    expect(p.meta).toMatchObject({ split: 'Push / Pull / Legs', daysPerWeek: 6, level: 'intermediate', focus: 'Build muscle' });
    expect(p.cycleDays).toBe(7);
    expect(p.lengthWeeks).toBe(plan.lengthWeeks);
    expect(p.blocks.map((b) => b.kind)).toEqual(['accumulation', 'deload']);
    expect(p.blocks[1]!.startWeek).toBe(plan.lengthWeeks);
    expect(p.blocks[0]!.volumeTargets.Chest).toBeGreaterThan(0);
    const workouts = p.days.filter((d) => d.kind === 'workout');
    expect(workouts).toHaveLength(6);
    expect(p.days.filter((d) => d.kind === 'rest')).toHaveLength(1);

    const templates = listTemplates();
    expect(templates).toHaveLength(6);
    expect(new Set(workouts.map((d) => d.templateId))).toEqual(new Set(Object.values(r.templateIds)));
    const push = getTemplate(r.templateIds['push-a']!)!;
    expect(push.name).toBe('Push A');
    expect(push.sourceId).toBe('push-a');
    // Push A and Push B share a group key of their own (not the bare premade group).
    expect(push.variantGroup).toMatch(/^push-[0-9a-f]{6}$/);
    expect(getTemplate(r.templateIds['push-b']!)!.variantGroup).toBe(push.variantGroup);
    expect(getTemplate(r.templateIds['pull-a']!)!.variantGroup).not.toBe(push.variantGroup);
    expect(push.variantLabel).toBe('A');
    expect(push.folderId).toBe(r.folderId);
    for (const e of push.exercises) {
      expect(e.slot, e.exerciseId).toBeTruthy();
      const working = e.sets.filter((s) => s.setType === 'normal');
      expect(working.length).toBeGreaterThan(0);
      expect(working.every((s) => s.repMin === e.repMin && s.repMax === e.repMax && s.targetRir === e.targetRir)).toBe(true);
    }
    // The first lift carries its warm-up sets.
    expect(push.exercises[0]!.sets.filter((s) => s.setType === 'warmup').length).toBeGreaterThan(0);
    expect(listFolders().map((f) => f.name)).toEqual([plan.name]);

    expect(exerciseRows()).toBe(before);
  });

  it('names a second copy distinctly and never duplicates exercise records', () => {
    const before = exerciseRows();
    const lookup = exerciseLookup();
    const draft = resolvePlan(getPremadePlan('upper-lower-4')!, PREMADE_SESSION_MAP, {}, lookup);
    const a = savePlanCopy(draft, lookup, { weekStart: 0 });
    const b = savePlanCopy(draft, lookup, { weekStart: 0 });
    expect(getProgram(b.programId)!.name).toBe(`${draft.name} (2)`);
    expect(getTemplate(b.templateIds['upper-a']!)!.name).toBe('Upper A (2)');
    expect(getTemplate(a.templateIds['upper-a']!)!.name).toBe('Upper A');
    expect(programsFromSource('upper-lower-4').map((x) => x.id).sort()).toEqual([a.programId, b.programId].sort());
    expect(listTemplates()).toHaveLength(8);
    expect(exerciseRows()).toBe(before);
    expect(savedSources().plans.has('upper-lower-4')).toBe(true);
  });

  it('keeps each saved plan’s versions to itself (no shared group keys)', () => {
    const lookup = exerciseLookup();
    const ppl = savePlanCopy(resolvePlan(getPremadePlan('ppl-6')!, PREMADE_SESSION_MAP, {}, lookup), lookup, { weekStart: 0 });
    const adv = savePlanCopy(resolvePlan(getPremadePlan('advanced-hypertrophy')!, PREMADE_SESSION_MAP, {}, lookup), lookup, { weekStart: 0 });
    const groupOf = (id: string) => getTemplate(id)!.variantGroup!;
    expect(groupOf(ppl.templateIds['push-a']!)).not.toBe(groupOf(adv.templateIds['push-a']!));
    // Each plan's Push lists exactly its own A and B.
    const versions = listVariants(groupOf(ppl.templateIds['push-a']!)).map((v) => v.id).sort();
    expect(versions).toEqual([ppl.templateIds['push-a']!, ppl.templateIds['push-b']!].sort());
    // A single saved workout starts its own group too.
    const s = getPremadeSession('push-a')!;
    const single = saveSessionCopy(resolveStandalone(s, contextForPlan(s.equipment), lookup), lookup);
    expect(listVariants(groupOf(single)).map((v) => v.id)).toEqual([single]);
  });

  it('leaves 1.4 copies with the bare premade group as they are', () => {
    const lookup = exerciseLookup();
    // A copy saved by 1.4 used the premade group key directly.
    const old = saveTemplate({ name: 'Push A', folderId: null, notes: null, warmupNotes: null, color: null, favorite: false, defaults: {}, sourceId: 'push-a', variantGroup: 'push', variantLabel: 'A', exercises: toTemplateExercises(resolveStandalone(getPremadeSession('push-a')!, {}, lookup), lookup) });
    const r = savePlanCopy(resolvePlan(getPremadePlan('ppl-6')!, PREMADE_SESSION_MAP, {}, lookup), lookup, { weekStart: 0 });
    expect(getTemplate(old)!.variantGroup).toBe('push');
    expect(listVariants('push').map((v) => v.id)).toEqual([old]);
    expect(getTemplate(r.templateIds['push-a']!)!.variantGroup).not.toBe('push');
  });

  it('saves recovery days as active recovery linked to their workout, not as workouts', () => {
    const lookup = exerciseLookup();
    const plan = getPremadePlan('ppl-7')!;
    const draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    const r = savePlanCopy(draft, lookup, { weekStart: 0 });
    const p = getProgram(r.programId)!;
    expect(p.days.filter((d) => d.kind === 'workout')).toHaveLength(6);
    const rec = p.days.filter((d) => d.kind === 'active_recovery');
    expect(rec).toHaveLength(1);
    expect(rec[0]!.templateId).toBe(r.templateIds['active-recovery']);
    expect(rec[0]!.label).toBe('Active recovery');
    expect(getTemplate(rec[0]!.templateId!)!.sourceId).toBe('active-recovery');
    // Counted as six workout days, not seven.
    expect(listPrograms().find((x) => x.id === r.programId)!.workoutDays).toBe(6);
    // Stretches and walks add nothing to the weekly targets.
    const withRecovery = p.blocks[0]!.volumeTargets;
    const six = savePlanCopy(resolvePlan(getPremadePlan('ppl-6')!, PREMADE_SESSION_MAP, {}, lookup), lookup, { weekStart: 0 });
    expect(withRecovery).toEqual(getProgram(six.programId)!.blocks[0]!.volumeTargets);
    // Started, the calendar's recovery rows keep their light session, and starting again (as a
    // plan edit does) rebuilds them with it: no duplicates, nothing treated as a user swap.
    const start = today();
    startProgram(r.programId, start);
    const recRows = () => listScheduled(start, addDays(start, 13)).filter((s) => s.program_id === r.programId && s.kind === 'active_recovery');
    expect(recRows()).toHaveLength(2);
    expect(recRows().every((s) => s.template_id === r.templateIds['active-recovery'])).toBe(true);
    startProgram(r.programId, start);
    expect(recRows().map((s) => s.template_id)).toEqual([r.templateIds['active-recovery'], r.templateIds['active-recovery']]);
  });

  it('maps a weekly plan onto the user’s week start', () => {
    const lookup = exerciseLookup();
    const draft = resolvePlan(getPremadePlan('ppl-3')!, PREMADE_SESSION_MAP, {}, lookup);
    // Monday, Wednesday, Friday; the week starts on Sunday, so they are days 1, 3 and 5.
    const r = savePlanCopy(draft, lookup, { weekStart: 6 });
    const p = getProgram(r.programId)!;
    expect(p.days.filter((d) => d.kind === 'workout').map((d) => d.dayIndex)).toEqual([1, 3, 5]);
    const mon = p.days.find((d) => d.dayIndex === 1)!;
    expect(getTemplate(mon.templateId!)!.sourceId).toBe('push-a');
  });

  it('saves rotations in cycle order and schedules them whatever the weekday', () => {
    const lookup = exerciseLookup();
    const plan = getPremadePlan('intermediate-hypertrophy')!;
    const draft = resolvePlan(plan, PREMADE_SESSION_MAP, {}, lookup);
    const r = savePlanCopy(draft, lookup, { weekStart: 3 });
    const p = getProgram(r.programId)!;
    expect(p.scheduleMode).toBe('rotation');
    expect(isRotation(p)).toBe(true);
    expect(p.cycleDays).toBe(plan.schedule.length);
    expect(p.lengthWeeks).toBe(cyclesFor(plan.lengthWeeks, plan.schedule.length, 'rotation'));
    const order = [...p.days].sort((x, y) => x.dayIndex - y.dayIndex).map((d) => (d.templateId ? getTemplate(d.templateId)!.sourceId : null));
    expect(order).toEqual(plan.schedule);

    const start = today();
    startProgram(r.programId, start);
    const rows = listScheduled(start, addDays(start, plan.schedule.length - 1));
    expect(rows.map((x) => x.kind)).toEqual(plan.schedule.map((s) => (s ? 'workout' : 'rest')));

    // Pausing and resuming carries on with the next day of the rotation.
    pauseProgram(r.programId);
    resumeTrainingPlan(r.programId, 0, start);
    const resumed = getProgram(r.programId)!;
    expect(resumed.status).toBe('active');
    expect(resumed.startDate! <= start).toBe(true);
  });

  it('saves generated plans from the builder', () => {
    const before = exerciseRows();
    const lookup = exerciseLookup();
    const draft = generatePlan({ daysPerWeek: 5, sessionMinutes: 60, goal: 'hypertrophy', level: 'advanced', equipment: 'gym', scheduleMode: 'rotation' }, lookup);
    const r = savePlanCopy(draft, lookup, { weekStart: 0 });
    const p = getProgram(r.programId)!;
    expect(p.sourceId).toBe('custom');
    expect(p.scheduleMode).toBe('rotation');
    expect(p.days.filter((d) => d.kind === 'workout')).toHaveLength(draft.cycle.filter(Boolean).length);
    expect(Object.keys(r.templateIds)).toHaveLength(new Set(draft.cycle.filter(Boolean)).size);
    for (const tid of Object.values(r.templateIds)) expect(getTemplate(tid)!.exercises.every((e) => !!e.slot)).toBe(true);
    expect(exerciseRows()).toBe(before);
  });

  it('saves the active-recovery day of a generated seven-day plan as active recovery', () => {
    const lookup = exerciseLookup();
    for (const scheduleMode of ['calendar', 'rotation'] as const) {
      const draft = generatePlan({ daysPerWeek: 7, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode }, lookup);
      const rec = draft.sessions.filter(isRecoverySession);
      expect(rec, scheduleMode).toHaveLength(1);
      const r = savePlanCopy(draft, lookup, { weekStart: 0 });
      const p = getProgram(r.programId)!;
      const recDays = p.days.filter((d) => d.kind === 'active_recovery');
      expect(recDays.length, scheduleMode).toBe(draft.cycle.filter((k) => k === rec[0]!.key).length);
      for (const d of recDays) {
        expect(d.templateId, scheduleMode).toBe(r.templateIds[rec[0]!.key]);
        expect(d.label).toBe(rec[0]!.name);
      }
      const hard = draft.cycle.filter((k) => k && k !== rec[0]!.key).length;
      expect(p.days.filter((d) => d.kind === 'workout'), scheduleMode).toHaveLength(hard);
      expect(listPrograms().find((x) => x.id === r.programId)!.workoutDays, scheduleMode).toBe(hard);
      // Its saved workout keeps a variation group of its own.
      expect(getTemplate(r.templateIds[rec[0]!.key]!)!.variantGroup ?? '').toMatch(/^active-recovery-[0-9a-f]{6}$/);
    }
  });
});

describe('saving premade workouts', () => {
  it('saves a single workout with its source, slots and a distinct name the second time', () => {
    const before = exerciseRows();
    const lookup = exerciseLookup();
    const s = getPremadeSession('push-a')!;
    const session = resolveStandalone(s, contextForPlan(s.equipment), lookup);
    const a = saveSessionCopy(session, lookup);
    const b = saveSessionCopy(session, lookup);
    expect(getTemplate(a)!.name).toBe('Push');
    expect(getTemplate(b)!.name).toBe('Push (2)');
    expect(getTemplate(a)!.sourceId).toBe('push-a');
    expect(getTemplate(a)!.folderId).toBeNull();
    expect(copiesOfSession('push-a').map((x) => x.id).sort()).toEqual([a, b].sort());
    expect(savedSources().sessions.has('push-a')).toBe(true);
    expect(exerciseRows()).toBe(before);
  });

  it('turns timed work into timed sets', () => {
    const lookup = exerciseLookup();
    const core = resolveStandalone(getPremadeSession('core')!, {}, lookup);
    const plank = toTemplateExercises(core, lookup).find((e) => e.exerciseId === 'plank')!;
    expect(plank.repMin).toBeNull();
    expect(plank.sets.every((x) => x.targetDurationSec === 45 && x.repMin == null)).toBe(true);
    const cardio = resolveStandalone(getPremadeSession('conditioning')!, {}, lookup);
    const row = toTemplateExercises(cardio, lookup)[0]!;
    expect(row.sets[0]!.targetDurationSec).toBe(600);
  });

  it('follows the equipment in the user’s profile', () => {
    updateProfile({ equipment_access: ['dumbbells'] });
    const ctx = userEquipmentContext();
    expect(ctx.available?.has('dumbbell')).toBe(true);
    expect(ctx.available?.has('barbell')).toBe(false);
    const lookup = exerciseLookup();
    const draft = resolvePlan(getPremadePlan('upper-lower-4')!, PREMADE_SESSION_MAP, ctx, lookup);
    for (const s of draft.sessions) for (const e of s.exercises) expect(ctx.available!.has(lookup(e.exerciseId)!.equipment), e.exerciseId).toBe(true);
  });

  it('builds unique names', () => {
    expect(uniqueName('Push A', new Set())).toBe('Push A');
    expect(uniqueName('Push A ', new Set(['Push A']))).toBe('Push A (2)');
    expect(uniqueName('Push A', new Set(['Push A', 'Push A (2)']))).toBe('Push A (3)');
  });
});
