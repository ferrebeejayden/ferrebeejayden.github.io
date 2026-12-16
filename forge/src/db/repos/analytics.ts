/**
 * Training analytics queries. Everything here is read-only and aggregates in SQL, so charts
 * stay fast with years of history (no per-render loops over every set).
 *
 * Load maths mirror `core/training/load.ts` exactly (a parity test checks every load type):
 *  - load per rep: total/stack = entered; per_side = 2 × entered + base (one side: entered +
 *    base / 2); per_dumbbell = 2 × entered (one side: entered); bodyweight_added = bodyweight +
 *    entered; assisted = max(0, bodyweight − entered); none = bodyweight.
 *  - base weight = the linked machine's `equipment.base_weight_kg`, else the bar weight from
 *    preferences for a plates-per-side barbell, else 0.
 *  - bodyweight = the session's recorded bodyweight, else the latest weigh-in on or before the
 *    session day, else the first weigh-in after it. Unknown bodyweight → unknown load (never 0).
 *  - volume = load × reps × (2 for a unilateral set logged for both sides), or the sum of each
 *    side's load × reps when the set was logged per side; working sets only.
 *  - a set logged for one side (left/right) counts as ½ set in set counts.
 *  - est. 1RM: Epley on reps + RIR (RIR capped at 5); no estimate above 15 reps to failure.
 */
import { addDays, startOfWeek, type DayKey } from '@/core/dates';
import { compareLogs, compareSessions, machineKey, type LogStats, type MetricDelta, type SessionTotalsLike } from '@/core/training/compare';
import { combinedSets, SECONDARY_WEIGHT } from '@/core/training/contribution';
import { E1RM_MAX_REPS, E1RM_MAX_RIR, E1RM_RELIABLE_MAX_REPS } from '@/core/training/e1rm';
import type { EquipmentType, LoadType, MuscleId, SetType, Side, TrackingMetric } from '@/core/types';

import { db, type Param } from '../driver';
import { ALIVE } from '../helpers';
import type { PrRow } from './sessions';
import { getPreferences } from './settings';

// ───────────── Filters ─────────────

export interface AnalyticsFilters {
  /** Inclusive local day range. */
  from?: DayKey | null;
  to?: DayKey | null;
  gymId?: string | null;
  programId?: string | null;
  /** Exercise equipment type (barbell, dumbbell, cable…). */
  equipment?: EquipmentType | null;
  /** Exercise family: all variations of a movement (e.g. every bench press). */
  family?: string | null;
  /** One specific exercise (variant). */
  exerciseId?: string | null;
  /** Template the session was started from. */
  templateId?: string | null;
  /** Session start time bounds (epoch ms, inclusive) for callers that work in instants. */
  fromMs?: number | null;
  toMs?: number | null;
}

const hasExerciseFilter = (f: AnalyticsFilters) => !!(f.equipment || f.family || f.exerciseId);

/** Categories whose sets are not "hard sets" for muscle-volume purposes. */
const NON_STRENGTH = `('cardio','mobility','stretching')`;

interface Sql {
  sql: string;
  params: Param[];
}

function sessionWhere(f: AnalyticsFilters, alias = 's'): Sql {
  const where = [`${alias}.${ALIVE}`];
  const params: Param[] = [];
  if (f.from) (where.push(`${alias}.date >= ?`), params.push(f.from));
  if (f.to) (where.push(`${alias}.date <= ?`), params.push(f.to));
  if (f.gymId) (where.push(`${alias}.gym_id = ?`), params.push(f.gymId));
  if (f.programId) (where.push(`${alias}.program_id = ?`), params.push(f.programId));
  if (f.templateId) (where.push(`${alias}.template_id = ?`), params.push(f.templateId));
  if (f.fromMs != null) (where.push(`${alias}.started_at >= ?`), params.push(f.fromMs));
  if (f.toMs != null) (where.push(`${alias}.started_at <= ?`), params.push(f.toMs));
  return { sql: where.join(' AND '), params };
}

function exerciseWhere(f: AnalyticsFilters): Sql {
  const where: string[] = [];
  const params: Param[] = [];
  if (f.equipment) (where.push('e.equipment = ?'), params.push(f.equipment));
  if (f.family) (where.push('e.family = ?'), params.push(f.family));
  if (f.exerciseId) (where.push('l.exercise_id = ?'), params.push(f.exerciseId));
  return { sql: where.length ? `AND ${where.join(' AND ')}` : '', params };
}

/** Bodyweight on the session day: recorded, else latest weigh-in on/before, else first after. */
const BW = (s: string) => `COALESCE(${s}.bodyweight_kg,
    (SELECT b.value FROM body_measurements b WHERE b.kind = 'weight' AND b.deleted_at IS NULL AND b.date <= ${s}.date ORDER BY b.date DESC, b.measured_at DESC LIMIT 1),
    (SELECT b.value FROM body_measurements b WHERE b.kind = 'weight' AND b.deleted_at IS NULL AND b.date > ${s}.date ORDER BY b.date ASC, b.measured_at ASC LIMIT 1))`;

/**
 * Bodyweight on each session's day by the rule above (recorded, else the latest weigh-in on or
 * before the day, else the first after it), for the sessions matching `f`; null when unknown.
 * Used by the progression loader so its loads match records and charts.
 */
export function sessionBodyweights(f: AnalyticsFilters = {}): Map<string, number | null> {
  const sw = sessionWhere(f);
  return new Map(
    db()
      .all<{ id: string; bw: number | null }>(`SELECT s.id, ${BW('s')} AS bw FROM workout_sessions s WHERE ${sw.sql}`, sw.params)
      .map((r) => [r.id, r.bw]),
  );
}

/** Bar weight for plates-per-side barbells (preferences), 20 kg when unset or invalid. */
export const barWeight = () => {
  const v = Number(getPreferences().bar_weight_kg);
  return Number.isFinite(v) && v >= 0 ? v : 20;
};

/** SQL for the load per rep of a weight expression (mirrors `effectiveLoadKg`). */
function loadSql(w: string, oneSided: string, base: string): string {
  return `CASE l.load_type
      WHEN 'total' THEN ${w}
      WHEN 'stack' THEN ${w}
      WHEN 'per_side' THEN CASE WHEN ${oneSided} THEN ${w} + ${base} / 2.0 ELSE 2 * ${w} + ${base} END
      WHEN 'per_dumbbell' THEN CASE WHEN ${oneSided} THEN ${w} ELSE 2 * ${w} END
      WHEN 'bodyweight_added' THEN ss.bw + COALESCE(${w}, 0)
      WHEN 'assisted' THEN CASE WHEN ss.bw IS NULL THEN NULL ELSE MAX(0, ss.bw - COALESCE(${w}, 0)) END
      WHEN 'none' THEN ss.bw
    END`;
}

