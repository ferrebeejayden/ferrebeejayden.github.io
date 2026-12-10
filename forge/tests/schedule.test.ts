/**
 * Scheduling (Phase 11): plan edits keep the user's moves and swaps, the rescheduled state,
 * missed workouts and their three choices (with undo), rotations that wait for you, several
 * workouts on a day, and managing plans (archive, duplicate, switch). "Today" is fixed with fake
 * timers: Wednesday 9 December 2026 unless a test moves it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import { dayStatus, isMissed, plannedCompletion, weeklyStreaks } from '@/core/training/stats';
import { emptyDraft } from '@/core/workout';
import { db } from '@/db/driver';
import { saveCustomExercise } from '@/db/repos/exercises';
import {
  activeProgram,
  advanceOf,
  archiveProgram,
  calendarRange,
  dismissedMissed,
  dismissMissed,
  doMissedToday,
  duplicateProgram,
  getProgram,
  listPrograms,
  listScheduled,
  missedWorkouts,
  moveScheduled,
  pauseProgram,
  planFor,
  plansFor,
  programDaysFor,
  programPosition,
  renameProgram,
  rollActivePlan,
  rollRotation,
  saveProgram,
  scheduleWorkout,
  shiftDaysFor,
  shiftPlanFrom,
  skipMissed,
  skipScheduled,
  startProgram,
  unarchiveProgram,
  type DayKind,
  type Program,
  type ProgramDay,
  type ScheduledWorkout,
} from '@/db/repos/programs';
import { saveWorkout } from '@/db/repos/sessions';
import { saveTemplate } from '@/db/repos/templates';
import { changeToday, resolveToday, todayPlans } from '@/features/home/todayPlan';
import { planStrip, stripSummary } from '@/features/training/planWeek';

import { freshDb } from './helpers/db';

// 2026-12-07 is a Monday.
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const SAT = '2026-12-12';
const SUN = '2026-12-13';

/** Sets "now" to noon (local time) on a day. */
const setToday = (d: DayKey) => {
  const [y, m, dd] = d.split('-').map(Number);
  vi.setSystemTime(new Date(y!, m! - 1, dd!, 12));
};

let push: string;
let pull: string;
let legs: string;
let abs: string;
let pushB: string;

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
  abs = mk('Abs');
  pushB = mk('Push B');
});

afterEach(() => {
  vi.useRealTimers();
});

const day = (dayIndex: number, kind: DayKind, templateId: string | null = null, extra: Partial<ProgramDay> = {}): ProgramDay => ({
  id: `new-${dayIndex}-${templateId ?? kind}`,
  dayIndex,
  week: null,
  kind,
  templateId,
  label: null,
  notes: null,
  ...extra,
});

/** Mon Push, Tue Pull, Wed Legs, Thu Push, Fri Pull, weekend rest. */
function weeklyPlan(lengthWeeks = 4): string {
  return saveProgram({
    name: 'PPL',
    description: null,
    goal: null,
    notes: null,
    lengthWeeks,
    cycleDays: 7,
    scheduleMode: 'calendar',
    days: [day(0, 'workout', push), day(1, 'workout', pull), day(2, 'workout', legs), day(3, 'workout', push), day(4, 'workout', pull), day(5, 'rest'), day(6, 'rest')],
    blocks: [],
  });
}

/** Push, Pull, Legs, Rest repeating. */
function rotationPlan(advance: 'by_date' | 'on_complete', lengthWeeks = 4): string {
  return saveProgram({
    name: `Rotation ${advance}`,
    description: null,
    goal: null,
    notes: null,
    lengthWeeks,
    cycleDays: 4,
    scheduleMode: 'rotation',
    meta: { advance },
    days: [day(0, 'workout', push), day(1, 'workout', pull), day(2, 'workout', legs), day(3, 'rest')],
    blocks: [],
  });
}

/** Saves the plan again exactly as it is (what the editor does on Save). */
function resave(id: string, change: (p: Program) => Partial<Program> = () => ({})) {
  const p = getProgram(id)!;
  saveProgram({ ...p, ...change(p) });
}

