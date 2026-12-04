/**
 * Progress photos live only on this device: picked/captured images are copied into the app's
 * private documents folder (never the camera roll, never uploaded). The web build uses
 * photoStore.web.ts instead (Blobs in a separate IndexedDB store); both export the same API.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { uuid } from '@/core/ids';
import { addPhoto, deletePhoto, getPhoto, type PhotoPose } from '@/db/repos/body';

const DIR = 'progress-photos';
const QUALITY = 0.8;

export type PickOutcome = { ok: true; id: string } | { ok: false; reason: 'canceled' | 'denied' | 'error'; message?: string };

/** Shown on the photos screen. */
export const PHOTO_PRIVACY_TEXT = 'They’re kept in Forge’s private storage — not your camera roll — and are never uploaded, synced or included in backups. Deleting a photo here removes the file.';

/** Image source for a stored photo URI (a hook on web, where blobs load asynchronously). */
export function usePhotoSource(uri: string | null | undefined): string | null {
  return uri ? resolvePhotoUri(uri) : null;
}

/** Web-only migration of older inline photos; nothing to do on native. */
export async function migrateLegacyPhotos(): Promise<{ migrated: number; failed: number; scrubbed: number }> {
  return { migrated: 0, failed: 0, scrubbed: 0 };
}

function photoDir(): Directory {
  const d = new Directory(Paths.document, DIR);
  d.create({ intermediates: true, idempotent: true });
  return d;
}

/**
 * iOS moves the app container on updates, so absolute file URIs can go stale. Anything inside our
 * folder is re-anchored to the current documents directory.
 */
export function resolvePhotoUri(uri: string): string {
  if (Platform.OS === 'web' || !uri.startsWith('file:')) return uri;
  const i = uri.indexOf(`/${DIR}/`);
  if (i < 0) return uri;
  try {
    return new File(Paths.document, DIR, uri.slice(i + DIR.length + 2)).uri;
  } catch {
    return uri;
  }
}

async function permission(source: 'camera' | 'library'): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  const r = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  return r.granted;
}

/** Copies a picked asset into app storage and returns the stored URI. */
function persist(asset: ImagePicker.ImagePickerAsset): string {
  if (Platform.OS === 'web') {
    if (asset.base64) return `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}`;
    return asset.uri; // already a data: or blob: URI from the browser picker
  }
  const ext = (asset.fileName?.split('.').pop() || asset.uri.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const dest = new File(photoDir(), `${uuid()}.${ext}`);
  new File(asset.uri).copySync(dest);
  return dest.uri;
}

/** Capture or pick a photo, copy it into app storage and save it as a progress photo. */
export async function addProgressPhoto(source: 'camera' | 'library', meta: { date: string; pose: PhotoPose; weightKg: number | null; notes?: string | null }, hooks: { onPicked?: () => void } = {}): Promise<PickOutcome> {
  try {
    if (!(await permission(source))) return { ok: false, reason: 'denied' };
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: QUALITY, allowsEditing: false, base64: Platform.OS === 'web', exif: false };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return { ok: false, reason: 'canceled' };
    hooks.onPicked?.();
    const uri = persist(res.assets[0]);
    const id = addPhoto({ date: meta.date, uri, pose: meta.pose, weight_kg: meta.weightKg, notes: meta.notes?.trim() || null });
    return { ok: true, id };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Deletes the database row and the image file. */
export function removeProgressPhoto(id: string): void {
  const p = getPhoto(id);
  deletePhoto(id);
  if (!p || Platform.OS === 'web' || !p.uri.startsWith('file:')) return;
  try {
    const f = new File(resolvePhotoUri(p.uri));
    if (f.exists) f.delete();
  } catch {
    // The row is gone either way; a leftover file is harmless.
  }
}

export const PICK_MESSAGES: Record<'denied' | 'error', string> = {
  denied: 'Forge needs access to take or choose photos. You can allow it in system settings.',
  error: 'Could not save that photo.',
};

/** Erases every stored progress-photo file (used by "Delete all data"). */
export function deleteAllPhotoFiles(): void {
  if (Platform.OS === 'web') return;
  try {
    const d = new Directory(Paths.document, DIR);
    if (d.exists) d.delete();
  } catch {
    // Nothing to delete.
  }
}
