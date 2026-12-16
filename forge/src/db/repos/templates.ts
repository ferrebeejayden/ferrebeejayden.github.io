import { uuid } from '@/core/ids';
import type { DayEquipment } from '@/core/training/dayEquipment';
import { templateStats, type StatsExercise, type StatsSet, type TemplateStats } from '@/core/training/templateStats';
import type { LoadType, MuscleId, SetType } from '@/core/types';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, json, now, placeholders } from '../helpers';
import { jsonObject, jsonStrings } from '../jsonShape';
import { getExercises } from './exercises';
import { getSession } from './sessions';

export interface TemplateSet {
  id: string;
  setType: SetType;
  targetReps: number | null;
  targetWeightKg: number | null;
  targetRir: number | null;
  targetDurationSec: number | null;
  targetDistanceM: number | null;
  /** Per-set rep range ("6–8"); falls back to the exercise's range when null. */
  repMin?: number | null;
  repMax?: number | null;
  /** Target effort on the RPE scale (10 = failure). */
  targetRpe?: number | null;
}

export interface TemplateExercise {
  id: string;
  exerciseId: string;
  name: string;
  supersetGroup: number | null;
  repMin: number | null;
  repMax: number | null;
  targetRir: number | null;
  restSec: number | null;
  loadType: LoadType | null;
  progression: string | null;
  notes: string | null;
  alternatives: string[];
  sets: TemplateSet[];
  targetRpe?: number | null;
  /** Lifting tempo, e.g. "3-1-1-0" (eccentric-pause-concentric-pause). */
  tempo?: string | null;
  /** Logged one side at a time. */
  unilateral?: boolean;
  /** Movement slot this exercise fills (e.g. "upper_chest_press"), so it can be swapped like-for-like. */
  slot?: string | null;
  /** The user's gym equipment (machine) this exercise is done on, when it matters for loads. */
  equipmentId?: string | null;
}

/** Workout-wide defaults; each exercise and set can override them. */
export interface TemplateDefaults {
  restSec?: number | null;
  repMin?: number | null;
  repMax?: number | null;
  targetRir?: number | null;
  workingSets?: number | null;
  warmupSets?: number | null;
  /**
   * 1.5.1: where this workout is trained when it isn't the usual gym ("Home dumbbells" on
   * Saturday). Swaps for its exercises only offer what that place has. Absent: the user's gym.
   */
  equipment?: DayEquipment | null;
}

export interface Template {
  id: string;
  folderId: string | null;
  name: string;
  notes: string | null;
  warmupNotes: string | null;
  color: string | null;
  position: number;
  lastUsedAt: number | null;
  archived: boolean;
  exercises: TemplateExercise[];
  favorite?: boolean;
  defaults?: TemplateDefaults;
  /** Premade session or plan this was copied from (never edited in place). */
  sourceId?: string | null;
  /** Variations of the same session share a group ("push"), labelled "A", "B"… */
  variantGroup?: string | null;
  variantLabel?: string | null;
}

export interface TemplateSummary {
  id: string;
  name: string;
  folder_id: string | null;
  notes: string | null;
  last_used_at: number | null;
  exercise_count: number;
  set_count: number;
  exercise_names: string | null;
  favorite: number;
  source_id: string | null;
  variant_group: string | null;
  variant_label: string | null;
  working_set_count: number;
  warmup_set_count: number;
}

export function listTemplates(): TemplateSummary[] {
  return db().all<TemplateSummary>(
    `SELECT t.id, t.name, t.folder_id, t.notes, t.last_used_at, t.favorite, t.source_id, t.variant_group, t.variant_label,
      (SELECT COUNT(*) FROM template_exercises e WHERE e.template_id = t.id AND e.${ALIVE}) AS exercise_count,
      (SELECT COUNT(*) FROM template_sets s JOIN template_exercises e ON e.id = s.template_exercise_id WHERE e.template_id = t.id AND e.${ALIVE} AND s.${ALIVE}) AS set_count,
      (SELECT COUNT(*) FROM template_sets s JOIN template_exercises e ON e.id = s.template_exercise_id WHERE e.template_id = t.id AND e.${ALIVE} AND s.${ALIVE} AND s.set_type <> 'warmup') AS working_set_count,
      (SELECT COUNT(*) FROM template_sets s JOIN template_exercises e ON e.id = s.template_exercise_id WHERE e.template_id = t.id AND e.${ALIVE} AND s.${ALIVE} AND s.set_type = 'warmup') AS warmup_set_count,
      (SELECT GROUP_CONCAT(n, ', ') FROM (SELECT COALESCE(x.name, '?') AS n FROM template_exercises e LEFT JOIN exercises x ON x.id = e.exercise_id WHERE e.template_id = t.id AND e.${ALIVE} ORDER BY e.position)) AS exercise_names
     FROM workout_templates t WHERE t.${ALIVE} AND t.archived = 0 ORDER BY t.position, t.name`,
  );
}

