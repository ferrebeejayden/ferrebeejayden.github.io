/**
 * Loads what the progression engine reads (core/progression/engine, docs/13-PROGRESSION.md):
 * workouts with their working sets and comparison scores, records, cardio, habits, steps, sleep,
 * check-ins, the step and sleep goals over time (goal_history) and the settings that shape the
 * weekly target and rest days. Read-only.
 *
 * Built for years of history: logs and sets are each read as one packed string, and everything
 * else with narrow queries. Nothing here
 * applies a progression rule; the engine does (the loader only leaves out deleted rows, warm-ups,
 * unfinished sets and anything dated after today, and removes cross-source duplicates the same
 * way the rest of Forge does).
 *
 * Load maths are the records' (records.ts → prs.ts detectPrs): effectiveLoadKg with each set's
 * own context (bodyweight on the session day by analytics' rule, the machine or bar base weight
 * for per-side loads, one-sided sets) and the estimated 1RM from e1rm on reps + RIR. Comparison
 * buckets are records' too (prBucket: load type, and the machine or gym for machine loads).
 */
import { normalizeWeekStart, type DayKey } from '@/core/dates';
import { dedupeIntervals, pickDaily } from '@/core/health/dedupe';
import { isDone, isScheduled } from '@/core/health/habits';
import { setStatus } from '@/core/progression/engine';
import type { ProgressionBreak, ProgressionCardio, ProgressionData, ProgressionExercise, ProgressionGoalSpan, ProgressionSession, ProgressionSet } from '@/core/progression/types';
import { e1rm } from '@/core/training/e1rm';
import { effectiveLoadKg, resolvedRir } from '@/core/training/load';
import { prBucket } from '@/core/training/prs';
import { MUSCLE_GROUPS, type EquipmentType, type LoadType, type SetType, type Side, type TrackingMetric } from '@/core/types';

import { db } from '../driver';
import { ALIVE, placeholders } from '../helpers';
import { jsonNumbers, jsonObject } from '../jsonShape';
import { barWeight, sessionBodyweights } from './analytics';
import { goalTimeline } from './goalHistory';
import { sleepInterval } from './health/sleep';
import type { ProgramMeta } from './programs';
import { getPreferences, getProfile } from './settings';

/** Tables whose changes can change progression (for live queries). */
export const PROGRESSION_TABLES = [
  'workout_sessions',
  'exercise_logs',
  'sets',
  'personal_records',
  'exercises',
  'equipment',
  'body_measurements',
  'cardio_sessions',
  'habits',
  'habit_logs',
  'activity_days',
  'sleep_records',
  'recovery_checkins',
  'preferences',
  'goal_history',
  'profile',
  'programs',
  'program_days',
] as const;

/** The settings part of the input (cheap to read; the hook compares it to skip recomputing). */
export interface ProgressionSettings {
  weekStart: number;
  stepGoal: number | null;
  sleepGoalMin: number | null;
  /** The step and sleep goals over time (goal_history), so each day is judged by its own goal. */
  stepGoals: ProgressionGoalSpan[];
  sleepGoals: ProgressionGoalSpan[];
  restWeekdays: number[];
  weeklyTarget: number | null;
  breaks: ProgressionBreak[];
  /** Not engine inputs, but they change what the loader reads (source priority, bar weight). */
  healthPriority: string[];
  barWeightKg: number;
}

/**
 * Weekly target: the active plan's days a week (its stated days, else workout days per 7-day
 * cycle), else the training days chosen in setup, else null (the engine's default).
 */
