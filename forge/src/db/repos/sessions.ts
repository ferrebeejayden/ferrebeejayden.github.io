import { addDays, dayKey, startOfWeek } from '@/core/dates';
import { uuid } from '@/core/ids';
import { summarizeSets, type SetLike } from '@/core/training/load';
import type { PrHit, PrKind, PrSet } from '@/core/training/prs';
import type { SessionSets } from '@/core/training/progression';
import { durationSec } from '@/core/training/workoutTime';
import type { LoadType, SetType, Side, TrackingMetric } from '@/core/types';
import { isClearlyImpossible, type Measure } from '@/core/validation';
import { hasSides, newSet, sideSummary, type DraftExercise, type DraftSet, type PreviousMatch, type WorkoutDraft } from '@/core/workout';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, json, now, placeholders } from '../helpers';
import { jsonStringRecord } from '../jsonShape';
import { effectiveSets, exerciseSeries, muscleLastTrained as lastTrainedByMuscle, muscleVolume, rangeTotals, sessionVolumes, weeklySeries, type ExercisePoint } from './analytics';
import { getExercises } from './exercises';
import { saveEquipmentSettings } from './gyms';
import { rollRotation } from './programs';
import { computeSessionPrs, recomputeExercisePrs } from './records';

export interface SetRow {
  id: string;
  exercise_log_id: string;
  session_id: string;
  exercise_id: string;
  position: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  rpe: number | null;
  rir: number | null;
  duration_sec: number | null;
  distance_m: number | null;
  resistance: number | null;
  tempo: string | null;
  rom: string | null;
  side: Side;
  completed: number;
  completed_at: number | null;
  rest_sec: number | null;
  target_reps: number | null;
  target_weight_kg: number | null;
  notes: string | null;
  performed_at: number;
  /** Per-side detail (migration 3); null for sets logged as one. */
  left_reps?: number | null;
  right_reps?: number | null;
  left_weight_kg?: number | null;
  right_weight_kg?: number | null;
}

export interface ExerciseLogRow {
  id: string;
  session_id: string;
  exercise_id: string;
  exercise_name: string;
  position: number;
  superset_group: number | null;
  load_type: LoadType;
  metric: TrackingMetric;
  gym_id: string | null;
  equipment_id: string | null;
  settings_json: string;
  rest_sec: number | null;
  rep_min: number | null;
  rep_max: number | null;
  target_rir: number | null;
  notes: string | null;
  performed_at: number;
}

export interface SessionRow {
  id: string;
  name: string;
  template_id: string | null;
  scheduled_id: string | null;
  program_id: string | null;
  gym_id: string | null;
  started_at: number;
  ended_at: number | null;
  duration_sec: number | null;
  date: string;
  notes: string | null;
  rating: number | null;
  bodyweight_kg: number | null;
  source: string;
}

export interface PrRow {
  id: string;
  exercise_id: string;
  session_id: string;
  set_id: string | null;
  kind: PrKind;
  value: number;
  weight_kg: number | null;
  reps: number | null;
  load_type: LoadType | null;
  achieved_at: number;
}

const toSetLike = (s: SetRow): SetLike & PrSet => ({
  id: s.id,
  setType: s.set_type,
  weightKg: s.weight_kg,
  reps: s.reps,
  rir: s.rir,
  rpe: s.rpe,
  durationSec: s.duration_sec,
  distanceM: s.distance_m,
  completed: !!s.completed,
  leftReps: s.left_reps ?? null,
  rightReps: s.right_reps ?? null,
  leftWeightKg: s.left_weight_kg ?? null,
  rightWeightKg: s.right_weight_kg ?? null,
});

// ───────────── Previous performance ─────────────

export interface PreviousPerformance {
  log: ExerciseLogRow;
  sets: SetRow[];
  settings: Record<string, string>;
  sessionName: string;
  performedAt: number;
  /** How well it matches today: same machine, same gym, another machine/gym, or no gym given. */
  match: PreviousMatch;
}

