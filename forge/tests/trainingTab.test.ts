/**
 * The Training tab dashboard (Phase 11): day states (rest, cardio and recovery are never missed;
 * a whole-plan shift isn't a reschedule), the week's progress (hard workouts only), today's
 * training shared by Home and Training (two sessions on a day), the Strength progress lifts
 * (automatic choice, saved choice, backups) and ranks only with exercise mastery on.
 * "Today" is fixed with fake timers: Wednesday 9 December 2026 unless a test moves it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import { uuid } from '@/core/ids';
import { parseProgressionPrefs, setGameFeatures } from '@/core/progression/prefs';
import type { ProgressionState } from '@/core/progression/types';
import { dayStatus, isMissed, plannedCompletion } from '@/core/training/stats';
import { emptyDraft, newSet } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { deleteAllData, exportBackup, parseBackup, restoreBackup } from '@/db/repos/backup';
import { getExercise, saveCustomExercise, seedExercises, setExercisePrefs } from '@/db/repos/exercises';
import { calendarRange, isRescheduled, listScheduled, moveScheduled, saveProgram, scheduleWorkout, shiftedRows, shiftPlanFrom, startProgram, type DayKind, type ProgramDay } from '@/db/repos/programs';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { saveWorkout } from '@/db/repos/sessions';
import { saveTemplate } from '@/db/repos/templates';
import { defaultStrengthLifts, getTrainingTab, parseTrainingTab, pickDefaultLifts, setStrengthLifts, strengthData } from '@/db/repos/trainingTab';
import { planStrip } from '@/features/training/planWeek';
import { e1rmShown, liftRanks, setText, summarizeLifts } from '@/features/training/strength';
import { moreTodayText, todayTraining } from '@/features/training/today';
import { weekProgress, weekProgressText, type WeekProgressDay } from '@/features/training/weekProgress';

import { freshDb } from './helpers/db';

// 2026-12-07 is a Monday.
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const SAT = '2026-12-12';

const setToday = (d: DayKey) => {
  const [y, m, dd] = d.split('-').map(Number);
  vi.setSystemTime(new Date(y!, m! - 1, dd!, 12));
};

let push: string;
let pull: string;
let legs: string;
let mobility: string;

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
  mobility = mk('Mobility flow');
});

afterEach(() => {
  vi.useRealTimers();
});

const day = (dayIndex: number, kind: DayKind, templateId: string | null = null): ProgramDay => ({ id: `new-${dayIndex}-${templateId ?? kind}`, dayIndex, week: null, kind, templateId, label: null, notes: null });

/** Mon Push, Tue Pull, Wed Legs, Thu Push, Fri Pull, weekend rest. */
const weeklyPlan = () =>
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

const workoutsOn = (d: DayKey) => listScheduled(d, d).filter((r) => r.kind === 'workout');
const calDay = (d: DayKey) => calendarRange(d, d)[0]!;
/** Logs a workout on `date`, started from a planned row when given (as the app does). */
const logWorkout = (date: DayKey, row?: { id: string; template_id: string | null; program_id: string | null; template_name?: string | null }) => {
  setToday(date);
  const id = saveWorkout({ ...emptyDraft(row?.template_name ?? 'Workout', new Date(`${date}T10:00:00`).getTime()), templateId: row?.template_id ?? null, scheduledId: row?.id ?? null, programId: row?.program_id ?? null });
  return id;
};

// ───────────────────────── Day states ─────────────────────────

