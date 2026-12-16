/**
 * Undo for backup restores. Before a restore writes anything, a copy of everything portable on
 * this device is saved (only the latest copy is kept, after a size and free-space check). "Undo
 * restore" puts that copy back exactly. A replace never runs without the copy; a merge can, if
 * the user agrees, when there is no room for one.
 *
 * The copy stays on this device: it is stored next to the app's data (snapshotStore.ts /
 * snapshotStore.web.ts), never synced or uploaded, and "Delete all data" removes it.
 */
import { db } from '@/db/driver';
import { kvDelete, kvGet, kvSet, now } from '@/db/helpers';
import { jsonStrings } from '@/db/jsonShape';
import { exportBackup, parseBackup, PORTABLE_TABLES, RESTORE_CATEGORIES, restoreBackup, restoreSnapshot, type ApplyReport, type Backup, type RestoreCategory, type RestoreMode } from '@/db/repos/backup';

export interface SnapshotStore {
  save(text: string): Promise<void>;
  load(): Promise<string | null>;
  clear(): Promise<void>;
  /** Free storage in bytes, or null when the platform can't say. */
  freeBytes(): Promise<number | null>;
}

export const SNAPSHOT_KEY = 'restore.snapshot';
/** Larger copies are not kept (about 100 MB of text; most backups are well under 10 MB). */
export const MAX_SNAPSHOT_CHARS = 100_000_000;
/** Extra room left free after saving the copy, so the app itself can still save. */
const SPARE_BYTES = 20 * 1024 * 1024;

export interface SnapshotInfo {
  /** When the restore ran. */
  at: number;
  mode: RestoreMode;
  categories: RestoreCategory[];
  /** Name of the restored file. */
  file: string;
  /** Size of the saved copy, in characters. */
  chars: number;
  /** Progress photos the restore added; Undo removes them. */
  photoIds: string[];
}