export type TemplateCard = TemplateSummary & { stats: TemplateStats };

/**
 * Saved workouts with the numbers a card shows: muscle groups, working sets and an estimated
 * duration. Three queries in total, however many workouts there are.
 */
export function listTemplateCards(defaultRestSec = 120): TemplateCard[] {
  const list = listTemplates();
  if (!list.length) return [];
  const exs = db().all<{ id: string; template_id: string; exercise_id: string; rest_sec: number | null; superset_group: number | null; rep_min: number | null; rep_max: number | null; unilateral: number | null }>(
    `SELECT e.id, e.template_id, e.exercise_id, e.rest_sec, e.superset_group, e.rep_min, e.rep_max, e.unilateral FROM template_exercises e
     JOIN workout_templates t ON t.id = e.template_id WHERE e.${ALIVE} AND t.${ALIVE} AND t.archived = 0 ORDER BY e.template_id, e.position`,
  );
  const sets = db().all<{ template_exercise_id: string; set_type: SetType; target_duration_sec: number | null; target_reps: number | null; rep_min: number | null; rep_max: number | null }>(
    `SELECT s.template_exercise_id, s.set_type, s.target_duration_sec, s.target_reps, s.rep_min, s.rep_max FROM template_sets s
     JOIN template_exercises e ON e.id = s.template_exercise_id JOIN workout_templates t ON t.id = e.template_id
     WHERE s.${ALIVE} AND e.${ALIVE} AND t.${ALIVE} AND t.archived = 0 ORDER BY s.position`,
  );
  const setsBy = new Map<string, StatsSet[]>();
  for (const st of sets) {
    const arr = setsBy.get(st.template_exercise_id) ?? [];
    arr.push({ setType: st.set_type, targetDurationSec: st.target_duration_sec, targetReps: st.target_reps, repMin: st.rep_min, repMax: st.rep_max });
    setsBy.set(st.template_exercise_id, arr);
  }
  const info = getExercises(exs.map((e) => e.exercise_id));
  const byTemplate = new Map<string, StatsExercise[]>();
  for (const e of exs) {
    const x = info.get(e.exercise_id);
    const arr = byTemplate.get(e.template_id) ?? [];
    arr.push({
      primary: (x?.primary ?? []) as MuscleId[],
      secondary: (x?.secondary ?? []) as MuscleId[],
      restSec: e.rest_sec,
      supersetGroup: e.superset_group,
      repMin: e.rep_min,
      repMax: e.rep_max,
      unilateral: e.unilateral != null ? !!e.unilateral : !!x?.unilateral,
      equipment: x?.equipment ?? null,
      sets: setsBy.get(e.id) ?? [],
    });
    byTemplate.set(e.template_id, arr);
  }
  return list.map((t) => ({ ...t, stats: templateStats(byTemplate.get(t.id) ?? [], defaultRestSec) }));
}

/** Stats for one (possibly unsaved) workout, e.g. in the builder. */
export function statsForTemplate(t: Pick<Template, 'exercises' | 'defaults'>, defaultRestSec = 120): TemplateStats {
  const info = getExercises(t.exercises.map((e) => e.exerciseId));
  return templateStats(
    t.exercises.map((e) => ({
      primary: info.get(e.exerciseId)?.primary ?? [],
      secondary: info.get(e.exerciseId)?.secondary ?? [],
      restSec: e.restSec ?? t.defaults?.restSec ?? null,
      supersetGroup: e.supersetGroup,
      repMin: e.repMin ?? t.defaults?.repMin ?? null,
      repMax: e.repMax ?? t.defaults?.repMax ?? null,
      unilateral: e.unilateral ?? info.get(e.exerciseId)?.unilateral ?? false,
      equipment: info.get(e.exerciseId)?.equipment ?? null,
      sets: e.sets,
    })),
    defaultRestSec,
  );
}