describe('day states: rest, cardio and recovery are never missed', () => {
  const plan = (kind: DayKind, status: 'planned' | 'completed' | 'skipped' = 'planned') => ({ date: MON, kind, status, rescheduled: false });

  it('maps every planned kind on a past day without a workout', () => {
    expect(dayStatus(MON, WED, plan('workout'), false, false)).toBe('missed');
    expect(dayStatus(MON, WED, plan('rest'), false, false)).toBe('rest');
    expect(dayStatus(MON, WED, plan('cardio'), false, false)).toBe('cardio');
    expect(dayStatus(MON, WED, plan('active_recovery'), false, false)).toBe('active_recovery');
    for (const kind of ['rest', 'cardio', 'active_recovery'] as const) expect(isMissed({ date: MON, kind, status: 'planned' }, WED)).toBe(false);
  });

  it('a cardio day is done when cardio is logged, and a workout on a light day is a workout', () => {
    expect(dayStatus(MON, WED, plan('cardio'), false, true)).toBe('completed');
    expect(dayStatus(MON, WED, plan('cardio', 'completed'), false, false)).toBe('completed');
    expect(dayStatus(MON, WED, plan('rest'), true, false)).toBe('unplanned_workout');
    expect(dayStatus(MON, WED, plan('active_recovery'), true, false)).toBe('unplanned_workout');
  });

  it('plan completion counts strength workouts only (past cardio and recovery are not missed)', () => {
    const days = [
      { date: MON, kind: 'workout' as const, status: 'completed' as const },
      { date: TUE, kind: 'cardio' as const, status: 'planned' as const },
      { date: TUE, kind: 'active_recovery' as const, status: 'planned' as const },
      { date: TUE, kind: 'rest' as const, status: 'planned' as const },
      { date: TUE, kind: 'workout' as const, status: 'planned' as const },
    ];
    expect(plannedCompletion(days, WED)).toMatchObject({ planned: 2, completed: 1, missed: 1 });
  });

  it('a past cardio day on the calendar shows as cardio, never missed', () => {
    scheduleWorkout({ date: MON, kind: 'cardio', title: 'Easy run' });
    scheduleWorkout({ date: TUE, kind: 'rest' });
    expect(calDay(MON).status).toBe('cardio');
    expect(calDay(TUE).status).toBe('rest');
  });

  it("a recovery day's light session keeps the day as active recovery", () => {
    const ar = scheduleWorkout({ date: TUE, kind: 'active_recovery', templateId: mobility, title: 'Active recovery' });
    const row = listScheduled(TUE, TUE)[0]!;
    logWorkout(TUE, row);
    setToday(WED);
    expect(listScheduled(TUE, TUE)[0]).toMatchObject({ id: ar, status: 'completed' });
    expect(calDay(TUE).status).toBe('active_recovery');
    // An unplanned workout that day is still a workout.
    logWorkout(TUE);
    setToday(WED);
    expect(calDay(TUE).status).toBe('unplanned_workout');
  });
});

describe('moved and shifted days', () => {
  it('a workout moved by hand is rescheduled', () => {
    startPlan();
    const thu = workoutsOn(THU)[0]!;
    moveScheduled(thu.id, SAT);
    expect(calDay(SAT)).toMatchObject({ status: 'rescheduled' });
    expect(calDay(SAT).shifted).toBeUndefined();
  });

  it('"Shift my plan" keeps the days planned, not rescheduled, and undo puts everything back', () => {
    startPlan();
    const tue = workoutsOn(TUE)[0]!;
    expect(calDay(TUE).status).toBe('missed');
    const before = listScheduled(MON, addDays(MON, 27)).map((r) => [r.id, r.date, r.original_date]);
    const undo = shiftPlanFrom(tue.id, WED)!;
    // Pull is today, Legs tomorrow…: planned, with the plan's day remembered for plan edits.
    expect(workoutsOn(WED)).toMatchObject([{ id: tue.id, template_id: pull, original_date: TUE }]);
    expect(calDay(WED)).toMatchObject({ status: 'planned', shifted: [tue.id] });
    expect(calDay(THU).status).toBe('planned');
    expect(shiftedRows().has(tue.id)).toBe(true);
    // The week strip of the plan doesn't flag them as moved either.
    const strip = planStrip(calendarRange(MON, addDays(MON, 6)), WED, { cycleDays: 7, scheduleMode: 'calendar', startDate: MON, lengthWeeks: 4 });
    expect(strip.days.filter((d) => d.rescheduled)).toHaveLength(0);
    undo();
    expect(listScheduled(MON, addDays(MON, 27)).map((r) => [r.id, r.date, r.original_date])).toEqual(before);
    expect(shiftedRows().size).toBe(0);
  });

  it('moving a shifted workout by hand makes it the user’s move (and undo restores the shift)', () => {
    startPlan();
    const tue = workoutsOn(TUE)[0]!;
    shiftPlanFrom(tue.id, WED);
    const undo = moveScheduled(tue.id, FRI);
    const row = calDay(FRI).scheduled.find((r) => r.id === tue.id)!;
    expect(row).toMatchObject({ original_date: TUE });
    expect(isRescheduled(row, shiftedRows())).toBe(true);
    expect(shiftedRows().has(tue.id)).toBe(false);
    expect(calDay(FRI).shifted ?? []).not.toContain(tue.id);
    undo();
    expect(shiftedRows().has(tue.id)).toBe(true);
    expect(calDay(WED)).toMatchObject({ status: 'planned', shifted: [tue.id] });
  });

  it('a workout the user moved before a shift stays rescheduled after it', () => {
    startPlan();
    const fri = workoutsOn(FRI)[0]!;
    moveScheduled(fri.id, SAT);
    shiftPlanFrom(workoutsOn(TUE)[0]!.id, WED);
    expect(shiftedRows().has(fri.id)).toBe(false);
    const sun = addDays(SAT, 1);
    expect(calDay(sun).scheduled.find((r) => r.id === fri.id)).toBeTruthy();
    expect(calDay(sun).status).toBe('rescheduled');
  });
});

