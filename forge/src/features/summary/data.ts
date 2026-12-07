/**
 * Everything the workout summary shows, read from the saved session. Split in two so editing
 * the name, notes or rating (session row only) doesn't redo the history comparison.
 */
import { compareSessions, type MetricDelta, type SessionTotalsLike } from '@/core/training/compare';
import { PR_ORDER, type PrKind } from '@/core/training/prs';
import type { LoadType, MuscleId, SetType } from '@/core/types';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { sessionComparison, sessionStats, type ComparisonRef } from '@/db/repos/analytics';
import { getExercises, type Exercise } from '@/db/repos/exercises';
import { getProgram, isDeloadWeek, programPosition } from '@/db/repos/programs';
import { detectSessionPrs } from '@/db/repos/records';
import { getSession, type PrRow, type SessionDetail } from '@/db/repos/sessions';

import { compareExercise, summarizeComparison, type ComparisonSummary, type ExerciseComparisonRow, type StatsWithEffort } from './comparison';
import { muscleWork, type MuscleSummary } from './muscles';

export interface SummaryTotals {
  workingSets: number;
  warmupSets: number;
  /** Reps of working sets (both sides when logged per side). */
  reps: number;
  /** Exercises with at least one completed working set. */
  exercisesCompleted: number;
  exercisesLogged: number;
}

export interface PrGroup {
  exerciseId: string;
  name: string;
  hits: PrRow[];
}

export interface SummaryCore {
  detail: SessionDetail;
  exercises: Map<string, Exercise>;
  totals: SummaryTotals;
  prs: PrGroup[];
  muscles: MuscleSummary;
  gymName: string | null;
}

type LogLike = SessionDetail['logs'][number];

const isWorking = (s: { set_type: SetType; completed: number }) => !!s.completed && s.set_type !== 'warmup';
const setWeight = (s: { side: string }) => (s.side === 'left' || s.side === 'right' ? 0.5 : 1);

/** Working-set, warm-up, rep and exercise counts (pure). */
export function summaryTotals(logs: readonly Pick<LogLike, 'sets'>[]): SummaryTotals {
  const t: SummaryTotals = { workingSets: 0, warmupSets: 0, reps: 0, exercisesCompleted: 0, exercisesLogged: 0 };
  for (const l of logs) {
    const done = l.sets.filter((s) => s.completed);
    if (done.length) t.exercisesLogged++;
    const working = done.filter(isWorking);
    if (working.length) t.exercisesCompleted++;
    t.workingSets += working.length;
    t.warmupSets += done.length - working.length;
    for (const s of working) t.reps += s.left_reps != null || s.right_reps != null ? (s.left_reps ?? 0) + (s.right_reps ?? 0) : (s.reps ?? 0);
  }
  return t;
}

/** Records grouped by exercise (session order), each exercise's records in display order. */
export function groupPrs(prs: readonly PrRow[], logs: readonly Pick<LogLike, 'exercise_id' | 'exercise_name'>[]): PrGroup[] {
  const rank = (k: PrKind) => PR_ORDER.indexOf(k);
  const out: PrGroup[] = [];
  for (const l of logs) {
    if (out.some((g) => g.exerciseId === l.exercise_id)) continue;
    const hits = prs.filter((p) => p.exercise_id === l.exercise_id).sort((a, b) => rank(a.kind) - rank(b.kind));
    if (hits.length) out.push({ exerciseId: l.exercise_id, name: l.exercise_name, hits });
  }
  return out;
}

export function loadSummaryCore(sessionId: string): SummaryCore | null {
  const detail = getSession(sessionId);
  if (!detail) return null;
  const exercises = getExercises(detail.logs.map((l) => l.exercise_id));
  const muscles = muscleWork(
    detail.logs.map((l) => {
      const ex = exercises.get(l.exercise_id);
      return {
        primary: (ex?.primary ?? []) as MuscleId[],
        secondary: (ex?.secondary ?? []) as MuscleId[],
        category: ex?.category ?? null,
        sets: l.sets.filter(isWorking).reduce((n, s) => n + setWeight(s), 0),
      };
    }),
  );
  const gymName = detail.session.gym_id ? (db().get<{ name: string }>('SELECT name FROM gyms WHERE id = ?', [detail.session.gym_id])?.name ?? null) : null;
  return { detail, exercises, totals: summaryTotals(detail.logs), prs: groupPrs(detail.prs, detail.logs), muscles, gymName };
}