/**
 * Latest completed log of an exercise. Machines differ, so the same machine is preferred
 * (when one is selected), then the same gym, then anywhere; `match` says which was used.
 */
export function previousPerformance(exerciseId: string, gymId?: string | null, beforeMs?: number, equipmentId?: string | null): PreviousPerformance | null {
  const before = beforeMs ?? Number.MAX_SAFE_INTEGER;
  const q = (clause: string, params: (string | number)[]) =>
    db().get<ExerciseLogRow & { session_name: string }>(
      `SELECT l.*, s.name AS session_name FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id
       WHERE l.exercise_id = ? AND l.${ALIVE} AND s.${ALIVE} AND l.performed_at < ? ${clause}
         AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.${ALIVE})
       ORDER BY l.performed_at DESC LIMIT 1`,
      [exerciseId, before, ...params],
    );
  const otherMachine = (l: ExerciseLogRow) => !!equipmentId && !!l.equipment_id && l.equipment_id !== equipmentId;
  let log: (ExerciseLogRow & { session_name: string }) | undefined;
  let match: PreviousMatch = 'any';
  if (equipmentId) {
    log = q('AND l.equipment_id = ?', [equipmentId]);
    match = 'machine';
  }
  if (!log && gymId) {
    log = q('AND l.gym_id = ?', [gymId]);
    if (log) match = otherMachine(log) ? 'other_machine' : 'gym';
  }
  if (!log) {
    log = q('', []);
    if (log) match = gymId && log.gym_id !== gymId ? 'other_gym' : otherMachine(log) ? 'other_machine' : 'any';
  }
  if (!log) return null;
  const sets = db().all<SetRow>(`SELECT * FROM sets WHERE exercise_log_id = ? AND completed = 1 AND ${ALIVE} ORDER BY position`, [log.id]);
  return { log, sets, settings: jsonStringRecord(log.settings_json), sessionName: log.session_name, performedAt: log.performed_at, match };
}

/**
 * Recent sessions for an exercise, most recent first (for progression). With a machine or gym,
 * history from that machine (then gym) is used when it exists, otherwise all history. With a
 * load type, only sessions logged the same way count (a top weight entered per side isn't
 * comparable with one entered as the total). Exercise and set notes come along (pain notes hold
 * progression).
 *
 * `machineLoad` (machine and cable loads, see core/training/prs isMachineLoad): another machine's
 * or another gym's numbers aren't comparable, so there is no falling back to them. With a machine:
 * that machine's sessions, else this gym's sessions logged without a machine; without one: this
 * gym's sessions (sessions without a gym when there is none). Nothing found → [] (no suggestion).
 */
export function exerciseHistory(exerciseId: string, limit = 8, gymId?: string | null, equipmentId?: string | null, beforeMs?: number, loadType?: LoadType | null, opts: { machineLoad?: boolean } = {}): SessionSets[] {
  const lt = loadType ? ' AND l.load_type = ?' : '';
  const pick = (clause: string, params: (string | number)[]) =>
    db().all<{ id: string; performed_at: number; notes: string | null }>(
      `SELECT l.id, l.performed_at, l.notes FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id WHERE l.exercise_id = ? AND l.${ALIVE} AND s.${ALIVE} AND l.performed_at < ?${lt} ${clause} ORDER BY l.performed_at DESC LIMIT ?`,
      [exerciseId, beforeMs ?? Number.MAX_SAFE_INTEGER, ...(loadType ? [loadType] : []), ...params, limit],
    );
  let logs = equipmentId ? pick('AND l.equipment_id = ?', [equipmentId]) : [];
  if (opts.machineLoad) {
    const unnamed = equipmentId ? ' AND l.equipment_id IS NULL' : '';
    if (!logs.length) logs = gymId ? pick(`AND l.gym_id = ?${unnamed}`, [gymId]) : pick(`AND l.gym_id IS NULL${unnamed}`, []);
  } else {
    if (!logs.length && gymId) logs = pick('AND l.gym_id = ?', [gymId]);
    if (!logs.length) logs = pick('', []);
  }
  if (!logs.length) return [];
  const sets = db().all<SetRow>(
    `SELECT * FROM sets WHERE exercise_log_id IN (${placeholders(logs.length)}) AND ${ALIVE} ORDER BY position`,
    logs.map((l) => l.id),
  );
  return logs.map((l) => ({ at: l.performed_at, notes: l.notes, sets: sets.filter((s) => s.exercise_log_id === l.id).map((s) => ({ ...toSetLike(s), notes: s.notes })) }));
}

