/**
 * The whole manual training flow, at the repository and store level: build "Pull A" (lat
 * pulldown, upper-back row, low row, preacher curl, rear-delt cable fly) with warm-ups, working
 * sets, rep ranges, weights and rest; put it in a manual plan on fixed weekdays that repeats
 * until stopped (Pull A Mon/Thu, Push A Tue/Fri); start it from today's plan, log every set and
 * finish; then start it again on Thursday and see last time's weights and reps. The repeating
 * plan keeps laying out new days as time passes, and editing it keeps the setting.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { addDays, dayKey, startOfWeek, today, weekday } from '@/core/dates';
import { bulkEditSets, materializeDefaults, parseRepTarget, setWarmupCount, setWorkingSetCount } from '@/core/training/builder';
import { alignPrevious } from '@/core/training/previous';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { getEffectiveExercise, invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { saveGym } from '@/db/repos/gyms';
import { activatePlan, calendarRange, getProgram, listScheduled, planAnchor, planFor, programEnd, REPEAT_HORIZON_DAYS, repeats, rollActivePlan, saveProgram, startChoices, type Program } from '@/db/repos/programs';
import { getSession, listSessions } from '@/db/repos/sessions';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { getTemplate, saveTemplate, type TemplateExercise } from '@/db/repos/templates';
import { exerciseFromLibrary } from '@/features/builder/data';
import { daysForSave, editSlots, planMetaForSave, setWorkout } from '@/features/training/planEditor';
import { todayTraining } from '@/features/training/today';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

/** Monday 21 December 2026, 9 am local time. */
const MONDAY = new Date(2026, 11, 21, 9, 0, 0).getTime();
const MIN = 60_000;

const PULL_A = {
  pulldown: 'lat-pulldown-selectorized',
  upperBackRow: 'chest-supported-row-selectorized',
  lowRow: 'low-row-hammer-strength',
  preacher: 'preacher-curl-selectorized',
  rearDelt: 'rear-delt-fly-cable',
} as const;

const w = () => useWorkout.getState();

function at(ms: number) {
  vi.setSystemTime(ms);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(MONDAY);
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
  updatePreferences({ unit_weight: 'kg', auto_rest_timer: false });
  useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
  useRestTimer.setState({ timer: null });
});

afterEach(() => {
  vi.useRealTimers();
});

/** One exercise as the builder makes it: warm-ups, working sets, a rep range, a weight and rest. */
function planned(exerciseId: string, o: { warmups: number; sets: number; reps: string; kg: number; warmKg?: number; rest: number }): TemplateExercise {
  expect(getEffectiveExercise(exerciseId), `library exercise ${exerciseId}`).not.toBeNull();
  let e = exerciseFromLibrary(exerciseId, {})!;
  e = { ...e, restSec: o.rest, sets: setWorkingSetCount(setWarmupCount(e.sets, o.warmups), o.sets) };
  e = { ...e, sets: bulkEditSets(e.sets, 'working', { weightKg: o.kg, reps: parseRepTarget(o.reps)! }) };
  if (o.warmups) e = { ...e, sets: bulkEditSets(e.sets, 'warmup', { weightKg: o.warmKg ?? Math.round(o.kg / 2), reps: parseRepTarget('10')! }) };
  return e;
}

function buildPullA(): string {
  const exercises = [
    planned(PULL_A.pulldown, { warmups: 2, sets: 3, reps: '8–10', kg: 60, warmKg: 30, rest: 150 }),
    planned(PULL_A.upperBackRow, { warmups: 1, sets: 3, reps: '10–12', kg: 50, rest: 120 }),
    planned(PULL_A.lowRow, { warmups: 0, sets: 3, reps: '8–12', kg: 70, rest: 120 }),
    planned(PULL_A.preacher, { warmups: 1, sets: 3, reps: '10–12', kg: 25, rest: 90 }),
    planned(PULL_A.rearDelt, { warmups: 0, sets: 3, reps: '12–15', kg: 10, rest: 60 }),
  ];
  return saveTemplate({ name: 'Pull A', folderId: null, notes: null, warmupNotes: null, color: null, defaults: {}, exercises: materializeDefaults(exercises, {}) });
}

function buildPushA(): string {
  return saveTemplate({ name: 'Push A', folderId: null, notes: null, warmupNotes: null, color: null, defaults: {}, exercises: [planned('bench-press-barbell', { warmups: 1, sets: 3, reps: '6–8', kg: 80, rest: 180 })] });
}

