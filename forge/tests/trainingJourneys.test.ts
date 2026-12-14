/**
 * Phase 11 training journeys at the data level, across modules: a plan from the generator is
 * saved, started and followed; a missed workout is rescheduled; a rotation waits; plans are
 * switched and archived; the user's own edits survive; a backup restores it all; changing units
 * never rewrites stored numbers. The clock is faked so days really pass. The same journeys are
 * driven through the UI by e2e/training-journeys.cjs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, today, type DayKey } from '@/core/dates';
import { updateExercise } from '@/core/training/planEdit';
import { generatePlan, isRecoverySession, type GeneratorInput } from '@/core/training/planGenerator';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { exerciseSeries } from '@/db/repos/analytics';
import { exportBackup, restoreBackup } from '@/db/repos/backup';
import { hiddenExerciseIds, seedExercises, setExerciseHidden } from '@/db/repos/exercises';
import { gymUnavailableEquipment, saveGym, setEquipmentUnavailable } from '@/db/repos/gyms';
import { exerciseLookup, savePlanCopy } from '@/db/repos/premade';
import {
  activeProgram,
  archiveProgram,
  doMissedToday,
  getProgram,
  listPrograms,
  listScheduled,
  missedWorkouts,
  moveScheduled,
  plansFor,
  rollRotation,
  saveProgram,
  skipMissed,
  startProgram,
} from '@/db/repos/programs';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { getTemplate } from '@/db/repos/templates';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const DAY0 = new Date('2026-12-07T12:00:00'); // a Monday, local noon
const base: GeneratorInput = { daysPerWeek: 3, sessionMinutes: 60, goal: 'hypertrophy', level: 'beginner', equipment: 'gym', scheduleMode: 'calendar' };
const setDay = (key: DayKey) => vi.setSystemTime(new Date(`${key}T12:00:00`));
const workoutsBetween = (from: DayKey, to: DayKey, programId: string) => listScheduled(from, to).filter((s) => s.program_id === programId && s.kind === 'workout');

function savePlan(patch: Partial<GeneratorInput> = {}) {
  const lookup = exerciseLookup();
  const draft = generatePlan({ ...base, ...patch }, lookup);
  return { draft, ...savePlanCopy(draft, lookup, { weekStart: 0 }) };
}

describe('training journeys (data level)', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DAY0);
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updatePreferences({ unit_weight: 'kg', week_start: 0 });
  });
  afterEach(() => vi.useRealTimers());

  it('a beginner 3-day plan is saved, started and followed; logging a workout means it is not missed', () => {
    const { programId, draft } = savePlan();
    expect(draft.sessions.filter((s) => !isRecoverySession(s))).not.toHaveLength(0);
    startProgram(programId, today());
    expect(activeProgram()?.id).toBe(programId);
    const week = workoutsBetween(today(), addDays(today(), 6), programId);
    expect(week).toHaveLength(3);
    // Every planned workout points at one of the user's own saved workouts (copies, not premade data).
    for (const w of week) expect(getTemplate(w.template_id!)).not.toBeNull();

    // Do the first one on its day, skip the second, check the day after the second.
    const [first, second] = week;
    setDay(first!.date);
    logSession({ date: first!.date, programId, templateId: first!.template_id, exercises: [{ id: 'bench-press-barbell', sets: [{ w: 60, r: 8, rir: 2 }] }] });
    setDay(addDays(second!.date, 1));
    const missed = missedWorkouts();
    expect(missed.map((m) => m.id)).toEqual([second!.id]);
  });

  it('a missed workout can be done today (rescheduled), and that survives a plan restart', () => {
    const { programId } = savePlan();
    startProgram(programId, today());
    const [first] = workoutsBetween(today(), addDays(today(), 6), programId);
    setDay(addDays(first!.date, 1));
    expect(missedWorkouts().map((m) => m.id)).toEqual([first!.id]);
    const undo = doMissedToday(first!.id);
    const moved = plansFor(today()).find((s) => s.id === first!.id)!;
    expect(moved.date).toBe(today());
    expect(moved.original_date).toBe(first!.date);
    expect(missedWorkouts()).toEqual([]);
    // Editing and saving the active plan rebuilds the calendar but keeps the user's move
    // (1.4 rebuilt every planned row from today and lost it).
    saveProgram({ ...getProgram(programId)!, name: 'My plan, edited' });
    expect(getProgram(programId)!.name).toBe('My plan, edited');
    expect(plansFor(today()).some((s) => s.id === first!.id && s.original_date === first!.date)).toBe(true);
    undo();
    expect(listScheduled(first!.date, first!.date).some((s) => s.id === first!.id)).toBe(true);
  });

  it('skipping a missed workout continues with the next one; rest days are never missed', () => {
    const { programId } = savePlan({ daysPerWeek: 2 });
    startProgram(programId, today());
    const all = listScheduled(today(), addDays(today(), 13)).filter((s) => s.program_id === programId);
    expect(all.some((s) => s.kind === 'rest')).toBe(true);
    setDay(addDays(today(), 10));
    const missed = missedWorkouts();
    // Only workouts are offered, never rest days.
    expect(missed.length).toBeGreaterThan(0);
    expect(missed.every((m) => m.kind === 'workout')).toBe(true);
    for (const m of missed) skipMissed(m.id);
    expect(missedWorkouts()).toEqual([]);
  });

  it('a rotation that waits for you puts the next workout on the day you come back', () => {
    const { programId } = savePlan({ daysPerWeek: 3, scheduleMode: 'rotation' });
    const p = getProgram(programId)!;
    db().run('UPDATE programs SET meta_json = ? WHERE id = ?', [JSON.stringify({ ...p.meta, advance: 'on_complete' }), programId]);
    startProgram(programId, today());
    const next = () => listScheduled(today(), addDays(today(), 30)).find((s) => s.program_id === programId && s.kind === 'workout' && s.status === 'planned')!;
    const firstTemplate = next().template_id;
    // Away for five days: nothing done, the first workout waits for you instead of being missed.
    setDay(addDays(today(), 5));
    rollRotation(programId);
    expect(next().date).toBe(today());
    expect(next().template_id).toBe(firstTemplate);
  });

  it('switching plans keeps one active plan, pauses the other and keeps its history; archiving hides without deleting', () => {
    const a = savePlan({ daysPerWeek: 3 });
    const b = savePlan({ daysPerWeek: 4, level: 'intermediate' });
    startProgram(a.programId, today());
    const [first] = workoutsBetween(today(), addDays(today(), 6), a.programId);
    logSession({ date: first!.date, programId: a.programId, templateId: first!.template_id, exercises: [{ id: 'back-squat-barbell', sets: [{ w: 80, r: 5, rir: 2 }] }] });
    startProgram(b.programId, addDays(today(), 1));
    expect(activeProgram()?.id).toBe(b.programId);
    expect(getProgram(a.programId)!.status).toBe('paused');
    const sessions = () => db().get<{ n: number }>("SELECT COUNT(*) n FROM workout_sessions WHERE program_id = ? AND deleted_at IS NULL", [a.programId])!.n;
    expect(sessions()).toBe(1);
    archiveProgram(a.programId);
    expect(listPrograms().some((p) => p.id === a.programId)).toBe(false);
    expect(listPrograms({ includeArchived: true }).some((p) => p.id === a.programId)).toBe(true);
    expect(sessions()).toBe(1);
  });

  it('edits made before saving (reps, RIR, rest) are what the saved workout prescribes', () => {
    const lookup = exerciseLookup();
    const draft = generatePlan(base, lookup);
    const s = draft.sessions[0]!;
    const edited = updateExercise(draft, s.key, 0, { repMin: 6, repMax: 9, rir: 1, restSec: 150 });
    const r = savePlanCopy(edited, lookup, { weekStart: 0 });
    const t = getTemplate(r.templateIds[s.key]!)!;
    const e = t.exercises[0]!;
    const work = e.sets.filter((x) => x.setType !== 'warmup');
    expect(work.every((x) => (x.repMin ?? e.repMin) === 6 && (x.repMax ?? e.repMax) === 9)).toBe(true);
    expect(work.every((x) => x.targetRir === 1)).toBe(true);
    expect(e.restSec).toBe(150);
  });

  it('a backup carries plans, moves, hidden exercises, unavailable equipment and training answers into a fresh install', async () => {
    const { programId } = savePlan();
    startProgram(programId, today());
    const [first, second] = workoutsBetween(today(), addDays(today(), 6), programId);
    moveScheduled(second!.id, addDays(second!.date, 1));
    logSession({ date: first!.date, programId, templateId: first!.template_id, exercises: [{ id: 'bench-press-barbell', sets: [{ w: 60, r: 8, rir: 2 }] }] });
    setExerciseHidden('incline-press-smith', true);
    const gym = saveGym({ name: 'Garage' });
    setEquipmentUnavailable(gym, 'smith_machine');
    updateProfile({ training_prefs: { ...getProfile().training_prefs, focus: { side_delts: 'emphasis', biceps: 'priority' }, lagging: ['rear_delts'], avoidExercises: ['upright-row'], volumeStyle: 'lvhe' } });
    archiveProgram(savePlan({ daysPerWeek: 2 }).programId);

    const backup = JSON.parse(JSON.stringify(exportBackup()));
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    restoreBackup(backup);

    expect(getProgram(programId)!.status).toBe('active');
    const moved = listScheduled(today(), addDays(today(), 7)).find((s) => s.id === second!.id)!;
    expect(moved.original_date).toBe(second!.date);
    expect(hiddenExerciseIds().has('incline-press-smith')).toBe(true);
    expect(gymUnavailableEquipment(gym)).toEqual(['smith_machine']);
    const tp = getProfile().training_prefs;
    expect(tp.focus).toEqual({ side_delts: 'emphasis', biceps: 'priority' });
    expect(tp.lagging).toEqual(['rear_delts']);
    expect(tp.avoidExercises).toEqual(['upright-row']);
    expect(tp.volumeStyle).toBe('lvhe');
    expect(listPrograms({ includeArchived: true }).filter((p) => p.archivedAt != null)).toHaveLength(1);
    expect(db().get<{ n: number }>('SELECT COUNT(*) n FROM workout_sessions WHERE deleted_at IS NULL')!.n).toBe(1);
  });

  it('changing units never rewrites stored weights or the estimated 1RM', () => {
    logSession({ date: today(), exercises: [{ id: 'bench-press-barbell', sets: [{ w: 100, r: 5, rir: 1 }] }] });
    const kg = () => db().all<{ weight_kg: number }>('SELECT weight_kg FROM sets WHERE deleted_at IS NULL').map((r) => r.weight_kg);
    const before = { sets: kg(), e1rm: exerciseSeries('bench-press-barbell').map((p) => p.bestE1rm) };
    updatePreferences({ unit_weight: 'lb' });
    expect(getPreferences().unit_weight).toBe('lb');
    expect(kg()).toEqual(before.sets);
    expect(exerciseSeries('bench-press-barbell').map((p) => p.bestE1rm)).toEqual(before.e1rm);
    updatePreferences({ unit_weight: 'kg' });
    expect(kg()).toEqual(before.sets);
  });
});
