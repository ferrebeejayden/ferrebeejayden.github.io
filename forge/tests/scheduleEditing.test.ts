/**
 * Scheduling (Phase 11), the pieces behind the screens: the plan editor's days (reorder, rest
 * days, duplicate, a second workout, day names), the missed-workout choices, and My training
 * plans' groups. "Today" is Wednesday 9 December 2026 (fake timers).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DayKey } from '@/core/dates';
import { saveCustomExercise } from '@/db/repos/exercises';
import {
  archiveProgram,
  getProgram,
  listPrograms,
  listScheduled,
  missedWorkouts,
  moveScheduled,
  pauseProgram,
  plansFor,
  saveProgram,
  scheduleWorkout,
  startProgram,
  type DayKind,
  type ProgramDay,
} from '@/db/repos/programs';
import { saveTemplate } from '@/db/repos/templates';
import { groupPlans, planWhere } from '@/features/training/planGroups';
import {
  copySlotTo,
  daysForSave,
  duplicateSlot,
  editSlots,
  fromSlots,
  moveSlot,
  removeEntry,
  removeSlot,
  setSlotKind,
  setSlotLabel,
  setWorkout,
  slotKind,
  slotTitle,
  toSlots,
} from '@/features/training/planEditor';
import { latestMissed, missedChoices, missedName, missedWhen } from '@/features/training/missed';

import { freshDb } from './helpers/db';

const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const THU = '2026-12-10';
const SAT = '2026-12-12';

const setToday = (d: DayKey) => {
  const [y, m, dd] = d.split('-').map(Number);
  vi.setSystemTime(new Date(y!, m! - 1, dd!, 12));
};

const day = (dayIndex: number, kind: DayKind, templateId: string | null = null, extra: Partial<ProgramDay> = {}): ProgramDay => ({
  id: `d${dayIndex}-${templateId ?? kind}`,
  dayIndex,
  week: null,
  kind,
  templateId,
  label: null,
  notes: null,
  ...extra,
});

const names: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs', run: 'Run' };
const nameOf = (id: string | null) => (id ? (names[id] ?? null) : null);

describe('plan editor days', () => {
  const week = () => [day(0, 'workout', 'push', { label: 'Heavy' }), day(1, 'workout', 'pull'), day(2, 'rest'), day(3, 'workout', 'legs'), day(5, 'cardio', null, { label: 'Zone 2' })];

  it('groups days into slots and back, empty days included', () => {
    const slots = toSlots(week(), 7);
    expect(slots).toHaveLength(7);
    expect(slots[4]).toEqual([]);
    expect(slotKind(slots[4]!)).toBe('rest');
    expect(fromSlots(slots).map((d) => d.id)).toEqual(week().map((d) => d.id));
    // Week-specific entries are not part of the usual days.
    expect(toSlots([...week(), day(0, 'rest', null, { week: 4, id: 'w4' })], 7)[0]!.map((d) => d.id)).toEqual(['d0-push']);
  });

  it('reorders days: ids stay, the day moves', () => {
    const moved = editSlots(week(), 7, (s) => moveSlot(s, 0, 2));
    const byId = new Map(moved.map((d) => [d.id, d.dayIndex]));
    expect(byId.get('d0-push')).toBe(2);
    expect(byId.get('d1-pull')).toBe(0);
    expect(byId.get('d2-rest')).toBe(1);
    expect(byId.get('d3-legs')).toBe(3);
  });

  it('turns a day into a rest day and back, keeping its first id and name', () => {
    const slots = toSlots(week(), 7);
    const rest = setSlotKind(slots[0]!, 'rest', 0);
    expect(rest).toEqual([{ ...slots[0]![0]!, kind: 'rest', templateId: null }]);
    const work = setSlotKind(rest, 'workout', 0);
    expect(work[0]).toMatchObject({ id: 'd0-push', kind: 'workout', templateId: null, label: 'Heavy' });
    // Already a workout day: unchanged.
    expect(setSlotKind(slots[1]!, 'workout', 1)).toBe(slots[1]);
    // An empty day gets an entry.
    expect(setSlotKind([], 'cardio', 4)).toMatchObject([{ dayIndex: 4, kind: 'cardio' }]);
  });

  it('adds a second workout, replaces one and removes one', () => {
    let s = toSlots(week(), 7)[0]!;
    s = setWorkout(s, 'run', 0);
    expect(s.map((d) => d.templateId)).toEqual(['push', 'run']);
    expect(s[1]).toMatchObject({ kind: 'workout', dayIndex: 0, week: null });
    expect(slotTitle(s, nameOf)).toBe('Push + Run');
    s = setWorkout(s, 'legs', 0, 'd0-push');
    expect(s.map((d) => [d.id, d.templateId])).toEqual([
      ['d0-push', 'legs'],
      [s[1]!.id, 'run'],
    ]);
    // Removing the first keeps the day's name on the next one.
    s = removeEntry(s, 'd0-push', 0);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ templateId: 'run', label: 'Heavy' });
    // Removing the last leaves a rest day.
    expect(removeEntry(s, s[0]!.id, 0)).toMatchObject([{ kind: 'rest', templateId: null }]);
  });

  it('a workout picked for a rest day or an unchosen workout fills it instead of adding one', () => {
    const slots = toSlots(week(), 7);
    expect(setWorkout(slots[2]!, 'push', 2)).toEqual([{ ...slots[2]![0]!, kind: 'workout', templateId: 'push' }]);
    const unchosen = setSlotKind(slots[2]!, 'workout', 2);
    expect(setWorkout(unchosen, 'legs', 2)).toHaveLength(1);
    expect(slotTitle(unchosen, nameOf)).toBe('Choose a workout');
  });

  it('names a day', () => {
    const s = setSlotLabel(toSlots(week(), 7)[1]!, 'Back day', 1);
    expect(s[0]!.label).toBe('Back day');
    expect(setSlotLabel(s, '  ', 1)[0]!.label).toBeNull();
    expect(setSlotLabel([], 'Walk', 4)).toMatchObject([{ kind: 'rest', label: 'Walk', dayIndex: 4 }]);
    expect(slotTitle(toSlots(week(), 7)[5]!, nameOf)).toBe('Zone 2');
  });

  it('duplicates a rotation day after itself, with new ids', () => {
    const slots = toSlots([day(0, 'workout', 'push'), day(1, 'workout', 'pull'), day(2, 'rest')], 3);
    const out = fromSlots(duplicateSlot(slots, 0));
    expect(out.map((d) => [d.dayIndex, d.templateId ?? d.kind])).toEqual([
      [0, 'push'],
      [1, 'push'],
      [2, 'pull'],
      [3, 'rest'],
    ]);
    expect(out[1]!.id).not.toBe('d0-push');
    expect(fromSlots(removeSlot(slots, 0)).map((d) => [d.dayIndex, d.templateId ?? d.kind])).toEqual([
      [0, 'pull'],
      [1, 'rest'],
    ]);
  });

  it('copies a weekday onto another, replacing what it planned', () => {
    const out = fromSlots(copySlotTo(toSlots(week(), 7), 0, 3));
    expect(out.filter((d) => d.dayIndex === 3).map((d) => [d.templateId, d.label])).toEqual([['push', 'Heavy']]);
    expect(out.find((d) => d.dayIndex === 3)!.id).not.toBe('d0-push');
    expect(out.some((d) => d.id === 'd3-legs')).toBe(false);
  });

  it('saves every day of the cycle: empty days become rest days, days past the end are left out', () => {
    const saved = daysForSave([...week(), day(9, 'workout', 'push')], 7);
    expect(saved.map((d) => d.dayIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(saved.filter((d) => d.dayIndex === 4)).toMatchObject([{ kind: 'rest' }]);
    expect(saved.find((d) => d.dayIndex === 0)!.id).toBe('d0-push');
  });
});

describe('editing an active plan from the editor', () => {
  let push: string;
  let pull: string;
  let legs: string;
  let run: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setToday(WED);
    await freshDb();
    const ex = saveCustomExercise({ name: 'Leg Press', primary: ['quads'], equipment: 'machine_plate' });
    const mk = (name: string) =>
      saveTemplate({ name, folderId: null, notes: null, warmupNotes: null, color: null, exercises: [{ id: `${name}-e`, exerciseId: ex, name: 'Leg Press', supersetGroup: null, repMin: 8, repMax: 12, targetRir: 2, restSec: 120, loadType: null, progression: 'double', notes: null, alternatives: [], sets: [] }] });
    push = mk('Push');
    pull = mk('Pull');
    legs = mk('Legs');
    run = mk('Run');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const plan = () =>
    saveProgram({
      name: 'PPL',
      description: null,
      goal: null,
      notes: null,
      lengthWeeks: 4,
      cycleDays: 7,
      scheduleMode: 'calendar',
      days: [day(0, 'workout', push), day(1, 'workout', pull), day(2, 'workout', legs), day(3, 'workout', push), day(4, 'workout', pull), day(5, 'rest'), day(6, 'rest')],
      blocks: [],
    });

  /** What the editor's Save does with its days. */
  const editorSave = (id: string, fn: Parameters<typeof editSlots>[2], meta?: object) => {
    const p = getProgram(id)!;
    const days = daysForSave(editSlots(p.days.filter((d) => d.week == null), p.cycleDays, fn), p.cycleDays);
    saveProgram({ ...p, days: [...days, ...p.days.filter((d) => d.week != null)], meta: { ...p.meta, ...meta } });
  };

  it('reordering days and adding a second workout keeps a workout the user moved', () => {
    const id = plan();
    startProgram(id, MON, { from: WED });
    const thu = listScheduled(THU, THU)[0]!;
    moveScheduled(thu.id, SAT);
    // Swap Thursday and Friday, and add a run to Friday.
    editorSave(id, (s) => moveSlot(s, 3, 4).map((x, i) => (i === 4 ? setWorkout(x, run, 4) : x)));
    // Saturday holds the moved Push (and the plan's rest day).
    const sat = listScheduled(SAT, SAT).filter((r) => r.kind === 'workout');
    expect(sat).toMatchObject([{ id: thu.id, template_id: push, original_date: THU }]);
    expect(plansFor(THU).map((r) => r.template_id)).toEqual([pull]);
    expect(plansFor('2026-12-11').map((r) => r.template_id)).toEqual([push, run]);
    // Next week follows the new order.
    expect(plansFor('2026-12-18').map((r) => r.template_id)).toEqual([push, run]);
  });

  it('keeps the plan’s other settings when the miss setting is saved', () => {
    const id = saveProgram({
      name: 'Rot',
      description: null,
      goal: null,
      notes: null,
      lengthWeeks: 2,
      cycleDays: 3,
      scheduleMode: 'rotation',
      meta: { split: 'Push / pull / legs', level: 'beginner' },
      days: [day(0, 'workout', push), day(1, 'workout', pull), day(2, 'rest')],
      blocks: [],
    });
    startProgram(id, WED);
    const run1 = getProgram(id)!.meta!.runStartedAt;
    editorSave(id, (s) => s, { advance: 'on_complete' });
    expect(getProgram(id)!.meta).toEqual({ split: 'Push / pull / legs', level: 'beginner', advance: 'on_complete', runStartedAt: run1 });
  });

  it('missed choices: three for a plan workout, two for a one-off; undo restores', () => {
    setToday('2026-11-30');
    const id = plan();
    startProgram(id, '2026-11-30');
    setToday(WED);
    const missed = missedWorkouts(WED);
    const tue = missed[0]!;
    expect(missedName(tue)).toBe('Pull');
    expect(missedWhen(tue, WED)).toBe('Planned yesterday');
    expect(missedWhen({ date: MON }, WED)).toBe('Planned 2 days ago');
    expect(missedWhen({ date: '2026-11-24' }, WED)).toMatch(/^Planned [A-Z][a-z]{2}, /);
    const choices = missedChoices(tue, WED);
    expect(choices.map((c) => c.key)).toEqual(['today', 'skip', 'shift']);
    expect(choices[2]!.detail).toBe('Pull today, every later workout 1 day later');
    const undo = choices[0]!.run();
    expect(plansFor(WED).map((r) => r.id)).toContain(tue.id);
    undo();
    expect(listScheduled(TUE, TUE).map((r) => r.id)).toContain(tue.id);

    const one = scheduleWorkout({ date: MON, templateId: legs });
    const oneOff = missedWorkouts(WED).find((m) => m.id === one)!;
    expect(missedChoices(oneOff, WED).map((c) => c.key)).toEqual(['today', 'skip']);
    expect(latestMissed(missedWorkouts(WED), new Set([tue.id]))?.id).not.toBe(tue.id);
    expect(latestMissed([], new Set())).toBeNull();
    pauseProgram(id);
  });

  it('a missed workout the plan has already come back round to is not offered', () => {
    setToday('2026-11-30');
    const id = plan();
    startProgram(id, '2026-11-30');
    setToday(WED);
    // Nothing logged since Mon Nov 30. Last week's Push, Pull and Legs have all come round again
    // (Legs is today), so only this week's Mon Push and Tue Pull are still worth catching up.
    expect(missedWorkouts(WED).map((m) => [m.date, missedName(m)])).toEqual([
      [TUE, 'Pull'],
      [MON, 'Push'],
    ]);
    // The day before, Legs from Wed Dec 2 hadn't come round yet.
    expect(missedWorkouts(TUE).map((m) => missedName(m))).toContain('Legs');
    pauseProgram(id);
  });
});