export function setTemplateFavorite(id: string, favorite: boolean): void {
  db().run('UPDATE workout_templates SET favorite = ?, updated_at = ? WHERE id = ?', [favorite ? 1 : 0, now(), id]);
  emit('workout_templates');
}

export function moveTemplateToFolder(id: string, folderId: string | null): void {
  db().run('UPDATE workout_templates SET folder_id = ?, updated_at = ? WHERE id = ?', [folderId, now(), id]);
  emit('workout_templates');
}

export function listFolders(): { id: string; name: string; position: number }[] {
  return db().all(`SELECT id, name, position FROM template_folders WHERE ${ALIVE} ORDER BY position, name`);
}

export function saveFolder(name: string, id?: string): string {
  const t = now();
  const fid = id ?? uuid();
  if (id) db().run('UPDATE template_folders SET name = ?, updated_at = ? WHERE id = ?', [name, t, id]);
  else db().run('INSERT INTO template_folders (id, name, position, created_at, updated_at) VALUES (?,?,?,?,?)', [fid, name, Date.now() % 100000, t, t]);
  emit('template_folders');
  return fid;
}

/** Deletes a folder; its templates move to "no folder" (they are never deleted with it). */
export function deleteFolder(id: string): void {
  const t = now();
  db().tx(() => {
    db().run(`UPDATE workout_templates SET folder_id = NULL, updated_at = ? WHERE folder_id = ? AND ${ALIVE}`, [t, id]);
    db().run('UPDATE template_folders SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  });
  batch(() => emit(['template_folders', 'workout_templates']));
}

export function getTemplate(id: string): Template | null {
  const t = db().get<Record<string, unknown>>(`SELECT * FROM workout_templates WHERE id = ? AND ${ALIVE}`, [id]);
  if (!t) return null;
  const exs = db().all<Record<string, unknown>>(`SELECT * FROM template_exercises WHERE template_id = ? AND ${ALIVE} ORDER BY position`, [id]);
  const sets = exs.length
    ? db().all<Record<string, unknown>>(
        `SELECT * FROM template_sets WHERE template_exercise_id IN (${placeholders(exs.length)}) AND ${ALIVE} ORDER BY position`,
        exs.map((e) => String(e.id)),
      )
    : [];
  const names = getExercises(exs.map((e) => String(e.exercise_id)));
  return {
    id: String(t.id),
    folderId: (t.folder_id as string) ?? null,
    name: String(t.name),
    notes: (t.notes as string) ?? null,
    warmupNotes: (t.warmup_notes as string) ?? null,
    color: (t.color as string) ?? null,
    position: Number(t.position),
    lastUsedAt: (t.last_used_at as number) ?? null,
    archived: !!t.archived,
    favorite: !!t.favorite,
    defaults: jsonObject<TemplateDefaults & Record<string, unknown>>(t.defaults_json, {}) as TemplateDefaults,
    sourceId: (t.source_id as string) ?? null,
    variantGroup: (t.variant_group as string) ?? null,
    variantLabel: (t.variant_label as string) ?? null,
    exercises: exs.map((e) => ({
      id: String(e.id),
      exerciseId: String(e.exercise_id),
      name: names.get(String(e.exercise_id))?.name ?? 'Unknown exercise',
      supersetGroup: (e.superset_group as number) ?? null,
      repMin: (e.rep_min as number) ?? null,
      repMax: (e.rep_max as number) ?? null,
      targetRir: (e.target_rir as number) ?? null,
      restSec: (e.rest_sec as number) ?? null,
      loadType: (e.load_type as LoadType) ?? null,
      progression: (e.progression as string) ?? null,
      notes: (e.notes as string) ?? null,
      alternatives: jsonStrings(e.alternatives_json),
      targetRpe: (e.target_rpe as number) ?? null,
      tempo: (e.tempo as string) ?? null,
      unilateral: !!e.unilateral,
      slot: (e.slot as string) ?? null,
      equipmentId: (e.equipment_id as string) ?? null,
      sets: sets
        .filter((s) => s.template_exercise_id === e.id)
        .map((s) => ({
          id: String(s.id),
          setType: s.set_type as SetType,
          targetReps: (s.target_reps as number) ?? null,
          targetWeightKg: (s.target_weight_kg as number) ?? null,
          targetRir: (s.target_rir as number) ?? null,
          targetDurationSec: (s.target_duration_sec as number) ?? null,
          targetDistanceM: (s.target_distance_m as number) ?? null,
          repMin: (s.rep_min as number) ?? null,
          repMax: (s.rep_max as number) ?? null,
          targetRpe: (s.target_rpe as number) ?? null,
        })),
    })),
  };
}

export function validateTemplate(t: Pick<Template, 'name' | 'exercises'>): string | null {
  if (!t.name.trim()) return 'Give the workout a name';
  for (const e of t.exercises) {
    if (e.repMin != null && e.repMax != null && e.repMin > e.repMax) return `${e.name}: rep range is invalid`;
    for (const st of e.sets) if (st.repMin != null && st.repMax != null && st.repMin > st.repMax) return `${e.name}: a set's rep range is invalid`;
  }
  return null;
}

/** Saves a template, replacing its exercise/set rows. Session history is unaffected (it stores snapshots). */
/**
 * Saves a template, replacing its exercise/set rows. Session history is unaffected (it stores snapshots).
 * Optional fields left undefined keep their stored value (favorite, defaults, source, variant).
 */
export function saveTemplate(t: Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string }): string {
  const err = validateTemplate(t);
  if (err) throw new Error(err);
  const id = t.id ?? uuid();
  const ts = now();
  const opt = <T,>(v: T | undefined): T | null => (v === undefined ? null : v);
  db().tx(() => {
    const exists = db().get('SELECT id FROM workout_templates WHERE id = ?', [id]);
    if (exists)
      db().run(
        `UPDATE workout_templates SET name = ?, folder_id = ?, notes = ?, warmup_notes = ?, color = ?,
           favorite = COALESCE(?, favorite), defaults_json = COALESCE(?, defaults_json),
           source_id = CASE WHEN ? THEN ? ELSE source_id END,
           variant_group = CASE WHEN ? THEN ? ELSE variant_group END,
           variant_label = CASE WHEN ? THEN ? ELSE variant_label END,
           updated_at = ?, deleted_at = NULL WHERE id = ?`,
        [
          t.name.trim(),
          t.folderId,
          t.notes,
          t.warmupNotes,
          t.color,
          t.favorite === undefined ? null : t.favorite ? 1 : 0,
          t.defaults === undefined ? null : json(t.defaults),
          t.sourceId !== undefined ? 1 : 0,
          opt(t.sourceId),
          t.variantGroup !== undefined ? 1 : 0,
          opt(t.variantGroup),
          t.variantLabel !== undefined ? 1 : 0,
          opt(t.variantLabel),
          ts,
          id,
        ],
      );
    else
      db().run(
        `INSERT INTO workout_templates (id, name, folder_id, notes, warmup_notes, color, position, favorite, defaults_json, source_id, variant_group, variant_label, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, t.name.trim(), t.folderId, t.notes, t.warmupNotes, t.color, 0, t.favorite ? 1 : 0, json(t.defaults ?? {}), opt(t.sourceId), opt(t.variantGroup), opt(t.variantLabel), ts, ts],
      );
    // Tombstone old children then write new ones (keeps ids stable where provided).
    db().run(`UPDATE template_sets SET deleted_at = ?, updated_at = ? WHERE template_exercise_id IN (SELECT id FROM template_exercises WHERE template_id = ?) AND ${ALIVE}`, [ts, ts, id]);
    db().run(`UPDATE template_exercises SET deleted_at = ?, updated_at = ? WHERE template_id = ? AND ${ALIVE}`, [ts, ts, id]);
    t.exercises.forEach((e, i) => {
      const teId = e.id || uuid();
      db().run(
        `INSERT INTO template_exercises (id, template_id, exercise_id, position, superset_group, rep_min, rep_max, target_rir, rest_sec, load_type, progression, notes, alternatives_json,
           target_rpe, tempo, unilateral, slot, equipment_id, created_at, updated_at, deleted_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
         ON CONFLICT(id) DO UPDATE SET template_id=excluded.template_id, exercise_id=excluded.exercise_id, position=excluded.position, superset_group=excluded.superset_group, rep_min=excluded.rep_min, rep_max=excluded.rep_max,
           target_rir=excluded.target_rir, rest_sec=excluded.rest_sec, load_type=excluded.load_type, progression=excluded.progression, notes=excluded.notes, alternatives_json=excluded.alternatives_json,
           target_rpe=excluded.target_rpe, tempo=excluded.tempo, unilateral=excluded.unilateral, slot=excluded.slot, equipment_id=excluded.equipment_id, updated_at=excluded.updated_at, deleted_at=NULL`,
        [
          teId, id, e.exerciseId, i, e.supersetGroup, e.repMin, e.repMax, e.targetRir, e.restSec, e.loadType, e.progression, e.notes, json(e.alternatives),
          opt(e.targetRpe), opt(e.tempo), e.unilateral ? 1 : 0, opt(e.slot), opt(e.equipmentId), ts, ts,
        ],
      );
      e.sets.forEach((s, j) => {
        db().run(
          `INSERT INTO template_sets (id, template_exercise_id, position, set_type, target_reps, target_weight_kg, target_rir, target_duration_sec, target_distance_m, rep_min, rep_max, target_rpe, created_at, updated_at, deleted_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
           ON CONFLICT(id) DO UPDATE SET template_exercise_id=excluded.template_exercise_id, position=excluded.position, set_type=excluded.set_type, target_reps=excluded.target_reps, target_weight_kg=excluded.target_weight_kg,
             target_rir=excluded.target_rir, target_duration_sec=excluded.target_duration_sec, target_distance_m=excluded.target_distance_m, rep_min=excluded.rep_min, rep_max=excluded.rep_max, target_rpe=excluded.target_rpe,
             updated_at=excluded.updated_at, deleted_at=NULL`,
          [s.id || uuid(), teId, j, s.setType, s.targetReps, s.targetWeightKg, s.targetRir, s.targetDurationSec, s.targetDistanceM, opt(s.repMin), opt(s.repMax), opt(s.targetRpe), ts, ts],
        );
      });
    });
  });
  batch(() => emit(['workout_templates', 'template_exercises', 'template_sets']));
  return id;
}

export function duplicateTemplate(id: string, name?: string): string | null {
  const t = getTemplate(id);
  if (!t) return null;
  return saveTemplate({
    ...t,
    id: undefined,
    name: name ?? `${t.name} (copy)`,
    favorite: false,
    exercises: t.exercises.map((e) => ({ ...e, id: uuid(), sets: e.sets.map((s) => ({ ...s, id: uuid() })) })),
  });
}

export function deleteTemplate(id: string): void {
  const ts = now();
  db().run('UPDATE workout_templates SET deleted_at = ?, updated_at = ? WHERE id = ?', [ts, ts, id]);
  emit('workout_templates');
}

/** Builds a template from a completed session (working sets become targets). */
export function templateFromSession(sessionId: string, name?: string): string | null {
  const d = getSession(sessionId);
  if (!d) return null;
  return saveTemplate({
    name: name ?? d.session.name,
    folderId: null,
    notes: d.session.notes,
    warmupNotes: null,
    color: null,
    exercises: d.logs.map((l) => ({
      id: uuid(),
      exerciseId: l.exercise_id,
      name: l.exercise_name,
      supersetGroup: l.superset_group,
      repMin: l.rep_min,
      repMax: l.rep_max,
      targetRir: l.target_rir,
      restSec: l.rest_sec,
      loadType: l.load_type,
      progression: null,
      notes: l.notes,
      alternatives: [],
      sets: l.sets.map((s) => ({ id: uuid(), setType: s.set_type, targetReps: s.reps, targetWeightKg: s.weight_kg, targetRir: s.rir, targetDurationSec: s.duration_sec, targetDistanceM: s.distance_m })),
    })),
  });
}

// ── Builder (Phase 9) ──

/** Saved workouts in a variation group (Push A, Push B…), by label. */
export function listVariants(group: string): { id: string; name: string; variant_label: string | null }[] {
  return db().all(`SELECT id, name, variant_label FROM workout_templates WHERE variant_group = ? AND ${ALIVE} AND archived = 0 ORDER BY variant_label, name`, [group]);
}

/**
 * Puts a saved workout in a variation group with a label (and optionally a new name), touching
 * only that row: its exercises and the workout history are left exactly as they are.
 */
export function setVariantInfo(id: string, info: { group: string; label: string; name?: string }): void {
  db().run(`UPDATE workout_templates SET variant_group = ?, variant_label = ?, name = COALESCE(?, name), updated_at = ? WHERE id = ?`, [info.group, info.label, info.name?.trim() || null, now(), id]);
  emit('workout_templates');
}