function weeklyTarget(trainingDays: number[]): number | null {
  const p = db().get<{ meta_json: string | null; cycle_days: number; workout_days: number }>(
    `SELECT p.meta_json, p.cycle_days,
       (SELECT COUNT(*) FROM program_days d WHERE d.program_id = p.id AND d.week IS NULL AND d.kind = 'workout' AND d.${ALIVE}) AS workout_days
     FROM programs p WHERE p.status = 'active' AND p.${ALIVE} ORDER BY p.updated_at DESC, p.id LIMIT 1`,
  );
  if (p) {
    const meta = jsonObject<ProgramMeta & Record<string, unknown>>(p.meta_json, {}) as ProgramMeta;
    const stated = Number(meta.daysPerWeek);
    const perWeek = Number.isFinite(stated) && stated > 0 ? stated : p.cycle_days > 0 ? Math.round((p.workout_days * 7) / p.cycle_days) : 0;
    if (perWeek > 0) return perWeek;
  }
  return trainingDays.length ? trainingDays.length : null;
}

const weekdays = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b) : []);

export function progressionSettings(): ProgressionSettings {
  const prefs = getPreferences();
  const profile = getProfile();
  const trainingDays = weekdays(profile.training_days);
  // Setup's rest days use 0 = Sunday (as the plan builder reads them); the engine uses ISO weekdays.
  const rest = weekdays(profile.training_prefs?.restDays).map((d) => (d + 6) % 7);
  const restWeekdays = rest.length ? [...new Set(rest)].sort((a, b) => a - b) : trainingDays.length ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !trainingDays.includes(d)) : [];
  const positive = (v: number) => (Number.isFinite(v) && v > 0 ? v : null);
  return {
    weekStart: normalizeWeekStart(prefs.week_start),
    stepGoal: positive(prefs.step_goal),
    sleepGoalMin: positive(prefs.sleep_goal_min),
    stepGoals: goalTimeline('step_goal'),
    sleepGoals: goalTimeline('sleep_goal_min'),
    restWeekdays,
    weeklyTarget: weeklyTarget(trainingDays),
    breaks: prefs.progression.breaks.map((b) => ({ from: b.from, to: b.to })),
    healthPriority: prefs.health_priority,
    barWeightKg: Number(prefs.bar_weight_kg),
  };
}

const US = String.fromCharCode(31);
const RS = String.fromCharCode(30);
const num = (s: string | undefined): number | null => (s == null || s === '' ? null : Number(s));

/**
 * Comparable best of one exercise in one session (docs §3 "Beat last time"), from valid sets:
 * the best estimated 1RM for loaded sets, total reps for bodyweight reps, the longest set for
 * timed sets and the longest distance for distance sets. Null when nothing is comparable.
 */
function scoreOf(metric: TrackingMetric, loadType: LoadType, sets: (ProgressionSet & { est: number })[]): number | null {
  let v = 0;
  if (metric === 'reps_only' || (metric === 'weight_reps' && loadType === 'none')) for (const s of sets) v += s.reps ?? 0;
  else if (metric === 'weight_reps') for (const s of sets) v = Math.max(v, s.est);
  else if (metric === 'duration' || metric === 'weight_duration') for (const s of sets) v = Math.max(v, s.durationSec ?? 0);
  else if (metric === 'distance_duration' || metric === 'weight_distance') for (const s of sets) v = Math.max(v, s.distanceM ?? 0);
  return v > 0 ? v : null;
}

const GROUP_OF: Record<string, string> = Object.fromEntries(Object.entries(MUSCLE_GROUPS).flatMap(([g, ms]) => ms.map((m) => [m, g])));

interface ExerciseInfo {
  name: string;
  category: string | null;
  equipment: EquipmentType | null;
  unilateral: boolean;
  groups: string[];
}

function exerciseInfo(): Map<string, ExerciseInfo> {
  const used = `SELECT DISTINCT exercise_id FROM exercise_logs WHERE ${ALIVE}`;
  const out = new Map<string, ExerciseInfo>();
  for (const r of db().all<{ id: string; name: string; category: string | null; equipment: EquipmentType | null; unilateral: number }>(
    `SELECT id, name, category, equipment, unilateral FROM exercises WHERE id IN (${used})`,
  ))
    out.set(r.id, { name: r.name, category: r.category, equipment: r.equipment, unilateral: r.unilateral === 1, groups: [] });
  for (const r of db().all<{ exercise_id: string; muscle: string }>(`SELECT exercise_id, muscle FROM exercise_muscles WHERE role = 'primary' AND exercise_id IN (${used})`)) {
    const g = GROUP_OF[r.muscle];
    const e = out.get(r.exercise_id);
    if (g && e && !e.groups.includes(g)) e.groups.push(g);
  }
  for (const e of out.values()) e.groups.sort();
  return out;
}

