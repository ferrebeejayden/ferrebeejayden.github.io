import { uuid } from '@/core/ids';
import type { LoadType, SetType } from '@/core/types';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, json, now, parseJson, placeholders } from '../helpers';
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
}

export function listTemplates(): TemplateSummary[] {
  return db().all<TemplateSummary>(
    `SELECT t.id, t.name, t.folder_id, t.notes, t.last_used_at,
      (SELECT COUNT(*) FROM template_exercises e WHERE e.template_id = t.id AND e.${ALIVE}) AS exercise_count,
      (SELECT COUNT(*) FROM template_sets s JOIN template_exercises e ON e.id = s.template_exercise_id WHERE e.template_id = t.id AND e.${ALIVE} AND s.${ALIVE}) AS set_count,
      (SELECT GROUP_CONCAT(n, ', ') FROM (SELECT COALESCE(x.name, '?') AS n FROM template_exercises e LEFT JOIN exercises x ON x.id = e.exercise_id WHERE e.template_id = t.id AND e.${ALIVE} ORDER BY e.position)) AS exercise_names
     FROM workout_templates t WHERE t.${ALIVE} AND t.archived = 0 ORDER BY t.position, t.name`,
  );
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
      alternatives: parseJson(e.alternatives_json, []),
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
        })),
    })),
  };
}

export function validateTemplate(t: Pick<Template, 'name' | 'exercises'>): string | null {
  if (!t.name.trim()) return 'Give the routine a name';
  for (const e of t.exercises) {
    if (e.repMin != null && e.repMax != null && e.repMin > e.repMax) return `${e.name}: rep range is invalid`;
  }
  return null;
}

/** Saves a template, replacing its exercise/set rows. Session history is unaffected (it stores snapshots). */
export function saveTemplate(t: Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string }): string {
  const err = validateTemplate(t);
  if (err) throw new Error(err);
  const id = t.id ?? uuid();
  const ts = now();
  db().tx(() => {
    const exists = db().get('SELECT id FROM workout_templates WHERE id = ?', [id]);
    if (exists)
      db().run('UPDATE workout_templates SET name = ?, folder_id = ?, notes = ?, warmup_notes = ?, color = ?, updated_at = ?, deleted_at = NULL WHERE id = ?', [
        t.name.trim(),
        t.folderId,
        t.notes,
        t.warmupNotes,
        t.color,
        ts,
        id,
      ]);
    else
      db().run('INSERT INTO workout_templates (id, name, folder_id, notes, warmup_notes, color, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [
        id,
        t.name.trim(),
        t.folderId,
        t.notes,
        t.warmupNotes,
        t.color,
        0,
        ts,
        ts,
      ]);
    // Tombstone old children then write new ones (keeps ids stable where provided).
    db().run(`UPDATE template_sets SET deleted_at = ?, updated_at = ? WHERE template_exercise_id IN (SELECT id FROM template_exercises WHERE template_id = ?) AND ${ALIVE}`, [ts, ts, id]);
    db().run(`UPDATE template_exercises SET deleted_at = ?, updated_at = ? WHERE template_id = ? AND ${ALIVE}`, [ts, ts, id]);
    t.exercises.forEach((e, i) => {
      const teId = e.id || uuid();
      db().run(
        `INSERT INTO template_exercises (id, template_id, exercise_id, position, superset_group, rep_min, rep_max, target_rir, rest_sec, load_type, progression, notes, alternatives_json, created_at, updated_at, deleted_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
         ON CONFLICT(id) DO UPDATE SET template_id=excluded.template_id, exercise_id=excluded.exercise_id, position=excluded.position, superset_group=excluded.superset_group, rep_min=excluded.rep_min, rep_max=excluded.rep_max,
           target_rir=excluded.target_rir, rest_sec=excluded.rest_sec, load_type=excluded.load_type, progression=excluded.progression, notes=excluded.notes, alternatives_json=excluded.alternatives_json, updated_at=excluded.updated_at, deleted_at=NULL`,
        [teId, id, e.exerciseId, i, e.supersetGroup, e.repMin, e.repMax, e.targetRir, e.restSec, e.loadType, e.progression, e.notes, json(e.alternatives), ts, ts],
      );
      e.sets.forEach((s, j) => {
        db().run(
          `INSERT INTO template_sets (id, template_exercise_id, position, set_type, target_reps, target_weight_kg, target_rir, target_duration_sec, target_distance_m, created_at, updated_at, deleted_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL)
           ON CONFLICT(id) DO UPDATE SET template_exercise_id=excluded.template_exercise_id, position=excluded.position, set_type=excluded.set_type, target_reps=excluded.target_reps, target_weight_kg=excluded.target_weight_kg,
             target_rir=excluded.target_rir, target_duration_sec=excluded.target_duration_sec, target_distance_m=excluded.target_distance_m, updated_at=excluded.updated_at, deleted_at=NULL`,
          [s.id || uuid(), teId, j, s.setType, s.targetReps, s.targetWeightKg, s.targetRir, s.targetDurationSec, s.targetDistanceM, ts, ts],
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
