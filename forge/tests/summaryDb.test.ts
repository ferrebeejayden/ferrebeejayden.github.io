/** Workout summary against a real database: records, comparison, deloads and saved-workout updates. */
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/db/driver';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { saveEquipment, saveGym } from '@/db/repos/gyms';
import { detectSessionPrs } from '@/db/repos/records';
import { getSession } from '@/db/repos/sessions';
import { updatePreferences } from '@/db/repos/settings';
import { getTemplate, saveTemplate } from '@/db/repos/templates';
import { loadSummaryComparison, loadSummaryCore, sessionIsDeload } from '@/features/summary/data';
import { createWorkoutFromSession, listUpdateTargets, previewWorkoutUpdate, updateWorkoutFromSession } from '@/features/summary/saveOptions';

import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

let bench: string;
let fly: string;
let press: string;
let dbPress: string;
let pushdown: string;

beforeEach(async () => {
  await freshDb();
  updatePreferences({ unit_weight: 'kg' });
  bench = saveCustomExercise({ name: 'Bench', primary: ['chest'], secondary: ['triceps', 'front_delts'], equipment: 'barbell', loadType: 'total' });
  fly = saveCustomExercise({ name: 'Fly', primary: ['chest'], secondary: [], equipment: 'dumbbell', loadType: 'per_dumbbell' });
  press = saveCustomExercise({ name: 'Machine press', primary: ['chest'], secondary: ['triceps'], equipment: 'machine_selectorized', loadType: 'stack' });
  dbPress = saveCustomExercise({ name: 'DB press', primary: ['chest'], secondary: ['triceps'], equipment: 'dumbbell', loadType: 'per_dumbbell' });
  pushdown = saveCustomExercise({ name: 'Pushdown', primary: ['triceps'], secondary: [], equipment: 'cable', loadType: 'stack' });
  invalidateExerciseIndex();
});

const prsOf = (sessionId: string) => getSession(sessionId)!.prs;
const kinds = (sessionId: string, exerciseId: string) =>
  prsOf(sessionId)
    .filter((p) => p.exercise_id === exerciseId)
    .map((p) => p.kind)
    .sort();

describe('records only compare like with like', () => {
  it('machines: each machine has its own records', () => {
    const g = saveGym({ name: 'Main' });
    const m1 = saveEquipment({ gym_id: g, name: 'Chest press A', kind: 'machine_selectorized' });
    const m2 = saveEquipment({ gym_id: g, name: 'Chest press B', kind: 'machine_selectorized' });
    logSession({ date: '2026-11-02', gymId: g, exercises: [{ id: press, equipmentId: m1, sets: [{ w: 50, r: 10 }] }] });
    // Heavier numbers on another machine are not a record: nothing on that machine to beat.
    const s2 = logSession({ date: '2026-11-04', gymId: g, exercises: [{ id: press, equipmentId: m2, sets: [{ w: 70, r: 10 }] }] }).sessionId;
    expect(prsOf(s2)).toEqual([]);
    // Back on machine A: compared with machine A only (50), not B (70).
    const s3 = logSession({ date: '2026-11-06', gymId: g, exercises: [{ id: press, equipmentId: m1, sets: [{ w: 52.5, r: 10 }] }] }).sessionId;
    const w3 = prsOf(s3).find((p) => p.kind === 'weight');
    expect(w3?.value).toBe(52.5);
    expect(detectSessionPrs(s3).find((h) => h.kind === 'weight')?.previous).toBe(50);
  });

  it('machine without a recorded machine: compared within the same gym', () => {
    const a = saveGym({ name: 'A' });
    const b = saveGym({ name: 'B' });
    logSession({ date: '2026-11-02', gymId: a, exercises: [{ id: pushdown, sets: [{ w: 40, r: 10 }] }] });
    const sb = logSession({ date: '2026-11-04', gymId: b, exercises: [{ id: pushdown, sets: [{ w: 50, r: 10 }] }] }).sessionId;
    expect(prsOf(sb)).toEqual([]);
    const sa = logSession({ date: '2026-11-06', gymId: a, exercises: [{ id: pushdown, sets: [{ w: 42.5, r: 10 }] }] }).sessionId;
    expect(kinds(sa, pushdown)).toContain('weight');
  });

  it('free weights: compared across gyms', () => {
    const a = saveGym({ name: 'A' });
    const b = saveGym({ name: 'B' });
    logSession({ date: '2026-11-02', gymId: a, exercises: [{ id: bench, sets: [{ w: 100, r: 5 }] }] });
    const s = logSession({ date: '2026-11-04', gymId: b, exercises: [{ id: bench, sets: [{ w: 105, r: 5 }] }] }).sessionId;
    expect(kinds(s, bench)).toContain('weight');
  });

  it('load types: a change of weight method starts a fresh record line', () => {
    logSession({ date: '2026-11-02', exercises: [{ id: dbPress, sets: [{ w: 30, r: 10 }] }] });
    // Entered as the total of both dumbbells: bigger number, different method, no record.
    const s = logSession({ date: '2026-11-04', exercises: [{ id: dbPress, loadType: 'total', sets: [{ w: 60, r: 10 }] }] }).sessionId;
    expect(prsOf(s)).toEqual([]);
    const s2 = logSession({ date: '2026-11-06', exercises: [{ id: dbPress, sets: [{ w: 32, r: 10 }] }] }).sessionId;
    expect(kinds(s2, dbPress)).toContain('weight');
  });

  it('warm-ups are excluded from records', () => {
    logSession({ date: '2026-11-02', exercises: [{ id: bench, sets: [{ w: 100, r: 5 }] }] });
    const s = logSession({
      date: '2026-11-04',
      exercises: [
        {
          id: bench,
          sets: [
            { w: 110, r: 1, type: 'warmup' },
            { w: 95, r: 5 },
          ],
        },
      ],
    }).sessionId;
    expect(kinds(s, bench)).not.toContain('weight');
    expect(prsOf(s).every((p) => p.set_id == null || getSession(s)!.logs[0].sets.find((x) => x.id === p.set_id)?.set_type !== 'warmup')).toBe(true);
  });

  it('weight, reps-at-weight, e1RM and volume records with what they beat; detection writes nothing', () => {
    logSession({ date: '2026-11-02', exercises: [{ id: bench, sets: [{ w: 100, r: 5 }, { w: 90, r: 8 }] }] });
    const s = logSession({ date: '2026-11-04', exercises: [{ id: bench, sets: [{ w: 102.5, r: 5 }, { w: 90, r: 10 }] }] }).sessionId;
    expect(kinds(s, bench)).toEqual(expect.arrayContaining(['weight', 'reps_at_weight', 'e1rm', 'session_volume', 'set_volume']));
    const before = db().get<{ n: number }>('SELECT COUNT(*) AS n FROM personal_records')!.n;
    const hits = detectSessionPrs(s);
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM personal_records')!.n).toBe(before);
    expect(hits.find((h) => h.kind === 'weight')?.previous).toBe(100);
    expect(hits.find((h) => h.kind === 'reps_at_weight')).toMatchObject({ value: 10, previous: 8 });
  });
});

