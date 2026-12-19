/**
 * One exercise across workouts, for its History and Charts (read only): where each session was
 * done (gym and machine), its sets, and the records it set. Machines are told apart the way
 * records are (core/training/prs → prBucket), so a chart line and a record always mean the same
 * machine.
 */
import { e1rm } from '@/core/training/e1rm';
import { historyTrend, type ExerciseHistory } from '@/core/training/selection';
import type { LoadType, SetType, Side } from '@/core/types';

import { db } from '../driver';
import { ALIVE, placeholders } from '../helpers';

/** Where an exercise was logged: one row per gym × machine × load type, all time. */
export interface ExercisePlace {
  equipmentId: string | null;
  /** The machine's name, kept for machines deleted since. */
  equipmentName: string | null;
  gymId: string | null;
  gymName: string | null;
  loadType: LoadType;
  /** First and last time (ms) and how many workouts. */
  first: number;
  last: number;
  sessions: number;
}

/** Every gym × machine × load type an exercise was logged with, oldest first use first. */
export function exercisePlaces(exerciseId: string): ExercisePlace[] {
  return db().all<ExercisePlace>(
    `SELECT l.equipment_id AS equipmentId, MAX(q.name) AS equipmentName, s.gym_id AS gymId, MAX(g.name) AS gymName, l.load_type AS loadType,
       MIN(s.started_at) AS first, MAX(s.started_at) AS last, COUNT(DISTINCT s.id) AS sessions
     FROM exercise_logs l
     JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
     LEFT JOIN equipment q ON q.id = l.equipment_id
     LEFT JOIN gyms g ON g.id = s.gym_id
     WHERE l.exercise_id = ? AND l.${ALIVE}
     GROUP BY l.equipment_id, s.gym_id, l.load_type
     ORDER BY first`,
    [exerciseId],
  );
}

export interface LoggedSet {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rir: number | null;
  rpe: number | null;
  durationSec: number | null;
  side: Side;
  leftReps: number | null;
  rightReps: number | null;
}

export interface ExerciseSession {
  sessionId: string;
  logId: string;
  /** The workout's name. */
  name: string;
  date: string;
  startedAt: number;
  gymId: string | null;
  gymName: string | null;
  equipmentId: string | null;
  equipmentName: string | null;
  loadType: LoadType;
  notes: string | null;
  /** Completed sets in order (warm-ups included, flagged by setType). */
  sets: LoggedSet[];
  /** Record kinds this exercise set in this workout ("weight", "e1rm", …). */
  records: string[];
}

/** An exercise's workouts, newest first, a page at a time. */
export function exerciseSessions(exerciseId: string, limit = 30, offset = 0): ExerciseSession[] {
  const logs = db().all<Omit<ExerciseSession, 'sets' | 'records'>>(
    `SELECT l.session_id AS sessionId, l.id AS logId, s.name, s.date, s.started_at AS startedAt, s.gym_id AS gymId, g.name AS gymName,
       l.equipment_id AS equipmentId, q.name AS equipmentName, l.load_type AS loadType, l.notes
     FROM exercise_logs l
     JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
     LEFT JOIN equipment q ON q.id = l.equipment_id
     LEFT JOIN gyms g ON g.id = s.gym_id
     WHERE l.exercise_id = ? AND l.${ALIVE}
       AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.${ALIVE})
     ORDER BY s.started_at DESC, l.position LIMIT ? OFFSET ?`,
    [exerciseId, limit, offset],
  );
  if (!logs.length) return [];
  const sets = new Map<string, LoggedSet[]>();
  for (const r of db().all<LoggedSet & { logId: string }>(
    `SELECT exercise_log_id AS logId, set_type AS setType, weight_kg AS weightKg, reps, rir, rpe, duration_sec AS durationSec, side,
       left_reps AS leftReps, right_reps AS rightReps
     FROM sets WHERE exercise_log_id IN (${placeholders(logs.length)}) AND completed = 1 AND ${ALIVE} ORDER BY position`,
    logs.map((l) => l.logId),
  )) {
    const { logId, ...set } = r;
    const list = sets.get(logId);
    if (list) list.push(set);
    else sets.set(logId, [set]);
  }
  const ids = [...new Set(logs.map((l) => l.sessionId))];
  const records = new Map<string, Set<string>>();
  for (const r of db().all<{ session_id: string; kind: string }>(`SELECT session_id, kind FROM personal_records WHERE exercise_id = ? AND session_id IN (${placeholders(ids.length)}) AND ${ALIVE}`, [
    exerciseId,
    ...ids,
  ])) {
    const s = records.get(r.session_id) ?? new Set<string>();
    s.add(r.kind);
    records.set(r.session_id, s);
  }
  return logs.map((l) => ({ ...l, sets: sets.get(l.logId) ?? [], records: [...(records.get(l.sessionId) ?? [])] }));
}

/** How many workouts an exercise has completed sets in. */
export function exerciseSessionCount(exerciseId: string): number {
  return (
    db().get<{ n: number }>(
      `SELECT COUNT(DISTINCT l.session_id) AS n FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
       WHERE l.exercise_id = ? AND l.${ALIVE} AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.${ALIVE})`,
      [exerciseId],
    )?.n ?? 0
  );
}

/** A workout's name and day (for a chart point's readout). */
export function sessionLabel(sessionId: string): { name: string; date: string } | null {
  return db().get<{ name: string; date: string }>(`SELECT name, date FROM workout_sessions WHERE id = ?`, [sessionId]) ?? null;
}

/**
 * 1.7: what the log says about every exercise done in the last `days` (180): how many workouts,
 * how long ago, and whether its estimated one-rep max is rising or has stalled. The plan
 * builder uses it to prefer exercises the user knows and is progressing on.
 */
export function exerciseHistory(opts: { days?: number; now?: number } = {}): Map<string, ExerciseHistory> {
  const now = opts.now ?? Date.now();
  const since = now - (opts.days ?? 180) * 86_400_000;
  const rows = db().all<{ id: string; sid: string; at: number; w: number | null; reps: number | null; rir: number | null }>(
    `SELECT l.exercise_id AS id, s.id AS sid, s.started_at AS at, x.weight_kg AS w, x.reps, x.rir
     FROM exercise_logs l
     JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
     JOIN sets x ON x.exercise_log_id = l.id AND x.completed = 1 AND x.${ALIVE}
     WHERE l.${ALIVE} AND s.started_at >= ? AND x.set_type != 'warmup'
     ORDER BY s.started_at`,
    [since],
  );
  const byExercise = new Map<string, Map<string, { at: number; best: number }>>();
  for (const r of rows) {
    const sessions = byExercise.get(r.id) ?? new Map<string, { at: number; best: number }>();
    byExercise.set(r.id, sessions);
    const point = sessions.get(r.sid) ?? { at: r.at, best: 0 };
    sessions.set(r.sid, point);
    if (r.w != null && r.reps != null) point.best = Math.max(point.best, e1rm(r.w, r.reps, r.rir));
  }
  const out = new Map<string, ExerciseHistory>();
  for (const [id, sessions] of byExercise) {
    const points = [...sessions.values()].sort((a, b) => a.at - b.at);
    const last = points[points.length - 1]!.at;
    out.set(id, { sessions: points.length, daysAgo: Math.max(0, Math.floor((now - last) / 86_400_000)), trend: historyTrend(points) });
  }
  return out;
}