// ───────────── Save / finish ─────────────

export interface SaveResult {
  sessionId: string;
  prs: (PrHit & { exerciseId: string; exerciseName: string })[];
  volumeKg: number;
  sets: number;
}

/**
 * Persists a finished workout in one transaction: session, exercise logs (with snapshots),
 * completed sets, PRs and latest per-gym equipment settings. Incomplete sets are dropped
 * unless `keepIncomplete`.
 */
/** Draft set fields and what each one is (core/validation), for the save-time range check. */
const SET_MEASURES: [keyof DraftSet, Measure][] = [
  ['weightKg', 'setWeightKg'],
  ['leftWeightKg', 'setWeightKg'],
  ['rightWeightKg', 'setWeightKg'],
  ['targetWeightKg', 'setWeightKg'],
  ['reps', 'reps'],
  ['leftReps', 'reps'],
  ['rightReps', 'reps'],
  ['targetReps', 'reps'],
  ['rpe', 'rpe'],
  ['rir', 'rir'],
  ['durationSec', 'setDurationSec'],
  ['distanceM', 'distanceM'],
  ['restSec', 'restSec'],
];

/**
 * The draft with clearly impossible numbers (NaN, infinite, negative, beyond any human) cleared
 * to "not recorded", as a restore does (AW-4). A whole workout is never refused for one bad
 * number: the rest of it is saved.
 */
export function withoutImpossibleNumbers(draft: WorkoutDraft): WorkoutDraft {
  const bad = (m: Measure, v: unknown) => v != null && isClearlyImpossible(m, v);
  let changed = false;
  const exercises = draft.exercises.map((ex) => {
    let exChanged = false;
    const sets = ex.sets.map((s) => {
      let out = s;
      for (const [k, m] of SET_MEASURES) {
        if (bad(m, out[k])) {
          out = { ...out, [k]: null };
          exChanged = true;
        }
      }
      return out;
    });
    if (!exChanged) return ex;
    changed = true;
    return { ...ex, sets };
  });
  const bwBad = bad('bodyWeightKg', draft.bodyweightKg);
  if (!changed && !bwBad) return draft;
  return { ...draft, exercises, ...(bwBad ? { bodyweightKg: null } : null) };
}