/** The plan started a week before, so this week's Monday and Tuesday are in the past (today is Wednesday). */
function startPlan() {
  setToday('2026-11-30');
  const id = weeklyPlan();
  startProgram(id, '2026-11-30');
  setToday(WED);
  return id;
}

// ───────────────────────── Weekly progress ─────────────────────────

describe('weekly progress counts hard workouts only', () => {
  const d = (date: DayKey, scheduled: WeekProgressDay['scheduled'], sessions: WeekProgressDay['sessions'] = []): WeekProgressDay => ({ date, scheduled, sessions });

  it('counts planned workouts done; recovery, cardio and rest never count', () => {
    const p = weekProgress([
      d(MON, [{ id: 'm', kind: 'workout', status: 'completed' }], [{ id: 's1', scheduled_id: 'm' }]),
      d(TUE, [{ id: 'ar', kind: 'active_recovery', status: 'completed' }], [{ id: 's2', scheduled_id: 'ar' }]),
      d(WED, [{ id: 'c', kind: 'cardio', status: 'planned' }]),
      d(THU, [{ id: 't', kind: 'workout', status: 'planned' }]),
      d(FRI, [{ id: 'r', kind: 'rest', status: 'planned' }]),
    ]);
    expect(p).toEqual({ planned: 2, done: 1, extra: 0, logged: 1 });
    expect(weekProgressText(p)).toBe('1 of 2 this week');
  });

  it('two workouts on a day count as two; an unplanned workout ticks off the day’s open one', () => {
    const p = weekProgress([
      d(MON, [
        { id: 'a', kind: 'workout', status: 'completed' },
        { id: 'b', kind: 'workout', status: 'planned' },
      ], [{ id: 's1', scheduled_id: 'a' }]),
      d(TUE, [{ id: 'c', kind: 'workout', status: 'planned' }], [{ id: 's2', scheduled_id: null }]),
      d(SAT, [{ id: 'r', kind: 'rest', status: 'planned' }], [{ id: 's3' }]),
    ]);
    expect(p).toEqual({ planned: 3, done: 2, extra: 1, logged: 3 });
    expect(weekProgressText(p)).toBe('2 of 3 this week · 1 extra');
  });

  it('a skipped workout leaves the count; without a plan it uses the weekly goal', () => {
    expect(weekProgress([d(MON, [{ id: 'a', kind: 'workout', status: 'skipped' }]), d(TUE, [{ id: 'b', kind: 'workout', status: 'planned' }])])).toMatchObject({ planned: 1, done: 0 });
    const free = weekProgress([d(MON, [], [{ id: 's' }])]);
    expect(weekProgressText(free, 3)).toBe('1 of 3 this week');
    expect(weekProgressText(free)).toBe('1 workout this week');
    expect(weekProgressText(weekProgress([d(MON, [])]))).toBeNull();
  });

  it('reads the calendar: a recovery session in the week is not a workout', () => {
    startPlan();
    logWorkout(MON, workoutsOn(MON)[0]!);
    scheduleWorkout({ date: TUE, kind: 'active_recovery', templateId: mobility });
    logWorkout(TUE, listScheduled(TUE, TUE).find((r) => r.kind === 'active_recovery')!);
    setToday(WED);
    const p = weekProgress(calendarRange(MON, addDays(MON, 6)));
    // Mon Push done, Tue Pull missed, Wed Legs, Thu Push, Fri Pull planned.
    expect(p).toMatchObject({ planned: 5, done: 1, extra: 0, logged: 1 });
  });
});

