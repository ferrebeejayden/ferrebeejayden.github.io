/**
 * Progress photos in exports (HH-8 / AW-19). Photos stay on this device unless the user asks:
 * "Export photos" makes a ZIP of the images with a list of dates, poses and weights, and the
 * full backup can include them when "Include progress photos" is on. They are never synced and
 * never part of anything shared with friends.
 *
 * Reading and writing image bytes is platform-specific (photoIO.ts / photoIO.web.ts) and is
 * passed in, so this logic is the same everywhere and testable.
 */
import { toCsv } from '@/core/data/csv';
import { zip, type ZipEntry } from '@/core/data/zip';
import { db } from '@/db/driver';
import { insert, now } from '@/db/helpers';
import type { BackupPhoto } from '@/db/repos/backup';
import { MAX_BACKUP_CHARS, MAX_PHOTO_CHARS } from '@/db/repos/backup';
import { listPhotos, PHOTO_POSES, type ProgressPhoto } from '@/db/repos/body';

export interface PhotoIO {
  /** The image's bytes, or null when the file or stored image is missing. */
  read(uri: string): Promise<Uint8Array | null>;
  /** The image's size in bytes, or null when missing. */
  size(uri: string): Promise<number | null>;
  /** Stores an image and returns the URI to keep in the database. */
  write(id: string, bytes: Uint8Array, mime: PhotoMime): Promise<string>;
}

export type PhotoMime = 'image/jpeg' | 'image/png' | 'image/webp';
const EXT: Record<PhotoMime, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
/** The largest image accepted from a backup (decoded). */
export const MAX_PHOTO_BYTES = Math.floor((MAX_PHOTO_CHARS * 3) / 4);

/** Image type from the first bytes (never from a name or a claim in a file). */
export function sniffMime(b: Uint8Array): PhotoMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/\s/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Photos on this device, oldest first (the order a ZIP lists them). */
const photos = (): ProgressPhoto[] => [...listPhotos()].reverse();

/** "2026-12-01_front_1a2b3c4d.jpg": readable, unique, safe on every file system. */
export function photoFileName(p: Pick<ProgressPhoto, 'id' | 'date' | 'pose'>, mime: PhotoMime): string {
  return `${p.date}_${p.pose}_${p.id.replace(/[^\w-]/g, '').slice(0, 8)}.${EXT[mime]}`;
}

export interface PhotoEstimate {
  count: number;
  bytes: number;
  missing: number;
  /** The backup would be too large to restore with every photo in it. */
  tooLarge: boolean;
}

/** How much "Include progress photos" adds to a backup (base64 is a third larger). */
export async function estimatePhotos(io: PhotoIO, backupChars = 0): Promise<PhotoEstimate> {
  let bytes = 0;
  let missing = 0;
  const list = photos();
  for (const p of list) {
    const n = await io.size(p.uri).catch(() => null);
    if (n == null) missing++;
    else bytes += n;
  }
  return { count: list.length - missing, bytes, missing, tooLarge: backupChars + Math.ceil(bytes / 3) * 4 > MAX_BACKUP_CHARS };
}

/** The photos section of a full backup. Missing images are left out and counted. */
export async function backupPhotos(io: PhotoIO): Promise<{ photos: BackupPhoto[]; missing: number }> {
  const out: BackupPhoto[] = [];
  let missing = 0;
  for (const p of photos()) {
    const bytes = await io.read(p.uri).catch(() => null);
    const mime = bytes ? sniffMime(bytes) : null;
    if (!bytes || !mime || bytes.length > MAX_PHOTO_BYTES) {
      missing++;
      continue;
    }
    const row = db().get<{ created_at: number; updated_at: number }>('SELECT created_at, updated_at FROM progress_photos WHERE id = ?', [p.id]);
    out.push({ id: p.id, date: p.date, pose: p.pose, weight_kg: p.weight_kg, notes: p.notes, created_at: row?.created_at ?? 0, updated_at: row?.updated_at ?? 0, mime, data: toBase64(bytes) });
  }
  return { photos: out, missing };
}

/** "Export photos": the images and a list (JSON and CSV) in one ZIP. */
export async function photoZip(io: PhotoIO, exportedAt = new Date()): Promise<{ zip: Uint8Array; count: number; missing: string[] }> {
  const entries: ZipEntry[] = [];
  const list: Record<string, unknown>[] = [];
  const missing: string[] = [];
  for (const p of photos()) {
    const bytes = await io.read(p.uri).catch(() => null);
    const mime = bytes ? sniffMime(bytes) : null;
    const file = bytes && mime ? `photos/${photoFileName(p, mime)}` : null;
    if (bytes && file) entries.push({ name: file, data: bytes, date: exportedAt });
    else missing.push(`${p.date} (${p.pose})`);
    list.push({ id: p.id, date: p.date, pose: p.pose, weight_kg: p.weight_kg, notes: p.notes, file, missing: !file });
  }
  entries.push({ name: 'photos.json', data: JSON.stringify({ format: 'forge-photos', version: 1, exported_at: exportedAt.getTime(), photos: list }, null, 2), date: exportedAt });
  entries.push({
    name: 'photos.csv',
    data: toCsv(
      ['Date', 'Pose', 'Weight (kg)', 'Notes', 'File'],
      list.map((r) => [r.date, r.pose, r.weight_kg, r.notes, r.file ?? 'missing']),
    ),
    date: exportedAt,
  });
  entries.push({
    name: 'README.txt',
    data: `Progress photos exported from Forge on ${exportedAt.toISOString().slice(0, 10)}.\r\nThese are private. photos.csv and photos.json list each photo's date, pose, weight and notes.\r\n${missing.length ? `${missing.length} photo(s) could not be found on the device: ${missing.join(', ')}.\r\n` : ''}`,
    date: exportedAt,
  });
  return { zip: zip(entries), count: list.length - missing.length, missing };
}

export interface PhotoRestoreResult {
  added: string[];
  /** Already on this device (same id, or same day, pose and time taken). */
  skipped: number;
  /** Not a real image, wrong type or too large. */
  invalid: number;
}

/**
 * Adds a backup's photos. Never replaces or changes a photo already on this device, and never
 * brings back one deleted here. Each image is checked by its bytes before it is stored.
 */
export async function restorePhotos(list: readonly BackupPhoto[], io: PhotoIO): Promise<PhotoRestoreResult> {
  const res: PhotoRestoreResult = { added: [], skipped: 0, invalid: 0 };
  const known = new Set(db().all<{ id: string }>('SELECT id FROM progress_photos').map((r) => r.id));
  const sameShot = new Set(db().all<{ k: string }>("SELECT date || '|' || pose || '|' || created_at AS k FROM progress_photos WHERE deleted_at IS NULL").map((r) => r.k));
  for (const p of list) {
    if (known.has(p.id) || sameShot.has(`${p.date}|${p.pose}|${p.created_at}`)) {
      res.skipped++;
      continue;
    }
    const bytes = fromBase64(p.data);
    const mime = bytes ? sniffMime(bytes) : null;
    if (!bytes || !mime || mime !== p.mime || bytes.length > MAX_PHOTO_BYTES || !(PHOTO_POSES as readonly string[]).includes(p.pose)) {
      res.invalid++;
      continue;
    }
    const uri = await io.write(p.id, bytes, mime);
    insert('progress_photos', { id: p.id, date: p.date, uri, pose: p.pose, weight_kg: p.weight_kg, notes: p.notes, created_at: p.created_at || now() });
    known.add(p.id);
    res.added.push(p.id);
  }
  return res;
}
