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
 *  - volume = load × reps × (2 for a unilateral set logged for both sides); working sets only.
 *  - a set logged for one side (left/right) counts as ½ set in set counts.
 *  - est. 1RM: Epley on reps + RIR (RIR capped at 5); no estimate above 15 reps to failure.
 */
import { addDays, startOfWeek, type DayKey } from '@/core/dates';
import { E1RM_MAX_REPS, E1RM_MAX_RIR, E1RM_RELIABLE_MAX_REPS } from '@/core/training/e1rm';
import type { EquipmentType, LoadType, MuscleId, SetType, Side, TrackingMetric } from '@/core/types';

import { db, type Param } from '../driver';
import { ALIVE } from '../helpers';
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

const barWeight = () => {
  const v = Number(getPreferences().bar_weight_kg);
  return Number.isFinite(v) && v >= 0 ? v : 20;
};

/**
 * One row per completed set with its resolved load context, load per rep (`load`), side
 * multiplier (`mult`), working/hard flags and set weight (`setw`, ½ for one-sided sets).
 * `extraSessionWhere` narrows the sessions CTE (e.g. "contains exercise X").
 */
function setRowsSql(f: AnalyticsFilters, extra: { sessionWhere?: Sql; setWhere?: Sql } = {}): Sql {
  const sw = sessionWhere(f);
  const ew = exerciseWhere(f);
  const bar = barWeight();
  const oneSided = `(COALESCE(e.unilateral, 0) = 1 OR x.side IN ('left','right'))`;
  const base = `COALESCE(q.base_weight_kg, CASE WHEN e.equipment = 'barbell' THEN ${bar} ELSE 0 END)`;
  const sql = `
WITH ss AS MATERIALIZED (
  SELECT s.id, s.date, s.started_at, s.duration_sec, s.gym_id, s.program_id, s.template_id, ${BW('s')} AS bw
  FROM workout_sessions s WHERE ${sw.sql} ${extra.sessionWhere ? `AND ${extra.sessionWhere.sql}` : ''}
),
sx AS (
  SELECT x.id AS set_id, x.session_id, x.exercise_log_id AS log_id, l.exercise_id, l.exercise_name, l.position AS log_position, x.position,
    x.set_type, x.weight_kg, x.reps, x.rir, x.rpe, x.side, x.rest_sec, x.duration_sec, x.distance_m,
    l.load_type, l.metric, l.equipment_id, l.rep_min, l.rep_max,
    ss.date, ss.started_at, ss.gym_id, ss.program_id, ss.template_id, ss.bw,
    e.equipment, e.family, e.category, e.mechanic, COALESCE(e.unilateral, 0) AS unilateral,
    CASE WHEN l.load_type = 'per_side' THEN ${base} ELSE NULL END AS base,
    CASE l.load_type
      WHEN 'total' THEN x.weight_kg
      WHEN 'stack' THEN x.weight_kg
      WHEN 'per_side' THEN CASE WHEN ${oneSided} THEN x.weight_kg + ${base} / 2.0 ELSE 2 * x.weight_kg + ${base} END
      WHEN 'per_dumbbell' THEN CASE WHEN ${oneSided} THEN x.weight_kg ELSE 2 * x.weight_kg END
      WHEN 'bodyweight_added' THEN ss.bw + COALESCE(x.weight_kg, 0)
      WHEN 'assisted' THEN CASE WHEN ss.bw IS NULL THEN NULL ELSE MAX(0, ss.bw - COALESCE(x.weight_kg, 0)) END
      WHEN 'none' THEN ss.bw
    END AS load,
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
  LEFT JOIN equipment q ON q.id = l.equipment_id
  WHERE 1 = 1 ${ew.sql} ${extra.setWhere ? `AND ${extra.setWhere.sql}` : ''}
),
sv AS (
  SELECT sx.*,
    CASE WHEN sx.working = 1 THEN COALESCE(sx.load, 0) * COALESCE(sx.reps, 0) * sx.mult ELSE 0 END AS vol,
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

/** Working-set volume per session (kg) with full load context. */
export function sessionVolumes(sessionIds: string[]): Map<string, number> {
  if (!sessionIds.length) return new Map();
  const s = setRowsSql({}, { sessionWhere: { sql: `s.id IN (${sessionIds.map(() => '?').join(',')})`, params: sessionIds } });
  const rows = db().all<{ session_id: string; v: number }>(`${s.sql} SELECT session_id, SUM(vol) AS v FROM sv GROUP BY session_id`, s.params);
  return new Map(rows.map((r) => [r.session_id, r.v ?? 0]));
}

export interface WeekPoint {
  /** First day of the week. */
  week: DayKey;
  workouts: number;
  seconds: number;
  volumeKg: number;
  sets: number;
  hardSets: number;
}

/** SQL for the first day of the week containing `col` (weekStart: 0 = Monday … 6 = Sunday). */
const weekStartSql = (col: string, weekStart: number) => `date(${col}, '-' || ((CAST(strftime('%w', ${col}) AS INTEGER) + 13 - ${Math.trunc(weekStart)}) % 7) || ' days')`;

/** Weekly totals for every week from the week of `from` to the week of `to` (gaps filled with 0). */
export function weeklySeries(f: AnalyticsFilters & { from: DayKey; to: DayKey }, weekStart = 0): WeekPoint[] {
  const s = setRowsSql(f);
  const rows = db().all<{ wk: string; volume: number; sets: number; hard: number }>(
    `${s.sql} SELECT ${weekStartSql('date', weekStart)} AS wk, SUM(vol) AS volume, SUM(CASE WHEN working = 1 THEN setw ELSE 0 END) AS sets, SUM(CASE WHEN hard = 1 THEN setw ELSE 0 END) AS hard FROM sv GROUP BY wk`,
    s.params,
  );
  const ses = sessionsSql(f);
  const srows = db().all<{ wk: string; n: number; sec: number }>(`SELECT ${weekStartSql('q.date', weekStart)} AS wk, COUNT(*) AS n, SUM(COALESCE(q.duration_sec, 0)) AS sec FROM (${ses.sql}) q GROUP BY wk`, ses.params);
  const byWeek = new Map<string, WeekPoint>();
  const first = startOfWeek(f.from, weekStart);
  const last = startOfWeek(f.to, weekStart);
  for (let w = first; w <= last; w = addDays(w, 7)) byWeek.set(w, { week: w, workouts: 0, seconds: 0, volumeKg: 0, sets: 0, hardSets: 0 });
  for (const r of rows) {
    const p = byWeek.get(r.wk);
    if (p) Object.assign(p, { volumeKg: r.volume ?? 0, sets: r.sets ?? 0, hardSets: r.hard ?? 0 });
  }
  for (const r of srows) {
    const p = byWeek.get(r.wk);
    if (p) Object.assign(p, { workouts: r.n, seconds: r.sec ?? 0 });
  }
  return [...byWeek.values()];
}

// ───────────── Muscles ─────────────

export interface MuscleVolume {
  muscle: MuscleId;
  /** Hard sets where this muscle is a primary mover. */
  direct: number;
  /** Hard sets where it is a secondary mover (not weighted). */
  secondary: number;
}

/** Hard sets per muscle, direct (primary mover) and secondary kept separate. */
export function muscleVolume(f: AnalyticsFilters): Map<MuscleId, MuscleVolume> {
  const s = setRowsSql(f);
  const rows = db().all<{ muscle: MuscleId; direct: number; secondary: number }>(
    `${s.sql} SELECT m.muscle, SUM(CASE WHEN m.role = 'primary' THEN sv.setw ELSE 0 END) AS direct, SUM(CASE WHEN m.role != 'primary' THEN sv.setw ELSE 0 END) AS secondary
     FROM sv JOIN exercise_muscles m ON m.exercise_id = sv.exercise_id WHERE sv.hard = 1 GROUP BY m.muscle`,
    s.params,
  );
  return new Map(rows.map((r) => [r.muscle, { muscle: r.muscle, direct: r.direct ?? 0, secondary: r.secondary ?? 0 }]));
}

/** Weight given to secondary sets in "effective" weekly sets (shown to the user with the number). */
export const SECONDARY_SET_WEIGHT = 0.5;
export const effectiveSets = (m: Pick<MuscleVolume, 'direct' | 'secondary'> | undefined) => (m ? m.direct + SECONDARY_SET_WEIGHT * m.secondary : 0);

/** Last time each muscle was trained as a primary mover (epoch ms), honouring filters. */
export function muscleLastTrained(f: AnalyticsFilters = {}): Map<MuscleId, number> {
  const s = setRowsSql(f);
  const rows = db().all<{ muscle: MuscleId; last: number }>(
    `${s.sql} SELECT m.muscle, MAX(sv.started_at) AS last FROM sv JOIN exercise_muscles m ON m.exercise_id = sv.exercise_id AND m.role = 'primary' WHERE sv.working = 1 GROUP BY m.muscle`,
    s.params,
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
  const s = setRowsSql(f);
  return db().all<TrainedExercise>(
    `${s.sql} SELECT sv.exercise_id AS exerciseId, COALESCE(e2.name, MAX(sv.exercise_name)) AS name, MAX(sv.family) AS family, MAX(sv.equipment) AS equipment,
       COALESCE(MAX(e2.metric), MAX(sv.metric)) AS metric, MAX(sv.mechanic) AS mechanic, MAX(sv.category) AS category,
       COUNT(DISTINCT sv.session_id) AS sessions, MAX(sv.started_at) AS lastAt
     FROM sv LEFT JOIN exercises e2 ON e2.id = sv.exercise_id WHERE sv.working = 1
     GROUP BY sv.exercise_id ORDER BY sessions DESC, lastAt DESC LIMIT ?`,
    [...s.params, limit],
  );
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

export interface FilteredPr {
  id: string;
  exercise_id: string;
  session_id: string;
  kind: string;
  value: number;
  weight_kg: number | null;
  reps: number | null;
  load_type: LoadType | null;
  achieved_at: number;
  exercise_name: string;
}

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
const RECORD_COLUMNS = 'set_id, session_id, set_type, weight_kg, reps, rir, rpe, side, duration_sec, distance_m, load_type, started_at, gym_id, bw, base, unilateral, vol';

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