// ───────────────────────── Today: Home and Training agree ─────────────────────────

describe('today on Home and Training', () => {
  it('two sessions on a day: both show the second once the first is done', () => {
    setToday(WED);
    scheduleWorkout({ date: WED, templateId: push });
    scheduleWorkout({ date: WED, templateId: pull });
    let today = todayTraining(WED, false);
    expect(today.kind).toBe('planned');
    expect(today.current?.template_id).toBe(push);
    expect(moreTodayText(today.more)).toBe('+1 more today: Pull');

    logWorkout(WED, today.current!);
    today = todayTraining(WED, false);
    expect(today.kind).toBe('planned');
    expect(today.current?.template_id).toBe(pull);
    expect(today.doneEarlier).toBe(true);
    expect(today.more).toHaveLength(0);
    expect(today.sessions).toHaveLength(1);

    logWorkout(WED, today.current!);
    expect(todayTraining(WED, false).kind).toBe('done');
    expect(todayTraining(WED, true).kind).toBe('in_progress');
  });

  it('Home’s compact tile and the today card read the same model', () => {
    const src = (f: string) => readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
    const tile = src('features/home/widgets/TrainingWidgets.tsx');
    const card = src('features/training/TodayWorkoutCard.tsx');
    expect(tile).toMatch(/useTodayTraining\(date\)/);
    expect(card).toMatch(/useTodayTraining\(t\)/);
    // Neither decides the state from a single plan any more.
    expect(tile).not.toMatch(/planFor\(/);
    expect(card).not.toMatch(/resolveToday\(/);
  });
});

// ───────────────────────── Strength progress ─────────────────────────

const LIFT_IDS = ['bench-press-barbell', 'back-squat-barbell', 'deadlift-barbell', 'bent-over-row-barbell', 'bench-press-dumbbell', 'biceps-curl-dumbbell', 'pull-up'];

function logLifts(date: DayKey, entries: { id: string; sets: [number | null, number][] }[]) {
  const at = new Date(`${date}T10:00:00`).getTime();
  const d = emptyDraft('Session', at);
  for (const { id, sets } of entries) {
    const ex = getExercise(id)!;
    d.exercises.push({
      id: uuid(),
      exerciseId: id,
      name: ex.name,
      loadType: ex.loadType,
      metric: ex.metric,
      unilateral: ex.unilateral,
      mechanic: ex.mechanic,
      category: ex.category,
      supersetGroup: null,
      restSec: 120,
      warmupRestSec: 60,
      customRest: false,
      repMin: ex.repMin,
      repMax: ex.repMax,
      targetRir: null,
      equipmentId: null,
      settings: {},
      notes: null,
      sets: sets.map(([kg, reps], i) => newSet({ weightKg: kg, reps, rir: 2, completed: true, completedAt: at + i * 150_000 })),
    });
  }
  setToday(date);
  saveWorkout(d, { endedAt: at + 3_600_000 });
}

describe('strength progress lifts', () => {
  beforeEach(() => {
    seedExercises(
      EXERCISES.filter((e) => LIFT_IDS.includes(e.id)),
      EXERCISE_LIBRARY_VERSION,
    );
    // Curls most often, then bench, squat, deadlift and row; one dumbbell bench (same family as the barbell one).
    for (let w = 0; w < 6; w++) {
      const date = addDays('2026-10-05', w * 7);
      logLifts(date, [
        { id: 'biceps-curl-dumbbell', sets: [[12, 10]] },
        { id: 'bench-press-barbell', sets: [[80 + w * 2.5, 5]] },
        ...(w < 5 ? [{ id: 'back-squat-barbell', sets: [[100 + w * 5, 5]] as [number, number][] }] : []),
        ...(w < 4 ? [{ id: 'deadlift-barbell', sets: [[140, 3]] as [number, number][] }] : []),
        ...(w < 2 ? [{ id: 'bent-over-row-barbell', sets: [[70, 8]] as [number, number][] }] : []),
        ...(w < 1 ? [{ id: 'bench-press-dumbbell', sets: [[30, 10]] as [number, number][] }] : []),
        { id: 'pull-up', sets: [[null, 8 + w]] },
      ]);
    }
    setToday(WED);
  });

  it('picks the most-trained main compound lifts, one per movement, when nothing is chosen', () => {
    expect(getTrainingTab()).toEqual({ strengthLifts: null });
    expect(defaultStrengthLifts(WED)).toEqual(['bench-press-barbell', 'back-squat-barbell', 'deadlift-barbell']);
    // Hidden exercises are left out.
    setExercisePrefs('back-squat-barbell', { hidden: 1 });
    expect(defaultStrengthLifts(WED)).toEqual(['bench-press-barbell', 'deadlift-barbell', 'bent-over-row-barbell']);
  });

  it('falls back to weighted isolation lifts, and to nothing without history', () => {
    const trained = [
      { exerciseId: 'curl', family: 'curl', metric: 'weight_reps' as const, mechanic: 'isolation' as const, category: 'strength', sessions: 9 },
      { exerciseId: 'plank', family: 'plank', metric: 'duration' as const, mechanic: 'isolation' as const, category: 'strength', sessions: 9 },
      { exerciseId: 'run', family: 'run', metric: 'weight_reps' as const, mechanic: 'compound' as const, category: 'cardio', sessions: 9 },
    ];
    expect(pickDefaultLifts(trained, new Set())).toEqual(['curl']);
    expect(pickDefaultLifts([], new Set())).toEqual([]);
  });

  it('takes one lift per movement pattern, barbell first when equally trained', () => {
    const c = (exerciseId: string, pattern: string, equipment: string, sessions: number) => ({ exerciseId, family: exerciseId, metric: 'weight_reps' as const, mechanic: 'compound' as const, category: 'strength', sessions, pattern, equipment });
    const trained = [c('leg-press', 'squat', 'machine_plate', 8), c('ohp-db', 'vertical_push', 'dumbbell', 8), c('squat', 'squat', 'barbell', 8), c('bench', 'horizontal_push', 'barbell', 4)];
    expect(pickDefaultLifts(trained, new Set())).toEqual(['squat', 'ohp-db', 'bench']);
  });

  it('saves the chosen lifts in preferences.training_json without touching history', () => {
    const count = () => db().get<{ n: number }>('SELECT (SELECT COUNT(*) FROM sets) + (SELECT COUNT(*) FROM personal_records) + (SELECT COUNT(*) FROM exercise_logs) AS n')!.n;
    const before = count();
    setStrengthLifts(['deadlift-barbell', 'pull-up', 'deadlift-barbell']);
    expect(getTrainingTab()).toEqual({ strengthLifts: ['deadlift-barbell', 'pull-up'] });
    expect(JSON.parse(db().get<{ j: string }>('SELECT training_json AS j FROM preferences')!.j)).toEqual({ strengthLifts: ['deadlift-barbell', 'pull-up'] });
    expect(count()).toBe(before);
    // Keys from newer versions survive; null goes back to automatic.
    db().run(`UPDATE preferences SET training_json = ?`, [JSON.stringify({ strengthLifts: ['pull-up'], later: { a: 1 } })]);
    setStrengthLifts(null);
    expect(JSON.parse(db().get<{ j: string }>('SELECT training_json AS j FROM preferences')!.j)).toEqual({ later: { a: 1 } });
    expect(getTrainingTab().strengthLifts).toBeNull();
    // Anything unexpected reads as automatic.
    for (const raw of [null, '', 'nope', '[1,2]', '{"strengthLifts":"x"}']) expect(parseTrainingTab(raw)).toEqual({ strengthLifts: null });
    expect(parseTrainingTab('{"strengthLifts":["a",3,"","a","b"]}')).toEqual({ strengthLifts: ['a', 'b'] });
  });

  it('the choice survives a backup export and restore', () => {
    setStrengthLifts(['back-squat-barbell', 'bench-press-barbell']);
    const b = parseBackup(JSON.stringify(exportBackup()));
    if ('error' in b) throw new Error(b.error);
    deleteAllData();
    expect(getTrainingTab().strengthLifts).toBeNull();
    restoreBackup(b);
    expect(getTrainingTab()).toEqual({ strengthLifts: ['back-squat-barbell', 'bench-press-barbell'] });
  });

  it('summarises each lift with its load type, and labels estimates', () => {
    setStrengthLifts(['bench-press-barbell', 'pull-up', 'bench-press-dumbbell']);
    const data = strengthData(WED);
    expect(data.automatic).toBe(false);
    const [bench, pullUp, db1] = summarizeLifts(data, 'kg', WED);
    expect(bench).toMatchObject({ name: getExercise('bench-press-barbell')!.name, sessions: 6, top: '92.5 kg × 5', trendOf: 'est. 1RM', note: null });
    expect(bench!.e1rm).toMatch(/^est\. 1RM \d+(\.\d)? kg$/);
    expect(bench!.trend).toHaveLength(6);
    // The heaviest set is the latest top set, so it isn't repeated.
    expect(bench!.best).toBeNull();
    expect(bench!.prLatest).toBe(true);
    // Body weight work: reps, no estimate.
    expect(pullUp).toMatchObject({ top: 'BW × 13', e1rm: null, trendOf: 'reps' });
    // Per dumbbell: the estimate is per dumbbell and says so.
    expect(db1!.top).toBe('30 kg each × 10');
    expect(db1!.e1rm).toMatch(/ kg each$/);
  });

  it('formats every load type as entered', () => {
    expect(setText(20, 5, 'per_side', 'kg')).toBe('20 kg / side × 5');
    expect(setText(10, 8, 'bodyweight_added', 'kg')).toBe('BW + 10 kg × 8');
    expect(setText(20, 6, 'assisted', 'kg')).toBe('BW − 20 kg × 6');
    expect(setText(50, 10, 'stack', 'lb')).toMatch(/^110\.2 lb × 10$/);
    expect(e1rmShown(100, 'per_side', false)).toEqual({ kg: 100, qualifier: 'total' });
    expect(e1rmShown(60, 'per_dumbbell', true)).toBeNull();
    expect(e1rmShown(80, 'bodyweight_added', false)).toBeNull();
  });
});

// ───────────────────────── Ranks ─────────────────────────

describe('ranks only with exercise mastery on', () => {
  const state = { mastery: [{ exerciseId: 'a', rank: 'C' }, { exerciseId: 'b', rank: 'E' }] } as unknown as ProgressionState;

  it('does no rank computation with game features off', () => {
    const off = parseProgressionPrefs(JSON.stringify({ gameFeatures: false }));
    expect(off.mastery).toBe(false);
    const get = vi.fn(() => state);
    expect(liftRanks(off.mastery, get, ['a'])).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('follows the saved setting', () => {
    updatePreferences({ progression: setGameFeatures(getPreferences().progression, false) });
    const get = vi.fn(() => state);
    expect(liftRanks(getPreferences().progression.mastery, get, ['a'])).toBeNull();
    expect(get).not.toHaveBeenCalled();
    updatePreferences({ progression: setGameFeatures(getPreferences().progression, true) });
    expect(liftRanks(getPreferences().progression.mastery, get, ['a'])).toEqual(new Map([['a', 'C']]));
    expect(get).toHaveBeenCalledTimes(1);
  });
});
