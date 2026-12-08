/**
 * Personal-record detection for a saved session. Records compare like with like (same exercise,
 * load type and, for machines, the same machine; see prBucket). Every set — current and prior — is judged
 * with its own load context (bodyweight on that day, machine base weight, unilateral side), so
 * a bodyweight or assisted movement is never compared using today's bodyweight for old sets.
 */
import { detectPrs, detectSessionVolumePr, isMachineLoad, prBucket, type PrHit, type PrSet } from '@/core/training/prs';
import type { EquipmentType, LoadType, TrackingMetric } from '@/core/types';

import { db, type Param } from '../driver';
import { ALIVE, now } from '../helpers';
import { contextSets, type ContextSetRow } from './analytics';

export type SessionPrHit = PrHit & { exerciseId: string; exerciseName: string };

/** Deterministic PR row id, so recomputing records updates rows in place (sync-friendly) instead of minting new ones. */
export const prRowId = (sessionId: string, exerciseId: string, kind: string) => `pr:${sessionId}:${exerciseId}:${kind}`;

const INSERT_PR = `INSERT INTO personal_records (id,exercise_id,session_id,set_id,kind,value,weight_kg,reps,load_type,achieved_at,created_at,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)
  ON CONFLICT(id) DO UPDATE SET set_id = excluded.set_id, value = excluded.value, weight_kg = excluded.weight_kg, reps = excluded.reps, load_type = excluded.load_type,
    achieved_at = excluded.achieved_at, updated_at = excluded.updated_at, deleted_at = NULL`;

function writePr(sessionId: string, exerciseId: string, loadType: LoadType, achievedAt: number, h: PrHit, t: number): string {
  const id = prRowId(sessionId, exerciseId, h.kind);
  db().run(INSERT_PR, [id, exerciseId, sessionId, h.setId, h.kind, h.value, h.weightKg, h.reps, loadType, achievedAt, t, t]);
  // A record that comes back (e.g. after undoing an edit) must not stay tombstoned.
  db().run(`DELETE FROM tombstones WHERE table_name = 'personal_records' AND row_id = ?`, [id]);
  return id;
}

/** Equipment type of an exercise (decides whether its loads are machine-specific, see prBucket). */
const equipmentOf = (exerciseId: string): EquipmentType | null => db().get<{ equipment: EquipmentType | null }>('SELECT equipment FROM exercises WHERE id = ?', [exerciseId])?.equipment ?? null;

export const contextToPrSet = (r: ContextSetRow): PrSet => ({
  id: r.set_id,
  setType: r.set_type,
  weightKg: r.weight_kg,
  reps: r.reps,
  rir: r.rir,
  rpe: r.rpe,
  durationSec: r.duration_sec,
  distanceM: r.distance_m,
  completed: true,
  ctx: { bodyweightKg: r.bw, baseWeightKg: r.base, unilateral: !!r.unilateral, side: r.side },
});

/** Detects and stores PRs for one session against everything before it. Call inside a transaction. */
export function computeSessionPrs(sessionId: string): SessionPrHit[] {
  const session = db().get<{ started_at: number }>('SELECT started_at FROM workout_sessions WHERE id = ?', [sessionId]);
  if (!session) return [];
  // Tombstone the rows being replaced so synced devices drop records that no longer qualify
  // (otherwise PRs duplicate there). Rows written again below reuse their id and clear the tombstone.
  db().run(`INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) SELECT 'personal_records', id, ? FROM personal_records WHERE session_id = ?`, [now(), sessionId]);
  db().run('DELETE FROM personal_records WHERE session_id = ?', [sessionId]);
  const t = now();
  return detectSessionPrs(sessionId).map(({ loadType, ...h }) => {
    writePr(sessionId, h.exerciseId, loadType, session.started_at, h, t);
    return h;
  });
}

/**
 * Every earlier set a session's sets of one exercise are judged against: the same exercise and
 * load type, started before `before`; for machine and cable loads only the same machine (when
 * one is recorded) or else the same gym's sets without a machine (see prBucket).
 */