/**
 * A manual plan the way the plan editor saves it: fixed weekdays from the user's week start,
 * workouts on the given weekdays (0 = Monday), and the editor's meta.
 */
function manualPlan(o: { pull: string; push: string; repeat: boolean; weeks?: number }): string {
  const anchor = planAnchor({}, getPreferences().week_start);
  const slotOf = (wd: number) => (wd - anchor + 7) % 7;
  let days = daysForSave([], 7);
  for (const [wd, tpl] of [
    [0, o.pull],
    [3, o.pull],
    [1, o.push],
    [4, o.push],
  ] as const)
    days = editSlots(days, 7, (ss) => ss.map((s, i) => (i === slotOf(wd) ? setWorkout(s, tpl, i) : s)));
  return saveProgram({
    name: 'My split',
    description: null,
    goal: null,
    notes: null,
    lengthWeeks: o.weeks ?? 8,
    cycleDays: 7,
    days: daysForSave(days, 7),
    blocks: [],
    scheduleMode: 'calendar',
    meta: planMetaForSave(undefined, { rotation: false, advance: 'by_date', weekStart: anchor, repeat: o.repeat }),
  });
}

/** Starts the plan the way its page does ("This week"). */
function startThisWeek(id: string) {
  const p = getProgram(id)!;
  const c = startChoices(p, getPreferences().week_start, today())[0]!;
  activatePlan(id, c.startDate, { from: c.from });
}

/** Today's planned workout, started the way the Training tab's today card starts it. */
function startTodaysWorkout(): { templateId: string; scheduledId: string } {
  const t = todayTraining(today(), !!w().draft);
  const plan = t.current!;
  expect(t.kind).toBe('planned');
  expect(plan.kind).toBe('workout');
  expect(w().startTemplate(plan.template_id!, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload })).toBe(true);
  return { templateId: plan.template_id!, scheduledId: plan.id };
}

/** Logs every planned set with its own numbers, a couple of minutes apart. Returns what was logged. */
function logEverySet(numbers: (exerciseIndex: number, setIndex: number) => { kg: number; reps: number }): Map<string, { setType: string; kg: number; reps: number }[]> {
  const logged = new Map<string, { setType: string; kg: number; reps: number }[]>();
  w().draft!.exercises.forEach((e, i) => {
    const out: { setType: string; kg: number; reps: number }[] = [];
    e.sets.forEach((s, k) => {
      const n = numbers(i, k);
      at(Date.now() + 2 * MIN);
      w().updateSet(e.id, s.id, { weightKg: n.kg, reps: n.reps });
      expect(w().completeSet(e.id, s.id, { noTimer: true })).toBe(true);
      out.push({ setType: s.setType, kg: n.kg, reps: n.reps });
    });
    logged.set(e.exerciseId, out);
  });
  return logged;
}