/**
 * One row per completed set with its resolved load context, load per rep (`load`), side
 * multiplier (`mult`), working/hard flags and set weight (`setw`, ½ for one-sided sets).
 * `extraSessionWhere` narrows the sessions CTE (e.g. "contains exercise X").
 */
function setRowsSql(f: AnalyticsFilters, extra: { sessionWhere?: Sql; setWhere?: Sql; lean?: boolean } = {}): Sql {
  const sw = sessionWhere(f);
  const ew = exerciseWhere(f);
  const bar = barWeight();
  const oneSided = `(COALESCE(e.unilateral, 0) = 1 OR x.side IN ('left','right'))`;
  const base = `COALESCE(q.base_weight_kg, CASE WHEN e.equipment = 'barbell' THEN ${bar} ELSE 0 END)`;
  const sql = `
WITH ss AS MATERIALIZED (
  SELECT s.id, s.date, s.started_at, s.duration_sec, s.gym_id, s.program_id, s.template_id, ${extra.lean ? 'NULL' : BW('s')} AS bw
  FROM workout_sessions s WHERE ${sw.sql} ${extra.sessionWhere ? `AND ${extra.sessionWhere.sql}` : ''}
),
sx AS (
  SELECT x.id AS set_id, x.session_id, x.exercise_log_id AS log_id, l.exercise_id, l.exercise_name, l.position AS log_position, x.position,
    x.set_type, x.weight_kg, x.reps, x.rir, x.rpe, x.side, x.rest_sec, x.duration_sec, x.distance_m,
    x.left_reps, x.right_reps,
    l.load_type, l.metric, l.equipment_id, l.rep_min, l.rep_max,
    ss.date, ss.started_at, ss.gym_id, ss.program_id, ss.template_id, ss.bw,
    e.equipment, e.family, e.category, e.mechanic, COALESCE(e.unilateral, 0) AS unilateral,
    ${
      extra.lean
        ? 'NULL AS base, NULL AS load, NULL AS lload, NULL AS rload,'
        : `CASE WHEN l.load_type = 'per_side' THEN ${base} ELSE NULL END AS base,
    ${loadSql('x.weight_kg', oneSided, base)} AS load,
    ${loadSql('COALESCE(x.left_weight_kg, x.weight_kg)', '1 = 1', base)} AS lload,
    ${loadSql('COALESCE(x.right_weight_kg, x.weight_kg)', '1 = 1', base)} AS rload,`
    }
    CASE WHEN COALESCE(e.unilateral, 0) = 1 AND COALESCE(x.side, 'both') NOT IN ('left','right') THEN 2 ELSE 1 END AS mult,
    CASE WHEN x.side IN ('left','right') THEN 0.5 ELSE 1 END AS setw,
    CASE WHEN x.set_type != 'warmup' THEN 1 ELSE 0 END AS working,
    CASE WHEN x.set_type != 'warmup' AND COALESCE(e.category, 'strength') NOT IN ${NON_STRENGTH}
      AND (x.set_type IN ('failure','amrap') OR (x.rir IS NOT NULL AND x.rir <= 4) OR (x.rir IS NULL AND x.rpe IS NOT NULL AND x.rpe >= 6) OR (x.rir IS NULL AND x.rpe IS NULL))
      THEN 1 ELSE 0 END AS hard,
    COALESCE(x.reps, 0) + MIN(${E1RM_MAX_RIR}, MAX(0, COALESCE(x.rir, 10 - x.rpe, CASE WHEN x.set_type = 'failure' THEN 0 END, 0))) AS rtf
  FROM ss
  JOIN sets x ON x.session_id = ss.id AND x.deleted_at IS NULL AND x.completed = 1
  JOIN exercise_logs l ON l.id = x.exercise_log_id AND l.deleted_at IS NULL
  LEFT JOIN exercises e ON e.id = l.exercise_id
  ${extra.lean ? '' : 'LEFT JOIN equipment q ON q.id = l.equipment_id'}
  WHERE 1 = 1 ${ew.sql} ${extra.setWhere ? `AND ${extra.setWhere.sql}` : ''}
),
sv AS (
  SELECT sx.*,
    CASE WHEN sx.working = 0 THEN 0
      WHEN sx.left_reps IS NOT NULL OR sx.right_reps IS NOT NULL
        THEN COALESCE(sx.lload, 0) * COALESCE(sx.left_reps, 0) + COALESCE(sx.rload, 0) * COALESCE(sx.right_reps, 0)
      ELSE COALESCE(sx.load, 0) * COALESCE(sx.reps, 0) * sx.mult END AS vol,
    CASE WHEN sx.working = 1 AND sx.metric = 'weight_reps' AND sx.load > 0 AND sx.reps >= 1 AND sx.rtf <= ${E1RM_MAX_REPS}
      THEN CASE WHEN sx.rtf <= 1 THEN sx.load ELSE sx.load * (1 + sx.rtf / 30.0) END END AS est,
    CASE WHEN sx.working = 1 AND sx.load IS NULL AND COALESCE(sx.reps, 0) > 0 AND sx.load_type IN ('bodyweight_added','assisted','none') THEN 1 ELSE 0 END AS bw_missing
  FROM sx
)`;
  return { sql, params: [...sw.params, ...(extra.sessionWhere?.params ?? []), ...ew.params, ...(extra.setWhere?.params ?? [])] };
}

/** Sessions matching the filters (exercise filters → sessions containing a matching exercise). */
function sessionsSql(f: AnalyticsFilters): Sql {
  const sw = sessionWhere(f);
  if (!hasExerciseFilter(f)) return { sql: `SELECT s.* FROM workout_sessions s WHERE ${sw.sql}`, params: sw.params };
  const ew = exerciseWhere(f);
  return {
    sql: `SELECT s.* FROM workout_sessions s WHERE ${sw.sql} AND s.id IN (SELECT l.session_id FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id WHERE l.${ALIVE} ${ew.sql})`,
    params: [...sw.params, ...ew.params],
  };
}

// ───────────── Totals & weekly series ─────────────

export interface RangeTotals {
  workouts: number;
  seconds: number;
  /** Working-set volume (kg). */
  volumeKg: number;
  /** Working sets (one-sided sets count ½). */
  sets: number;
  hardSets: number;
  reps: number;
  /** Working sets on bodyweight-type exercises whose volume is unknown (no bodyweight on record). */
  bodyweightMissingSets: number;
}

