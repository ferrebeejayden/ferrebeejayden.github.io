/**
 * Web progress-photo storage. Images are kept as Blobs in their own IndexedDB database
 * ("forge-photos"), and the progress_photos row stores only "idb:<id>". This keeps multi-MB
 * images out of the SQLite file (which is re-saved after every write) and out of sync and
 * backups. Older builds stored base64 data: URIs in the row; migrateLegacyPhotos() moves them
 * once, verifying each copy before the row is changed.
 *
 * Same exports as photoStore.ts (the native version).
 */
import { useEffect, useState } from 'react';

import { uuid } from '@/core/ids';
import { addPhoto, allPhotoRefs, deletePhoto, getPhoto, type PhotoPose } from '@/db/repos/body';

import { blobIdOf, blobUriFor, DELETED_URI, inlinePhotoCount, isBlobUri, migrateInlinePhotos, type BlobBackend } from './photoBlobs';

export type PickOutcome = { ok: true; id: string } | { ok: false; reason: 'canceled' | 'denied' | 'error'; message?: string };

export const PHOTO_PRIVACY_TEXT =
  'They’re kept in this browser’s storage for Forge — not your photo library — and are never uploaded or synced. They’re only in a backup if you include them. Clearing this site’s data in the browser removes them. Deleting a photo here removes the image.';

export const PICK_MESSAGES: Record<'denied' | 'error', string> = {
  denied: 'The browser blocked access to photos or the camera.',
  error: 'Could not save that photo.',
};

const IDB_NAME = 'forge-photos';
const STORE = 'photos';
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.85;

// ───────────── IndexedDB blob store ─────────────

let opening: Promise<IDBDatabase> | null = null;

function openAt(version?: number): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = version ? indexedDB.open(IDB_NAME, version) : indexedDB.open(IDB_NAME);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open photo storage.'));
  });
}

function openStore(): Promise<IDBDatabase> {
  if (!opening) {
    opening = (async () => {
      if (typeof indexedDB === 'undefined') throw new Error('This browser has no IndexedDB storage.');
      let d = await openAt();
      // A database left without the store (e.g. created by an interrupted first open) is upgraded in place.
      if (!d.objectStoreNames.contains(STORE)) {
        const next = d.version + 1;
        d.close();
        d = await openAt(next);
      }
      // Another tab upgrading the store: let it, and reopen on next use.
      d.onversionchange = () => {
        d.close();
        opening = null;
      };
      return d;
    })().catch((e) => {
      opening = null;
      throw e;
    });
  }
  return opening;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await openStore();
  return new Promise<T | undefined>((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    let value: T | undefined;
    if (r) r.onsuccess = () => (value = r.result);
    t.oncomplete = () => resolve(value);
    t.onerror = () => reject(t.error ?? new Error('Photo storage failed.'));
    t.onabort = () => reject(t.error ?? new Error('Photo storage was interrupted (storage may be full).'));
  });
}

export const idbBlobs: BlobBackend = {
  async put(id, blob) {
    await tx('readwrite', (s) => s.put(blob, id));
  },
  async get(id) {
    const v = await tx<unknown>('readonly', (s) => s.get(id));
    return v instanceof Blob ? v : null;
  },
  async delete(id) {
    await tx('readwrite', (s) => s.delete(id));
  },
  async clear() {
    await tx('readwrite', (s) => s.clear());
  },
};

let persistAsked = false;
/** Asks the browser not to evict site storage under pressure (best effort, no prompt on most browsers). */
function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  try {
    void navigator.storage?.persist?.();
  } catch {
    // Not supported.
  }
}

// ───────────── Object URLs (shared, ref-counted) ─────────────

const urls = new Map<string, { url: string; refs: number }>();
const loading = new Map<string, Promise<string | null>>();

async function acquire(id: string): Promise<string | null> {
  const hit = urls.get(id);
  if (hit) {
    hit.refs++;
    return hit.url;
  }
  let p = loading.get(id);
  if (!p) {
    p = idbBlobs
      .get(id)
      .then((b) => (b ? URL.createObjectURL(b) : null))
      .catch(() => null)
      .finally(() => loading.delete(id));
    loading.set(id, p);
  }
  const url = await p;
  if (!url) return null;
  const cur = urls.get(id);
  if (cur) {
    cur.refs++;
    return cur.url;
  }
  urls.set(id, { url, refs: 1 });
  return url;
}

function release(id: string) {
  const c = urls.get(id);
  if (!c) return;
  c.refs--;
  if (c.refs <= 0)
    setTimeout(() => {
      const again = urls.get(id);
      if (again && again.refs <= 0) {
        URL.revokeObjectURL(again.url);
        urls.delete(id);
      }
    }, 10_000);
}

function evict(id: string) {
  const c = urls.get(id);
  if (c) URL.revokeObjectURL(c.url);
  urls.delete(id);
}

export function resolvePhotoUri(uri: string): string {
  return uri;
}

/** Image source for a stored photo URI: an object URL for blob-stored photos (null while loading or if missing). */
export function usePhotoSource(uri: string | null | undefined): string | null {
  const blob = isBlobUri(uri);
  const [url, setUrl] = useState<string | null>(() => (isBlobUri(uri) ? (urls.get(blobIdOf(uri))?.url ?? null) : null));
  useEffect(() => {
    if (!isBlobUri(uri)) return;
    const id = blobIdOf(uri);
    let live = true;
    let held = false;
    void acquire(id).then((u) => {
      if (live) {
        held = !!u;
        setUrl(u);
      } else if (u) release(id);
    });
    return () => {
      live = false;
      if (held) release(id);
    };
  }, [uri]);
  if (!uri || uri.startsWith(DELETED_URI)) return null;
  return blob ? url : uri;
}