describe('a routine built by hand, in a manual plan that repeats', () => {
  it('builds Pull A with warm-ups, working sets, rep ranges, weights and rest', () => {
    const id = buildPullA();
    const t = getTemplate(id)!;
    expect(t.exercises.map((e) => e.exerciseId)).toEqual(Object.values(PULL_A));
    const pulldown = t.exercises[0]!;
    expect(pulldown.restSec).toBe(150);
    expect(pulldown.sets.map((s) => s.setType)).toEqual(['warmup', 'warmup', 'normal', 'normal', 'normal']);
    expect(pulldown.sets.filter((s) => s.setType === 'normal').map((s) => [s.targetWeightKg, s.repMin, s.repMax])).toEqual([
      [60, 8, 10],
      [60, 8, 10],
      [60, 8, 10],
    ]);
    expect(pulldown.sets.filter((s) => s.setType === 'warmup').every((s) => s.targetWeightKg === 30 && s.targetReps === 10)).toBe(true);
    expect(t.exercises[2]!.sets.every((s) => s.setType !== 'warmup')).toBe(true);
  });

  it('runs end to end: plan on today’s weekday, start from Training, log, finish, and see last time on Thursday', () => {
    const pull = buildPullA();
    const push = buildPushA();
    const gym = saveGym({ name: 'Town Gym', is_default: true });
    updatePreferences({ active_gym_id: gym });
    const planId = manualPlan({ pull, push, repeat: true });
    expect(repeats(getProgram(planId)!)).toBe(true);
    startThisWeek(planId);

    // Mon/Thu Pull A, Tue/Fri Push A, rest otherwise, for weeks ahead.
    const week = listScheduled(today(), addDays(today(), 6));
    expect(week.filter((r) => r.kind === 'workout').map((r) => [weekday(r.date), r.template_id])).toEqual([
      [0, pull],
      [1, push],
      [3, pull],
      [4, push],
    ]);
    expect(programEnd(getProgram(planId)!)).toBeNull();

    // Monday: start today's workout from the Training tab and log everything.
    const first = startTodaysWorkout();
    expect(first.templateId).toBe(pull);
    const d = w().draft!;
    expect(d.gymId).toBe(gym);
    expect(d.exercises.map((e) => e.exerciseId)).toEqual(Object.values(PULL_A));
    expect(d.exercises[0]!.sets.map((s) => s.setType)).toEqual(['warmup', 'warmup', 'normal', 'normal', 'normal']);
    expect(d.exercises[0]!.restSec).toBe(150);
    expect(d.exercises[0]!.sets.slice(2).map((s) => [s.targetRepMin, s.targetRepMax])).toEqual([
      [8, 10],
      [8, 10],
      [8, 10],
    ]);
    const logged = logEverySet((i, k) => ({ kg: [60, 50, 70, 25, 10][i]! + (k === 0 ? -10 : 0), reps: 8 + ((i + k) % 3) }));
    const started = d.startedAt;
    at(Date.now() + 3 * MIN);
    const res = w().finish()!;
    expect(res).not.toBeNull();
    expect(w().draft).toBeNull();

    // Saved: every set, on Monday, with its real times (nothing rewritten) and a real duration.
    const saved = getSession(res.sessionId)!;
    expect(saved.session.date).toBe(dayKey(MONDAY));
    expect(saved.session.started_at).toBe(started);
    expect(saved.session.duration_sec).toBe(Math.round((Date.now() - started) / 1000));
    const totalSets = [...logged.values()].reduce((n, l) => n + l.length, 0);
    expect(saved.logs.flatMap((l) => l.sets)).toHaveLength(totalSets);
    for (const l of saved.logs) expect(l.sets.map((s) => [s.weight_kg, s.reps])).toEqual(logged.get(l.exercise_id)!.map((x) => [x.kg, x.reps]));
    // The plan's day is done, and the Training tab no longer offers it.
    expect(planFor(today())!.status).toBe('completed');
    expect(todayTraining(today(), false).kind).not.toBe('planned');

    // Thursday: Pull A again; last Monday's numbers show for every set (warm-ups with warm-ups).
    at(new Date(2026, 11, 24, 18, 0, 0).getTime());
    expect(weekday(today())).toBe(3);
    const again = startTodaysWorkout();
    expect(again.templateId).toBe(pull);
    expect(again.scheduledId).not.toBe(first.scheduledId);
    for (const e of w().draft!.exercises) {
      const last = logged.get(e.exerciseId)!;
      expect(e.previous?.match).toBe('gym');
      expect(e.previous!.sets.map((s) => [s.setType, s.weightKg, s.reps])).toEqual(last.map((x) => [x.setType, x.kg, x.reps]));
      // The "Previous" column lines each set up with the same set last time.
      const shown = alignPrevious(e.sets, e.previous!.sets);
      expect(shown.map((p) => (p ? [p.weightKg, p.reps] : null))).toEqual(last.map((x) => [x.kg, x.reps]));
    }
    expect(listSessions({ limit: 5 })).toHaveLength(1);
  });

  it('keeps laying out new days as time passes, like a generated plan that repeats', () => {
    const planId = manualPlan({ pull: buildPullA(), push: buildPushA(), repeat: true, weeks: 4 });
    startThisWeek(planId);
    const start = today();
    const lastDay = () => listScheduled(start, addDays(start, 400)).at(-1)!.date;
    expect(lastDay() >= addDays(start, REPEAT_HORIZON_DAYS - 7)).toBe(true);
    // Well past the 4-week block: Training (or Home) opening tops the calendar up.
    for (const weeks of [5, 12, 30]) {
      const day = addDays(start, weeks * 7);
      at(new Date(`${day}T09:00:00`).getTime());
      rollActivePlan(today());
      expect(lastDay() >= addDays(today(), 28)).toBe(true);
      const cal = calendarRange(startOfWeek(today(), getPreferences().week_start), addDays(startOfWeek(today(), getPreferences().week_start), 6));
      expect(cal.filter((c) => c.scheduled.some((s) => s.kind === 'workout')).map((c) => weekday(c.date))).toEqual([0, 1, 3, 4]);
    }
    // Nothing is laid out twice.
    const rows = listScheduled(start, addDays(start, 400));
    expect(new Set(rows.map((r) => `${r.date}|${r.program_day_id}`)).size).toBe(rows.length);
  });

  it('a plan with a set length still ends, as before', () => {
    const planId = manualPlan({ pull: buildPullA(), push: buildPushA(), repeat: false, weeks: 2 });
    expect(repeats(getProgram(planId)!)).toBe(false);
    startThisWeek(planId);
    const start = today();
    expect(programEnd(getProgram(planId)!)).toBe(addDays(startOfWeek(start, getPreferences().week_start), 13));
    at(new Date(`${addDays(start, 21)}T09:00:00`).getTime());
    rollActivePlan(today());
    expect(listScheduled(addDays(start, 14), addDays(start, 60))).toHaveLength(0);
  });
});