export function rangeTotals(f: AnalyticsFilters): RangeTotals {
  const s = setRowsSql(f);
  const r = db().get<{ volume: number | null; sets: number | null; hard: number | null; reps: number | null; bwm: number | null }>(
    `${s.sql} SELECT SUM(vol) AS volume, SUM(CASE WHEN working = 1 THEN setw ELSE 0 END) AS sets, SUM(CASE WHEN hard = 1 THEN setw ELSE 0 END) AS hard,
       SUM(CASE WHEN working = 1 THEN COALESCE(reps, 0) ELSE 0 END) AS reps, SUM(bw_missing) AS bwm FROM sv`,
    s.params,
  );
  const ses = sessionsSql(f);
  const t = db().get<{ n: number; sec: number | null }>(`SELECT COUNT(*) AS n, SUM(COALESCE(duration_sec, 0)) AS sec FROM (${ses.sql})`, ses.params);
  return { workouts: t?.n ?? 0, seconds: t?.sec ?? 0, volumeKg: r?.volume ?? 0, sets: r?.sets ?? 0, hardSets: r?.hard ?? 0, reps: r?.reps ?? 0, bodyweightMissingSets: r?.bwm ?? 0 };
}

export interface SessionStats {
  volumeKg: number;
  sets: number;
  hardSets: number;
  reps: number;
}

/** Working-set totals per session with full load context. */
export function sessionStats(sessionIds: string[]): Map<string, SessionStats> {
  if (!sessionIds.length) return new Map();
  const s = setRowsSql({}, { sessionWhere: { sql: `s.id IN (${sessionIds.map(() => '?').join(',')})`, params: sessionIds } });
  const rows = db().all<{ session_id: string; v: number | null; n: number | null; h: number | null; r: number | null }>(
    `${s.sql} SELECT session_id, SUM(vol) AS v, SUM(CASE WHEN working = 1 THEN setw ELSE 0 END) AS n, SUM(CASE WHEN hard = 1 THEN setw ELSE 0 END) AS h,
       SUM(CASE WHEN working = 1 THEN COALESCE(reps, 0) ELSE 0 END) AS r FROM sv GROUP BY session_id`,
    s.params,
  );
  return new Map(rows.map((r) => [r.session_id, { volumeKg: r.v ?? 0, sets: r.n ?? 0, hardSets: r.h ?? 0, reps: r.r ?? 0 }]));
}

/** Working-set volume per session (kg) with full load context. */
export function sessionVolumes(sessionIds: string[]): Map<string, number> {
  return new Map([...sessionStats(sessionIds)].map(([id, s]) => [id, s.volumeKg]));
}

export interface WeekPoint {
  /** First day of the week. */
  week: DayKey;
  workouts: number;
  seconds: number;
  volumeKg: number;
  sets: number;
  hardSets: number;
  reps: number;
  bodyweightMissingSets: number;
  /**
   * Workouts with a plausible recorded length (1 minute to 6 hours) and their total seconds, for
   * the session-length trend: a workout left running overnight or saved without a time doesn't skew it.
   */
  timedWorkouts?: number;
  timedSeconds?: number;
}

/** Session lengths counted in the duration trend (seconds). */
export const TIMED_SESSION = { min: 60, max: 6 * 3600 } as const;

/** SQL for the first day of the week containing `col` (weekStart: 0 = Monday … 6 = Sunday). */
const weekStartSql = (col: string, weekStart: number) => `date(${col}, '-' || ((CAST(strftime('%w', ${col}) AS INTEGER) + 13 - ${Math.trunc(weekStart)}) % 7) || ' days')`;

/** Weekly totals for every week from the week of `from` to the week of `to` (gaps filled with 0). */
export function weeklySeries(f: AnalyticsFilters & { from: DayKey; to: DayKey }, weekStart = 0): WeekPoint[] {
  const s = setRowsSql(f);
  const rows = db().all<{ wk: string; volume: number; sets: number; hard: number; reps: number; bwm: number }>(
    `${s.sql} SELECT ${weekStartSql('date', weekStart)} AS wk, SUM(vol) AS volume, SUM(CASE WHEN working = 1 THEN setw ELSE 0 END) AS sets, SUM(CASE WHEN hard = 1 THEN setw ELSE 0 END) AS hard,
       SUM(CASE WHEN working = 1 THEN COALESCE(reps, 0) ELSE 0 END) AS reps, SUM(bw_missing) AS bwm FROM sv GROUP BY wk`,
    s.params,
  );
  const ses = sessionsSql(f);
  const timed = `q.duration_sec BETWEEN ${TIMED_SESSION.min} AND ${TIMED_SESSION.max}`;
  const srows = db().all<{ wk: string; n: number; sec: number; tn: number | null; tsec: number | null }>(
    `SELECT ${weekStartSql('q.date', weekStart)} AS wk, COUNT(*) AS n, SUM(COALESCE(q.duration_sec, 0)) AS sec,
       SUM(CASE WHEN ${timed} THEN 1 ELSE 0 END) AS tn, SUM(CASE WHEN ${timed} THEN q.duration_sec ELSE 0 END) AS tsec
     FROM (${ses.sql}) q GROUP BY wk`,
    ses.params,
  );
  const byWeek = new Map<string, WeekPoint>();
  const first = startOfWeek(f.from, weekStart);
  const last = startOfWeek(f.to, weekStart);
  for (let w = first; w <= last; w = addDays(w, 7)) byWeek.set(w, { week: w, workouts: 0, seconds: 0, volumeKg: 0, sets: 0, hardSets: 0, reps: 0, bodyweightMissingSets: 0, timedWorkouts: 0, timedSeconds: 0 });
  for (const r of rows) {
    const p = byWeek.get(r.wk);
    if (p) Object.assign(p, { volumeKg: r.volume ?? 0, sets: r.sets ?? 0, hardSets: r.hard ?? 0, reps: r.reps ?? 0, bodyweightMissingSets: r.bwm ?? 0 });
  }
  for (const r of srows) {
    const p = byWeek.get(r.wk);
    if (p) Object.assign(p, { workouts: r.n, seconds: r.sec ?? 0, timedWorkouts: r.tn ?? 0, timedSeconds: r.tsec ?? 0 });
  }
  return [...byWeek.values()];
}

/** Range totals from a weekly series of the same filters (saves a second pass over the sets). */
export function totalsFromWeeks(weeks: WeekPoint[]): RangeTotals {
  const t: RangeTotals = { workouts: 0, seconds: 0, volumeKg: 0, sets: 0, hardSets: 0, reps: 0, bodyweightMissingSets: 0 };
  for (const w of weeks) {
    t.workouts += w.workouts;
    t.seconds += w.seconds;
    t.volumeKg += w.volumeKg;
    t.sets += w.sets;
    t.hardSets += w.hardSets;
    t.reps += w.reps;
    t.bodyweightMissingSets += w.bodyweightMissingSets;
  }
  return t;
}

