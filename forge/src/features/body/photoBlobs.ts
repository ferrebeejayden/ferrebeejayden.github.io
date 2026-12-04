/**
 * Platform-neutral part of web photo storage: progress photos are kept as Blobs in a separate
 * IndexedDB store and the database row only holds a reference ("idb:<photo id>"). This module
 * holds the reference format and the one-time move of older inline photos (base64 data: URIs in
 * the row) into the blob store. The store itself is injected, so the logic is testable.
 *
 * Photos never enter sync or backups: progress_photos is excluded from PORTABLE_TABLES and the
 * blob store is not part of the database file.
 */
import { emit } from '@/db/bus';
import { db } from '@/db/driver';
import { now } from '@/db/helpers';

export const BLOB_SCHEME = 'idb:';
/** Placeholder written over the payload of a photo the user had already deleted. */
export const DELETED_URI = 'deleted:';

export const isBlobUri = (uri: string | null | undefined): uri is string => !!uri && uri.startsWith(BLOB_SCHEME);
export const blobIdOf = (uri: string) => uri.slice(BLOB_SCHEME.length);
export const blobUriFor = (id: string) => `${BLOB_SCHEME}${id}`;

export interface BlobBackend {
  put(id: string, blob: Blob): Promise<void>;
  get(id: string): Promise<Blob | null>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

/** Decodes a data: URI (base64 or URL-encoded) to a Blob; null when it isn't one. */
export function dataUriToBlob(uri: string): Blob | null {
  const comma = uri.indexOf(',');
  if (!uri.startsWith('data:') || comma < 0) return null;
  const meta = uri.slice(5, comma);
  const payload = uri.slice(comma + 1);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  try {
    if (/;base64$/i.test(meta)) {
      const bin = atob(payload.replace(/\s/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

export interface PhotoMigrationResult {
  /** Inline photos moved to the blob store. */
  migrated: number;
  /** Photos left inline because they couldn't be decoded or stored (still shown as before). */
  failed: number;
  /** Already-deleted photos whose inline image data was removed. */
  scrubbed: number;
}

/** Number of rows still holding an inline image. */
export const inlinePhotoCount = () => db().get<{ n: number }>("SELECT COUNT(*) AS n FROM progress_photos WHERE uri LIKE 'data:%'")?.n ?? 0;

/**
 * Moves inline (data: URI) photos into the blob store. Per photo: decode → store → read back and
 * compare size → only then point the row at the blob. Any failure leaves that row exactly as it
 * was, so nothing can be lost; running it again retries the failures. Rows the user had already
 * deleted get their inline payload removed (the delete dialog promises the image is removed).
 * With `vacuum`, the database file is compacted afterwards so the old bytes don't linger.
 */
export async function migrateInlinePhotos(backend: BlobBackend, opts: { vacuum?: boolean } = {}): Promise<PhotoMigrationResult> {
  const rows = db().all<{ id: string; uri: string; deleted_at: number | null }>("SELECT id, uri, deleted_at FROM progress_photos WHERE uri LIKE 'data:%'");
  const out: PhotoMigrationResult = { migrated: 0, failed: 0, scrubbed: 0 };
  for (const r of rows) {
    if (r.deleted_at != null) {
      out.scrubbed += db().run('UPDATE progress_photos SET uri = ? WHERE id = ? AND uri = ?', [DELETED_URI, r.id, r.uri]).changes;
      continue;
    }
    try {
      const blob = dataUriToBlob(r.uri);
      if (!blob || !blob.size) throw new Error('Unreadable image data');
      await backend.put(r.id, blob);
      const back = await backend.get(r.id);
      if (!back || back.size !== blob.size) throw new Error('Stored image did not verify');
      // The row may have changed while we were awaiting; only swap the exact value we read.
      const n = db().run('UPDATE progress_photos SET uri = ?, updated_at = ? WHERE id = ? AND uri = ?', [blobUriFor(r.id), now(), r.id, r.uri]).changes;
      if (n) out.migrated++;
    } catch {
      out.failed++;
    }
  }
  if (out.migrated || out.scrubbed) {
    emit('progress_photos');
    if (opts.vacuum) {
      try {
        db().exec('VACUUM');
      } catch {
        // Compaction is an optimisation only.
      }
    }
  }
  return out;
}
