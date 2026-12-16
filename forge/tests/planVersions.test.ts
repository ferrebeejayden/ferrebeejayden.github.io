/**
 * Switching a workout of an active plan to another version (1.5.1): the plan's days and the
 * coming planned days change; history, skipped and swapped days and the old saved workout don't.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, today, weekday } from '@/core/dates';
import { contextForPlan, resolvePlan, resolveStandalone } from '@/core/training/planResolve';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { getPremadePlan, getPremadeSession, PREMADE_SESSION_MAP } from '@/data/premade';
import { db } from '@/db/driver';
import { seedExercises } from '@/db/repos/exercises';
import { planWorkouts, sameDayGroup, switchPlanDay, switchPlanVersion, switchToSessionVersion, versionChoices, versionName, workoutDayGroups } from '@/db/repos/planVersions';
import { exerciseLookup, savePlanCopy } from '@/db/repos/premade';
import { getProgram, moveScheduled, saveProgram, skipScheduled, startProgram } from '@/db/repos/programs';
import { getTemplate, listTemplates } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

type Row = { id: string; date: string; template_id: string | null; status: string; program_day_id: string | null; original_date: string | null };
const rows = (programId: string) =>
  db().all<Row>(`SELECT id, date, template_id, status, program_day_id, original_date FROM scheduled_workouts WHERE program_id = ? AND deleted_at IS NULL ORDER BY date, created_at`, [programId]);
const dayTemplates = (programId: string) => new Map(getProgram(programId)!.days.map((d) => [d.id, d.templateId]));

let programId: string;
let lookup: ReturnType<typeof exerciseLookup>;
const start = today();
const cut = addDays(start, 8);

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  lookup = exerciseLookup();
  const draft = resolvePlan(getPremadePlan('ppl-6')!, PREMADE_SESSION_MAP, {}, lookup);
  programId = savePlanCopy(draft, lookup, { weekStart: 1 }).programId;
  startProgram(programId, start);
});

describe('the workouts of a plan', () => {
  it('lists each saved workout once with its days and coming dates', () => {
    const list = planWorkouts(programId);
    expect(list).toHaveLength(6);
    const push = list.find((w) => w.sourceId === 'push-a')!;
    expect(push.dayIds.length).toBeGreaterThanOrEqual(1);
    expect(push.upcoming).toBeGreaterThan(2);
    expect(push.next! >= start).toBe(true);
  });

  it('offers the other premade versions of the same kind, and the user’s saved versions', () => {
    const push = planWorkouts(programId).find((w) => w.sourceId === 'push-a')!;
    const choices = versionChoices(programId, push.templateId);
    expect(choices.premade.map((p) => p.id)).toEqual(expect.arrayContaining(['push-shoulders', 'push-triceps', 'push-chest']));
    expect(choices.premade.map((p) => p.id)).not.toContain('push-a');
    // Push B of the same plan is a saved version (same kind), marked as already in the plan.
    const pushB = choices.saved.find((s) => s.inPlan);
    expect(pushB).toBeTruthy();
  });
});

describe('switching a version', () => {
  it('changes the plan days and the coming planned days only', () => {
    const push = planWorkouts(programId).find((w) => w.sourceId === 'push-a')!;
    const old = push.templateId;
    const oldTemplate = getTemplate(old)!;
    const before = rows(programId);
    const holding = before.filter((r) => r.template_id === old);
    expect(holding.length).toBeGreaterThan(3);
    const after0 = holding.filter((r) => r.date >= cut);
    // History and choices the switch must leave alone: an earlier day (before the cut), a day
    // marked done, a skipped day; and a moved day that should follow the switch.
    const done = after0[0]!;
    const skipped = after0[1]!;
    const moved = after0[2]!;
    db().run(`UPDATE scheduled_workouts SET status = 'completed' WHERE id = ?`, [done.id]);
    skipScheduled(skipped.id);
    moveScheduled(moved.id, addDays(moved.date, 1));
    const other = before.filter((r) => r.template_id && r.template_id !== old);

    const premade = getPremadeSession('push-shoulders')!;
    const session = resolveStandalone(premade, contextForPlan(premade.equipment, {}), lookup);
    const res = switchToSessionVersion(programId, old, session, lookup, { label: 'Shoulders', from: cut })!;
    expect(res).toBeTruthy();
    const next = res.toTemplateId;
    expect(getTemplate(next)!.name).toBe(`${oldTemplate.name} · Shoulders`);
    expect(getTemplate(next)!.sourceId).toBe('push-shoulders');
    expect(getTemplate(next)!.variantGroup).toBe(oldTemplate.variantGroup);
    expect(getTemplate(next)!.folderId).toBe(oldTemplate.folderId);

    // The plan's days now use the new version.
    for (const id of push.dayIds) expect(dayTemplates(programId).get(id)).toBe(next);
    const now = new Map(rows(programId).map((r) => [r.id, r]));
    for (const r of holding) {
      const x = now.get(r.id)!;
      if (r.date < cut) expect(x.template_id, `${r.date} before the switch`).toBe(old);
      else if (r.id === done.id || r.id === skipped.id) expect(x.template_id).toBe(old);
      else expect(x.template_id, `${r.date}`).toBe(next);
    }
    expect(now.get(moved.id)!.original_date).toBe(moved.date);
    // Other workouts are untouched; the old saved workout is unchanged and still there.
    for (const r of other) expect(now.get(r.id)!.template_id).toBe(r.template_id);
    expect(getTemplate(old)).toEqual(oldTemplate);
    expect(res.rowIds.length).toBe(after0.length - 2);

    // A later plan edit keeps the switch (no duplicate days, nothing back to the old version).
    const p = getProgram(programId)!;
    saveProgram({ ...p });
    const kept = rows(programId).filter((r) => r.date >= cut && r.status === 'planned');
    expect(kept.filter((r) => r.template_id === old)).toHaveLength(0);
    expect(new Set(kept.map((r) => `${r.date}|${r.program_day_id}`)).size).toBe(kept.length);

    // Undo puts everything back and removes the saved workout made for it.
    res.undo();
    for (const id of push.dayIds) expect(dayTemplates(programId).get(id)).toBe(old);
    for (const r of rows(programId)) if (res.rowIds.includes(r.id)) expect(r.template_id).toBe(old);
    expect(getTemplate(next)).toBeNull();
    expect(listTemplates().some((t) => t.id === old)).toBe(true);
  });

  it('switches to one of the user’s saved workouts, on chosen days only', () => {
    const list = planWorkouts(programId);
    const pushA = list.find((w) => w.sourceId === 'push-a')!;
    const saved = versionChoices(programId, pushA.templateId).saved[0]!;
    const first = pushA.dayIds.slice(0, 1);
    const res = switchPlanVersion(programId, pushA.templateId, saved.id, { dayIds: first })!;
    expect(res.dayIds).toEqual(first);
    expect(res.created).toBeNull();
    for (const id of pushA.dayIds) expect(dayTemplates(programId).get(id)).toBe(first.includes(id) ? saved.id : pushA.templateId);
    res.undo();
    // Undo never deletes a workout the user already had.
    expect(getTemplate(saved.id)).not.toBeNull();
  });

  it('does nothing for the same workout, an unknown one, or one not in the plan', () => {
    const w = planWorkouts(programId)[0]!;
    expect(switchPlanVersion(programId, w.templateId, w.templateId)).toBeNull();
    expect(switchPlanVersion(programId, w.templateId, 'nope')).toBeNull();
    expect(switchPlanVersion(programId, 'not-in-plan', w.templateId)).toBeNull();
  });

  it('names the new saved workout after the old one and the version, never twice the same', () => {
    expect(versionName('Push A', 'Shoulders')).toBe('Push A · Shoulders');
    expect(versionName('Push A · Chest', 'Shoulders')).toBe('Push A · Shoulders');
  });
});

describe('one weekday from now on (1.6)', () => {
  /** Push A on two weekdays: Push B's plan day (and its calendar rows) use Push A too. */
  function pushTwice() {
    const list = planWorkouts(programId);
    const a = list.find((w) => w.sourceId === 'push-a')!;
    const b = list.find((w) => w.sourceId === 'push-b')!;
    db().run(`UPDATE program_days SET template_id = ? WHERE program_id = ? AND template_id = ?`, [a.templateId, programId, b.templateId]);
    db().run(`UPDATE scheduled_workouts SET template_id = ? WHERE program_id = ? AND template_id = ?`, [a.templateId, programId, b.templateId]);
    return { a: a.templateId, other: b.templateId };
  }

  it('groups a workout by the weekday it is planned on', () => {
    const { a } = pushTwice();
    const groups = workoutDayGroups(programId, a);
    expect(groups).toHaveLength(2);
    expect(new Set(groups.map((g) => g.weekday)).size).toBe(2);
    for (const g of groups) {
      const mine = rows(programId).filter((r) => r.program_day_id && g.dayIds.includes(r.program_day_id));
      expect(mine.length).toBeGreaterThan(0);
      // Every row of a group falls on its weekday.
      for (const r of mine) expect(weekday(r.date)).toBe(g.weekday);
      expect(g.upcoming).toBe(mine.filter((r) => r.date >= start && r.status === 'planned' && r.template_id === a).length);
    }
  });

  it('"Every <weekday>" switches that day only, every week, with undo', () => {
    const { a, other } = pushTwice();
    const [first, second] = workoutDayGroups(programId, a);
    const g = sameDayGroup(programId, second!.dayIds[0]!)!;
    expect(g).toMatchObject({ templateId: a, dayIndex: second!.dayIndex });

    const res = switchPlanDay(programId, second!.dayIds[0]!, other)!;
    expect(res).toBeTruthy();
    for (const id of second!.dayIds) expect(dayTemplates(programId).get(id)).toBe(other);
    for (const id of first!.dayIds) expect(dayTemplates(programId).get(id)).toBe(a);
    const after = rows(programId);
    for (const r of after.filter((x) => x.date >= start && x.status === 'planned' && x.program_day_id)) {
      if (second!.dayIds.includes(r.program_day_id!)) expect(r.template_id, r.date).toBe(other);
      if (first!.dayIds.includes(r.program_day_id!)) expect(r.template_id, r.date).toBe(a);
    }
    expect(res.rowIds.length).toBe(second!.upcoming);
    // Already that workout: nothing to do.
    expect(switchPlanDay(programId, second!.dayIds[0]!, other)).toBeNull();

    res.undo();
    for (const id of [...first!.dayIds, ...second!.dayIds]) expect(dayTemplates(programId).get(id)).toBe(a);
    expect(rows(programId).filter((r) => res.rowIds.includes(r.id)).every((r) => r.template_id === a)).toBe(true);
  });

  it('a day without a saved workout has no group', () => {
    const rest = getProgram(programId)!.days.find((d) => !d.templateId);
    if (rest) expect(sameDayGroup(programId, rest.id)).toBeNull();
    expect(sameDayGroup(programId, 'nope')).toBeNull();
  });
});