describe('summary data', () => {
  it('totals, muscles and gym', () => {
    const g = saveGym({ name: 'Garage' });
    const id = logSession({
      date: '2026-11-02',
      gymId: g,
      exercises: [
        { id: bench, sets: [{ w: 60, r: 10, type: 'warmup' }, { w: 100, r: 5 }, { w: 100, r: 5 }] },
        { id: pushdown, sets: [{ w: 30, r: 12 }] },
      ],
    }).sessionId;
    const core = loadSummaryCore(id)!;
    expect(core.totals).toMatchObject({ workingSets: 3, warmupSets: 1, reps: 22, exercisesCompleted: 2 });
    expect(core.gymName).toBe('Garage');
    const tri = core.muscles.muscles.find((m) => m.muscle === 'triceps')!;
    expect(tri).toMatchObject({ direct: 1, secondary: 2 });
    expect(core.muscles.muscles.find((m) => m.muscle === 'chest')).toMatchObject({ direct: 2, secondary: 0 });
  });

  it('comparison: improvements, and a deload is shown as planned, not worse', () => {
    logSession({ date: '2026-11-02', exercises: [{ id: bench, sets: [{ w: 100, r: 5, rir: 2 }, { w: 100, r: 5, rir: 1 }] }] });
    const up = logSession({ date: '2026-11-04', exercises: [{ id: bench, sets: [{ w: 102.5, r: 5, rir: 1 }, { w: 102.5, r: 5, rir: 1 }] }] }).sessionId;
    const r = loadSummaryComparison(up)!;
    expect(r.rows[0]).toMatchObject({ verdict: 'improved', previousDate: '2026-11-02' });
    expect(r.rows[0].weightDiffKg).toBeCloseTo(2.5);
    expect(r.rows[0].rirDiff).toBeCloseTo(-0.5);
    expect(r.rows[0].previousSets).toEqual([
      { weightKg: 100, reps: 5 },
      { weightKg: 100, reps: 5 },
    ]);
    expect(r.prPrevious.get(`${bench}|weight`)).toBe(100);
    expect(r.session?.ref.basis).toBe('similar');

    const light = logSession({ date: '2026-11-06', exercises: [{ id: bench, sets: [{ w: 80, r: 5 }, { w: 80, r: 5 }] }] }).sessionId;
    expect(loadSummaryComparison(light)!.rows[0].verdict).toBe('lower');
    const deload = loadSummaryComparison(light, { deloadFlag: true })!;
    expect(deload.rows[0].verdict).toBe('lighter_by_plan');
    expect(deload.summary.tone).toBe('neutral');
    expect(deload.summary.lower).toBe(0);
  });

  it('deloads planned in the calendar are recognised without the flag', () => {
    const t = Date.now();
    db().run(`INSERT INTO scheduled_workouts (id, date, is_deload, created_at, updated_at) VALUES ('sch', '2026-11-04', 1, ?, ?)`, [t, t]);
    const id = logSession({ date: '2026-11-04', exercises: [{ id: bench, sets: [{ w: 80, r: 5 }] }] }).sessionId;
    expect(sessionIsDeload(id)).toBe(false);
    db().run(`UPDATE workout_sessions SET scheduled_id = 'sch' WHERE id = ?`, [id]);
    expect(sessionIsDeload(id)).toBe(true);
    expect(sessionIsDeload(id, true)).toBe(true);
  });
});