const rowsOn = (d: DayKey) => listScheduled(d, d);
const workoutsOn = (d: DayKey) => rowsOn(d).filter((r) => r.kind === 'workout');
const status = (d: DayKey) => calendarRange(d, d)[0]!.status;
const complete = (r: ScheduledWorkout) => db().run(`UPDATE scheduled_workouts SET status = 'completed' WHERE id = ?`, [r.id]);
const logSession = (date: DayKey) =>
  db().run(`INSERT INTO workout_sessions (id, name, started_at, date, created_at, updated_at) VALUES (?, 'Workout', ?, ?, 0, 0)`, [`s-${date}-${Math.random()}`, new Date(`${date}T10:00:00`).getTime(), date]);

describe('plan edits keep what the user changed', () => {
  it('keeps moved, swapped, one-off and completed rows and rebuilds only the rest', () => {
    const id = weeklyPlan();
    startProgram(id, MON, { from: WED });
    const thuPush = workoutsOn(THU)[0]!;
    moveScheduled(thuPush.id, SAT);
    changeToday(FRI, { kind: 'template', templateId: abs });
    const swapped = workoutsOn(FRI)[0]!;
    const oneOff = scheduleWorkout({ date: SUN, templateId: legs });
    complete(workoutsOn(WED)[0]!);

    resave(id);

    // The move survived: nothing came back on Thursday, the workout is still on Saturday.
    expect(workoutsOn(THU)).toHaveLength(0);
    expect(workoutsOn(SAT)).toMatchObject([{ id: thuPush.id, template_id: push, original_date: THU }]);
    // The swap survived and no second Pull was added on Friday.
    expect(workoutsOn(FRI)).toMatchObject([{ id: swapped.id, template_id: abs }]);
    // The one-off and today's completed workout are untouched; no planned copy next to it.
    expect(workoutsOn(SUN).map((r) => r.id)).toEqual([oneOff]);
    expect(workoutsOn(WED)).toMatchObject([{ status: 'completed', template_id: legs }]);
    // Untouched days are rebuilt as before.
    expect(workoutsOn(addDays(MON, 7))).toMatchObject([{ template_id: push, status: 'planned' }]);
    // Never two rows for the same plan day on the same date.
    const keys = listScheduled(MON, addDays(MON, 27))
      .filter((r) => r.program_id)
      .map((r) => `${r.original_date ?? r.date}|${r.program_week}|${r.program_day_id}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a moved workout follows a replaced workout in the plan; untouched days are rebuilt', () => {
    const id = weeklyPlan();
    startProgram(id, MON, { from: WED });
    const thuPush = workoutsOn(THU)[0]!;
    moveScheduled(thuPush.id, SAT);
    resave(id, (p) => ({ days: p.days.map((d) => (d.dayIndex === 3 ? { ...d, templateId: pushB } : d)) }));
    expect(workoutsOn(SAT)).toMatchObject([{ id: thuPush.id, template_id: pushB, original_date: THU }]);
    expect(workoutsOn(addDays(THU, 7))).toMatchObject([{ template_id: pushB }]);
    // Monday's Push (another day of the plan) is unchanged.
    expect(workoutsOn(addDays(MON, 7))).toMatchObject([{ template_id: push }]);
  });

  it('keeps shifted days when the plan is saved', () => {
    const id = weeklyPlan();
    startProgram(id, MON, { from: WED });
    shiftPlanFrom(workoutsOn(WED)[0]!.id, THU);
    resave(id);
    expect(workoutsOn(WED)).toHaveLength(0);
    expect(workoutsOn(THU)).toMatchObject([{ template_id: legs, original_date: WED }]);
  });

  it('keeps day ids across edits so scheduled rows still point at them', () => {
    const id = weeklyPlan();
    const before = getProgram(id)!.days.map((d) => d.id);
    resave(id, (p) => ({ name: 'PPL 2', days: p.days }));
    expect(getProgram(id)!.days.map((d) => d.id)).toEqual(before);
  });
});

describe('rescheduled days', () => {
  it('shows a moved workout as rescheduled on its new day, and nothing on the old one', () => {
    const id = weeklyPlan();
    startProgram(id, MON, { from: WED });
    const thu = workoutsOn(THU)[0]!;
    const undo = moveScheduled(thu.id, SAT);
    expect(status(THU)).toBe('none');
    expect(status(SAT)).toBe('rescheduled');
    const strip = planStrip(calendarRange(MON, SUN), WED, getProgram(id)!);
    expect(strip.days[5]).toMatchObject({ state: 'rescheduled', rescheduled: true, movedFrom: THU, title: 'Push' });
    expect(stripSummary({ days: [strip.days[5]!] })).toBe('Sat, Push, rescheduled.');
    expect(strip.next?.date).toBe(WED);
    undo();
    expect(status(THU)).toBe('planned');
    expect(workoutsOn(THU)[0]!.original_date).toBeNull();
  });

  it('moving back to the first day clears it; a moved workout that is done shows done', () => {
    const r = scheduleWorkout({ date: THU, templateId: push });
    moveScheduled(r, FRI);
    moveScheduled(r, SAT);
    expect(workoutsOn(SAT)[0]!.original_date).toBe(THU);
    moveScheduled(r, THU);
    expect(workoutsOn(THU)[0]!.original_date).toBeNull();
    moveScheduled(r, WED);
    expect(status(WED)).toBe('rescheduled');
    expect(planStrip(calendarRange(WED, WED), WED, { startDate: null, cycleDays: 7, lengthWeeks: 1 }).days[0]).toMatchObject({ state: 'today', rescheduled: true });
    complete(workoutsOn(WED)[0]!);
    expect(status(WED)).toBe('completed');
  });

  it('dayStatus: rescheduled only for workouts still to do', () => {
    const plan = { date: THU, kind: 'workout' as const, status: 'planned' as const, rescheduled: true };
    expect(dayStatus(THU, WED, plan, false, false)).toBe('rescheduled');
    expect(dayStatus(THU, WED, { ...plan, rescheduled: false }, false, false)).toBe('planned');
    // Its new day passed without it: missed.
    expect(dayStatus(TUE, WED, { ...plan, date: TUE }, false, false)).toBe('missed');
    expect(dayStatus(THU, WED, { ...plan, kind: 'rest' }, false, false)).toBe('rest');
  });
});

describe('missed workouts', () => {
  /** A plan started on Monday 30 November, with today Wednesday 9 December. */
  function pastPlan(): string {
    setToday('2026-11-30');
    const id = weeklyPlan();
    startProgram(id, '2026-11-30');
    setToday(WED);
    return id;
  }

  it('finds planned workouts whose day passed; rest days never count', () => {
    pastPlan();
    logSession(MON);
    const missed = missedWorkouts(WED);
    // Newest first: Tuesday's Pull; Monday has a logged workout, so it counts as done.
    expect(missed[0]).toMatchObject({ date: TUE, template_name: 'Pull', program_name: 'PPL' });
    expect(missed.map((m) => m.date)).not.toContain(MON);
    expect(missed.every((m) => m.kind === 'workout')).toBe(true);
    // Last weekend's rest days are rest, not missed.
    expect(status('2026-12-05')).toBe('rest');
    expect(status('2026-12-06')).toBe('rest');
    expect(missed.map((m) => m.date)).not.toContain('2026-12-05');
    expect(isMissed({ date: TUE, kind: 'rest', status: 'planned' }, WED)).toBe(false);
    expect(isMissed({ date: TUE, kind: 'cardio', status: 'planned' }, WED)).toBe(false);
    expect(isMissed({ date: TUE, kind: 'workout', status: 'skipped' }, WED)).toBe(false);
    expect(isMissed({ date: TUE, kind: 'workout', status: 'planned' }, WED)).toBe(true);
    expect(isMissed({ date: WED, kind: 'workout', status: 'planned' }, WED)).toBe(false);
  });

  it('leaves out paused plans and workouts older than two weeks', () => {
    const id = pastPlan();
    expect(missedWorkouts(WED).length).toBeGreaterThan(0);
    expect(missedWorkouts('2027-02-01')).toHaveLength(0);
    pauseProgram(id);
    expect(missedWorkouts(WED)).toHaveLength(0);
  });

  it('"Do it today" moves it to today (rescheduled), and undo puts it back', () => {
    pastPlan();
    const tue = workoutsOn(TUE)[0]!;
    const undo = doMissedToday(tue.id, WED);
    expect(workoutsOn(WED).map((r) => r.id)).toContain(tue.id);
    expect(workoutsOn(WED).find((r) => r.id === tue.id)!.original_date).toBe(TUE);
    expect(missedWorkouts(WED).map((m) => m.id)).not.toContain(tue.id);
    expect(status(TUE)).toBe('none');
    undo();
    expect(workoutsOn(TUE)).toMatchObject([{ id: tue.id, original_date: null }]);
    expect(missedWorkouts(WED)[0]!.id).toBe(tue.id);
  });

  it('"Skip it" marks it skipped and the plan carries on; undo un-skips', () => {
    pastPlan();
    const tue = workoutsOn(TUE)[0]!;
    const wedBefore = workoutsOn(WED)[0]!;
    const undo = skipMissed(tue.id);
    expect(workoutsOn(TUE)[0]!.status).toBe('skipped');
    expect(workoutsOn(WED)[0]).toMatchObject({ id: wedBefore.id, template_id: legs });
    expect(missedWorkouts(WED).map((m) => m.id)).not.toContain(tue.id);
    undo();
    expect(workoutsOn(TUE)[0]!.status).toBe('planned');
  });

  it('"Shift my plan" moves it and every later planned day by the same amount; undo restores', () => {
    const id = pastPlan();
    const tue = workoutsOn(TUE)[0]!;
    const before = listScheduled(TUE, addDays(MON, 27)).filter((r) => r.program_id === id);
    expect(shiftDaysFor(tue, WED)).toBe(1);
    const undo = shiftPlanFrom(tue.id, WED)!;
    expect(workoutsOn(WED)[0]).toMatchObject({ id: tue.id, template_id: pull, original_date: TUE });
    expect(workoutsOn(THU)[0]).toMatchObject({ template_id: legs, original_date: WED });
    expect(workoutsOn(TUE)).toHaveLength(0);
    // Completed days before it stay where they are.
    undo();
    const after = listScheduled(TUE, addDays(MON, 27)).filter((r) => r.program_id === id);
    expect(after.map((r) => [r.id, r.date, r.original_date])).toEqual(before.map((r) => [r.id, r.date, r.original_date ?? null]));
    // A one-off workout has no plan to shift.
    const one = scheduleWorkout({ date: TUE, templateId: abs });
    expect(shiftPlanFrom(one, WED)).toBeNull();
    expect(shiftDaysFor({ program_id: id, date: WED }, WED)).toBeNull();
  });

  it('a dismissed missed workout stays dismissed (undo brings it back)', () => {
    pastPlan();
    const tue = workoutsOn(TUE)[0]!;
    const undo = dismissMissed(tue.id);
    expect(dismissedMissed().has(tue.id)).toBe(true);
    undo();
    expect(dismissedMissed().has(tue.id)).toBe(false);
  });
});

describe('rotation that waits for you', () => {
  function startedMonday(advance: 'by_date' | 'on_complete'): string {
    setToday(MON);
    const id = rotationPlan(advance);
    startProgram(id, MON);
    return id;
  }

  /** Finishes the plan's workout on `date` as the app does (through saveWorkout). */
  function finish(date: DayKey) {
    const row = workoutsOn(date)[0]!;
    setToday(date);
    saveWorkout({ ...emptyDraft(row.template_name ?? 'Workout', new Date(`${date}T10:00:00`).getTime()), templateId: row.template_id, scheduledId: row.id, programId: row.program_id });
  }

  it('is a setting of rotations only; existing plans keep the calendar', () => {
    const id = rotationPlan('on_complete');
    expect(advanceOf(getProgram(id)!)).toBe('on_complete');
    expect(advanceOf({ cycleDays: 7, scheduleMode: 'calendar', meta: { advance: 'on_complete' } })).toBe('by_date');
    expect(advanceOf({ cycleDays: 4, scheduleMode: 'rotation', meta: {} })).toBe('by_date');
  });

  it('a missed workout waits: the next one is always the one after the last done', () => {
    const id = startedMonday('on_complete');
    finish(MON);
    const pullRow = workoutsOn(TUE)[0]!;
    setToday(WED);
    expect(rollActivePlan(WED)).toBe(true);
    // Pull is today, then Legs, rest, Push: the plan's spacing is kept.
    expect(workoutsOn(WED)).toMatchObject([{ id: pullRow.id, template_id: pull, original_date: null }]);
    expect(workoutsOn(THU)[0]!.template_id).toBe(legs);
    expect(rowsOn(FRI)).toMatchObject([{ kind: 'rest' }]);
    expect(workoutsOn(SAT)[0]!.template_id).toBe(push);
    expect(workoutsOn(TUE)).toHaveLength(0);
    const p = getProgram(id)!;
    expect(p.startDate).toBe(TUE);
    expect(programPosition(p, WED)).toEqual({ week: 1, dayIndex: 1 });
    // Monday's completed workout stays where it was, and nothing is missed.
    expect(workoutsOn(MON)[0]!.status).toBe('completed');
    expect(missedWorkouts(WED)).toHaveLength(0);
    // Idempotent.
    expect(rollRotation(id, WED)).toBe(false);
  });

  it('rest days pass with the calendar; doing or skipping a workout moves on to the next', () => {
    startedMonday('on_complete');
    finish(MON);
    finish(TUE);
    finish(WED);
    // Thursday is the rest day; Friday, Push is right on time.
    setToday(FRI);
    expect(rollActivePlan(FRI)).toBe(false);
    expect(workoutsOn(FRI)[0]!.template_id).toBe(push);
    // Skipping today's Push: Pull follows tomorrow, as planned.
    skipScheduled(workoutsOn(FRI)[0]!.id);
    expect(workoutsOn(SAT)[0]!.template_id).toBe(pull);
    // Saturday's Pull is missed; on Monday it waits for you.
    setToday('2026-12-14');
    expect(rollActivePlan('2026-12-14')).toBe(true);
    expect(workoutsOn('2026-12-14')[0]!.template_id).toBe(pull);
    expect(workoutsOn('2026-12-15')[0]!.template_id).toBe(legs);
  });

  it('keeps a workout the user moved on its day', () => {
    startedMonday('on_complete');
    finish(MON);
    const legsRow = workoutsOn(WED)[0]!;
    moveScheduled(legsRow.id, SAT);
    setToday(WED);
    rollActivePlan(WED);
    // Legs' place in the plan is now Thursday, but the user put it on Saturday.
    expect(workoutsOn(SAT).find((r) => r.id === legsRow.id)).toMatchObject({ original_date: THU });
    expect(workoutsOn(THU)).toHaveLength(0);
  });

  it('"Keep the calendar" plans never move', () => {
    startedMonday('by_date');
    finish(MON);
    setToday(WED);
    expect(rollActivePlan(WED)).toBe(false);
    expect(missedWorkouts(WED)[0]).toMatchObject({ date: TUE, template_id: pull });
  });

  it('a restart starts a new run: older workouts no longer count', () => {
    const id = startedMonday('on_complete');
    finish(MON);
    finish(TUE);
    setToday(WED);
    startProgram(id, WED);
    expect(workoutsOn(WED)[0]!.template_id).toBe(push);
    expect(rollActivePlan(WED)).toBe(false);
    expect(getProgram(id)!.startDate).toBe(WED);
  });
});

describe('several workouts on one day', () => {
  function twoOnMonday(): string {
    setToday(MON);
    const id = saveProgram({
      name: 'Two a day',
      description: null,
      goal: null,
      notes: null,
      lengthWeeks: 2,
      cycleDays: 7,
      scheduleMode: 'calendar',
      days: [day(0, 'workout', push), day(0, 'workout', abs), day(1, 'rest'), day(2, 'workout', legs), day(3, 'rest'), day(4, 'rest'), day(5, 'rest'), day(6, 'rest')],
      blocks: [],
    });
    startProgram(id, MON);
    return id;
  }

  it('plan days hold several workouts, in order', () => {
    const id = twoOnMonday();
    const p = getProgram(id)!;
    expect(programDaysFor(p, 1, 0).map((d) => d.templateId)).toEqual([push, abs]);
    expect(workoutsOn(MON).map((r) => r.template_id)).toEqual([push, abs]);
    expect(listPrograms().find((x) => x.id === id)!.workoutDays).toBe(2);
    // Reordering the day's workouts in the editor keeps the new order.
    resave(id, (pp) => ({ days: [pp.days[1]!, pp.days[0]!, ...pp.days.slice(2)] }));
    expect(programDaysFor(getProgram(id)!, 1, 0).map((d) => d.templateId)).toEqual([abs, push]);
  });

  it('today shows the first unfinished workout and how many more are left', () => {
    twoOnMonday();
    let today = todayPlans(MON);
    expect(today.current?.template_id).toBe(push);
    expect(today.more.map((r) => r.template_id)).toEqual([abs]);
    expect(today.doneEarlier).toBe(false);
    complete(workoutsOn(MON)[0]!);
    logSession(MON);
    today = todayPlans(MON);
    expect(planFor(MON)?.template_id).toBe(abs);
    expect(today.current?.template_id).toBe(abs);
    expect(today.more).toHaveLength(0);
    expect(today.doneEarlier).toBe(true);
    expect(resolveToday({ hasDraft: false, plan: today.current, sessionsToday: 1, doneEarlier: today.doneEarlier })).toBe('planned');
    // A day with one planned workout and a freestyle session still reads as done.
    expect(resolveToday({ hasDraft: false, plan: today.current, sessionsToday: 1 })).toBe('done');
  });

  it('a plan edit keeps a done workout and rebuilds the other once', () => {
    const id = twoOnMonday();
    complete(workoutsOn(MON)[0]!);
    resave(id);
    expect(workoutsOn(MON).map((r) => [r.template_id, r.status])).toEqual([
      [push, 'completed'],
      [abs, 'planned'],
    ]);
  });

  it('a second workout can be added to any day', () => {
    twoOnMonday();
    const extra = scheduleWorkout({ date: WED, templateId: abs });
    expect(plansFor(WED).map((r) => r.template_id)).toEqual([legs, abs]);
    expect(plansFor(WED)[1]!.id).toBe(extra);
    const cal = calendarRange(WED, WED)[0]!;
    expect(cal.scheduled.filter((s) => s.kind === 'workout')).toHaveLength(2);
    expect(planStrip([cal], WED, { startDate: MON, cycleDays: 7, lengthWeeks: 2 }).days[0]!.workouts).toBe(2);
  });

  it('a workout moved onto a rest day comes before the rest entry', () => {
    const r = scheduleWorkout({ date: TUE, kind: 'rest' });
    const w = scheduleWorkout({ date: THU, templateId: pull });
    moveScheduled(w, TUE);
    expect(plansFor(TUE).map((x) => x.id)).toEqual([w, r]);
    expect(planFor(TUE)?.id).toBe(w);
  });
});

describe('managing plans', () => {
  it('archives without deleting history, and brings it back', () => {
    setToday(MON);
    const id = weeklyPlan();
    startProgram(id, MON);
    complete(workoutsOn(MON)[0]!);
    setToday(WED);
    archiveProgram(id);
    const p = getProgram(id)!;
    expect(p.status).toBe('paused');
    expect(p.archivedAt).toBeGreaterThan(0);
    expect(activeProgram()).toBeNull();
    expect(listPrograms().map((x) => x.id)).not.toContain(id);
    expect(listPrograms({ includeArchived: true }).map((x) => x.id)).toContain(id);
    // History stays; the upcoming planned days are gone.
    expect(workoutsOn(MON)[0]!.status).toBe('completed');
    expect(listScheduled(WED, addDays(WED, 30))).toHaveLength(0);
    unarchiveProgram(id);
    expect(listPrograms().map((x) => x.id)).toContain(id);
    expect(getProgram(id)!.status).toBe('paused');
  });

  it('duplicates a plan as a draft that shares the saved workouts', () => {
    const id = weeklyPlan();
    resave(id, () => ({ blocks: [{ id: 'b', name: 'Deload', kind: 'deload', startWeek: 4, endWeek: 4, volumeTargets: {}, intensityNote: null }] }));
    const copy = duplicateProgram(id)!;
    const a = getProgram(id)!;
    const b = getProgram(copy)!;
    expect(b).toMatchObject({ name: 'Copy of PPL', status: 'draft', startDate: null, cycleDays: 7, lengthWeeks: 4 });
    expect(b.days.map((d) => [d.dayIndex, d.kind, d.templateId])).toEqual(a.days.map((d) => [d.dayIndex, d.kind, d.templateId]));
    expect(b.days.some((d) => a.days.some((x) => x.id === d.id))).toBe(false);
    expect(b.blocks).toMatchObject([{ name: 'Deload', kind: 'deload', startWeek: 4 }]);
    expect(listScheduled(MON, addDays(MON, 60)).filter((r) => r.program_id === copy)).toHaveLength(0);
    expect(getProgram(duplicateProgram(id)!)!.name).toBe('Copy of PPL (2)');
    // Saved workouts are shared, not copied.
    expect(db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM workout_templates WHERE deleted_at IS NULL`)!.n).toBe(5);
  });

  it('switching the active plan pauses the other one; starting an archived plan brings it back', () => {
    const a = weeklyPlan();
    const b = rotationPlan('by_date');
    startProgram(a, MON, { from: WED });
    startProgram(b, WED);
    expect(getProgram(a)!.status).toBe('paused');
    expect(activeProgram()?.id).toBe(b);
    archiveProgram(a);
    startProgram(a, MON, { from: WED });
    expect(getProgram(a)).toMatchObject({ status: 'active', archivedAt: null });
    expect(getProgram(b)!.status).toBe('paused');
  });

  it('renames', () => {
    const id = weeklyPlan();
    renameProgram(id, '  Push Pull Legs  ');
    expect(getProgram(id)!.name).toBe('Push Pull Legs');
    expect(() => renameProgram(id, ' ')).toThrow();
  });
});

describe('rest days never break consistency', () => {
  it('planned rest days are never missed and never count against completion', () => {
    expect(dayStatus('2026-12-05', WED, { date: '2026-12-05', kind: 'rest', status: 'planned' }, false, false)).toBe('rest');
    const days = [
      { date: MON, kind: 'workout' as const, status: 'completed' as const },
      { date: TUE, kind: 'rest' as const, status: 'planned' as const },
      { date: WED, kind: 'workout' as const, status: 'planned' as const },
    ];
    expect(plannedCompletion(days, WED)).toEqual({ planned: 1, completed: 1, missed: 0, pct: 1 });
  });

  it('a week with its workouts done keeps the streak whatever the rest days', () => {
    // Trained Monday and Thursday each week; every other day was a planned rest day. This week
    // (only Monday so far) is still in progress, so it doesn't break the streak.
    const trained = ['2026-11-23', '2026-11-26', '2026-11-30', '2026-12-03', MON];
    expect(weeklyStreaks(trained, WED, 0, () => 2)).toEqual({ current: 2, longest: 2 });
    expect(weeklyStreaks([...trained, WED], WED, 0, () => 2)).toEqual({ current: 3, longest: 3 });
  });
});