// ───────────── Picking and saving ─────────────

/** Opens the browser's file chooser (camera on phones with `capture`). Resolves null on cancel. */
function chooseFile(camera: boolean): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (camera) input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    let settled = false;
    const done = (f: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    // Fired by current Chrome, Firefox and Safari when the chooser is dismissed. Where it isn't,
    // the promise just stays pending; the screen doesn't block on it (see onPicked).
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** Downscales to at most 1600 px on the long edge as JPEG; returns the original if the browser can't decode it. */
async function shrink(file: File): Promise<Blob> {
  try {
    if (typeof createImageBitmap !== 'function') return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', JPEG_QUALITY));
    return out && out.size > 0 && (out.size < file.size || scale < 1) ? out : file;
  } catch {
    return file;
  }
}

/** A photo taken or chosen in a session and kept in photo storage, not saved as a progress photo yet. */
export interface PhotoDraft {
  uri: string;
}
export type DraftOutcome = { ok: true; draft: PhotoDraft } | { ok: false; reason: 'canceled' | 'denied' | 'error'; message?: string };
export interface PhotoMeta {
  date: string;
  pose: PhotoPose;
  weightKg: number | null;
  notes?: string | null;
}

/** Drafts on screen right now (never swept). */
const liveDrafts = new Set<string>();

/** Opens the chooser (the camera on phones) and keeps the image for review before it is saved. */
export async function pickProgressPhoto(source: 'camera' | 'library', hooks: { onPicked?: () => void } = {}): Promise<DraftOutcome> {
  // The chooser must open synchronously inside the tap, before any await.
  const picked = chooseFile(source === 'camera');
  try {
    const file = await picked;
    if (!file) return { ok: false, reason: 'canceled' };
    if (!file.type.startsWith('image/') && file.type) return { ok: false, reason: 'error', message: 'That file isn’t an image.' };
    hooks.onPicked?.();
    askPersist();
    const blob = await shrink(file);
    const key = uuid();
    await idbBlobs.put(key, blob);
    const back = await idbBlobs.get(key);
    if (!back) throw new Error('The photo could not be stored (browser storage may be full).');
    const uri = blobUriFor(key);
    liveDrafts.add(uri);
    return { ok: true, draft: { uri } };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Saves a reviewed draft as a progress photo; returns its id. */
export function commitProgressPhoto(draft: PhotoDraft, meta: PhotoMeta): string {
  liveDrafts.delete(draft.uri);
  return addPhoto({ date: meta.date, uri: draft.uri, pose: meta.pose, weight_kg: meta.weightKg, notes: meta.notes?.trim() || null });
}

/** Deletes a draft that was not kept (retake, or a session left without saving). */
export function discardPhotoDraft(draft: PhotoDraft): void {
  liveDrafts.delete(draft.uri);
  if (!isBlobUri(draft.uri)) return;
  const key = blobIdOf(draft.uri);
  evict(key);
  void idbBlobs.delete(key).catch(() => undefined);
}

export async function addProgressPhoto(source: 'camera' | 'library', meta: PhotoMeta, hooks: { onPicked?: () => void } = {}): Promise<PickOutcome> {
  const r = await pickProgressPhoto(source, hooks);
  if (!r.ok) return r;
  try {
    return { ok: true, id: commitProgressPhoto(r.draft, meta) };
  } catch (e) {
    discardPhotoDraft(r.draft);
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Deletes images left behind by a session that was closed without saving (the tab was closed
 * mid-session): stored images that no progress photo refers to. Returns how many.
 */
export async function sweepPhotoDrafts(): Promise<number> {
  try {
    const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    // Older inline photos are moved to a blob named after their row id: keep those too.
    const refs = allPhotoRefs();
    const keep = new Set([...refs.map((r) => r.id), ...[...refs.map((r) => r.uri), ...liveDrafts].filter(isBlobUri).map(blobIdOf)]);
    let n = 0;
    for (const k of keys ?? []) {
      if (typeof k === 'string' && !keep.has(k)) {
        evict(k);
        await idbBlobs.delete(k);
        n++;
      }
    }
    return n;
  } catch {
    return 0;
  }
}

/** Deletes the database row and the stored image. */
export function removeProgressPhoto(id: string): void {
  const p = getPhoto(id);
  deletePhoto(id);
  if (p && isBlobUri(p.uri)) {
    const key = blobIdOf(p.uri);
    evict(key);
    void idbBlobs.delete(key).catch(() => undefined);
  }
}

/** Erases every stored photo image (used by "Delete all data"). */
export function deleteAllPhotoFiles(): void {
  for (const k of [...urls.keys()]) evict(k);
  void idbBlobs.clear().catch(() => undefined);
}

let migrating: Promise<{ migrated: number; failed: number; scrubbed: number }> | null = null;
/** Moves photos saved inline by older versions into the blob store (once; safe to call often). */
export function migrateLegacyPhotos(): Promise<{ migrated: number; failed: number; scrubbed: number }> {
  if (migrating) return migrating;
  if (!inlinePhotoCount()) return Promise.resolve({ migrated: 0, failed: 0, scrubbed: 0 });
  migrating = migrateInlinePhotos(idbBlobs, { vacuum: true }).finally(() => {
    migrating = null;
  });
  return migrating;
}