/** The undo copy's details, or null when there is nothing to undo. */
export function snapshotInfo(): SnapshotInfo | null {
  const raw = kvGet<unknown>(SNAPSHOT_KEY, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
  return {
    at: r.at,
    mode: r.mode === 'replace' ? 'replace' : 'merge',
    categories: jsonStrings(JSON.stringify(r.categories ?? []), [...RESTORE_CATEGORIES], { allowed: RESTORE_CATEGORIES }) as RestoreCategory[],
    file: typeof r.file === 'string' ? r.file.slice(0, 200) : 'backup',
    chars: typeof r.chars === 'number' && Number.isFinite(r.chars) ? r.chars : 0,
    photoIds: jsonStrings(JSON.stringify(r.photoIds ?? []), []),
  };
}

export type SpaceCheck = { ok: true } | { ok: false; reason: 'too-large' | 'no-space'; message: string };

/** Whether a copy of `chars` characters can be kept. Strings may take two bytes a character. */
export async function checkSnapshotSpace(chars: number, store: SnapshotStore): Promise<SpaceCheck> {
  if (chars > MAX_SNAPSHOT_CHARS) return { ok: false, reason: 'too-large', message: 'Your data is too large to keep an undo copy on this device.' };
  const free = await store.freeBytes().catch(() => null);
  if (free != null && free < chars * 2 + SPARE_BYTES) return { ok: false, reason: 'no-space', message: 'There isn’t enough free storage on this device to keep an undo copy.' };
  return { ok: true };
}

export type RestoreOutcome = { ok: true; report: ApplyReport; undo: boolean; photos: number } | { ok: false; reason: 'too-large' | 'no-space' | 'save-failed'; message: string };

export interface SafeRestoreOptions {
  mode: RestoreMode;
  categories?: readonly RestoreCategory[];
  /** File name, shown with "Undo restore". */
  file: string;
  store: SnapshotStore;
  /** Merge only: go ahead without an undo copy when one can't be kept (the user agreed). */
  withoutUndo?: boolean;
  /** Writes the file's photos after the rows; returns the ids it added. */
  restorePhotos?: (b: Backup) => Promise<string[]>;
}

/**
 * Saves the undo copy, then restores. Nothing is written when the copy is needed and can't be
 * saved. A restore that fails part-way changes nothing (it runs in one transaction).
 */
export async function restoreWithUndo(b: Backup, opts: SafeRestoreOptions): Promise<RestoreOutcome> {
  const text = JSON.stringify(exportBackup());
  const space = await checkSnapshotSpace(text.length, opts.store);
  let undo = space.ok;
  if (space.ok) {
    try {
      await opts.store.save(text);
      const back = await opts.store.load();
      undo = back != null && back.length === text.length;
    } catch {
      undo = false;
    }
  }
  if (!undo) {
    // An older copy would undo more than this restore: it goes too.
    await opts.store.clear().catch(() => undefined);
    kvDelete(SNAPSHOT_KEY);
    if (opts.mode === 'replace' || !opts.withoutUndo)
      return space.ok ? { ok: false, reason: 'save-failed', message: 'The undo copy couldn’t be saved, so nothing was restored.' } : { ok: false, reason: space.reason, message: space.message };
  }
  let report: ApplyReport;
  try {
    report = restoreBackup(b, { mode: opts.mode, categories: opts.categories });
  } catch (e) {
    await opts.store.clear().catch(() => undefined);
    kvDelete(SNAPSHOT_KEY);
    throw e;
  }
  const photoIds = opts.restorePhotos ? await opts.restorePhotos(b).catch(() => [] as string[]) : [];
  if (undo) {
    const info: SnapshotInfo = { at: now(), mode: opts.mode, categories: [...(opts.categories ?? RESTORE_CATEGORIES)], file: opts.file, chars: text.length, photoIds };
    kvSet(SNAPSHOT_KEY, info);
  }
  return { ok: true, report, undo, photos: photoIds.length };
}

/** Items added or changed on this device since `at` (they are lost if the restore is undone). */
export function changedSince(at: number): number {
  let n = 0;
  for (const t of PORTABLE_TABLES) n += db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE updated_at > ?`, [at])?.n ?? 0;
  return n;
}

export type UndoOutcome = { ok: true; report: ApplyReport } | { ok: false; message: string };

/**
 * Puts back the copy saved before the last restore and removes photos that restore added.
 * Settings for the assistant and sync on this device are left as they are.
 */
export async function undoRestore(store: SnapshotStore, removePhoto?: (id: string) => void): Promise<UndoOutcome> {
  const info = snapshotInfo();
  if (!info) return { ok: false, message: 'There is no restore to undo.' };
  const text = await store.load().catch(() => null);
  if (!text) {
    kvDelete(SNAPSHOT_KEY);
    return { ok: false, message: 'The copy from before the restore is no longer on this device.' };
  }
  const parsed = parseBackup(text);
  if ('error' in parsed) return { ok: false, message: 'The copy from before the restore is damaged, so nothing was changed.' };
  const report = restoreSnapshot(parsed);
  for (const id of info.photoIds) {
    try {
      removePhoto?.(id);
    } catch {
      // Already gone.
    }
  }
  await store.clear().catch(() => undefined);
  kvDelete(SNAPSHOT_KEY);
  return { ok: true, report };
}

/** Keeps the restored data and deletes the undo copy (frees the space). */
export async function forgetSnapshot(store: SnapshotStore): Promise<void> {
  await store.clear().catch(() => undefined);
  kvDelete(SNAPSHOT_KEY);
}

/** In-memory store for tests and for platforms without storage. */
export function memorySnapshotStore(free: number | null = null): SnapshotStore & { text: string | null } {
  const s = {
    text: null as string | null,
    async save(t: string) {
      s.text = t;
    },
    async load() {
      return s.text;
    },
    async clear() {
      s.text = null;
    },
    async freeBytes() {
      return free;
    },
  };
  return s;
}