export function saveWorkout(input: WorkoutDraft, opts: { endedAt?: number; keepIncomplete?: boolean; source?: string; pausedSec?: number } = {}): SaveResult {
  const draft = withoutImpossibleNumbers(input);
  const endedAt = opts.endedAt ?? now();
  // Paused time (draft.pauses, or `pausedSec` kept from the saved session when it is edited) never counts.
  const duration = Math.max(0, durationSec(draft, endedAt) - Math.max(0, Math.round(opts.pausedSec ?? 0)));
  const t = now();
  const result: SaveResult = { sessionId: draft.id, prs: [], volumeKg: 0, sets: 0 };
  db().tx(() => {
    db().run(
      `INSERT INTO workout_sessions (id,name,template_id,scheduled_id,program_id,gym_id,started_at,ended_at,duration_sec,date,notes,bodyweight_kg,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        draft.id,
        draft.name.trim() || 'Workout',
        draft.templateId,
        draft.scheduledId,
        draft.programId,
        draft.gymId,
        draft.startedAt,
        endedAt,
        duration,
        dayKey(draft.startedAt),
        draft.notes,
        draft.bodyweightKg,
        opts.source ?? 'app',
        t,
        t,
      ],
    );
    let pos = 0;
    for (const ex of draft.exercises) {
      const sets = ex.sets.filter((s) => s.completed || opts.keepIncomplete);
      if (!sets.length) continue;
      const performedAt = sets.find((s) => s.completedAt)?.completedAt ?? draft.startedAt;
      db().run(
        `INSERT INTO exercise_logs (id,session_id,exercise_id,exercise_name,position,superset_group,load_type,metric,gym_id,equipment_id,settings_json,rest_sec,rep_min,rep_max,target_rir,notes,performed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          ex.id,
          draft.id,
          ex.exerciseId,
          ex.name,
          pos++,
          ex.supersetGroup,
          ex.loadType,
          ex.metric,
          draft.gymId,
          ex.equipmentId,
          json(ex.settings),
          ex.restSec,
          ex.repMin,
          ex.repMax,
          ex.targetRir,
          ex.notes,
          performedAt,
          t,
          t,
        ],
      );
      sets.forEach((s, i) => {
        // Per-side sets store the weaker side as the summary so analytics/PRs stay comparable.
        const sum = hasSides(s) ? sideSummary(s) : null;
        const weightKg = sum ? sum.weightKg : s.weightKg;
        const reps = sum ? sum.reps : s.reps;
        const sameWeight = s.leftWeightKg == null && s.rightWeightKg == null;
        db().run(
          `INSERT INTO sets (id,exercise_log_id,session_id,exercise_id,position,set_type,weight_kg,reps,rpe,rir,duration_sec,distance_m,resistance,tempo,rom,side,completed,completed_at,rest_sec,target_reps,target_weight_kg,notes,performed_at,left_reps,right_reps,left_weight_kg,right_weight_kg,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            s.id,
            ex.id,
            draft.id,
            ex.exerciseId,
            i,
            s.setType,
            weightKg,
            reps,
            s.rpe,
            s.rir,
            s.durationSec,
            s.distanceM,
            s.resistance,
            s.tempo,
            s.rom,
            s.side,
            s.completed ? 1 : 0,
            s.completedAt,
            s.restSec,
            s.targetReps,
            s.targetWeightKg,
            s.notes,
            s.completedAt ?? performedAt,
            sum ? (s.leftReps ?? null) : null,
            sum ? (s.rightReps ?? null) : null,
            sum && !sameWeight ? (s.leftWeightKg ?? s.weightKg) : null,
            sum && !sameWeight ? (s.rightWeightKg ?? s.weightKg) : null,
            t,
            t,
          ],
        );
      });
      const v = summarizeSets(
        sets.map((s) => ({ ...s, ...(hasSides(s) ? sideSummary(s) : null) })),
        ex.loadType,
        { bodyweightKg: draft.bodyweightKg, unilateral: ex.unilateral },
      );
      result.volumeKg += v.volumeKg;
      result.sets += v.sets;
      // The setup note is written back only when the draft carries one (it is left out when there
      // is none and nobody typed one, and drafts from older versions leave the saved note as it is).
      const setupNotes = ex.setupNotes === undefined ? undefined : ex.setupNotes?.trim() || null;
      if (Object.keys(ex.settings).length || ex.equipmentId || setupNotes !== undefined)
        saveEquipmentSettings(ex.exerciseId, draft.gymId, { values: ex.settings, equipmentId: ex.equipmentId, ...(setupNotes !== undefined ? { notes: setupNotes } : null) }, { emit: false });
    }
    if (draft.templateId) db().run('UPDATE workout_templates SET last_used_at = ?, updated_at = ? WHERE id = ?', [endedAt, t, draft.templateId]);
    if (draft.scheduledId) db().run(`UPDATE scheduled_workouts SET status = 'completed', session_id = ?, updated_at = ? WHERE id = ?`, [draft.id, t, draft.scheduledId]);
    result.prs = computeSessionPrs(draft.id);
    // Same number History and analytics will show (they fill a missing session bodyweight from
    // the weigh-ins around that day; the in-memory sum above can't for bodyweight exercises).
    result.volumeKg = sessionVolumes([draft.id]).get(draft.id) ?? result.volumeKg;
  });
  // A rotation that waits for you moves on to the workout after this one. Never blocks the save.
  if (draft.programId)
    try {
      batch(() => rollRotation(draft.programId!));
    } catch {
      /* the next visit to Training rolls it */
    }
  batch(() => emit(['workout_sessions', 'exercise_logs', 'sets', 'personal_records', 'workout_templates', 'scheduled_workouts', 'equipment_settings']));
  return result;
}

/** Rebuilds PRs chronologically for the given exercises (all when omitted) after edits/deletes/imports. */
export function recomputePrs(exerciseIds?: string[]): void {
  db().tx(() => recomputeExercisePrs(exerciseIds));
  emit('personal_records');
}

// ───────────── History ─────────────

export interface SessionSummary extends SessionRow {
  exercise_count: number;
  set_count: number;
  pr_count: number;
  exercise_names: string;
}

export function listSessions(opts: { limit?: number; offset?: number; query?: string; from?: string; to?: string } = {}): SessionSummary[] {
  const where: string[] = [`s.${ALIVE}`];
  const params: (string | number)[] = [];
  if (opts.from) {
    where.push('s.date >= ?');
    params.push(opts.from);
  }
  if (opts.to) {
    where.push('s.date <= ?');
    params.push(opts.to);
  }
  if (opts.query?.trim()) {
    // Matches the name an exercise has now as well as the one it was logged under (exercises renamed in 1.5).
    where.push(
      `(s.name LIKE ? OR s.notes LIKE ? OR EXISTS (SELECT 1 FROM exercise_logs q LEFT JOIN exercises e ON e.id = q.exercise_id WHERE q.session_id = s.id AND q.${ALIVE} AND (q.exercise_name LIKE ? OR e.name LIKE ?)))`,
    );
    const q = `%${opts.query.trim()}%`;
    params.push(q, q, q, q);
  }
  return db().all<SessionSummary>(
    `SELECT s.*,
      (SELECT COUNT(*) FROM exercise_logs l WHERE l.session_id = s.id AND l.${ALIVE}) AS exercise_count,
      (SELECT COUNT(*) FROM sets x WHERE x.session_id = s.id AND x.${ALIVE} AND x.completed = 1) AS set_count,
      (SELECT COUNT(*) FROM personal_records p WHERE p.session_id = s.id AND p.${ALIVE}) AS pr_count,
      (SELECT GROUP_CONCAT(name, ' · ') FROM (SELECT COALESCE(e.name, l.exercise_name) AS name FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id WHERE l.session_id = s.id AND l.${ALIVE} ORDER BY l.position)) AS exercise_names
     FROM workout_sessions s WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC LIMIT ? OFFSET ?`,
    [...params, opts.limit ?? 50, opts.offset ?? 0],
  );
}

export interface SessionDetail {
  session: SessionRow;
  logs: (ExerciseLogRow & { sets: SetRow[]; settings: Record<string, string> })[];
  prs: PrRow[];
  volumeKg: number;
}

export function getSession(id: string): SessionDetail | null {
  const session = db().get<SessionRow>(`SELECT * FROM workout_sessions WHERE id = ? AND ${ALIVE}`, [id]);
  if (!session) return null;
  const logs = db().all<ExerciseLogRow>(`SELECT * FROM exercise_logs WHERE session_id = ? AND ${ALIVE} ORDER BY position`, [id]);
  const sets = db().all<SetRow>(`SELECT * FROM sets WHERE session_id = ? AND ${ALIVE} ORDER BY position`, [id]);
  const prs = db().all<PrRow>(`SELECT * FROM personal_records WHERE session_id = ? AND ${ALIVE}`, [id]);
  const byLog = new Map<string, SetRow[]>();
  for (const x of sets) byLog.set(x.exercise_log_id, [...(byLog.get(x.exercise_log_id) ?? []), x]);
  const full = logs.map((l) => ({ ...l, sets: byLog.get(l.id) ?? [], settings: jsonStringRecord(l.settings_json) }));
  // Working-set volume with each set's load context (bodyweight on the day, sides, base weight).
  return { session, logs: full, prs, volumeKg: sessionVolumes([id]).get(id) ?? 0 };
}

export function deleteSession(id: string): void {
  const exIds = db()
    .all<{ exercise_id: string }>(`SELECT DISTINCT exercise_id FROM exercise_logs WHERE session_id = ?`, [id])
    .map((r) => r.exercise_id);
  const t = now();
  db().tx(() => {
    db().run('UPDATE workout_sessions SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
    db().run('UPDATE exercise_logs SET deleted_at = ?, updated_at = ? WHERE session_id = ?', [t, t, id]);
    db().run('UPDATE sets SET deleted_at = ?, updated_at = ? WHERE session_id = ?', [t, t, id]);
    db().run('UPDATE personal_records SET deleted_at = ?, updated_at = ? WHERE session_id = ?', [t, t, id]);
    db().run(`UPDATE scheduled_workouts SET status = 'planned', session_id = NULL, updated_at = ? WHERE session_id = ?`, [t, id]);
  });
  recomputePrs(exIds);
  batch(() => emit(['workout_sessions', 'exercise_logs', 'sets', 'personal_records', 'scheduled_workouts']));
}

/** Converts a saved session back into a draft (for editing or repeating). */
export function sessionToDraft(id: string, mode: 'edit' | 'repeat'): WorkoutDraft | null {
  const d = getSession(id);
  if (!d) return null;
  const exMap = getExercises(d.logs.map((l) => l.exercise_id));
  const startedAt = mode === 'edit' ? d.session.started_at : now();
  return {
    id: mode === 'edit' ? d.session.id : uuid(),
    name: d.session.name,
    templateId: d.session.template_id,
    scheduledId: mode === 'edit' ? d.session.scheduled_id : null,
    programId: d.session.program_id,
    gymId: d.session.gym_id,
    startedAt,
    notes: mode === 'edit' ? d.session.notes : null,
    bodyweightKg: d.session.bodyweight_kg,
    isDeload: false,
    focusExerciseId: null,
    exercises: d.logs.map((l): DraftExercise => {
      const ex = exMap.get(l.exercise_id);
      return {
        id: mode === 'edit' ? l.id : uuid(),
        exerciseId: l.exercise_id,
        name: ex?.name ?? l.exercise_name,
        loadType: l.load_type,
        metric: l.metric,
        unilateral: ex?.unilateral ?? false,
        mechanic: ex?.mechanic ?? 'compound',
        category: ex?.category ?? 'strength',
        supersetGroup: l.superset_group,
        restSec: l.rest_sec ?? ex?.restSec ?? 120,
        warmupRestSec: 60,
        customRest: false,
        repMin: l.rep_min ?? ex?.repMin ?? 8,
        repMax: l.rep_max ?? ex?.repMax ?? 12,
        targetRir: l.target_rir,
        equipmentId: l.equipment_id,
        settings: l.settings,
        notes: mode === 'edit' ? l.notes : null,
        splitSides: l.sets.some((s) => s.left_reps != null || s.right_reps != null),
        sets: l.sets.map((s) =>
          newSet({
            leftReps: s.left_reps ?? null,
            rightReps: s.right_reps ?? null,
            leftWeightKg: s.left_weight_kg ?? null,
            rightWeightKg: s.right_weight_kg ?? null,
            id: mode === 'edit' ? s.id : uuid(),
            setType: s.set_type,
            weightKg: s.weight_kg,
            reps: s.reps,
            rpe: mode === 'edit' ? s.rpe : null,
            rir: mode === 'edit' ? s.rir : null,
            durationSec: s.duration_sec,
            distanceM: s.distance_m,
            resistance: s.resistance,
            tempo: s.tempo,
            rom: s.rom,
            side: s.side,
            completed: mode === 'edit',
            completedAt: mode === 'edit' ? s.completed_at : null,
            restSec: mode === 'edit' ? s.rest_sec : null,
            notes: mode === 'edit' ? s.notes : null,
          }),
        ),
      };
    }),
  };
}

/** Replaces an existing session's contents with an edited draft; history-wide PRs are recomputed. */
export function replaceSession(draft: WorkoutDraft, endedAt: number): SaveResult {
  const old = db().get<SessionRow>('SELECT * FROM workout_sessions WHERE id = ?', [draft.id]);
  const oldEx = db()
    .all<{ exercise_id: string }>(`SELECT DISTINCT exercise_id FROM exercise_logs WHERE session_id = ?`, [draft.id])
    .map((r) => r.exercise_id);
  const keepSets = new Set(draft.exercises.flatMap((e) => e.sets.filter((s) => s.completed).map((s) => s.id)));
  const keepLogs = new Set(draft.exercises.map((e) => e.id));
  let res!: SaveResult;
  db().tx(() => {
    const t = now();
    for (const r of db().all<{ id: string }>('SELECT id FROM sets WHERE session_id = ?', [draft.id]))
      if (!keepSets.has(r.id)) db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?,?,?)', ['sets', r.id, t]);
    for (const r of db().all<{ id: string }>('SELECT id FROM exercise_logs WHERE session_id = ?', [draft.id]))
      if (!keepLogs.has(r.id)) db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?,?,?)', ['exercise_logs', r.id, t]);
    for (const r of db().all<{ id: string }>('SELECT id FROM personal_records WHERE session_id = ?', [draft.id]))
      db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?,?,?)', ['personal_records', r.id, t]);
    db().run('DELETE FROM sets WHERE session_id = ?', [draft.id]);
    db().run('DELETE FROM exercise_logs WHERE session_id = ?', [draft.id]);
    db().run('DELETE FROM personal_records WHERE session_id = ?', [draft.id]);
    db().run('DELETE FROM workout_sessions WHERE id = ?', [draft.id]);
    // Time the workout was paused (start to end minus its duration) stays left out after an edit.
    const pausedSec = old?.ended_at != null && old.duration_sec != null ? Math.max(0, Math.round((old.ended_at - old.started_at) / 1000) - old.duration_sec) : 0;
    res = saveWorkout(draft, { endedAt: old?.ended_at ?? endedAt, source: old?.source, pausedSec });
  });
  recomputePrs([...new Set([...oldEx, ...draft.exercises.map((e) => e.exerciseId)])]);
  return res;
}

export function updateSessionMeta(id: string, patch: { name?: string; notes?: string | null; rating?: number | null }): void {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  db().run(`UPDATE workout_sessions SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...keys.map((k) => patch[k] ?? null), now(), id]);
  emit('workout_sessions');
}

// ───────────── Stats ─────────────

export function workoutDates(from: string, to: string): { date: string; count: number; minutes: number }[] {
  return db().all(`SELECT date, COUNT(*) AS count, SUM(COALESCE(duration_sec,0))/60.0 AS minutes FROM workout_sessions WHERE ${ALIVE} AND date >= ? AND date <= ? GROUP BY date ORDER BY date`, [from, to]);
}

export function allWorkoutDates(): string[] {
  return db()
    .all<{ date: string }>(`SELECT DISTINCT date FROM workout_sessions WHERE ${ALIVE} ORDER BY date`)
    .map((r) => r.date);
}

export function sessionTotals(from?: string, to?: string): { count: number; seconds: number; avgSeconds: number } {
  const r = db().get<{ count: number; seconds: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(duration_sec),0) AS seconds FROM workout_sessions WHERE ${ALIVE} ${from ? 'AND date >= ?' : ''} ${to ? 'AND date <= ?' : ''}`,
    [from, to].filter(Boolean) as string[],
  ) ?? { count: 0, seconds: 0 };
  return { count: r.count, seconds: r.seconds, avgSeconds: r.count ? r.seconds / r.count : 0 };
}

/** Last time each muscle was trained as a primary mover. */
export function muscleLastTrained(): Map<string, number> {
  return lastTrainedByMuscle();
}

/** Hard sets per muscle in a time window (primary = 1, secondary = 0.5). See analytics.muscleVolume for the split. */
export function setsPerMuscle(fromMs: number, toMs: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const [m, v] of muscleVolume({ fromMs, toMs })) out.set(m, effectiveSets(v));
  return out;
}

export type ExerciseSessionPoint = ExercisePoint;

/** Per-session aggregates for one exercise (oldest first) — strength progression charts. */
export function exerciseProgress(exerciseId: string, opts: { fromMs?: number; gymId?: string | null; bodyweightKg?: number | null } = {}): ExerciseSessionPoint[] {
  return exerciseSeries(exerciseId, { fromMs: opts.fromMs ?? null, gymId: opts.gymId ?? null });
}

export function listPrs(opts: { exerciseId?: string; limit?: number } = {}): (PrRow & { exercise_name: string })[] {
  return db().all(
    `SELECT p.*, COALESCE(e.name, (SELECT exercise_name FROM exercise_logs WHERE exercise_id = p.exercise_id LIMIT 1)) AS exercise_name FROM personal_records p LEFT JOIN exercises e ON e.id = p.exercise_id
     WHERE p.${ALIVE} ${opts.exerciseId ? 'AND p.exercise_id = ?' : ''} ORDER BY p.achieved_at DESC LIMIT ?`,
    opts.exerciseId ? [opts.exerciseId, opts.limit ?? 50] : [opts.limit ?? 50],
  );
}

/** Current best per PR kind for an exercise. */
export function bestRecords(exerciseId: string): Partial<Record<PrKind, PrRow>> {
  const rows = db().all<PrRow>(`SELECT * FROM personal_records WHERE exercise_id = ? AND ${ALIVE} ORDER BY achieved_at`, [exerciseId]);
  const out: Partial<Record<PrKind, PrRow>> = {};
  for (const r of rows) out[r.kind] = r; // later PRs supersede earlier ones by definition
  return out;
}

export function sessionsForRange(fromMs: number, toMs: number): SessionRow[] {
  return db().all<SessionRow>(`SELECT * FROM workout_sessions WHERE ${ALIVE} AND started_at >= ? AND started_at <= ? ORDER BY started_at`, [fromMs, toMs]);
}

/** Working-set totals for sessions started in a time window (see analytics.rangeTotals). */
export function totalsForRange(fromMs: number, toMs: number): { volumeKg: number; sets: number; hardSets: number; reps: number } {
  const t = rangeTotals({ fromMs, toMs });
  return { volumeKg: t.volumeKg, sets: t.sets, hardSets: t.hardSets, reps: t.reps };
}

/** Exercises logged most often since `fromMs` (for progress charts and plateau checks). */
export function frequentExercises(fromMs: number, limit = 8): { exercise_id: string; name: string; sessions: number; metric: string }[] {
  return db().all(
    `SELECT l.exercise_id, COALESCE(e.name, MAX(l.exercise_name)) AS name, COUNT(DISTINCT l.session_id) AS sessions, COALESCE(e.metric, 'weight_reps') AS metric
     FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id
     WHERE l.${ALIVE} AND l.performed_at >= ? GROUP BY l.exercise_id ORDER BY sessions DESC, MAX(l.performed_at) DESC LIMIT ?`,
    [fromMs, limit],
  );
}

/** Per-week totals (oldest first) for `weeks` weeks ending with the week containing `endKey`. */
export function weeklyTotals(endKey: string, weeks: number, weekStart = 0): { week: string; workouts: number; volumeKg: number; hardSets: number; seconds: number }[] {
  const from = addDays(startOfWeek(endKey, weekStart), -7 * (weeks - 1));
  return weeklySeries({ from, to: endKey }, weekStart).map((w) => ({ week: w.week, workouts: w.workouts, volumeKg: w.volumeKg, hardSets: w.hardSets, seconds: w.seconds }));
}
