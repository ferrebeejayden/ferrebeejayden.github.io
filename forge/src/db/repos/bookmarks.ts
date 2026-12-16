/**
 * Favourites of built-in content that has no row of its own (1.6): premade training plans and
 * premade workouts, by their library id. Stored in the v12 `bookmarks` table (collection NULL =
 * favourites), so they sync and travel in backups like everything else. Favouriting copies
 * nothing: "Save to my plans" still makes the user's own copy.
 */
import { batch } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, remove, update } from '../helpers';

export type BookmarkKind = 'premade_plan' | 'premade_session';

const TABLE = 'bookmarks';

/** Library ids the user has favourited, in the order they were added. */
export function favoriteIds(kind: BookmarkKind): string[] {
  return db()
    .all<{ ref_id: string }>(`SELECT ref_id FROM ${TABLE} WHERE kind = ? AND collection IS NULL AND ${ALIVE} ORDER BY position, created_at`, [kind])
    .map((r) => r.ref_id)
    .filter((id, i, all) => all.indexOf(id) === i);
}

export function isFavorite(kind: BookmarkKind, refId: string): boolean {
  return !!db().get<{ id: string }>(`SELECT id FROM ${TABLE} WHERE kind = ? AND ref_id = ? AND collection IS NULL AND ${ALIVE}`, [kind, refId]);
}

/** Favourites (on) or un-favourites (off) a library item; doing it twice changes nothing. */
export function setFavorite(kind: BookmarkKind, refId: string, on: boolean): void {
  const live = db().all<{ id: string }>(`SELECT id FROM ${TABLE} WHERE kind = ? AND ref_id = ? AND collection IS NULL AND ${ALIVE}`, [kind, refId]);
  if (on === live.length > 0) return;
  batch(() => {
    if (!on) {
      for (const r of live) remove(TABLE, r.id);
      return;
    }
    const pos = (db().get<{ n: number | null }>(`SELECT MAX(position) AS n FROM ${TABLE} WHERE kind = ? AND collection IS NULL AND ${ALIVE}`, [kind])?.n ?? -1) + 1;
    // Starred before and un-starred: bring that row back rather than adding another.
    const old = db().get<{ id: string }>(`SELECT id FROM ${TABLE} WHERE kind = ? AND ref_id = ? AND collection IS NULL AND deleted_at IS NOT NULL ORDER BY updated_at DESC LIMIT 1`, [kind, refId]);
    if (old) update(TABLE, old.id, { deleted_at: null, position: pos });
    else insert(TABLE, { kind, ref_id: refId, collection: null, position: pos });
  });
}

/** Flips the favourite; returns the new state. */
export function toggleFavorite(kind: BookmarkKind, refId: string): boolean {
  const on = !isFavorite(kind, refId);
  setFavorite(kind, refId, on);
  return on;
}
