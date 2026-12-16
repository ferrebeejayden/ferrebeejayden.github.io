/**
 * Earned achievements (catalogue: src/core/progression/achievements.ts). An achievement is
 * stored the first time the data meets it and is never removed by this module, so editing or
 * deleting the workout behind it doesn't take it away. `earned_on` is the day in the data when
 * it was met; `earned_at` is when this device noticed. Up to three can be pinned (shown first,
 * in the order pinned).
 */
import { ACHIEVEMENTS, earnedAchievements, nextAchievements, type Achievement, type AchievementProgress } from '@/core/progression/achievements';
import type { ProgressionState } from '@/core/progression/types';
import type { DayKey } from '@/core/dates';

import { emit } from '../bus';
import { db } from '../driver';
import { ALIVE, json, now, placeholders } from '../helpers';
import { jsonObjectOrNull, jsonStringRecord } from '../jsonShape';

export const MAX_PINNED = 3;

export interface StoredAchievement {
  id: string;
  earnedOn: DayKey;
  earnedAt: number;
  detail: Record<string, string> | null;
  seenAt: number | null;
  pinnedAt: number | null;
}

interface Row {
  id: string;
  earned_on: string;
  earned_at: number;
  detail: string | null;
  seen_at: number | null;
  pinned_at: number | null;
}

const toStored = (r: Row): StoredAchievement => ({
  id: r.id,
  earnedOn: r.earned_on,
  earnedAt: r.earned_at,
  detail: r.detail == null ? null : jsonObjectOrNull(r.detail) ? jsonStringRecord(r.detail) : null,
  seenAt: r.seen_at,
  pinnedAt: r.pinned_at,
});

const COLS = 'id, earned_on, earned_at, detail, seen_at, pinned_at';

/**
 * Stores every achievement the state meets that isn't stored yet (or was deleted elsewhere and is
 * met again). Never deletes. `seen: true` stores them as already seen, for history credited on
 * the first run, so nothing pops up for workouts logged long ago. Returns the ids added.
 */
export function syncAchievements(state: ProgressionState, opts: { seen?: boolean } = {}): string[] {
  const earned = earnedAchievements(state);
  if (!earned.length) return [];
  const stored = new Set(
    db()
      .all<{ id: string }>(`SELECT id FROM achievements WHERE ${ALIVE}`)
      .map((r) => r.id),
  );
  const missing = earned.filter((e) => !stored.has(e.id));
  if (!missing.length) return [];
  const t = now();
  const seenAt = opts.seen ? t : null;
  db().tx(() => {
    for (const e of missing)
      db().run(
        `INSERT INTO achievements (id, earned_on, earned_at, detail, seen_at, pinned_at, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET earned_on = excluded.earned_on, earned_at = excluded.earned_at, detail = excluded.detail,
           seen_at = excluded.seen_at, pinned_at = NULL, updated_at = excluded.updated_at, deleted_at = NULL
         WHERE achievements.deleted_at IS NOT NULL`,
        [e.id, e.on, t, e.detail ? json(e.detail) : null, seenAt, t, t],
      );
  });
  emit('achievements');
  return missing.map((e) => e.id);
}

/** Stored achievements, most recently earned first (unknown ids from a newer version included). */
export function listAchievements(): StoredAchievement[] {
  return db().all<Row>(`SELECT ${COLS} FROM achievements WHERE ${ALIVE} ORDER BY earned_on DESC, earned_at DESC, id`).map(toStored);
}

/** Pinned achievements in the order they were pinned. */
export function pinnedAchievements(): StoredAchievement[] {
  return db().all<Row>(`SELECT ${COLS} FROM achievements WHERE ${ALIVE} AND pinned_at IS NOT NULL ORDER BY pinned_at, id`).map(toStored);
}

/** Earned achievements not yet shown to the user, oldest first. */
export function unseenAchievements(): StoredAchievement[] {
  return db().all<Row>(`SELECT ${COLS} FROM achievements WHERE ${ALIVE} AND seen_at IS NULL ORDER BY earned_on, earned_at, id`).map(toStored);
}

/**
 * Pins or unpins an earned achievement. Pinning fails (returns false) when it isn't earned or
 * three are already pinned; pinning one that is pinned keeps its place.
 */
export function setPinned(id: string, pinned: boolean): boolean {
  const row = db().get<{ pinned_at: number | null }>(`SELECT pinned_at FROM achievements WHERE id = ? AND ${ALIVE}`, [id]);
  if (!row) return false;
  if (pinned === (row.pinned_at != null)) return true;
  if (pinned) {
    const n = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM achievements WHERE ${ALIVE} AND pinned_at IS NOT NULL`)?.n ?? 0;
    if (n >= MAX_PINNED) return false;
    // Strictly after every current pin, so the order holds even within one millisecond.
    const last = db().get<{ t: number | null }>(`SELECT MAX(pinned_at) AS t FROM achievements WHERE ${ALIVE}`)?.t ?? 0;
    const t = now();
    db().run('UPDATE achievements SET pinned_at = ?, updated_at = ? WHERE id = ?', [Math.max(t, last + 1), t, id]);
  } else db().run('UPDATE achievements SET pinned_at = NULL, updated_at = ? WHERE id = ?', [now(), id]);
  emit('achievements');
  return true;
}

/** Marks achievements as shown (no-op for ones already seen). */
export function markAchievementsSeen(ids: readonly string[]): void {
  if (!ids.length) return;
  const t = now();
  const { changes } = db().run(`UPDATE achievements SET seen_at = ?, updated_at = ? WHERE ${ALIVE} AND seen_at IS NULL AND id IN (${placeholders(ids.length)})`, [t, t, ...ids]);
  if (changes) emit('achievements');
}

/** The next achievements to aim for: not stored yet, most of the way there first. */
export function upcomingAchievements(state: ProgressionState, limit = 3): { achievement: Achievement; progress: AchievementProgress }[] {
  const stored = new Set(
    db()
      .all<{ id: string }>(`SELECT id FROM achievements WHERE ${ALIVE}`)
      .map((r) => r.id),
  );
  return nextAchievements(state, limit, stored);
}

/** Catalogue entries with their stored record (null when not earned) and progress in `state`. */
export function achievementBoard(state: ProgressionState): { achievement: Achievement; earned: StoredAchievement | null; progress: AchievementProgress }[] {
  const stored = new Map(listAchievements().map((s) => [s.id, s]));
  return ACHIEVEMENTS.map((a) => {
    const earned = stored.get(a.id) ?? null;
    return { achievement: a, earned, progress: earned ? { value: a.target, target: a.target } : a.progress(state) };
  });
}