function priorContextSets(o: { exerciseId: string; loadType: LoadType; before: number; gymId: string | null; equipmentId: string | null }): ContextSetRow[] {
  const exClause = { sql: 'l.exercise_id = ? AND l.load_type = ?', params: [o.exerciseId, o.loadType] as Param[] };
  // Machine and cable loads aren't comparable across machines: compare on the same machine
  // when one is recorded, otherwise within the same gym (sets without a machine). See prBucket.
  const machineLoad = isMachineLoad(o.loadType, equipmentOf(o.exerciseId));
  const machine = machineLoad ? o.equipmentId : null;
  const gym = !machineLoad || machine ? { sql: '', params: [] } : o.gymId ? { sql: ' AND s.gym_id = ?', params: [o.gymId] } : { sql: ' AND s.gym_id IS NULL', params: [] };
  const priorSetWhere = !machineLoad
    ? exClause
    : machine
      ? { sql: `${exClause.sql} AND l.equipment_id = ?`, params: [...exClause.params, machine] }
      : { sql: `${exClause.sql} AND l.equipment_id IS NULL`, params: exClause.params };
  return contextSets({
    sessionWhere: {
      // IN (…) is evaluated once; a correlated EXISTS here made SQLite scan the exercise's logs per session.
      sql: `s.started_at < ? AND s.id IN (SELECT l2.session_id FROM exercise_logs l2 WHERE l2.exercise_id = ? AND l2.${ALIVE})${gym.sql}`,
      params: [o.before, o.exerciseId, ...gym.params],
    },
    setWhere: priorSetWhere,
    columns: 'records',
  });
}

/**
 * The earlier sets a workout in progress is judged against for one exercise (the live record
 * marker, features/workout/livePr): exactly the history the saved workout's records will be
 * detected against, as PR sets with their own load context.
 */
export function priorRecordSets(o: { exerciseId: string; loadType: LoadType; before: number; gymId: string | null; equipmentId: string | null }): PrSet[] {
  return priorContextSets(o).map(contextToPrSet);
}

/**
 * The records one session sets against everything before it, without writing anything (the
 * summary uses it for "was …" values). Each hit carries the previous best it beat.
 */
export function detectSessionPrs(sessionId: string): (SessionPrHit & { loadType: LoadType })[] {
  const session = db().get<{ id: string; started_at: number; gym_id: string | null }>('SELECT id, started_at, gym_id FROM workout_sessions WHERE id = ?', [sessionId]);
  if (!session) return [];
  const logs = db().all<{ exercise_id: string; exercise_name: string; load_type: LoadType; metric: TrackingMetric }>(
    `SELECT exercise_id, exercise_name, load_type, metric FROM exercise_logs WHERE session_id = ? AND ${ALIVE} ORDER BY position`,
    [sessionId],
  );
  // The same exercise may appear twice in a session: the first log decides the load type.
  const byExercise = new Map<string, (typeof logs)[number]>();
  for (const l of logs) if (!byExercise.has(l.exercise_id)) byExercise.set(l.exercise_id, l);
  const hits: (SessionPrHit & { loadType: LoadType })[] = [];
  for (const [exerciseId, log] of byExercise) {
    const { load_type: loadType, metric } = log;
    const exClause = { sql: 'l.exercise_id = ? AND l.load_type = ?', params: [exerciseId, loadType] as Param[] };
    const cur = contextSets({ sessionWhere: { sql: 's.id = ?', params: [sessionId] }, setWhere: exClause, columns: 'records' });
    if (!cur.length) continue;
    const prior = priorContextSets({ exerciseId, loadType, before: session.started_at, gymId: session.gym_id, equipmentId: cur.find((r) => r.equipment_id)?.equipment_id ?? null });
    const found = detectPrs(cur.map(contextToPrSet), prior.map(contextToPrSet), metric, loadType);
    const vol = cur.reduce((a, r) => a + r.vol, 0);
    if (vol > 0 && prior.length) {
      const prevVols = new Map<string, number>();
      for (const p of prior) prevVols.set(p.session_id, (prevVols.get(p.session_id) ?? 0) + p.vol);
      const sv = detectSessionVolumePr(vol, [...prevVols.values()]);
      if (sv) found.push(sv);
    }
    for (const h of found) hits.push({ ...h, exerciseId, exerciseName: log.exercise_name, loadType });
  }
  return hits;
}