describe('My training plans', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setToday(WED);
    await freshDb();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('groups plans as active, paused, drafts, completed, archived', () => {
    const groups = groupPlans([
      { id: 'a', status: 'paused' as const, archivedAt: null },
      { id: 'b', status: 'active' as const, archivedAt: null },
      { id: 'c', status: 'draft' as const, archivedAt: 5 },
      { id: 'd', status: 'completed' as const },
      { id: 'e', status: 'draft' as const, archivedAt: null },
    ]);
    expect(groups.map((g) => [g.key, g.title, g.plans.map((p) => p.id)])).toEqual([
      ['active', 'Active', ['b']],
      ['paused', 'Paused', ['a']],
      ['draft', 'Drafts', ['e']],
      ['completed', 'Completed', ['d']],
      ['archived', 'Archived', ['c']],
    ]);
    expect(groupPlans([])).toEqual([]);
  });

  it('says where each plan stands', () => {
    const base = { cycleDays: 7, lengthWeeks: 8, scheduleMode: 'calendar' as const };
    expect(planWhere({ ...base, status: 'draft', startDate: null }, WED)).toBe('Not started · 8 weeks');
    expect(planWhere({ ...base, status: 'active', startDate: '2026-11-30' }, WED)).toBe('Week 2 of 8');
    expect(planWhere({ ...base, status: 'active', startDate: '2026-12-14' }, WED)).toMatch(/^Starts /);
    expect(planWhere({ ...base, status: 'active', startDate: '2026-01-05' }, WED)).toBe('Finished · mark it complete');
    expect(planWhere({ ...base, status: 'paused', startDate: '2026-11-30' }, WED)).toBe('Paused · 8 weeks');
    expect(planWhere({ ...base, cycleDays: 4, scheduleMode: 'rotation', lengthWeeks: 1, status: 'completed', startDate: null }, WED)).toBe('Completed · 1 cycle');
  });

  it('lists archived plans only when asked, and they group as archived', () => {
    const mk = (name: string) =>
      saveProgram({ name, description: null, goal: null, notes: null, lengthWeeks: 2, cycleDays: 7, days: [day(0, 'workout', 'x')], blocks: [] });
    const a = mk('A');
    mk('B');
    archiveProgram(a);
    expect(listPrograms().map((p) => p.name)).toEqual(['B']);
    const all = listPrograms({ includeArchived: true });
    expect(groupPlans(all).map((g) => [g.key, g.plans.map((p) => p.name)])).toEqual([
      ['draft', ['B']],
      ['archived', ['A']],
    ]);
  });
});