interface LogInfo {
  sessionId: string;
  exerciseId: string;
  loadType: LoadType;
  metric: TrackingMetric;
  equipmentId: string | null;
}

/**
 * Workouts up to `today` with their completed working sets. Logs and sets are read as one packed
 * string each (sql.js converts every cell separately, so thousands of rows cost far more than one
 * long value), then grouped per session, exercise and load type.
 */
function loadSessions(today: DayKey): ProgressionSession[] {
  const rows = db().all<{ id: string; date: string; started_at: number; duration_sec: number | null; planned: number; gym_id: string | null }>(
    `SELECT id, date, started_at, duration_sec, CASE WHEN scheduled_id IS NOT NULL OR program_id IS NOT NULL THEN 1 ELSE 0 END AS planned, gym_id
     FROM workout_sessions WHERE ${ALIVE} AND date <= ?`,
    [today],
  );
  if (!rows.length) return [];
  const bodyweight = sessionBodyweights({ to: today });
  const sessions = new Map(rows.map((r) => [r.id, r]));
  const info = exerciseInfo();
  const base = new Map(
    db()
      .all<{ id: string; base: number }>('SELECT id, base_weight_kg AS base FROM equipment WHERE base_weight_kg IS NOT NULL')
      .map((r) => [r.id, r.base]),
  );
  const bar = barWeight();
  const logs = new Map<string, LogInfo>();
  const logText = db().get<{ d: string | null }>(
    `SELECT GROUP_CONCAT(id || char(31) || session_id || char(31) || exercise_id || char(31) || load_type || char(31) || metric || char(31) || IFNULL(equipment_id, ''), char(30)) AS d
     FROM exercise_logs WHERE ${ALIVE}`,
  )?.d;
  for (const part of (logText ?? '').split(RS)) {
    const [id, sessionId, exerciseId, loadType, metric, equipmentId] = part.split(US);
    if (id && sessions.has(sessionId)) logs.set(id, { sessionId, exerciseId, loadType: loadType as LoadType, metric: metric as TrackingMetric, equipmentId: equipmentId || null });
  }
  // Names of exercises no longer in the library (deleted custom exercises): the name logged.
  const missing = [...new Set([...logs.values()].map((l) => l.exerciseId))].filter((id) => !info.has(id));
  const loggedName = new Map<string, string>();
  if (missing.length)
    for (const r of db().all<{ id: string; name: string }>(
      `SELECT exercise_id AS id, MAX(exercise_name) AS name FROM exercise_logs WHERE ${ALIVE} AND exercise_id IN (${placeholders(missing.length)}) GROUP BY exercise_id`,
      missing,
    ))
      loggedName.set(r.id, r.name);

  const setText = db().get<{ d: string | null }>(
    `SELECT GROUP_CONCAT(exercise_log_id || char(31) || performed_at || char(31) || IFNULL(weight_kg, '') || char(31) || IFNULL(reps, '') || char(31) || IFNULL(duration_sec, '') || char(31) ||
       IFNULL(distance_m, '') || char(31) || IFNULL(rir, '') || char(31) || IFNULL(rpe, '') || char(31) || set_type || char(31) || side, char(30)) AS d
     FROM sets WHERE ${ALIVE} AND completed = 1 AND set_type != 'warmup'`,
  )?.d;
  type Group = { log: LogInfo; equipmentId: string | null; sets: (ProgressionSet & { est: number })[] };
  const groups = new Map<string, Group>();
  for (const part of (setText ?? '').split(RS)) {
    const [logId, at, w, r, dur, dist, rir, rpe, setType, side] = part.split(US);
    const log = logs.get(logId);
    if (!log) continue;
    const key = `${log.sessionId}${US}${log.exerciseId}${US}${log.loadType}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { log, equipmentId: null, sets: [] }));
    g.equipmentId ??= log.equipmentId;
    const ex = info.get(log.exerciseId);
    const weightKg = num(w);
    const reps = num(r);
    // The same load maths and estimate as records (records.ts → prs.ts detectPrs).
    const load = effectiveLoadKg(weightKg, log.loadType, {
      bodyweightKg: bodyweight.get(log.sessionId) ?? null,
      baseWeightKg: log.loadType === 'per_side' ? ((log.equipmentId ? base.get(log.equipmentId) : undefined) ?? (ex?.equipment === 'barbell' ? bar : 0)) : null,
      unilateral: ex?.unilateral ?? false,
      side: (side || 'both') as Side,
    });
    const est = log.metric === 'weight_reps' ? e1rm(load ?? 0, reps ?? 0, resolvedRir({ rir: num(rir), rpe: num(rpe), setType: setType as SetType })) : 0;
    g.sets.push({ at: Number(at), weightKg, reps, durationSec: num(dur), distanceM: num(dist), est });
  }
  const out = new Map<string, ProgressionSession>(rows.map((r) => [r.id, { id: r.id, date: r.date, startedAt: r.started_at, durationSec: r.duration_sec, planned: r.planned === 1, exercises: [] }]));
  for (const g of groups.values()) {
    const { log } = g;
    const ex = info.get(log.exerciseId);
    const e: ProgressionExercise = {
      exerciseId: log.exerciseId,
      name: ex?.name ?? loggedName.get(log.exerciseId) ?? log.exerciseId,
      category: ex ? ex.category : null,
      bucket: prBucket({ loadType: log.loadType, equipment: ex?.equipment ?? null, equipmentId: g.equipmentId, gymId: sessions.get(log.sessionId)!.gym_id }),
      sets: g.sets.map(({ est: _est, ...x }) => x),
      score: scoreOf(
        log.metric,
        log.loadType,
        g.sets.filter((x) => setStatus(x) === 'valid'),
      ),
    };
    if (ex?.groups.length) e.muscleGroups = ex.groups;
    out.get(log.sessionId)!.exercises.push(e);
  }
  return [...out.values()];
}

/** Cardio, with overlapping duplicates from lower-priority sources removed (as listCardio does; per day). */
function loadCardio(today: DayKey, priority: string[]): ProgressionCardio[] {
  const rows = db().all<{ id: string; date: string; started_at: number; duration_sec: number; activity: string; source: string }>(
    `SELECT id, date, started_at, duration_sec, activity, source FROM cardio_sessions WHERE ${ALIVE} AND activity NOT IN ('mobility','stretching','yoga') AND date <= ? ORDER BY date, started_at`,
    [today],
  );
  const out: ProgressionCardio[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && rows[j].date === rows[i].date) j++;
    const day = rows.slice(i, j);
    const keep =
      day.length > 1
        ? new Set(
            dedupeIntervals(
              day.map((r) => ({ id: r.id, source: r.source, start: r.started_at, end: r.started_at + r.duration_sec * 1000 })),
              priority,
            ).map((x) => x.id),
          )
        : null;
    for (const r of day) if (!keep || keep.has(r.id)) out.push({ id: r.id, date: r.date, startedAt: r.started_at, durationSec: r.duration_sec, activity: r.activity });
    i = j;
  }
  return out;
}

/** Habits done (count reached) on a day they were scheduled, for habits that still exist. */
function loadHabits(today: DayKey): { date: DayKey; habitId: string }[] {
  const rows = db().all<{ h: string; d: string; v: number; t: number; days: string }>(
    `SELECT l.habit_id AS h, l.date AS d, l.value AS v, h.target AS t, h.days_json AS days
     FROM habit_logs l JOIN habits h ON h.id = l.habit_id AND h.${ALIVE}
     WHERE l.${ALIVE} AND l.value > 0 AND l.date <= ?`,
    [today],
  );
  const schedules = new Map<string, { target: number; days: number[] }>();
  const out: { date: DayKey; habitId: string }[] = [];
  for (const r of rows) {
    let sch = schedules.get(r.h);
    if (!sch) schedules.set(r.h, (sch = { target: r.t, days: jsonNumbers(r.days, [], { min: 0, max: 6, int: true }) }));
    if (isScheduled(sch, r.d) && isDone(sch, r.v)) out.push({ date: r.d, habitId: r.h });
  }
  return out;
}

/** Effective steps per day (the highest-priority source that has a value, never summed). */
function loadSteps(today: DayKey, priority: string[]): { date: DayKey; steps: number }[] {
  const rows = db().all<{ date: string; source: string; steps: number }>(`SELECT date, source, steps FROM activity_days WHERE ${ALIVE} AND steps IS NOT NULL AND date <= ?`, [today]);
  return [...pickDaily(rows, 'steps', priority)].map(([date, v]) => ({ date, steps: v.value }));
}

/**
 * Night sleep per wake date: lower-priority overlapping duplicates removed, naps left out (as
 * sleepNights does). Duplicates are looked for within each wake date, which keeps this linear.
 */
function loadSleep(today: DayKey, priority: string[]): { date: DayKey; minutes: number }[] {
  const rows = db().all<{ id: string; date: string; bed_at: number | null; wake_at: number | null; duration_min: number; source: string; is_nap: number }>(
    `SELECT id, date, bed_at, wake_at, duration_min, source, is_nap FROM sleep_records WHERE ${ALIVE} AND date <= ? ORDER BY date`,
    [today],
  );
  const out: { date: DayKey; minutes: number }[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && rows[j].date === rows[i].date) j++;
    const day = rows.slice(i, j);
    const keep = day.length > 1 ? new Set(dedupeIntervals(day.map(sleepInterval), priority).map((x) => x.id)) : null;
    const minutes = day.filter((r) => r.is_nap !== 1 && (!keep || keep.has(r.id))).reduce((a, r) => a + r.duration_min, 0);
    if (minutes > 0) out.push({ date: rows[i].date, minutes });
    i = j;
  }
  return out;
}

/** Everything the engine reads for `today` (see core/progression/types ProgressionData). */
export function loadProgressionData(today: DayKey, settings: ProgressionSettings = progressionSettings()): ProgressionData {
  const priority = settings.healthPriority;
  return {
    today,
    weekStart: settings.weekStart,
    sessions: loadSessions(today),
    records: db()
      .all<{ s: string; e: string; k: string }>(
        `SELECT p.session_id AS s, p.exercise_id AS e, p.kind AS k FROM personal_records p JOIN workout_sessions w ON w.id = p.session_id AND w.${ALIVE} AND w.date <= ? WHERE p.${ALIVE}`,
        [today],
      )
      .map((r) => ({ sessionId: r.s, exerciseId: r.e, kind: r.k })),
    cardio: loadCardio(today, priority),
    habitsDone: loadHabits(today),
    steps: loadSteps(today, priority),
    stepGoal: settings.stepGoal,
    stepGoals: settings.stepGoals,
    sleep: loadSleep(today, priority),
    sleepGoalMin: settings.sleepGoalMin,
    sleepGoals: settings.sleepGoals,
    checkins: db()
      .all<{ date: string }>(`SELECT DISTINCT date FROM recovery_checkins WHERE ${ALIVE} AND date <= ?`, [today])
      .map((r) => r.date),
    restWeekdays: settings.restWeekdays,
    weeklyTarget: settings.weeklyTarget,
    breaks: settings.breaks,
  };
}
