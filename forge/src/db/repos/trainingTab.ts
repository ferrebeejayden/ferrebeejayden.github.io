/**
 * Training tab settings (preferences.training_json, database v11) and the data behind Strength
 * progress. The setting is a list of exercise ids the user picked; null means automatic (the
 * most-trained main compound lifts). It travels with backups and sync like every preferences
 * column. Picking lifts never touches workout history or records.
 */
import { addDays, type DayKey } from '@/core/dates';
import type { EquipmentType, LoadType } from '@/core/types';
import { db } from '../driver';
import { ALIVE, json, parseJson, placeholders, update } from '@/db/helpers';

import { exerciseSeriesMany, trainedExercises, type ExercisePoint, type TrainedExercise } from './analytics';
import { hiddenExerciseIds } from './exercises';
import { ensureSingletons, ME } from './settings';

export interface TrainingTabPrefs {
  /** Lifts shown under Strength progress, in order; null = automatic. */
  strengthLifts: string[] | null;
}

/** Most lifts Strength progress shows. */
export const MAX_STRENGTH_LIFTS = 6;
/** Lifts picked automatically when the user hasn't chosen. */
export const DEFAULT_STRENGTH_LIFTS = 3;

/** Reads training_json leniently: anything unexpected falls back to automatic. */
export function parseTrainingTab(raw: unknown): TrainingTabPrefs {
  const o = parseJson<unknown>(raw, null);
  const lifts = o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>).strengthLifts : null;
  if (!Array.isArray(lifts)) return { strengthLifts: null };
  const ids = [...new Set(lifts.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(0, MAX_STRENGTH_LIFTS);
  return { strengthLifts: ids };
}

export function getTrainingTab(): TrainingTabPrefs {
  const r = db().get<{ training_json: string | null }>('SELECT training_json FROM preferences WHERE id = ?', [ME]);
  return parseTrainingTab(r?.training_json ?? null);
}

/**
 * Saves the chosen lifts (null: back to automatic). Other keys in training_json are kept, so a
 * newer version's settings survive an older one saving this.
 */
export function setStrengthLifts(ids: readonly string[] | null): void {
  ensureSingletons();
  const r = db().get<{ training_json: string | null }>('SELECT training_json FROM preferences WHERE id = ?', [ME]);
  const prev = parseJson<unknown>(r?.training_json ?? null, null);
  const base = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...(prev as Record<string, unknown>) } : {};
  if (ids == null) delete base.strengthLifts;
  else base.strengthLifts = [...new Set(ids)].slice(0, MAX_STRENGTH_LIFTS);
  update('preferences', ME, { training_json: Object.keys(base).length ? json(base) : null });
}

const NOT_STRENGTH = new Set(['cardio', 'mobility', 'stretching', 'rehab', 'plyometric']);

/**
 * The automatic choice: the most-trained main compound lifts of the last year (all time when the
 * last year has none), one per movement family, weight-and-reps only, hidden exercises left out.
 * With no compound lifts trained, the most-trained weighted lifts.
 */
export function pickDefaultLifts(trained: readonly Pick<TrainedExercise, 'exerciseId' | 'family' | 'metric' | 'mechanic' | 'category'>[], hidden: ReadonlySet<string>, n = DEFAULT_STRENGTH_LIFTS): string[] {
  const weighted = trained.filter((e) => e.metric === 'weight_reps' && !hidden.has(e.exerciseId) && !NOT_STRENGTH.has(e.category ?? 'strength'));
  const pick = (list: typeof weighted) => {
    const out: string[] = [];
    const families = new Set<string>();
    for (const e of list) {
      const fam = e.family ?? e.exerciseId;
      if (families.has(fam)) continue;
      families.add(fam);
      out.push(e.exerciseId);
      if (out.length >= n) break;
    }
    return out;
  };
  const compound = pick(weighted.filter((e) => e.mechanic === 'compound'));
  return compound.length ? compound : pick(weighted);
}

export function defaultStrengthLifts(day: DayKey, n = DEFAULT_STRENGTH_LIFTS): string[] {
  const hidden = hiddenExerciseIds();
  const recent = pickDefaultLifts(trainedExercises({ from: addDays(day, -365), to: day }, 40), hidden, n);
  return recent.length ? recent : pickDefaultLifts(trainedExercises({}, 40), hidden, n);
}

export interface LiftInfo {
  id: string;
  name: string;
  equipment: EquipmentType | null;
  unilateral: boolean;
}

export interface LiftRecord {
  exerciseId: string;
  kind: 'weight' | 'e1rm';
  value: number;
  weightKg: number | null;
  reps: number | null;
  loadType: LoadType | null;
  sessionId: string;
  achievedAt: number;
}

export interface StrengthData {
  /** The lifts shown, in order. */
  ids: string[];
  /** True when the lifts were picked automatically. */
  automatic: boolean;
  info: Map<string, LiftInfo>;
  /** Sessions of each lift in the last year, oldest first. */
  series: Map<string, ExercisePoint[]>;
  /** Weight and est. 1RM records of each lift, oldest first. */
  records: Map<string, LiftRecord[]>;
}

/** Tables Strength progress reads (useLive). */
export const STRENGTH_TABLES = ['preferences', 'sets', 'exercise_logs', 'workout_sessions', 'personal_records', 'exercises', 'exercise_prefs'];

/**
 * Everything Strength progress shows, in a fixed number of queries whatever the history length:
 * one for the sessions of every lift, one for their records, one for their names.
 */
export function strengthData(day: DayKey): StrengthData {
  const chosen = getTrainingTab().strengthLifts;
  const ids = chosen ?? defaultStrengthLifts(day);
  const info = new Map<string, LiftInfo>();
  const records = new Map<string, LiftRecord[]>(ids.map((id) => [id, []]));
  if (!ids.length) return { ids, automatic: chosen == null, info, series: new Map(), records };
  const q = placeholders(ids.length);
  for (const r of db().all<{ id: string; name: string; equipment: EquipmentType | null; unilateral: number | null }>(`SELECT id, name, equipment, unilateral FROM exercises WHERE id IN (${q})`, ids))
    info.set(r.id, { id: r.id, name: r.name, equipment: r.equipment, unilateral: !!r.unilateral });
  // A lift whose exercise was deleted keeps the name it was logged under.
  const missing = ids.filter((id) => !info.has(id));
  if (missing.length)
    for (const r of db().all<{ id: string; name: string }>(
      `SELECT exercise_id AS id, MAX(exercise_name) AS name FROM exercise_logs WHERE exercise_id IN (${placeholders(missing.length)}) AND ${ALIVE} GROUP BY exercise_id`,
      missing,
    ))
      info.set(r.id, { id: r.id, name: r.name, equipment: null, unilateral: false });
  for (const r of db().all<{ exercise_id: string; kind: 'weight' | 'e1rm'; value: number; weight_kg: number | null; reps: number | null; load_type: LoadType | null; session_id: string; achieved_at: number }>(
    `SELECT exercise_id, kind, value, weight_kg, reps, load_type, session_id, achieved_at FROM personal_records
     WHERE exercise_id IN (${q}) AND kind IN ('weight','e1rm') AND ${ALIVE} ORDER BY achieved_at`,
    ids,
  ))
    records.get(r.exercise_id)?.push({ exerciseId: r.exercise_id, kind: r.kind, value: r.value, weightKg: r.weight_kg, reps: r.reps, loadType: r.load_type, sessionId: r.session_id, achievedAt: r.achieved_at });
  const series = exerciseSeriesMany(ids, { from: addDays(day, -365), to: day });
  return { ids, automatic: chosen == null, info, series, records };
}
