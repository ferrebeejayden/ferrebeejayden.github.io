/**
 * Storage of the user's own exercise photos: a small JPEG data URL in `exercises.media_uri`
 * (custom exercises only), so it works offline, on the web and in backups without separate
 * files. Picking and compressing the photo is in media.ts.
 */
import { emit } from '@/db/bus';
import { db } from '@/db/driver';
import { update } from '@/db/helpers';
import { invalidateExerciseIndex } from '@/db/repos/exercises';

/** Data URLs above this are refused (about 150 KB of JPEG). */
export const MAX_EXERCISE_PHOTO_CHARS = 200_000;

/** True for a value that can be stored as an exercise photo (a JPEG/PNG/WebP data URL or a file URI); null clears it. */
export function isStorableExercisePhoto(uri: string | null): boolean {
  if (uri == null) return true;
  if (uri.length > MAX_EXERCISE_PHOTO_CHARS) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(uri) || /^file:\/\//.test(uri);
}

/** Sets or clears the photo of a custom exercise. Built-in exercises keep the library drawing. */
export function setExercisePhoto(exerciseId: string, uri: string | null): boolean {
  const row = db().get<{ is_builtin: number }>('SELECT is_builtin FROM exercises WHERE id = ?', [exerciseId]);
  if (!row || row.is_builtin || !isStorableExercisePhoto(uri)) return false;
  update('exercises', exerciseId, { media_uri: uri }, { emit: false });
  invalidateExerciseIndex();
  emit('exercises');
  return true;
}

/** Photos of custom exercises by id (for list thumbnails). */
export function exercisePhotos(): Map<string, string> {
  return new Map(
    db()
      .all<{ id: string; media_uri: string }>(`SELECT id, media_uri FROM exercises WHERE media_uri IS NOT NULL AND media_uri != '' AND deleted_at IS NULL`)
      .map((r) => [r.id, r.media_uri]),
  );
}