/** True when the session was a planned deload (flag passed from the workout, planned day, or plan week). */
export function sessionIsDeload(sessionId: string, flagged = false): boolean {
  if (flagged) return true;
  const s = db().get<{ scheduled_id: string | null; program_id: string | null; date: string }>('SELECT scheduled_id, program_id, date FROM workout_sessions WHERE id = ?', [sessionId]);
  if (!s) return false;
  if (s.scheduled_id && db().get<{ d: number }>('SELECT is_deload AS d FROM scheduled_workouts WHERE id = ?', [s.scheduled_id])?.d) return true;
  if (s.program_id) {
    const p = getProgram(s.program_id);
    const pos = p ? programPosition(p, s.date) : null;
    if (p && pos && isDeloadWeek(p, pos.week)) return true;
  }
  return false;
}

export interface SessionCompareRef {
  sessionId: string;
  name: string;
  date: string;
  /** Started from the same saved workout, or the most similar recent workout. */
  basis: 'saved_workout' | 'similar';
}

export interface SummaryComparison {
  rows: (ExerciseComparisonRow & { previousSets: { weightKg: number | null; reps: number | null }[]; currentSets: { weightKg: number | null; reps: number | null }[] })[];
  summary: ComparisonSummary;
  session: { ref: SessionCompareRef; deltas: MetricDelta[] } | null;
  deload: boolean;
  /** The best each record beat, by `${exerciseId}|${kind}` (null when there was none). */
  prPrevious: Map<string, number | null>;
}

/** Average RIR (RPE converted, capped 0–5) of working sets per session × exercise. */
function effortBy(sessionIds: string[], exerciseIds: string[]): Map<string, number> {
  if (!sessionIds.length || !exerciseIds.length) return new Map();
  const rows = db().all<{ session_id: string; exercise_id: string; r: number | null }>(
    `SELECT session_id, exercise_id, AVG(MIN(5, MAX(0, COALESCE(rir, 10 - rpe)))) AS r FROM sets
     WHERE session_id IN (${sessionIds.map(() => '?').join(',')}) AND exercise_id IN (${exerciseIds.map(() => '?').join(',')})
       AND completed = 1 AND set_type != 'warmup' AND ${ALIVE} AND (rir IS NOT NULL OR rpe IS NOT NULL)
     GROUP BY session_id, exercise_id`,
    [...sessionIds, ...exerciseIds],
  );
  return new Map(rows.filter((r) => r.r != null).map((r) => [`${r.session_id}|${r.exercise_id}`, r.r as number]));
}

/** Working sets (weight × reps) per session × exercise, for "last time" lines. */
function workingSetsBy(sessionIds: string[], exerciseIds: string[]): Map<string, { weightKg: number | null; reps: number | null }[]> {
  const out = new Map<string, { weightKg: number | null; reps: number | null }[]>();
  if (!sessionIds.length || !exerciseIds.length) return out;
  const rows = db().all<{ session_id: string; exercise_id: string; weight_kg: number | null; reps: number | null }>(
    `SELECT x.session_id, x.exercise_id, x.weight_kg, x.reps FROM sets x JOIN exercise_logs l ON l.id = x.exercise_log_id AND l.${ALIVE}
     WHERE x.session_id IN (${sessionIds.map(() => '?').join(',')}) AND x.exercise_id IN (${exerciseIds.map(() => '?').join(',')})
       AND x.completed = 1 AND x.set_type != 'warmup' AND x.${ALIVE} ORDER BY l.position, x.position`,
    [...sessionIds, ...exerciseIds],
  );
  for (const r of rows) {
    const k = `${r.session_id}|${r.exercise_id}`;
    out.set(k, [...(out.get(k) ?? []), { weightKg: r.weight_kg, reps: r.reps }]);
  }
  return out;
}

/** Heaviest planned working-set weight per exercise today (lowest for assisted), when targets were set. */
function plannedTops(detail: SessionDetail): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of detail.logs) {
    const targets = l.sets.filter((s) => s.set_type !== 'warmup' && s.target_weight_kg != null).map((s) => s.target_weight_kg as number);
    if (!targets.length) continue;
    const v = (l.load_type as LoadType) === 'assisted' ? Math.min(...targets) : Math.max(...targets);
    if (!out.has(l.exercise_id)) out.set(l.exercise_id, v);
  }
  return out;
}

/**
 * The previous comparable workout: the last one from the same saved workout, otherwise the most
 * recent workout sharing at least half of this one's exercises (within the last 40).
 */
