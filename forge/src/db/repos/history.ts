/**
 * Workout history list: search, filters and paging for the History screen (read only).
 * Summaries are computed only for the rows of the requested page.
 */
import { db } from '../driver';
import { ALIVE } from '../helpers';
import type { SessionSummary } from './sessions';

export interface HistoryFilter {
  /** Name, notes or exercise name contains this text. */
  query?: string;
  /** Inclusive day keys. */
  from?: string;
  to?: string;
  /** Only workouts with at least one personal record. */
  prsOnly?: boolean;
  /** Only workouts started from this template. */
  templateId?: string | null;
  /** Only workouts that include this exercise (exact variation). */
  exerciseId?: string | null;
}

function where(f: HistoryFilter): { sql: string; params: (string | number)[] } {
  const w: string[] = [`s.${ALIVE}`];
  const params: (string | number)[] = [];
  if (f.from) {
    w.push('s.date >= ?');
    params.push(f.from);
  }
  if (f.to) {
    w.push('s.date <= ?');
    params.push(f.to);
  }
  if (f.templateId) {
    w.push('s.template_id = ?');
    params.push(f.templateId);
  }
  if (f.exerciseId) {
    w.push(`EXISTS (SELECT 1 FROM exercise_logs e WHERE e.session_id = s.id AND e.${ALIVE} AND e.exercise_id = ?)`);
    params.push(f.exerciseId);
  }
  if (f.prsOnly) w.push(`EXISTS (SELECT 1 FROM personal_records p WHERE p.session_id = s.id AND p.${ALIVE})`);
  const q = f.query?.trim();
  if (q) {
    // The name an exercise has now, and the one it was logged under (exercises renamed in 1.5).
    w.push(
      `(s.name LIKE ? OR s.notes LIKE ? OR EXISTS (SELECT 1 FROM exercise_logs q LEFT JOIN exercises e ON e.id = q.exercise_id WHERE q.session_id = s.id AND q.${ALIVE} AND (q.exercise_name LIKE ? OR e.name LIKE ?)))`,
    );
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    params.push(like, like, like, like);
  }
  return { sql: w.join(' AND ').replace(/LIKE \?/g, "LIKE ? ESCAPE '\\'"), params };
}

/** One page of workouts, newest first. */
export function listHistory(f: HistoryFilter, limit: number, offset = 0): SessionSummary[] {
  const { sql, params } = where(f);
  return db().all<SessionSummary>(
    `SELECT s.*,
      (SELECT COUNT(*) FROM exercise_logs l WHERE l.session_id = s.id AND l.${ALIVE}) AS exercise_count,
      (SELECT COUNT(*) FROM sets x WHERE x.session_id = s.id AND x.${ALIVE} AND x.completed = 1) AS set_count,
      (SELECT COUNT(*) FROM personal_records p WHERE p.session_id = s.id AND p.${ALIVE}) AS pr_count,
      (SELECT GROUP_CONCAT(name, ' · ') FROM (SELECT COALESCE(e.name, l.exercise_name) AS name FROM exercise_logs l LEFT JOIN exercises e ON e.id = l.exercise_id WHERE l.session_id = s.id AND l.${ALIVE} ORDER BY l.position)) AS exercise_names
     FROM (SELECT * FROM workout_sessions s WHERE ${sql} ORDER BY s.started_at DESC LIMIT ? OFFSET ?) s
     ORDER BY s.started_at DESC`,
    [...params, limit, offset],
  );
}

/** Number of workouts matching the filter. */
export function countHistory(f: HistoryFilter): number {
  const { sql, params } = where(f);
  return db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM workout_sessions s WHERE ${sql}`, params)?.n ?? 0;
}

/** Matching workouts per month ("2026-03"), for the list's month headings. */
export function historyMonths(f: HistoryFilter): Map<string, number> {
  const { sql, params } = where(f);
  const rows = db().all<{ month: string; n: number }>(`SELECT substr(s.date, 1, 7) AS month, COUNT(*) AS n FROM workout_sessions s WHERE ${sql} GROUP BY month`, params);
  return new Map(rows.map((r) => [r.month, r.n]));
}

/** Templates that appear in the history, most used first (for the template filter). */
export function historyTemplates(): { id: string; name: string; count: number }[] {
  return db().all(
    `SELECT t.id, t.name, COUNT(*) AS count FROM workout_sessions s JOIN workout_templates t ON t.id = s.template_id
     WHERE s.${ALIVE} GROUP BY t.id ORDER BY count DESC, t.name LIMIT 30`,
  );
}
