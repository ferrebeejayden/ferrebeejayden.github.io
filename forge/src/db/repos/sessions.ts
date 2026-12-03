import { addDays, dayKey, endOfDayMs, startOfDayMs, startOfWeek } from '@/core/dates';
import { uuid } from '@/core/ids';
import { e1rm } from '@/core/training/e1rm';
import { effectiveLoadKg, resolvedRir, summarizeSets, type SetLike } from '@/core/training/load';
import { detectPrs, detectSessionVolumePr, type PrHit, type PrKind, type PrSet } from '@/core/training/prs';
import type { SessionSets } from '@/core/training/progression';
import type { LoadType, SetType, Side, TrackingMetric } from '@/core/types';
import { hasSides, newSet, sideSummary, type DraftExercise, type PreviousMatch, type WorkoutDraft } from '@/core/workout';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, json, now, parseJson, placeholders } from '../helpers';
import { getExercises } from './exercises';
import { saveEquipmentSettings } from './gyms';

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
  return { log, sets, settings: parseJson(log.settings_json, {}), sessionName: log.session_name, performedAt: log.performed_at, match };
}

/**
 * Recent sessions for an exercise, most recent first (for progression). With a machine or gym,
 * history from that machine (then gym) is used when it exists, otherwise all history.
 */
export function exerciseHistory(exerciseId: string, limit = 8, gymId?: string | null, equipmentId?: string | null, beforeMs?: number): SessionSets[] {
  const pick = (clause: string, params: (string | number)[]) =>
    db().all<{ id: string; performed_at: number }>(
      `SELECT l.id, l.performed_at FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id WHERE l.exercise_id = ? AND l.${ALIVE} AND s.${ALIVE} AND l.performed_at < ? ${clause} ORDER BY l.performed_at DESC LIMIT ?`,
      [exerciseId, beforeMs ?? Number.MAX_SAFE_INTEGER, ...params, limit],
    );
  let logs = equipmentId ? pick('AND l.equipment_id = ?', [equipmentId]) : [];
  if (!logs.length && gymId) logs = pick('AND l.gym_id = ?', [gymId]);
  if (!logs.length) logs = pick('', []);
  if (!logs.length) return [];
  const sets = db().all<SetRow>(
    `SELECT * FROM sets WHERE exercise_log_id IN (${placeholders(logs.length)}) AND ${ALIVE} ORDER BY position`,
    logs.map((l) => l.id),
  );
  return logs.map((l) => ({ at: l.performed_at, sets: sets.filter((s) => s.exercise_log_id === l.id).map(toSetLike) }));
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
export function saveWorkout(draft: WorkoutDraft, opts: { endedAt?: number; keepIncomplete?: boolean; source?: string } = {}): SaveResult {
  const endedAt = opts.endedAt ?? now();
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
        Math.max(0, Math.round((endedAt - draft.startedAt) / 1000)),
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
        { bodyweightKg: draft.bodyweightKg },
      );
      result.volumeKg += v.volumeKg;
      result.sets += v.sets;
      if (Object.keys(ex.settings).length || ex.equipmentId) saveEquipmentSettings(ex.exerciseId, draft.gymId, { values: ex.settings, equipmentId: ex.equipmentId }, { emit: false });
    }
    if (draft.templateId) db().run('UPDATE workout_templates SET last_used_at = ?, updated_at = ? WHERE id = ?', [endedAt, t, draft.templateId]);
    if (draft.scheduledId) db().run(`UPDATE scheduled_workouts SET status = 'completed', session_id = ?, updated_at = ? WHERE id = ?`, [draft.id, t, draft.scheduledId]);
    result.prs = computeSessionPrs(draft.id);
  });
  batch(() => emit(['workout_sessions', 'exercise_logs', 'sets', 'personal_records', 'workout_templates', 'scheduled_workouts', 'equipment_settings']));
  return result;
}