// ───────────── Muscles ─────────────

export interface MuscleVolume {
  muscle: MuscleId;
  /** Hard sets where this muscle is a primary mover. */
  direct: number;
  /** Hard sets where it is a meaningful secondary mover (not weighted; stabilisers never count). */
  secondary: number;
}

/**
 * Hard sets per muscle, direct (primary mover) and secondary kept separate. 1.6: a built-in's
 * stabilisers (role 'stabiliser': bracing, grip, isometric holds) are left out, as the
 * contribution model counts them 0 (core/training/contribution.ts).
 */
export function muscleVolume(f: AnalyticsFilters): Map<MuscleId, MuscleVolume> {
  const s = setRowsSql(f, { lean: true });
  // Sum per exercise first, then fan out to muscles (avoids joining every set to 3–4 muscle rows).
  const rows = db().all<{ muscle: MuscleId; direct: number; secondary: number }>(
    `${s.sql}, per_ex AS (SELECT exercise_id, SUM(setw) AS h FROM sv WHERE hard = 1 GROUP BY exercise_id)
     SELECT m.muscle, SUM(CASE WHEN m.role = 'primary' THEN t.h ELSE 0 END) AS direct, SUM(CASE WHEN m.role = 'secondary' THEN t.h ELSE 0 END) AS secondary
     FROM per_ex t JOIN exercise_muscles m ON m.exercise_id = t.exercise_id AND m.role IN ('primary', 'secondary') GROUP BY m.muscle`,
    s.params,
  );
  return new Map(rows.map((r) => [r.muscle, { muscle: r.muscle, direct: r.direct ?? 0, secondary: r.secondary ?? 0 }]));
}

export interface MuscleDayRow {
  muscle: MuscleId;
  day: DayKey;
  exerciseId: string;
  role: 'primary' | 'secondary';
  /** Hard sets of that exercise on that day (½ for one-sided sets). */
  sets: number;
  /** Latest session start of those sets (epoch ms). */
  lastAt: number;
}

/**
 * Hard sets per muscle, day and exercise, primary and secondary kept apart (the muscle map's
 * raw data). Same set rules as `muscleVolume` (stabilisers left out); summed per exercise and
 * day first, then fanned out to that exercise's muscles. `muscles` limits the fan-out (one
 * muscle's detail).
 */
export function muscleSetsByDay(f: AnalyticsFilters, muscles?: readonly MuscleId[]): MuscleDayRow[] {
  const s = setRowsSql(f, { lean: true });
  const only = muscles?.length ? `AND m.muscle IN (${muscles.map(() => '?').join(',')})` : '';
  return db().all<MuscleDayRow>(
    `${s.sql}, per_ex AS (SELECT exercise_id, date, SUM(setw) AS h, MAX(started_at) AS last FROM sv WHERE hard = 1 GROUP BY exercise_id, date)
     SELECT m.muscle, t.date AS day, t.exercise_id AS exerciseId, m.role AS role, t.h AS sets, t.last AS lastAt
     FROM per_ex t JOIN exercise_muscles m ON m.exercise_id = t.exercise_id AND m.role IN ('primary', 'secondary') ${only}`,
    [...s.params, ...((muscles ?? []) as Param[])],
  );
}

/** Weight given to secondary sets in "effective" weekly sets (the contribution model's; shown to the user with the number). */
export const SECONDARY_SET_WEIGHT = SECONDARY_WEIGHT;
/** Direct sets plus the weighted secondary estimate (core/training/contribution.ts). */
export const effectiveSets = (m: Pick<MuscleVolume, 'direct' | 'secondary'> | undefined) => (m ? combinedSets(m.direct, m.secondary) : 0);

/** Last time each muscle was trained as a primary mover (epoch ms), honouring filters. */
export function muscleLastTrained(f: AnalyticsFilters = {}): Map<MuscleId, number> {
  // Per exercise first (thousands of logs, not tens of thousands of sets), then fan out to muscles.
  const sw = sessionWhere(f);
  const ew = exerciseWhere(f);
  const rows = db().all<{ muscle: MuscleId; last: number }>(
    `SELECT m.muscle, MAX(t.last) AS last FROM (
       SELECT l.exercise_id, MAX(s.started_at) AS last FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id LEFT JOIN exercises e ON e.id = l.exercise_id
       WHERE ${sw.sql} AND l.${ALIVE} ${ew.sql}
         AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.set_type != 'warmup' AND x.${ALIVE})
       GROUP BY l.exercise_id
     ) t JOIN exercise_muscles m ON m.exercise_id = t.exercise_id AND m.role = 'primary' GROUP BY m.muscle`,
    [...sw.params, ...ew.params],
  );
  return new Map(rows.map((r) => [r.muscle, r.last]));
}

// ───────────── Per-exercise series ─────────────

export interface ExercisePoint {
  sessionId: string;
  at: number;
  date: DayKey;
  /** Best est. 1RM of the session (kg; per side for one-sided work). 0 = no estimate. */
  bestE1rm: number;
  /** True when the best estimate came from a set with 11–15 reps to failure. */
  e1rmLowConfidence: boolean;
  topWeightKg: number | null;
  topReps: number | null;
  topSide: Side | null;
  /** Load per rep of the top set (kg), null when unknown. */
  topLoadKg: number | null;
  volumeKg: number;
  sets: number;
  reps: number;
  avgRir: number | null;
  gymId: string | null;
  equipmentId: string | null;
  loadType: LoadType;
  bodyweightMissing: boolean;
}

interface PointRow {
  session_id: string;
  exercise_id: string;
  at: number;
  date: string;
  best: number | null;
  best_hi: number | null;
  volume: number | null;
  sets: number | null;
  reps: number | null;
  avg_rir: number | null;
  gym_id: string | null;
  equipment_id: string | null;
  load_type: LoadType;
  bwm: number;
  top_w: number | null;
  top_r: number | null;
  top_side: Side | null;
  top_load: number | null;
}

