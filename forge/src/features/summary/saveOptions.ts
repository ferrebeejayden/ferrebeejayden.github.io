/**
 * Save options on the workout summary: save this workout for later, create a new saved
 * workout from it, or update an existing saved workout's targets. Every option writes saved
 * workouts only; the finished workout in history is never touched.
 */
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { getSession } from '@/db/repos/sessions';
import { getTemplate, saveTemplate } from '@/db/repos/templates';
import { sessionSlots } from '@/features/workout/swap';

import { mergeSessionIntoTemplate, previewTemplateUpdate, templateFromLogs, type TemplateUpdatePreview, type UpdateOptions } from './templateUpdate';

/** Creates a saved workout from a finished one. Returns its id (null when the workout is gone or empty). */
export function createWorkoutFromSession(sessionId: string, opts: { name?: string; folderId?: string | null; favorite?: boolean } = {}): string | null {
  const d = getSession(sessionId);
  if (!d) return null;
  const draft = templateFromLogs(d.logs, { name: opts.name ?? d.session.name, folderId: opts.folderId, favorite: opts.favorite });
  if (!draft.exercises.length) return null;
  return saveTemplate(draft);
}

/** What updating `templateId` from this workout would change (for the confirmation step). */
export function previewWorkoutUpdate(templateId: string, sessionId: string, opts: UpdateOptions = {}): TemplateUpdatePreview | null {
  const t = getTemplate(templateId);
  const d = getSession(sessionId);
  if (!t || !d) return null;
  return previewTemplateUpdate(t, d.logs, { ...opts, slots: opts.slots ?? sessionSlots(sessionId)?.slots ?? null });
}

/** Updates a saved workout's exercises and targets from a finished workout. History is unchanged. */
export function updateWorkoutFromSession(templateId: string, sessionId: string, opts: UpdateOptions = {}): boolean {
  const t = getTemplate(templateId);
  const d = getSession(sessionId);
  if (!t || !d) return false;
  // A swap made during the workout goes into the place it was done in (see features/workout/swap).
  const merged = mergeSessionIntoTemplate(t, d.logs, { ...opts, slots: opts.slots ?? sessionSlots(sessionId)?.slots ?? null });
  if (!merged.exercises.length) return false;
  saveTemplate(merged);
  return true;
}

export interface UpdateTarget {
  id: string;
  name: string;
  folderName: string | null;
  lastUsedAt: number | null;
  /** Share of this workout's exercises the saved workout has (0..1). */
  overlap: number;
  /** The saved workout this session was started from. */
  isSource: boolean;
}

/**
 * Saved workouts this session could update: the one it was started from first, then those
 * with the most exercises in common, then the most recently used.
 */
export function listUpdateTargets(sessionId: string): UpdateTarget[] {
  const s = db().get<{ template_id: string | null }>(`SELECT template_id FROM workout_sessions WHERE id = ?`, [sessionId]);
  const doneIds = new Set(
    db()
      .all<{ exercise_id: string }>(`SELECT DISTINCT exercise_id FROM exercise_logs WHERE session_id = ? AND ${ALIVE}`, [sessionId])
      .map((r) => r.exercise_id),
  );
  const templates = db().all<{ id: string; name: string; folder: string | null; last_used_at: number | null }>(
    `SELECT t.id, t.name, f.name AS folder, t.last_used_at FROM workout_templates t LEFT JOIN template_folders f ON f.id = t.folder_id AND f.${ALIVE}
     WHERE t.${ALIVE} AND t.archived = 0`,
  );
  const exs = db().all<{ template_id: string; exercise_id: string }>(
    `SELECT e.template_id, e.exercise_id FROM template_exercises e JOIN workout_templates t ON t.id = e.template_id AND t.${ALIVE} AND t.archived = 0 WHERE e.${ALIVE}`,
  );
  const by = new Map<string, Set<string>>();
  for (const e of exs) by.set(e.template_id, (by.get(e.template_id) ?? new Set()).add(e.exercise_id));
  return templates
    .map((t) => {
      const ids = by.get(t.id) ?? new Set<string>();
      const common = [...doneIds].filter((x) => ids.has(x)).length;
      return { id: t.id, name: t.name, folderName: t.folder, lastUsedAt: t.last_used_at, overlap: doneIds.size ? common / doneIds.size : 0, isSource: t.id === s?.template_id };
    })
    .sort((a, b) => Number(b.isSource) - Number(a.isSource) || b.overlap - a.overlap || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name));
}