describe('the plan editor’s repeat setting', () => {
  const save = (p: Program, repeat: boolean) =>
    saveProgram({ id: p.id, name: p.name, description: p.description, goal: p.goal, lengthWeeks: p.lengthWeeks, cycleDays: p.cycleDays, notes: p.notes, days: p.days, blocks: p.blocks, scheduleMode: p.scheduleMode, meta: planMetaForSave(p.meta, { rotation: false, advance: 'by_date', weekStart: planAnchor(p, 0), repeat }) });

  it('keeps an existing plan’s setting and its other details when it is edited', () => {
    const planId = manualPlan({ pull: buildPullA(), push: buildPushA(), repeat: true });
    startThisWeek(planId);
    const before = getProgram(planId)!;
    expect(before.meta?.runStartedAt).toBeTypeOf('number');
    // The editor opens with the plan's own setting and saves it unchanged.
    save(before, repeats(before));
    const after = getProgram(planId)!;
    expect(repeats(after)).toBe(true);
    expect(after.meta?.runStartedAt).toBe(before.meta?.runStartedAt);
    expect(after.meta?.weekStart).toBe(before.meta?.weekStart);
    expect(after.status).toBe('active');
  });

  it('plans from 1.7.0 without the setting stay as long as they were', () => {
    const planId = manualPlan({ pull: buildPullA(), push: buildPushA(), repeat: false, weeks: 6 });
    const p = getProgram(planId)!;
    expect(p.meta).not.toHaveProperty('repeat');
    save(p, repeats(p));
    expect(getProgram(planId)!.meta).not.toHaveProperty('repeat');
    expect(getProgram(planId)!.lengthWeeks).toBe(6);
  });

  it('turning it on for an active plan lays out the weeks ahead; turning it off ends it after its length', () => {
    const planId = manualPlan({ pull: buildPullA(), push: buildPushA(), repeat: false, weeks: 2 });
    startThisWeek(planId);
    const start = today();
    expect(listScheduled(addDays(start, 14), addDays(start, 80))).toHaveLength(0);
    save(getProgram(planId)!, true);
    expect(repeats(getProgram(planId)!)).toBe(true);
    expect(listScheduled(addDays(start, 14), addDays(start, 50)).filter((r) => r.kind === 'workout').length).toBeGreaterThan(10);
    save(getProgram(planId)!, false);
    expect(getProgram(planId)!.meta).not.toHaveProperty('repeat');
    expect(listScheduled(addDays(start, 14), addDays(start, 80))).toHaveLength(0);
  });

  it('planMetaForSave keeps what the plan had and only changes the schedule settings', () => {
    const meta = { split: 'Upper / Lower', level: 'intermediate' as const, runStartedAt: 5, weekStart: 2, repeat: true };
    expect(planMetaForSave(meta, { rotation: false, advance: 'by_date', weekStart: 2, repeat: true })).toEqual(meta);
    expect(planMetaForSave(meta, { rotation: false, advance: 'by_date', weekStart: 2, repeat: false })).toEqual({ split: 'Upper / Lower', level: 'intermediate', runStartedAt: 5, weekStart: 2 });
    expect(planMetaForSave(undefined, { rotation: true, advance: 'on_complete', weekStart: 0, repeat: true })).toEqual({ advance: 'on_complete', repeat: true });
  });
});