function previousComparableSession(sessionId: string): SessionCompareRef | null {
  const s = db().get<{ started_at: number; template_id: string | null }>(`SELECT started_at, template_id FROM workout_sessions WHERE id = ?`, [sessionId]);
  if (!s) return null;
  if (s.template_id) {
    const p = db().get<{ id: string; name: string; date: string }>(
      `SELECT id, name, date FROM workout_sessions WHERE template_id = ? AND ${ALIVE} AND started_at < ? AND id != ? ORDER BY started_at DESC LIMIT 1`,
      [s.template_id, s.started_at, sessionId],
    );
    if (p) return { sessionId: p.id, name: p.name, date: p.date, basis: 'saved_workout' };
  }
  const mine = new Set(
    db()
      .all<{ e: string }>(`SELECT DISTINCT exercise_id AS e FROM exercise_logs WHERE session_id = ? AND ${ALIVE}`, [sessionId])
      .map((r) => r.e),
  );
  if (!mine.size) return null;
  const recent = db().all<{ id: string; name: string; date: string; e: string }>(
    `SELECT s.id, s.name, s.date, l.exercise_id AS e FROM (SELECT id, name, date, started_at FROM workout_sessions WHERE ${ALIVE} AND started_at < ? AND id != ? ORDER BY started_at DESC LIMIT 40) s
     JOIN exercise_logs l ON l.session_id = s.id AND l.${ALIVE} ORDER BY s.started_at DESC`,
    [s.started_at, sessionId],
  );
  const by = new Map<string, { id: string; name: string; date: string; ids: Set<string> }>();
  for (const r of recent) {
    const g = by.get(r.id) ?? { id: r.id, name: r.name, date: r.date, ids: new Set<string>() };
    g.ids.add(r.e);
    by.set(r.id, g);
  }
  for (const g of by.values()) {
    const common = [...mine].filter((x) => g.ids.has(x)).length;
    const union = new Set([...mine, ...g.ids]).size;
    if (union && common / union >= 0.5) return { sessionId: g.id, name: g.name, date: g.date, basis: 'similar' };
  }
  return null;
}

export function loadSummaryComparison(sessionId: string, opts: { deloadFlag?: boolean } = {}): SummaryComparison | null {
  const cmp = sessionComparison(sessionId);
  const detail = getSession(sessionId);
  if (!cmp || !detail) return null;
  const deload = sessionIsDeload(sessionId, opts.deloadFlag);
  const planned = plannedTops(detail);
  // Like-for-like reference: the last time on this machine when the machine changed, else the
  // last time. With no history on this machine, the other machine's numbers are shown, unjudged.
  const refOf = (e: (typeof cmp.exercises)[number]): ComparisonRef | null => (e.machineChanged ? (e.sameMachine ?? e.previous) : e.previous);
  const refs = cmp.exercises.map(refOf);
  const sessionIds = [...new Set([sessionId, ...refs.filter((r): r is ComparisonRef => !!r).map((r) => r.sessionId)])];
  const exIds = cmp.exercises.map((e) => e.exerciseId);
  const effort = effortBy(sessionIds, exIds);
  const setsBy = workingSetsBy(sessionIds, exIds);
  const rows = cmp.exercises.map((e, i) => {
    const ref = refs[i];
    const cur: StatsWithEffort = { ...e.current, avgRir: effort.get(`${sessionId}|${e.exerciseId}`) ?? null };
    const prev: StatsWithEffort | null = ref ? { ...ref.stats, avgRir: effort.get(`${ref.sessionId}|${e.exerciseId}`) ?? null } : null;
    const row = compareExercise(
      {
        exerciseId: e.exerciseId,
        name: e.name,
        current: cur,
        previous: prev,
        previousDate: ref?.date ?? null,
        previousSessionId: ref?.sessionId ?? null,
        // Another machine last time and never on this one: nothing like-for-like to compare.
        machineChanged: e.machineChanged && !e.sameMachine,
        plannedTopKg: planned.get(e.exerciseId) ?? null,
      },
      { deload },
    );
    return { ...row, previousSets: ref ? (setsBy.get(`${ref.sessionId}|${e.exerciseId}`) ?? []) : [], currentSets: setsBy.get(`${sessionId}|${e.exerciseId}`) ?? [] };
  });
  let session: SummaryComparison['session'] = null;
  const ref = previousComparableSession(sessionId);
  if (ref) {
    const st = sessionStats([sessionId, ref.sessionId]);
    const zero = { volumeKg: 0, sets: 0, hardSets: 0, reps: 0 };
    const dur = db().all<{ id: string; d: number | null }>('SELECT id, duration_sec AS d FROM workout_sessions WHERE id IN (?, ?)', [sessionId, ref.sessionId]);
    const durOf = (id: string) => dur.find((r) => r.id === id)?.d ?? null;
    const cur: SessionTotalsLike = { ...(st.get(sessionId) ?? zero), durationSec: durOf(sessionId) };
    const prior: SessionTotalsLike = { ...(st.get(ref.sessionId) ?? zero), durationSec: durOf(ref.sessionId) };
    session = { ref, deltas: compareSessions(cur, prior) };
  }
  const prPrevious = new Map(detectSessionPrs(sessionId).map((h) => [`${h.exerciseId}|${h.kind}`, h.previous] as const));
  return { rows, summary: summarizeComparison(rows, { deload }), session, deload, prPrevious };
}