/** Every history row (all columns) of the tables a workout lives in. */
const snapshotHistory = () =>
  JSON.stringify(['workout_sessions', 'exercise_logs', 'sets', 'personal_records'].map((t) => db().all(`SELECT * FROM ${t} ORDER BY id`)));

describe('saved workouts from the summary never change history', () => {
  const makeTemplate = () =>
    saveTemplate({
      name: 'Push A',
      folderId: null,
      notes: 'saved notes',
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: '',
          exerciseId: bench,
          name: 'Bench',
          supersetGroup: null,
          repMin: 5,
          repMax: 8,
          targetRir: 2,
          restSec: 180,
          loadType: 'total',
          progression: null,
          notes: 'pause first rep',
          alternatives: [],
          sets: [1, 2, 3].map(() => ({ id: '', setType: 'normal' as const, targetReps: 5, targetWeightKg: 95, targetRir: 2, targetDurationSec: null, targetDistanceM: null })),
        },
        {
          id: '',
          exerciseId: fly,
          name: 'Fly',
          supersetGroup: null,
          repMin: 10,
          repMax: 15,
          targetRir: 1,
          restSec: 90,
          loadType: 'per_dumbbell',
          progression: null,
          notes: null,
          alternatives: [],
          sets: [{ id: '', setType: 'normal', targetReps: 12, targetWeightKg: 14, targetRir: 1, targetDurationSec: null, targetDistanceM: null }],
        },
      ],
    });

  it('updating a saved workout changes its targets and leaves every history row identical', () => {
    const tid = makeTemplate();
    logSession({ date: '2026-11-02', templateId: tid, exercises: [{ id: bench, sets: [{ w: 95, r: 5 }] }] });
    const sid = logSession({
      date: '2026-11-04',
      templateId: tid,
      exercises: [
        { id: bench, sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 4 }, { w: 90, r: 8 }] },
        { id: pushdown, sets: [{ w: 30, r: 12 }] },
      ],
    }).sessionId;
    db().run(`UPDATE workout_sessions SET notes = 'felt strong', rating = 4 WHERE id = ?`, [sid]);
    const before = snapshotHistory();

    const targets = listUpdateTargets(sid);
    expect(targets[0]).toMatchObject({ id: tid, isSource: true });
    expect(previewWorkoutUpdate(tid, sid)).toMatchObject({ updated: ['Bench'], added: ['Pushdown'], skipped: ['Fly'] });
    expect(updateWorkoutFromSession(tid, sid)).toBe(true);

    expect(snapshotHistory()).toBe(before);
    const t = getTemplate(tid)!;
    expect(t.name).toBe('Push A');
    expect(t.notes).toBe('saved notes');
    expect(t.exercises.map((e) => e.name)).toEqual(['Bench', 'Fly', 'Pushdown']);
    expect(t.exercises[0]).toMatchObject({ restSec: 180, repMin: 5, repMax: 8, notes: 'pause first rep' });
    expect(t.exercises[0].sets.map((s) => [s.targetWeightKg, s.targetReps])).toEqual([
      [100, 5],
      [100, 5],
      [100, 4],
      [90, 8],
    ]);
    expect(t.exercises[1].sets.map((s) => s.targetWeightKg)).toEqual([14]); // skipped: unchanged

    // Older sessions started from it still point at it and keep their own sets.
    const older = db().all<{ weight_kg: number }>(`SELECT x.weight_kg FROM sets x JOIN workout_sessions s ON s.id = x.session_id WHERE s.date = '2026-11-02'`);
    expect(older.map((r) => r.weight_kg)).toEqual([95]);
  });

  it('creating a saved workout from the session leaves history identical too', () => {
    const sid = logSession({ date: '2026-11-04', exercises: [{ id: bench, sets: [{ w: 60, r: 10, type: 'warmup' }, { w: 100, r: 5 }] }] }).sessionId;
    db().run(`UPDATE workout_sessions SET notes = 'private note' WHERE id = ?`, [sid]);
    const before = snapshotHistory();
    const tid = createWorkoutFromSession(sid, { name: 'Bench day', favorite: true })!;
    expect(snapshotHistory()).toBe(before);
    const t = getTemplate(tid)!;
    expect(t).toMatchObject({ name: 'Bench day', notes: null, favorite: true });
    expect(t.exercises[0].sets.map((s) => s.setType)).toEqual(['warmup', 'normal']);
  });

  it('nothing completed: nothing to save', () => {
    expect(updateWorkoutFromSession('missing', 'missing')).toBe(false);
    expect(createWorkoutFromSession('missing')).toBeNull();
  });
});