/** Detects + stores PRs for one session against everything before it. */
function computeSessionPrs(sessionId: string): SaveResult['prs'] {
  const session = db().get<SessionRow>('SELECT * FROM workout_sessions WHERE id = ?', [sessionId]);
  if (!session) return [];
  db().run('DELETE FROM personal_records WHERE session_id = ?', [sessionId]);
  const logs = db().all<ExerciseLogRow>(`SELECT * FROM exercise_logs WHERE session_id = ? AND ${ALIVE} ORDER BY position`, [sessionId]);
  const hits: SaveResult['prs'] = [];
  const t = now();
  // Same exercise may appear twice in a session — group.
  const byExercise = new Map<string, ExerciseLogRow[]>();
  for (const l of logs) byExercise.set(l.exercise_id, [...(byExercise.get(l.exercise_id) ?? []), l]);
  for (const [exerciseId, ls] of byExercise) {
    const loadType = ls[0].load_type;
    const metric = ls[0].metric;
    const cur = db().all<SetRow>(
      `SELECT * FROM sets WHERE exercise_log_id IN (${placeholders(ls.length)}) AND ${ALIVE}`,
      ls.map((l) => l.id),
    );
    // Stack weights aren't comparable across machines: compare on the same machine when one
    // is recorded, otherwise within the same gym.
    const machine = loadType === 'stack' ? (ls.find((l) => l.equipment_id)?.equipment_id ?? null) : null;
    const gymClause = loadType === 'stack' ? (machine ? 'AND l.equipment_id = ?' : session.gym_id ? 'AND l.gym_id = ?' : 'AND l.gym_id IS NULL') : '';
    const gymParams = loadType === 'stack' ? (machine ? [machine] : session.gym_id ? [session.gym_id] : []) : [];
    const prior = db().all<SetRow>(
      `SELECT x.* FROM sets x JOIN exercise_logs l ON l.id = x.exercise_log_id JOIN workout_sessions s ON s.id = l.session_id
       WHERE x.exercise_id = ? AND l.load_type = ? AND x.${ALIVE} AND l.${ALIVE} AND s.${ALIVE} AND s.started_at < ? ${gymClause}`,
      [exerciseId, loadType, session.started_at, ...gymParams],
    );
    const ctx = { bodyweightKg: session.bodyweight_kg };
    const found = detectPrs(cur.map(toSetLike), prior.map(toSetLike), metric, loadType, ctx);
    // Session volume PR.
    const vol = summarizeSets(cur.map(toSetLike), loadType, ctx).workingVolumeKg;
    if (vol > 0 && prior.length) {
      const prevVols = new Map<string, number>();
      for (const p of prior) {
        if (!p.completed || p.set_type === 'warmup') continue;
        const l = effectiveLoadKg(p.weight_kg, loadType, ctx) ?? 0;
        prevVols.set(p.session_id, (prevVols.get(p.session_id) ?? 0) + l * (p.reps ?? 0));
      }
      const sv = detectSessionVolumePr(vol, [...prevVols.values()]);
      if (sv) found.push(sv);
    }
    const name = ls[0].exercise_name;
    for (const h of found) {
      db().run(`INSERT INTO personal_records (id,exercise_id,session_id,set_id,kind,value,weight_kg,reps,load_type,achieved_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [
        uuid(),
        exerciseId,
        sessionId,
        h.setId,
        h.kind,
        h.value,
        h.weightKg,
        h.reps,
        loadType,
        session.started_at,
        t,
        t,
      ]);
      hits.push({ ...h, exerciseId, exerciseName: name });
    }
  }
  return hits;
}

/** Rebuilds PRs chronologically for all sessions containing the given exercises (after edits/deletes/imports). */
export function recomputePrs(exerciseIds?: string[]): void {
  db().tx(() => {
    const sessions = exerciseIds?.length
      ? db().all<{ id: string }>(
          `SELECT DISTINCT s.id FROM workout_sessions s JOIN exercise_logs l ON l.session_id = s.id WHERE l.exercise_id IN (${placeholders(exerciseIds.length)}) AND s.${ALIVE} ORDER BY s.started_at`,
          exerciseIds,
        )
      : db().all<{ id: string }>(`SELECT id FROM workout_sessions WHERE ${ALIVE} ORDER BY started_at`);
    for (const s of sessions) computeSessionPrs(s.id);
  });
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
    where.push(`(s.name LIKE ? OR s.notes LIKE ? OR EXISTS (SELECT 1 FROM exercise_logs q WHERE q.session_id = s.id AND q.${ALIVE} AND q.exercise_name LIKE ?))`);
    const q = `%${opts.query.trim()}%`;
    params.push(q, q, q);
  }
  return db().all<SessionSummary>(
    `SELECT s.*,
      (SELECT COUNT(*) FROM exercise_logs l WHERE l.session_id = s.id AND l.${ALIVE}) AS exercise_count,
      (SELECT COUNT(*) FROM sets x WHERE x.session_id = s.id AND x.${ALIVE} AND x.completed = 1) AS set_count,
      (SELECT COUNT(*) FROM personal_records p WHERE p.session_id = s.id AND p.${ALIVE}) AS pr_count,
      (SELECT GROUP_CONCAT(exercise_name, ' · ') FROM (SELECT exercise_name FROM exercise_logs l WHERE l.session_id = s.id AND l.${ALIVE} ORDER BY position)) AS exercise_names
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
  let volumeKg = 0;
  const full = logs.map((l) => {
    const s = sets.filter((x) => x.exercise_log_id === l.id);
    volumeKg += summarizeSets(s.map(toSetLike), l.load_type, { bodyweightKg: session.bodyweight_kg }).volumeKg;
    return { ...l, sets: s, settings: parseJson<Record<string, string>>(l.settings_json, {}) };
  });
  return { session, logs: full, prs, volumeKg };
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
    res = saveWorkout(draft, { endedAt: old?.ended_at ?? endedAt, source: old?.source });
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
  const rows = db().all<{ muscle: string; last: number }>(
    `SELECT m.muscle, MAX(x.performed_at) AS last FROM sets x JOIN exercise_muscles m ON m.exercise_id = x.exercise_id AND m.role = 'primary'
     WHERE x.${ALIVE} AND x.completed = 1 AND x.set_type != 'warmup' GROUP BY m.muscle`,
  );
  return new Map(rows.map((r) => [r.muscle, r.last]));
}

/** Hard sets per muscle in a time window (primary = 1, secondary = 0.5). */
export function setsPerMuscle(fromMs: number, toMs: number): Map<string, number> {
  const rows = db().all<{ muscle: string; role: string; n: number }>(
    `SELECT m.muscle, m.role, COUNT(*) AS n FROM sets x JOIN exercise_muscles m ON m.exercise_id = x.exercise_id
     WHERE x.${ALIVE} AND x.completed = 1 AND x.set_type != 'warmup' AND (x.rir IS NULL OR x.rir <= 4) AND x.performed_at >= ? AND x.performed_at <= ?
     GROUP BY m.muscle, m.role`,
    [fromMs, toMs],
  );
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.muscle, (out.get(r.muscle) ?? 0) + r.n * (r.role === 'primary' ? 1 : 0.5));
  return out;
}

export interface ExerciseSessionPoint {
  sessionId: string;
  at: number;
  date: string;
  bestE1rm: number;
  topWeightKg: number | null;
  topReps: number | null;
  volumeKg: number;
  sets: number;
  reps: number;
  avgRir: number | null;
  gymId: string | null;
}

/** Per-session aggregates for one exercise (oldest first) — strength progression charts. */
export function exerciseProgress(exerciseId: string, opts: { fromMs?: number; gymId?: string | null; bodyweightKg?: number | null } = {}): ExerciseSessionPoint[] {
  const logs = db().all<ExerciseLogRow & { date: string; bw: number | null }>(
    `SELECT l.*, s.date, s.bodyweight_kg AS bw FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id WHERE l.exercise_id = ? AND l.${ALIVE} AND s.${ALIVE} AND l.performed_at >= ? ${opts.gymId ? 'AND l.gym_id = ?' : ''} ORDER BY l.performed_at`,
    opts.gymId ? [exerciseId, opts.fromMs ?? 0, opts.gymId] : [exerciseId, opts.fromMs ?? 0],
  );
  if (!logs.length) return [];
  const sets = db().all<SetRow>(
    `SELECT * FROM sets WHERE exercise_log_id IN (${placeholders(logs.length)}) AND ${ALIVE} AND completed = 1`,
    logs.map((l) => l.id),
  );
  const bySession = new Map<string, ExerciseSessionPoint>();
  for (const l of logs) {
    const ss = sets.filter((s) => s.exercise_log_id === l.id && s.set_type !== 'warmup');
    const ctx = { bodyweightKg: l.bw ?? opts.bodyweightKg ?? null };
    const p = bySession.get(l.session_id) ?? { sessionId: l.session_id, at: l.performed_at, date: l.date, bestE1rm: 0, topWeightKg: null, topReps: null, volumeKg: 0, sets: 0, reps: 0, avgRir: null, gymId: l.gym_id };
    const rirs: number[] = [];
    for (const s of ss) {
      const load = effectiveLoadKg(s.weight_kg, l.load_type, ctx) ?? 0;
      const est = e1rm(load, s.reps ?? 0, resolvedRir(toSetLike(s)));
      if (est > p.bestE1rm) p.bestE1rm = est;
      if ((s.weight_kg ?? -Infinity) > (p.topWeightKg ?? -Infinity) || (s.weight_kg === p.topWeightKg && (s.reps ?? 0) > (p.topReps ?? 0))) {
        p.topWeightKg = s.weight_kg;
        p.topReps = s.reps;
      }
      p.volumeKg += load * (s.reps ?? 0);
      p.sets++;
      p.reps += s.reps ?? 0;
      const r = resolvedRir(toSetLike(s));
      if (r != null) rirs.push(r);
    }
    if (rirs.length) p.avgRir = rirs.reduce((a, b) => a + b, 0) / rirs.length;
    bySession.set(l.session_id, p);
  }
  return [...bySession.values()].sort((a, b) => a.at - b.at);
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

export function totalsForRange(fromMs: number, toMs: number): { volumeKg: number; sets: number; hardSets: number; reps: number } {
  const rows = db().all<SetRow & { load_type: LoadType; bw: number | null }>(
    `SELECT x.*, l.load_type, s.bodyweight_kg AS bw FROM sets x JOIN exercise_logs l ON l.id = x.exercise_log_id JOIN workout_sessions s ON s.id = x.session_id
     WHERE x.${ALIVE} AND s.${ALIVE} AND x.completed = 1 AND s.started_at >= ? AND s.started_at <= ?`,
    [fromMs, toMs],
  );
  let volumeKg = 0;
  let sets = 0;
  let hardSets = 0;
  let reps = 0;
  for (const r of rows) {
    const v = summarizeSets([toSetLike(r)], r.load_type, { bodyweightKg: r.bw });
    volumeKg += v.volumeKg;
    sets += v.sets;
    hardSets += v.hardSets;
    reps += v.reps;
  }
  return { volumeKg, sets, hardSets, reps };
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
  const last = startOfWeek(endKey, weekStart);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const wk = addDays(last, -7 * i);
    const from = startOfDayMs(wk);
    const to = endOfDayMs(addDays(wk, 6));
    const t = totalsForRange(from, to);
    const s = sessionsForRange(from, to);
    out.push({ week: wk, workouts: s.length, volumeKg: t.volumeKg, hardSets: t.hardSets, seconds: s.reduce((a, r) => a + (r.duration_sec ?? 0), 0) });
  }
  return out;
}