/**
 * Rebuilds every PR of the given exercises (all exercises when omitted) in one chronological
 * pass per exercise: each session is compared with a running list of earlier sets, so the cost
 * grows linearly with history instead of re-reading all prior sets for every session.
 * PR rows that no longer qualify are removed with a tombstone so sync propagates the deletion.
 * Call inside a transaction.
 */
export function recomputeExercisePrs(exerciseIds?: string[]): void {
  const ids =
    exerciseIds ??
    db()
      .all<{ id: string }>(`SELECT DISTINCT exercise_id AS id FROM exercise_logs WHERE ${ALIVE}`)
      .map((r) => r.id);
  const t = now();
  for (const exerciseId of new Set(ids)) {
    const equipment = equipmentOf(exerciseId);
    const bucketKey = (loadType: LoadType, gymId: string | null, equipmentId: string | null) => prBucket({ loadType, equipment, equipmentId, gymId });
    const rows = contextSets({ setWhere: { sql: 'l.exercise_id = ?', params: [exerciseId] }, columns: 'records' });
    const logs = db().all<{ session_id: string; load_type: LoadType; metric: TrackingMetric; position: number }>(
      `SELECT l.session_id, l.load_type, l.metric, l.position FROM exercise_logs l WHERE l.exercise_id = ? AND l.${ALIVE} ORDER BY l.position`,
      [exerciseId],
    );
    const firstLog = new Map<string, { load_type: LoadType; metric: TrackingMetric }>();
    for (const l of logs) if (!firstLog.has(l.session_id)) firstLog.set(l.session_id, l);
    // Sessions in chronological order (rows are ordered by start time).
    const sessions: { id: string; at: number; gym: string | null; sets: ContextSetRow[] }[] = [];
    for (const r of rows) {
      const last = sessions[sessions.length - 1];
      if (last?.id === r.session_id) last.sets.push(r);
      else sessions.push({ id: r.session_id, at: r.started_at, gym: r.gym_id, sets: [r] });
    }
    const priorSets = new Map<string, PrSet[]>();
    const priorVols = new Map<string, number[]>();
    const keep = new Set<string>();
    for (const s of sessions) {
      const log = firstLog.get(s.id);
      if (log) {
        const cur = s.sets.filter((r) => r.load_type === log.load_type);
        const key = bucketKey(log.load_type, s.gym, cur.find((r) => r.equipment_id)?.equipment_id ?? null);
        const prior = priorSets.get(key) ?? [];
        const found = cur.length ? detectPrs(cur.map(contextToPrSet), prior, log.metric, log.load_type) : [];
        const vol = cur.reduce((a, r) => a + r.vol, 0);
        const vols = priorVols.get(key) ?? [];
        if (vol > 0 && prior.length) {
          const sv = detectSessionVolumePr(vol, vols);
          if (sv) found.push(sv);
        }
        for (const h of found) keep.add(writePr(s.id, exerciseId, log.load_type, s.at, h, t));
      }
      // Every set joins the history of its own load type (and machine or gym, for machines).
      const volByKey = new Map<string, number>();
      for (const r of s.sets) {
        const key = bucketKey(r.load_type, s.gym, r.equipment_id);
        let list = priorSets.get(key);
        if (!list) priorSets.set(key, (list = []));
        list.push(contextToPrSet(r));
        volByKey.set(key, (volByKey.get(key) ?? 0) + r.vol);
      }
      for (const [key, v] of volByKey) {
        let list = priorVols.get(key);
        if (!list) priorVols.set(key, (list = []));
        list.push(v);
      }
    }
    for (const old of db().all<{ id: string }>(`SELECT id FROM personal_records WHERE exercise_id = ? AND ${ALIVE}`, [exerciseId])) {
      if (keep.has(old.id)) continue;
      db().run('DELETE FROM personal_records WHERE id = ?', [old.id]);
      db().run('INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) VALUES (?,?,?)', ['personal_records', old.id, t]);
    }
  }
}
