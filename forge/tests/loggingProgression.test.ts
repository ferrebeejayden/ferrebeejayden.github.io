/**
 * Logging and strength progression (phase 11.1, stream E). Suggestions only compare like with
 * like and never change a number on their own:
 *  1. more reps at the same weight → one more rep next time;
 *  2. more weight at the same reps → the new weight, one more rep;
 *  3. top of the rep range → more weight, back to the bottom of the range;
 *  4. a missed rep range → hold the weight, aim for the bottom of the range;
 *  5. another piece of equipment (a chest press machine instead of the barbell, another gym's
 *     machine, another machine at the same gym) → its own history, nothing borrowed;
 *  6. a temporary substitution → its sets stay with the substitute; the original's history and
 *     suggestion are unchanged.
 * Also: the rest timer's "Next" line carries last time's numbers for that set, the Setup sheet
 * shows the fields that matter for the equipment, and notes and setup typed mid-workout are
 * saved as they are typed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { applySuggestion, setDefaults } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { seedExercises, setExercisePrefs } from '@/db/repos/exercises';
import { saveEquipment, saveGym, SETTING_FIELDS } from '@/db/repos/gyms';
import { exerciseHistory, previousPerformance } from '@/db/repos/sessions';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { saveTemplate } from '@/db/repos/templates';
import { buildDraftExercise } from '@/features/workout/build';
import { cleanSetup, setupFields } from '@/features/workout/setup';
import { useRestTimer } from '@/state/timer';
import { filledSet, flushDraft, nextSetLabel, useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';
import { logSession, type TestSet } from './helpers/training';

const BENCH = 'bench-press-barbell';
const INCLINE_DB = 'incline-press-dumbbell';
const SQUAT = 'back-squat-barbell';
const OHP = 'shoulder-press-barbell';
const LEG_EXT = 'leg-extension';
const CHEST_PRESS = 'bench-press-selectorized';
const DB_BENCH = 'bench-press-dumbbell';

const sets = (w: number, r: number, rir = 2, n = 3): TestSet[] => Array.from({ length: n }, () => ({ w, r, rir }));
const ctx = (gymId: string | null) => ({ gymId, prefs: getPreferences() });
const suggestionFor = (id: string, gymId: string | null, equipmentId?: string | null) => buildDraftExercise(id, ctx(gymId), null, equipmentId === undefined ? {} : { equipmentId })?.suggestion ?? null;
const w = () => useWorkout.getState();

let city: string;
let riverside: string;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  updatePreferences({ unit_weight: 'kg', unit_distance: 'km', bar_weight_kg: 20, auto_rest_timer: true });
  city = saveGym({ name: 'City Gym' });
  riverside = saveGym({ name: 'Riverside Gym' });
  useWorkout.setState({ draft: null, undoStack: [] });
  useRestTimer.setState({ timer: null });
});

describe('the library exercises used here', () => {
  it('exist with the equipment and load types the scenarios rely on', () => {
    const by = new Map(EXERCISES.map((e) => [e.id, e]));
    expect(by.get(BENCH)).toMatchObject({ equipment: 'barbell', loadType: 'total' });
    expect(by.get(INCLINE_DB)?.equipment).toBe('dumbbell');
    expect(by.get(LEG_EXT)?.loadType).toBe('stack');
    expect(by.get(CHEST_PRESS)).toBeTruthy();
    expect(by.get(DB_BENCH)?.equipment).toBe('dumbbell');
  });
});

describe('progression scenarios (double progression)', () => {
  it('1. more reps at the same weight: same weight, one more rep', () => {
    setExercisePrefs(BENCH, { rep_min: 6, rep_max: 10 });
    logSession({ date: '2026-11-02', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 6) }] });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 7) }] });
    const s = suggestionFor(BENCH, city)!;
    expect(s).toMatchObject({ weightKg: 80, targetReps: 8 });
  });

  it('2. more weight at the same reps: keeps the new weight and adds a rep', () => {
    setExercisePrefs(INCLINE_DB, { rep_min: 8, rep_max: 12 });
    logSession({ date: '2026-11-02', gymId: city, exercises: [{ id: INCLINE_DB, sets: sets(24, 8) }] });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: INCLINE_DB, sets: sets(26, 8) }] });
    const s = suggestionFor(INCLINE_DB, city)!;
    expect(s).toMatchObject({ weightKg: 26, targetReps: 9 });
  });

  it('3. top of the rep range: adds weight and goes back to the bottom of the range', () => {
    setExercisePrefs(SQUAT, { rep_min: 6, rep_max: 8 });
    logSession({ date: '2026-11-02', gymId: city, exercises: [{ id: SQUAT, sets: sets(100, 7) }] });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: SQUAT, sets: sets(100, 8) }] });
    const s = suggestionFor(SQUAT, city)!;
    expect(s.weightKg).toBe(102.5);
    expect(s.targetReps).toBe(6);
  });

  it('4. a missed rep range: holds the weight and aims for the bottom of the range', () => {
    setExercisePrefs(OHP, { rep_min: 8, rep_max: 12 });
    logSession({ date: '2026-11-02', gymId: city, exercises: [{ id: OHP, sets: sets(50, 8) }] });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: OHP, sets: sets(50, 6) }] });
    const s = suggestionFor(OHP, city)!;
    expect(s.weightKg).toBe(50);
    expect(s.targetReps).toBe(8);
  });

  it('a suggestion that keeps the weight is today’s target: rows, dock and card agree', () => {
    // Revised in 1.6: this used to assert that the rows kept last time's 80 × 7 while the card
    // said "Try 80 kg × 8". The card and the rows disagreeing read as a bug; only a suggestion
    // that adds load still waits for "Use" (next test).
    setExercisePrefs(BENCH, { rep_min: 6, rep_max: 10 });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 7) }] });
    const e = buildDraftExercise(BENCH, ctx(city))!;
    expect(e.suggestion).toMatchObject({ weightKg: 80, targetReps: 8, optIn: false });
    // Nothing is written into the sets: the suggestion is read on top, so "Not today" can drop it.
    expect(e.sets.every((s) => s.weightKg == null && s.reps == null && s.targetReps == null)).toBe(true);
    expect(e.sets.map((_, i) => setDefaults(e, i))).toEqual(e.sets.map(() => expect.objectContaining({ weightKg: 80, reps: 8 })));
    expect(applySuggestion(e)).toBe(e);
    expect(setDefaults({ ...e, suggestionStatus: 'dismissed' }, 0)).toMatchObject({ weightKg: 80, reps: 7 });
  });

  it('a suggestion that adds weight waits for "Use": the rows keep last time’s numbers', () => {
    setExercisePrefs(BENCH, { rep_min: 6, rep_max: 8 });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 8) }] });
    const e = buildDraftExercise(BENCH, ctx(city))!;
    expect(e.suggestion).toMatchObject({ weightKg: 82.5, targetReps: 6, optIn: true });
    expect(setDefaults(e, 0)).toMatchObject({ weightKg: 80, reps: 8 });
    const used = applySuggestion(e);
    expect(setDefaults(used, 0)).toMatchObject({ weightKg: 82.5, reps: 6 });
    expect(used.sets.every((s) => s.weightKg == null && !s.completed)).toBe(true);
  });

  it('Upper B: a saved "3 × 10" in an 8–10 range after 24 kg × 8 shows 24 × 9 on the card, every row and the dock', () => {
    // Found on a phone: the card said "Try 24 kg each × 9" while the rows and dock showed the
    // saved workout's fixed 10 reps. The fixed target sits inside the range double progression
    // moves through, so the suggestion (from last time) sets today's reps.
    const tpl = saveTemplate({
      folderId: null,
      name: 'Upper B',
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: 'te-incline',
          exerciseId: INCLINE_DB,
          name: 'Incline Bench Press (Dumbbell)',
          supersetGroup: null,
          repMin: 8,
          repMax: 10,
          targetRir: 2,
          restSec: 150,
          loadType: 'per_dumbbell',
          progression: 'double',
          notes: null,
          alternatives: [],
          sets: [
            { id: 'w', setType: 'warmup' as const, targetReps: 8, targetWeightKg: null, targetRir: null, targetDurationSec: null, targetDistanceM: null },
            ...[1, 2, 3].map((i) => ({ id: `s${i}`, setType: 'normal' as const, targetReps: 10, targetWeightKg: null, targetRir: null, targetDurationSec: null, targetDistanceM: null })),
          ],
        },
      ],
    });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: INCLINE_DB, loadType: 'per_dumbbell', sets: [{ w: 12, r: 8, type: 'warmup' }, { w: 24, r: 8, rir: 1 }, { w: 24, r: 8, rir: 1 }, { w: 24, r: 8, rir: 2 }] }] });
    updatePreferences({ active_gym_id: city });
    expect(w().startTemplate(tpl)).toBe(true);
    const e = w().draft!.exercises[0];
    expect(e.suggestion).toMatchObject({ weightKg: 24, targetReps: 9, optIn: false });
    const work = e.sets.map((s, i) => ({ s, i })).filter(({ s }) => s.setType === 'normal');
    // Rows (placeholders) and the dock (filledSet, what a tick records) both say 24 × 9.
    for (const { i } of work) {
      expect(setDefaults(e, i)).toMatchObject({ weightKg: 24, reps: 9 });
      expect(filledSet(e, i)).toMatchObject({ weightKg: 24, reps: 9 });
    }
    // The warm-up keeps its own numbers.
    expect(filledSet(e, 0)).toMatchObject({ weightKg: 12, reps: 8 });
    // One tap logs 24 × 9; "Not today" puts the saved workout's 10 back on the sets left.
    expect(w().completeSet(e.id, work[0].s.id, { noTimer: true })).toBe(true);
    expect(w().draft!.exercises[0].sets[work[0].i]).toMatchObject({ weightKg: 24, reps: 9, completed: true });
    w().dismissSuggestion(e.id);
    const after = w().draft!.exercises[0];
    expect(filledSet(after, work[1].i)).toMatchObject({ weightKg: 24, reps: 10 });
    expect(after.sets[work[0].i]).toMatchObject({ weightKg: 24, reps: 9 });
  });
});

describe('5. equipment changes keep their own history', () => {
  it('a chest press machine does not borrow the barbell bench numbers', () => {
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 8) }] });
    const machine = buildDraftExercise(CHEST_PRESS, ctx(city))!;
    expect(machine.suggestion).toBeNull();
    expect(machine.previous).toBeNull();
    expect(setDefaults(machine, 0).weightKg).toBeNull();
  });

  it('a machine at another gym: no suggestion from the other gym’s stack; last time shown, marked', () => {
    setExercisePrefs(LEG_EXT, { rep_min: 10, rep_max: 15 });
    logSession({ date: '2026-11-02', gymId: city, exercises: [{ id: LEG_EXT, sets: sets(45, 13) }] });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: LEG_EXT, sets: sets(45, 14) }] });
    expect(suggestionFor(LEG_EXT, city)).toMatchObject({ weightKg: 45 });
    const there = buildDraftExercise(LEG_EXT, ctx(riverside))!;
    expect(there.suggestion).toBeNull();
    expect(there.previous?.match).toBe('other_gym');
    expect(exerciseHistory(LEG_EXT, 6, riverside, null, undefined, 'stack', { machineLoad: true })).toEqual([]);
    // Once it has been done at Riverside, Riverside's own numbers drive it.
    logSession({ date: '2026-11-08', gymId: riverside, exercises: [{ id: LEG_EXT, sets: sets(60, 10) }] });
    expect(suggestionFor(LEG_EXT, riverside)).toMatchObject({ weightKg: 60, targetReps: 11 });
    expect(suggestionFor(LEG_EXT, city)).toMatchObject({ weightKg: 45 });
  });

  it('another machine at the same gym: no fallback to the first machine', () => {
    setExercisePrefs(LEG_EXT, { rep_min: 10, rep_max: 15 });
    const a = saveEquipment({ gym_id: city, name: 'Leg extension A', kind: 'machine_selectorized' });
    const b = saveEquipment({ gym_id: city, name: 'Leg extension B', kind: 'machine_selectorized' });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: LEG_EXT, equipmentId: a, sets: sets(45, 12) }] });
    expect(suggestionFor(LEG_EXT, city, a)).toMatchObject({ weightKg: 45 });
    expect(suggestionFor(LEG_EXT, city, b)).toBeNull();
    expect(previousPerformance(LEG_EXT, city, undefined, b)?.match).toBe('other_machine');
  });

  it('a tick never records another gym’s or another machine’s weight; reps and a same-gym machine still fill in', () => {
    setExercisePrefs(LEG_EXT, { rep_min: 10, rep_max: 15 });
    const a = saveEquipment({ gym_id: city, name: 'Leg extension A', kind: 'machine_selectorized' });
    const b = saveEquipment({ gym_id: city, name: 'Leg extension B', kind: 'machine_selectorized' });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: LEG_EXT, equipmentId: a, sets: sets(45, 12) }] });
    // Same machine: its own numbers are what a tick records (last time's 45 kg, with the
    // suggestion's one more rep, which keeps the weight and so is today's target).
    const same = buildDraftExercise(LEG_EXT, ctx(city), null, { equipmentId: a })!;
    expect(same.previous?.otherLoad).toBeFalsy();
    expect(same.suggestion).toMatchObject({ weightKg: 45, targetReps: 13, optIn: false });
    expect(setDefaults(same, 0)).toMatchObject({ weightKg: 45, reps: 13, source: 'target' });
    expect(setDefaults({ ...same, suggestionStatus: 'dismissed' }, 0)).toMatchObject({ weightKg: 45, reps: 12, source: 'previous' });
    // Another machine at the same gym, and the same lift at another gym: shown, not recorded.
    const other = buildDraftExercise(LEG_EXT, ctx(city), null, { equipmentId: b })!;
    const away = buildDraftExercise(LEG_EXT, ctx(riverside))!;
    for (const ex of [other, away]) {
      expect(ex.previous?.otherLoad).toBe(true);
      expect(ex.previous?.sets[0]?.weightKg).toBe(45);
      expect(setDefaults(ex, 0)).toMatchObject({ weightKg: null, reps: 12 });
    }
  });

  it('free weights at another gym keep last time’s weight as the tick value', () => {
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 7) }] });
    const away = buildDraftExercise(BENCH, ctx(riverside))!;
    expect(away.previous?.otherLoad).toBeFalsy();
    expect(setDefaults(away, 0).weightKg).toBe(80);
  });

  it('free weights still compare across gyms (a 20 kg dumbbell is 20 kg anywhere)', () => {
    setExercisePrefs(BENCH, { rep_min: 6, rep_max: 10 });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 7) }] });
    expect(suggestionFor(BENCH, riverside)).toMatchObject({ weightKg: 80, targetReps: 8 });
  });

  it('machine history without any gym still works when no gym is used', () => {
    setExercisePrefs(LEG_EXT, { rep_min: 10, rep_max: 15 });
    logSession({ date: '2026-11-05', gymId: null, exercises: [{ id: LEG_EXT, sets: sets(45, 12) }] });
    expect(suggestionFor(LEG_EXT, null)).toMatchObject({ weightKg: 45, targetReps: 13 });
  });
});

describe('6. a temporary substitution', () => {
  it('logs to the substitute; the original’s history and suggestion are unchanged', () => {
    setExercisePrefs(BENCH, { rep_min: 6, rep_max: 10 });
    updatePreferences({ active_gym_id: city });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: BENCH, sets: sets(80, 7) }] });
    const before = suggestionFor(BENCH, city);
    const tpl = saveTemplate({
      folderId: null,
      name: 'Push',
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: 'te-bench',
          exerciseId: BENCH,
          name: 'Bench Press (Barbell)',
          supersetGroup: null,
          repMin: 6,
          repMax: 10,
          targetRir: 2,
          restSec: 150,
          loadType: null,
          progression: 'double',
          notes: null,
          alternatives: [],
          sets: [1, 2, 3].map((i) => ({ id: `s${i}`, setType: 'normal' as const, targetReps: null, targetWeightKg: null, targetRir: 2, targetDurationSec: null, targetDistanceM: null })),
        },
      ],
    });
    expect(w().startTemplate(tpl)).toBe(true);
    const id = w().draft!.exercises[0].id;
    w().replaceExercise(id, DB_BENCH, 'keep', 'today');
    const sub = w().draft!.exercises[0];
    expect(sub.exerciseId).toBe(DB_BENCH);
    // The substitute has no history: nothing is suggested from the barbell's numbers.
    expect(sub.suggestion).toBeNull();
    expect(sub.sets.every((s) => s.targetWeightKg == null)).toBe(true);
    for (const s of sub.sets) {
      w().updateSet(sub.id, s.id, { weightKg: 34, reps: 12 });
      expect(w().completeSet(sub.id, s.id, { noTimer: true })).toBe(true);
    }
    expect(w().finish()).not.toBeNull();
    expect(exerciseHistory(BENCH, 10).map((h) => h.sets.map((s) => s.weightKg))).toEqual([[80, 80, 80]]);
    expect(exerciseHistory(DB_BENCH, 10).map((h) => h.sets.map((s) => s.weightKg))).toEqual([[34, 34, 34]]);
    expect(suggestionFor(BENCH, city)).toEqual(before);
  });
});

describe('the rest timer names the next set with last time’s numbers', () => {
  const tpl = (exerciseId: string, name: string) =>
    saveTemplate({
      folderId: null,
      name: 'Day',
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: 'te-1',
          exerciseId,
          name,
          supersetGroup: null,
          repMin: 6,
          repMax: 10,
          targetRir: 2,
          restSec: 120,
          loadType: null,
          progression: 'double',
          notes: null,
          alternatives: [],
          sets: [1, 2, 3].map((i) => ({ id: `s${i}`, setType: 'normal' as const, targetReps: null, targetWeightKg: null, targetRir: 2, targetDurationSec: null, targetDistanceM: null })),
        },
      ],
    });

  it('"Next: Bench Press (Barbell) · Set 2 · last 80 × 7" after ticking set 1', () => {
    updatePreferences({ active_gym_id: city });
    logSession({
      date: '2026-11-05',
      gymId: city,
      exercises: [
        {
          id: BENCH,
          sets: [
            { w: 80, r: 8 },
            { w: 80, r: 7 },
            { w: 80, r: 6 },
          ],
        },
      ],
    });
    w().startTemplate(tpl(BENCH, 'Bench Press (Barbell)'));
    const e = w().draft!.exercises[0];
    expect(nextSetLabel(w().draft!, e.id, e.sets[0].id)).toBe(`Next: ${e.name} · Set 2`);
    expect(w().completeSet(e.id, e.sets[0].id)).toBe(true);
    expect(useRestTimer.getState().timer?.reason).toBe(`Next: ${e.name} · Set 2 · last 80 × 7`);
  });

  it('after Set 1 with the warm-ups left unticked, names Set 2, not Warm-up 1 (usability U13)', () => {
    w().startTemplate(tpl(BENCH, 'Bench Press (Barbell)'));
    w().addSet(w().draft!.exercises[0].id, 'warmup');
    w().addSet(w().draft!.exercises[0].id, 'warmup');
    const e = w().draft!.exercises[0];
    const first = e.sets.findIndex((s) => s.setType !== 'warmup');
    expect(first).toBeGreaterThan(0);
    expect(nextSetLabel(w().draft!, e.id, e.sets[first].id)).toBe(`Next: ${e.name} · Set 2`);
    // Before any working set, a warm-up still leads to the next warm-up.
    expect(nextSetLabel(w().draft!, e.id, e.sets[0].id)).toBe(`Next: ${e.name} · Warm-up 2`);
  });

  it('marks numbers from another gym’s machine, and leaves them out when there are none', () => {
    updatePreferences({ active_gym_id: riverside });
    logSession({ date: '2026-11-05', gymId: city, exercises: [{ id: LEG_EXT, sets: sets(45, 12) }] });
    w().startTemplate(tpl(LEG_EXT, 'Leg Extension'));
    const e = w().draft!.exercises[0];
    expect(e.previous?.match).toBe('other_gym');
    expect(nextSetLabel(w().draft!, e.id, e.sets[0].id, { weight: 'kg', distance: 'km' })).toBe(`Next: ${e.name} · Set 2 · last 45 × 12 (other gym)`);
    useWorkout.setState({ draft: null, undoStack: [] });
    w().startTemplate(tpl(CHEST_PRESS, 'Chest Press'));
    const m = w().draft!.exercises[0];
    expect(nextSetLabel(w().draft!, m.id, m.sets[0].id, { weight: 'kg', distance: 'km' })).toBe(`Next: ${m.name} · Set 2`);
  });
});

describe('Setup sheet fields follow the equipment', () => {
  const all = SETTING_FIELDS.map((f) => f.key);

  it('a cable pushdown starts with cable height and handle; seat is a chip away', () => {
    const r = setupFields({ equipment: 'cable', loadType: 'stack', filled: [], all });
    expect(r.fields.slice(0, 2)).toEqual(['cable_height', 'attachment']);
    expect(r.more).toContain('seat');
    expect([...r.fields, ...r.more].sort()).toEqual([...all].sort());
  });

  it('a chest press machine starts with seat and backrest; a barbell with bench angle and safeties', () => {
    expect(setupFields({ equipment: 'machine_selectorized', loadType: 'stack', filled: [], all }).fields.slice(0, 2)).toEqual(['seat', 'backrest']);
    expect(setupFields({ equipment: 'barbell', loadType: 'total', filled: [], all }).fields.slice(0, 2)).toEqual(['bench_angle', 'safety']);
  });

  it('a stack without known equipment is treated as a machine; nothing known gives the old six', () => {
    expect(setupFields({ equipment: null, loadType: 'stack', filled: [], all }).fields[0]).toBe('seat');
    expect(setupFields({ equipment: null, loadType: 'total', filled: [], all }).fields).toEqual(['seat', 'backrest', 'bench_angle', 'chest_pad', 'pad', 'safety']);
  });

  it('fields with a value (custom ones too) always come first and are never chips', () => {
    const r = setupFields({ equipment: 'cable', loadType: 'stack', filled: ['pin_hole', 'seat'], all });
    expect(r.fields.slice(0, 3)).toEqual(['pin_hole', 'seat', 'cable_height']);
    expect(r.more).not.toContain('seat');
  });

  it('cleanSetup trims values and drops empty ones', () => {
    expect(cleanSetup({ seat: ' 4 ', pad: '', cable_height: '   ', attachment: 'Rope' })).toEqual({ seat: '4', attachment: 'Rope' });
  });
});

describe('notes and setup typed mid-workout are saved as they are typed', () => {
  it('typing coalesces into one undo step and survives a reload', () => {
    updatePreferences({ active_gym_id: city });
    w().startEmpty('Push');
    w().addExercises([BENCH]);
    const e = w().draft!.exercises[0];
    const before = w().undoStack.length;
    for (const v of ['P', 'Pa', 'Pause', 'Pause on the chest']) w().updateExercise(e.id, { notes: v });
    for (const v of ['5', '5 ']) w().updateExercise(e.id, { settings: cleanSetup({ safety: v, bench_angle: '' }) });
    expect(w().undoStack.length).toBe(before + 2);
    flushDraft();
    useWorkout.setState({ draft: null, undoStack: [] });
    w().hydrate();
    expect(w().draft!.exercises[0]).toMatchObject({ notes: 'Pause on the chest', settings: { safety: '5' } });
  });
});