function pointRows(f: AnalyticsFilters, exerciseIds: string[] | null, extra: { sessionWhere?: Sql } = {}): PointRow[] {
  const setWhere = exerciseIds ? { sql: `l.exercise_id IN (${exerciseIds.map(() => '?').join(',')})`, params: exerciseIds as Param[] } : undefined;
  const s = setRowsSql(f, { setWhere, sessionWhere: extra.sessionWhere });
  return db().all<PointRow>(
    `${s.sql},
     ranked AS (
       SELECT sv.*, ROW_NUMBER() OVER (PARTITION BY sv.session_id, sv.exercise_id
         ORDER BY COALESCE(sv.load, CASE WHEN sv.load_type = 'assisted' THEN -COALESCE(sv.weight_kg, 0) ELSE sv.weight_kg END) DESC, sv.reps DESC, sv.position) AS rn
       FROM sv WHERE sv.working = 1
     )
     SELECT session_id, exercise_id, MIN(started_at) AS at, MIN(date) AS date,
       MAX(est) AS best, MAX(CASE WHEN rtf <= ${E1RM_RELIABLE_MAX_REPS} THEN est END) AS best_hi,
       SUM(vol) AS volume, SUM(setw) AS sets, SUM(COALESCE(reps, 0)) AS reps,
       AVG(MIN(${E1RM_MAX_RIR}, MAX(0, COALESCE(rir, 10 - rpe)))) AS avg_rir,
       MIN(gym_id) AS gym_id, MAX(equipment_id) AS equipment_id, MIN(load_type) AS load_type, SUM(bw_missing) AS bwm,
       MAX(CASE WHEN rn = 1 THEN weight_kg END) AS top_w, MAX(CASE WHEN rn = 1 THEN reps END) AS top_r,
       MAX(CASE WHEN rn = 1 THEN side END) AS top_side, MAX(CASE WHEN rn = 1 THEN load END) AS top_load
     FROM ranked GROUP BY session_id, exercise_id ORDER BY at`,
    s.params,
  );
}

const toPoint = (r: PointRow): ExercisePoint => ({
  sessionId: r.session_id,
  at: r.at,
  date: r.date,
  bestE1rm: r.best ?? 0,
  e1rmLowConfidence: r.best != null && (r.best_hi == null || r.best_hi < r.best - 1e-9),
  topWeightKg: r.top_w,
  topReps: r.top_r,
  topSide: r.top_side,
  topLoadKg: r.top_load,
  volumeKg: r.volume ?? 0,
  sets: r.sets ?? 0,
  reps: r.reps ?? 0,
  avgRir: r.avg_rir,
  gymId: r.gym_id,
  equipmentId: r.equipment_id,
  loadType: r.load_type,
  bodyweightMissing: r.bwm > 0,
});

/** Per-session aggregates for one exercise (oldest first) — strength progression charts. */
export function exerciseSeries(exerciseId: string, f: AnalyticsFilters = {}): ExercisePoint[] {
  return pointRows({ ...f, exerciseId: null }, [exerciseId]).map(toPoint);
}

/** Per-session aggregates for several exercises at once (oldest first per exercise). */
export function exerciseSeriesMany(exerciseIds: string[], f: AnalyticsFilters = {}): Map<string, ExercisePoint[]> {
  const out = new Map<string, ExercisePoint[]>(exerciseIds.map((id) => [id, []]));
  if (!exerciseIds.length) return out;
  for (const r of pointRows({ ...f, exerciseId: null }, exerciseIds)) out.get(r.exercise_id)?.push(toPoint(r));
  return out;
}

export interface TrainedExercise {
  exerciseId: string;
  name: string;
  family: string | null;
  equipment: EquipmentType | null;
  metric: TrackingMetric;
  mechanic: 'compound' | 'isolation' | null;
  category: string | null;
  sessions: number;
  lastAt: number;
}

/** Exercises with completed working sets matching the filters, most sessions first. */
export function trainedExercises(f: AnalyticsFilters, limit = 50): TrainedExercise[] {
  // Log level (one row per exercise per session) — no per-set maths needed for counts.
  const sw = sessionWhere(f);
  const ew = exerciseWhere(f);
  return db().all<TrainedExercise>(
    `SELECT l.exercise_id AS exerciseId, COALESCE(MAX(e.name), MAX(l.exercise_name)) AS name, MAX(e.family) AS family, MAX(e.equipment) AS equipment,
       COALESCE(MAX(e.metric), MAX(l.metric)) AS metric, MAX(e.mechanic) AS mechanic, MAX(e.category) AS category,
       COUNT(DISTINCT l.session_id) AS sessions, MAX(s.started_at) AS lastAt
     FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id LEFT JOIN exercises e ON e.id = l.exercise_id
     WHERE ${sw.sql} AND l.${ALIVE} ${ew.sql}
       AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.set_type != 'warmup' AND x.${ALIVE})
     GROUP BY l.exercise_id ORDER BY sessions DESC, lastAt DESC LIMIT ?`,
    [...sw.params, ...ew.params, limit],
  );
}

/** Equipment types of exercises logged at a gym (evidence of what the gym has). */
export function equipmentUsedAtGym(gymId: string): EquipmentType[] {
  return db()
    .all<{ eq: EquipmentType }>(
      `SELECT DISTINCT e.equipment AS eq FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE} JOIN exercises e ON e.id = l.exercise_id
       WHERE l.${ALIVE} AND s.gym_id = ? AND e.equipment IS NOT NULL`,
      [gymId],
    )
    .map((r) => r.eq);
}

/** Day of the first workout matching the (non-date) filters, or null. */
export function firstSessionDay(f: AnalyticsFilters = {}): DayKey | null {
  const s = sessionsSql({ ...f, from: null, to: null, fromMs: null, toMs: null });
  return db().get<{ d: DayKey | null }>(`SELECT MIN(q.date) AS d FROM (${s.sql}) q`, s.params)?.d ?? null;
}

// ───────────── Filter options ─────────────

export interface FilterOptions {
  gyms: { id: string; name: string; sessions: number }[];
  programs: { id: string; name: string; sessions: number }[];
  templates: { id: string; name: string; sessions: number }[];
  equipment: { value: EquipmentType; sessions: number }[];
  families: { family: string; label: string; sessions: number; exercises: { id: string; name: string; sessions: number }[] }[];
}

/** "bench-press" → "Bench press". */
export const familyLabel = (slug: string) => {
  const t = slug.replace(/-/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : slug;
};

/** What the user can filter by: only values that appear in their own history. */
export function filterOptions(): FilterOptions {
  const gyms = db().all<{ id: string; name: string; sessions: number }>(
    `SELECT g.id, g.name, (SELECT COUNT(*) FROM workout_sessions s WHERE s.gym_id = g.id AND s.${ALIVE}) AS sessions FROM gyms g WHERE g.${ALIVE} ORDER BY sessions DESC, g.name`,
  );
  const programs = db().all<{ id: string; name: string; sessions: number }>(
    `SELECT p.id, p.name, COUNT(s.id) AS sessions FROM programs p JOIN workout_sessions s ON s.program_id = p.id AND s.${ALIVE} WHERE p.${ALIVE} GROUP BY p.id ORDER BY MAX(s.started_at) DESC`,
  );
  const templates = db().all<{ id: string; name: string; sessions: number }>(
    `SELECT t.id, t.name, COUNT(s.id) AS sessions FROM workout_templates t JOIN workout_sessions s ON s.template_id = t.id AND s.${ALIVE} WHERE t.${ALIVE} GROUP BY t.id ORDER BY MAX(s.started_at) DESC`,
  );
  const ex = db().all<{ id: string; name: string; family: string | null; equipment: EquipmentType | null; sessions: number }>(
    `SELECT l.exercise_id AS id, COALESCE(e.name, MAX(l.exercise_name)) AS name, e.family, e.equipment, COUNT(DISTINCT l.session_id) AS sessions
     FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE} LEFT JOIN exercises e ON e.id = l.exercise_id
     WHERE l.${ALIVE} GROUP BY l.exercise_id ORDER BY sessions DESC`,
  );
  const eq = new Map<EquipmentType, number>();
  const fam = new Map<string, FilterOptions['families'][number]>();
  for (const e of ex) {
    if (e.equipment) eq.set(e.equipment, (eq.get(e.equipment) ?? 0) + e.sessions);
    const key = e.family ?? `exercise:${e.id}`;
    const g = fam.get(key) ?? { family: e.family ?? '', label: e.family ? familyLabel(e.family) : e.name, sessions: 0, exercises: [] };
    g.sessions += e.sessions;
    g.exercises.push({ id: e.id, name: e.name, sessions: e.sessions });
    fam.set(key, g);
  }
  return {
    gyms,
    programs,
    templates,
    equipment: [...eq.entries()].map(([value, sessions]) => ({ value, sessions })).sort((a, b) => b.sessions - a.sessions),
    families: [...fam.values()].sort((a, b) => b.sessions - a.sessions),
  };
}

// ───────────── Personal records ─────────────

export type FilteredPr = PrRow & { exercise_name: string };

/** PRs whose session and exercise match the filters, newest first. */
export function filteredPrs(f: AnalyticsFilters, limit = 500): FilteredPr[] {
  const sw = sessionWhere(f);
  const where: string[] = [`p.${ALIVE}`];
  const params: Param[] = [...sw.params];
  if (f.equipment) (where.push('e.equipment = ?'), params.push(f.equipment));
  if (f.family) (where.push('e.family = ?'), params.push(f.family));
  if (f.exerciseId) (where.push('p.exercise_id = ?'), params.push(f.exerciseId));
  return db().all<FilteredPr>(
    `SELECT p.*, COALESCE(e.name, (SELECT exercise_name FROM exercise_logs WHERE exercise_id = p.exercise_id LIMIT 1)) AS exercise_name
     FROM personal_records p JOIN workout_sessions s ON s.id = p.session_id AND ${sw.sql} LEFT JOIN exercises e ON e.id = p.exercise_id
     WHERE ${where.join(' AND ')} ORDER BY p.achieved_at DESC LIMIT ?`,
    [...params, limit],
  );
}

// ───────────── Set rows with context (PR detection, coaching) ─────────────

export interface ContextSetRow {
  set_id: string;
  session_id: string;
  log_id: string;
  exercise_id: string;
  position: number;
  log_position: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  rir: number | null;
  rpe: number | null;
  side: Side;
  /** Per-side reps when the set was logged left/right separately (migration 3). */
  left_reps?: number | null;
  right_reps?: number | null;
  rest_sec: number | null;
  duration_sec: number | null;
  distance_m: number | null;
  load_type: LoadType;
  metric: TrackingMetric;
  equipment_id: string | null;
  rep_min: number | null;
  rep_max: number | null;
  date: DayKey;
  started_at: number;
  gym_id: string | null;
  bw: number | null;
  base: number | null;
  unilateral: number;
  load: number | null;
  vol: number;
  est: number | null;
}

/**
 * Completed sets with their load context (bodyweight on the day, base weight, unilateral flag),
 * ordered by session time then position. `sessionWhere` / `setWhere` use aliases s / x, l, e.
 */
export function contextSets(opts: { filters?: AnalyticsFilters; sessionWhere?: Sql; setWhere?: Sql; columns?: 'all' | 'records' } = {}): ContextSetRow[] {
  const s = setRowsSql(opts.filters ?? {}, { sessionWhere: opts.sessionWhere, setWhere: opts.setWhere });
  // Fewer columns = much less row-conversion work on sql.js for long histories.
  const cols = opts.columns === 'records' ? RECORD_COLUMNS : '*';
  return db().all<ContextSetRow>(`${s.sql} SELECT ${cols} FROM sv ORDER BY started_at, log_position, position`, s.params);
}

/** Columns PR detection needs (see records.ts). */
const RECORD_COLUMNS = 'set_id, session_id, set_type, weight_kg, reps, rir, rpe, side, duration_sec, distance_m, load_type, equipment_id, started_at, gym_id, bw, base, unilateral, vol';

/** Recent sessions of each exercise (most recent first), with every completed set and its context. */
export function recentExerciseSets(exerciseIds: string[], sessionsPerExercise = 8, before?: number): Map<string, { sessionId: string; at: number; date: DayKey; gymId: string | null; sets: ContextSetRow[] }[]> {
  const out = new Map<string, { sessionId: string; at: number; date: DayKey; gymId: string | null; sets: ContextSetRow[] }[]>(exerciseIds.map((id) => [id, []]));
  if (!exerciseIds.length) return out;
  const ph = exerciseIds.map(() => '?').join(',');
  // Newest N sessions per exercise, chosen in SQL so old history is never loaded.
  const recent = db().all<{ session_id: string; exercise_id: string }>(
    `SELECT session_id, exercise_id FROM (
       SELECT l.session_id, l.exercise_id, ROW_NUMBER() OVER (PARTITION BY l.exercise_id ORDER BY s.started_at DESC) AS rn
       FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
       WHERE l.${ALIVE} AND l.exercise_id IN (${ph}) ${before != null ? 'AND s.started_at < ?' : ''}
         AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.${ALIVE})
       GROUP BY l.session_id, l.exercise_id
     ) WHERE rn <= ?`,
    [...exerciseIds, ...(before != null ? [before] : []), sessionsPerExercise],
  );
  if (!recent.length) return out;
  const sessionIds = [...new Set(recent.map((r) => r.session_id))];
  const wanted = new Set(recent.map((r) => `${r.session_id}|${r.exercise_id}`));
  const rows = contextSets({
    sessionWhere: { sql: `s.id IN (${sessionIds.map(() => '?').join(',')})`, params: sessionIds },
    setWhere: { sql: `l.exercise_id IN (${ph})`, params: exerciseIds },
  });
  const bySession = new Map<string, { sessionId: string; at: number; date: DayKey; gymId: string | null; sets: ContextSetRow[] }>();
  for (const r of rows) {
    const key = `${r.session_id}|${r.exercise_id}`;
    if (!wanted.has(key)) continue;
    let g = bySession.get(key);
    if (!g) {
      g = { sessionId: r.session_id, at: r.started_at, date: r.date, gymId: r.gym_id, sets: [] };
      bySession.set(key, g);
      out.get(r.exercise_id)?.push(g);
    }
    g.sets.push(r);
  }
  for (const list of out.values()) list.sort((a, b) => b.at - a.at);
  return out;
}

/**
 * The notes written on exercise logs and their sets (non-empty only), for the coach's progression
 * targets: a pain note holds progression there exactly as on the workout screen.
 */
export function exerciseLogNotes(logIds: string[]): { logs: Map<string, string>; sets: Map<string, string> } {
  const logs = new Map<string, string>();
  const sets = new Map<string, string>();
  if (!logIds.length) return { logs, sets };
  const ph = logIds.map(() => '?').join(',');
  for (const r of db().all<{ id: string; notes: string }>(`SELECT id, notes FROM exercise_logs WHERE id IN (${ph}) AND notes IS NOT NULL AND TRIM(notes) != ''`, logIds)) logs.set(r.id, r.notes);
  for (const r of db().all<{ id: string; notes: string }>(
    `SELECT id, notes FROM sets WHERE exercise_log_id IN (${ph}) AND ${ALIVE} AND notes IS NOT NULL AND TRIM(notes) != ''`,
    logIds,
  ))
    sets.set(r.id, r.notes);
  return { logs, sets };
}

/** Average logged rest (seconds) between working sets per exercise since `from` (excludes the rest after an exercise's last set). */
export function averageRest(exerciseIds: string[], from: DayKey): Map<string, { avgSec: number; samples: number }> {
  if (!exerciseIds.length) return new Map();
  const ph = exerciseIds.map(() => '?').join(',');
  const rows = db().all<{ exercise_id: string; avg: number; n: number }>(
    `SELECT x.exercise_id, AVG(x.rest_sec) AS avg, COUNT(*) AS n FROM sets x JOIN workout_sessions s ON s.id = x.session_id AND s.${ALIVE}
     WHERE x.${ALIVE} AND x.completed = 1 AND x.set_type != 'warmup' AND x.rest_sec BETWEEN 10 AND 900 AND s.date >= ? AND x.exercise_id IN (${ph})
       AND EXISTS (SELECT 1 FROM sets y WHERE y.exercise_log_id = x.exercise_log_id AND y.position > x.position AND y.${ALIVE} AND y.completed = 1)
     GROUP BY x.exercise_id`,
    [from, ...exerciseIds],
  );
  return new Map(rows.map((r) => [r.exercise_id, { avgSec: r.avg, samples: r.n }]));
}

// ───────────── Session comparison ─────────────

export interface ComparisonRef {
  sessionId: string;
  date: DayKey;
  name: string;
  stats: LogStats;
  deltas: MetricDelta[];
  equipmentName: string | null;
  gymName: string | null;
}

export interface ExerciseComparison {
  exerciseId: string;
  name: string;
  current: LogStats;
  equipmentName: string | null;
  gymName: string | null;
  /** Previous time this exercise was done (any machine). null → first time. */
  previous: ComparisonRef | null;
  /** True when the previous time was on a different machine (or a machine at another gym). */
  machineChanged: boolean;
  /** When the machine changed: the last time on *this* machine (null → first time on it). */
  sameMachine: ComparisonRef | null;
}

export interface SessionComparison {
  sessionId: string;
  template: {
    templateId: string;
    name: string;
    previous: { sessionId: string; date: DayKey; name: string } | null;
    current: SessionTotalsLike;
    prior: SessionTotalsLike | null;
    deltas: MetricDelta[];
  } | null;
  exercises: ExerciseComparison[];
}

const statsOf = (p: ExercisePoint): LogStats => ({
  topWeightKg: p.topWeightKg,
  topReps: p.topReps,
  topSide: p.topSide,
  topLoadKg: p.topLoadKg,
  bestE1rm: p.bestE1rm,
  e1rmLowConfidence: p.e1rmLowConfidence,
  reps: p.reps,
  volumeKg: p.volumeKg,
  sets: p.sets,
  loadType: p.loadType,
});

interface EarlierLog {
  session_id: string;
  exercise_id: string;
  equipment_id: string | null;
  gym_id: string | null;
  load_type: LoadType;
  started_at: number;
  date: DayKey;
  name: string;
}

/**
 * This session vs the previous session of the same template, and each exercise vs the last time
 * it was done (plus the last time on the same machine when the machine changed).
 */
export function sessionComparison(sessionId: string, historyDepth = 30): SessionComparison | null {
  const s = db().get<{ id: string; name: string; date: DayKey; started_at: number; template_id: string | null; duration_sec: number | null }>(
    `SELECT id, name, date, started_at, template_id, duration_sec FROM workout_sessions WHERE id = ? AND ${ALIVE}`,
    [sessionId],
  );
  if (!s) return null;
  const current = pointRows({}, null, { sessionWhere: { sql: 's.id = ?', params: [sessionId] } });
  const exIds = [...new Set(current.map((r) => r.exercise_id))];
  const meta = new Map(
    db()
      .all<{ id: string; name: string; equipment: EquipmentType | null; pos: number }>(
        `SELECT l.exercise_id AS id, COALESCE(e.name, MAX(l.exercise_name)) AS name, e.equipment, MIN(l.position) AS pos FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id
         WHERE l.session_id = ? AND l.${ALIVE} GROUP BY l.exercise_id`,
        [sessionId],
      )
      .map((r) => [r.id, r]),
  );
  const eqNames = new Map(
    db()
      .all<{ id: string; name: string }>('SELECT id, name FROM equipment')
      .map((r) => [r.id, r.name]),
  );
  const gymNames = new Map(
    db()
      .all<{ id: string; name: string }>('SELECT id, name FROM gyms')
      .map((r) => [r.id, r.name]),
  );

  // Earlier logs of these exercises (newest first, capped per exercise) — metadata only, so cheap.
  const earlier = exIds.length
    ? db().all<EarlierLog>(
        `SELECT * FROM (
           SELECT l.session_id, l.exercise_id, MAX(l.equipment_id) AS equipment_id, s.gym_id, MIN(l.load_type) AS load_type, s.started_at, s.date, s.name,
             ROW_NUMBER() OVER (PARTITION BY l.exercise_id ORDER BY s.started_at DESC) AS rn
           FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id AND s.${ALIVE}
           WHERE l.${ALIVE} AND l.exercise_id IN (${exIds.map(() => '?').join(',')}) AND s.started_at < ? AND s.id != ?
             AND EXISTS (SELECT 1 FROM sets x WHERE x.exercise_log_id = l.id AND x.completed = 1 AND x.set_type != 'warmup' AND x.${ALIVE})
           GROUP BY l.session_id, l.exercise_id
         ) WHERE rn <= ? ORDER BY started_at DESC`,
        [...exIds, s.started_at, sessionId, historyDepth],
      )
    : [];
  const keyOf = (r: { equipment_id: string | null; gym_id: string | null; load_type: LoadType }, exId: string) =>
    machineKey({ equipmentId: r.equipment_id, gymId: r.gym_id, loadType: r.load_type, equipment: meta.get(exId)?.equipment ?? null });

  const picks = new Map<string, { prev: EarlierLog | null; same: EarlierLog | null; changed: boolean }>();
  const wanted = new Set<string>();
  for (const cur of current) {
    const list = earlier.filter((r) => r.exercise_id === cur.exercise_id);
    const prev = list[0] ?? null;
    const curKey = keyOf(cur, cur.exercise_id);
    const changed = !!prev && curKey != null && keyOf(prev, cur.exercise_id) !== curKey;
    const same = changed ? (list.find((r) => keyOf(r, cur.exercise_id) === curKey) ?? null) : null;
    picks.set(cur.exercise_id, { prev, same, changed });
    for (const r of [prev, same]) if (r) wanted.add(r.session_id);
  }
  const prevPoints = new Map<string, PointRow>();
  if (wanted.size) {
    const ids = [...wanted];
    for (const r of pointRows({}, exIds, { sessionWhere: { sql: `s.id IN (${ids.map(() => '?').join(',')})`, params: ids } })) prevPoints.set(`${r.session_id}|${r.exercise_id}`, r);
  }
  const ref = (r: EarlierLog | null, cur: LogStats): ComparisonRef | null => {
    const p = r ? prevPoints.get(`${r.session_id}|${r.exercise_id}`) : undefined;
    if (!r || !p) return null;
    const stats = statsOf(toPoint(p));
    return {
      sessionId: r.session_id,
      date: r.date,
      name: r.name,
      stats,
      deltas: compareLogs(cur, stats),
      equipmentName: r.equipment_id ? (eqNames.get(r.equipment_id) ?? null) : null,
      gymName: r.gym_id ? (gymNames.get(r.gym_id) ?? null) : null,
    };
  };
  const exercises: ExerciseComparison[] = current
    .slice()
    .sort((a, b) => (meta.get(a.exercise_id)?.pos ?? 0) - (meta.get(b.exercise_id)?.pos ?? 0))
    .map((r) => {
      const stats = statsOf(toPoint(r));
      const pick = picks.get(r.exercise_id)!;
      return {
        exerciseId: r.exercise_id,
        name: meta.get(r.exercise_id)?.name ?? r.exercise_id,
        current: stats,
        equipmentName: r.equipment_id ? (eqNames.get(r.equipment_id) ?? null) : null,
        gymName: r.gym_id ? (gymNames.get(r.gym_id) ?? null) : null,
        previous: ref(pick.prev, stats),
        machineChanged: pick.changed,
        sameMachine: ref(pick.same, stats),
      };
    });

  let template: SessionComparison['template'] = null;
  if (s.template_id) {
    const prev = db().get<{ id: string; date: DayKey; name: string; duration_sec: number | null }>(
      `SELECT id, date, name, duration_sec FROM workout_sessions WHERE template_id = ? AND ${ALIVE} AND started_at < ? AND id != ? ORDER BY started_at DESC LIMIT 1`,
      [s.template_id, s.started_at, sessionId],
    );
    const st = sessionStats(prev ? [sessionId, prev.id] : [sessionId]);
    const zero: SessionStats = { volumeKg: 0, sets: 0, hardSets: 0, reps: 0 };
    const cur: SessionTotalsLike = { ...(st.get(sessionId) ?? zero), durationSec: s.duration_sec };
    const prior: SessionTotalsLike | null = prev ? { ...(st.get(prev.id) ?? zero), durationSec: prev.duration_sec } : null;
    template = {
      templateId: s.template_id,
      // The name this workout was logged under (a snapshot), not the template's current name:
      // renaming a template must not change how past workouts read.
      name: s.name,
      previous: prev ? { sessionId: prev.id, date: prev.date, name: prev.name } : null,
      current: cur,
      prior,
      deltas: compareSessions(cur, prior),
    };
  }
  return { sessionId, template, exercises };
}

// ───────────── Plan adherence ─────────────

export interface PlannedWorkoutRow {
  id: string;
  date: DayKey;
  /** planned, completed, skipped (later versions: missed, rescheduled). */
  status: string;
  /** Set when the workout was moved from another day (migration v11). */
  original_date: DayKey | null;
  program_id: string | null;
  title: string | null;
  template_name: string | null;
  /** 1 when any workout was logged that day. */
  trained: number;
  /** 1 when the workout belongs to no plan or to the active plan (not paused, archived or finished). */
  plan_active: number;
}

/**
 * Planned workout days in [from, to]: workouts only (rest, cardio and active-recovery days never
 * count towards adherence), with whether a workout was logged that day. One query bounded by the
 * dates; `programId` narrows it to one plan.
 */
export function plannedWorkoutDays(from: DayKey, to: DayKey, programId?: string | null): PlannedWorkoutRow[] {
  return db().all<PlannedWorkoutRow>(
    `SELECT w.id, w.date, w.status, w.original_date, w.program_id, w.title, t.name AS template_name,
       EXISTS (SELECT 1 FROM workout_sessions s WHERE s.date = w.date AND s.${ALIVE}) AS trained,
       (w.program_id IS NULL OR EXISTS (SELECT 1 FROM programs p WHERE p.id = w.program_id AND p.status = 'active' AND p.archived_at IS NULL AND p.${ALIVE})) AS plan_active
     FROM scheduled_workouts w LEFT JOIN workout_templates t ON t.id = w.template_id
     WHERE w.${ALIVE} AND w.kind = 'workout' AND w.date >= ? AND w.date <= ? ${programId ? 'AND w.program_id = ?' : ''}
     ORDER BY w.date, w.created_at`,
    programId ? [from, to, programId] : [from, to],
  );
}
