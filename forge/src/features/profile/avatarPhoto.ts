/**
 * Picks or takes a profile photo and shrinks it on the device to a 256 px centre square.
 * Web: a JPEG data URI of about 60 KB at most (kept in the profile row). Native: a JPEG in the
 * app's private documents folder (a local file URI). Nothing is uploaded.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { uuid } from '@/core/ids';

import { AVATAR_EDGE, centerSquare, fitsWebLimit } from './avatar';

const DIR = 'avatar';

export type AvatarPhotoOutcome = { ok: true; uri: string } | { ok: false; reason: 'canceled' | 'denied' | 'too_large' | 'error'; message?: string };

/** Picks (or takes) a photo and returns the stored avatar URI. */
export async function pickAvatarPhoto(source: 'camera' | 'library' = 'library'): Promise<AvatarPhotoOutcome> {
  try {
    if (Platform.OS !== 'web') {
      const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return { ok: false, reason: 'denied' };
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: Platform.OS !== 'web', aspect: [1, 1], exif: false };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return { ok: false, reason: 'canceled' };
    const asset = res.assets[0];
    const web = Platform.OS === 'web';
    // Web: try smaller and more compressed until the data URI fits; native keeps the first.
    const tries: [number, number][] = web
      ? [
          [AVATAR_EDGE, 0.7],
          [AVATAR_EDGE, 0.5],
          [192, 0.5],
          [128, 0.5],
        ]
      : [[AVATAR_EDGE, 0.8]];
    for (const [edge, compress] of tries) {
      const ctx = ImageManipulator.manipulate(asset.uri);
      if (asset.width && asset.height && asset.width !== asset.height) ctx.crop(centerSquare(asset.width, asset.height));
      ctx.resize({ width: edge, height: edge });
      const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress, base64: web });
      if (!web) return { ok: true, uri: persist(out.uri) };
      const data = (out.base64 ?? '').replace(/^data:[^,]+,/, '');
      if (!data) return { ok: false, reason: 'error', message: 'Could not read the photo' };
      const uri = `data:image/jpeg;base64,${data}`;
      if (fitsWebLimit(uri)) return { ok: true, uri };
    }
    return { ok: false, reason: 'too_large' };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

function avatarDir(): Directory {
  const d = new Directory(Paths.document, DIR);
  d.create({ intermediates: true, idempotent: true });
  return d;
}

/** Moves the manipulated image out of the cache into private documents. */
function persist(cacheUri: string): string {
  const dest = new File(avatarDir(), `${uuid()}.jpg`);
  new File(cacheUri).copySync(dest);
  return dest.uri;
}

/**
 * iOS moves the app container on updates, so a stored file URI can go stale; anything in our
 * folder is re-anchored to the current documents directory. Data URIs are returned as is.
 */
export function resolveAvatarUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (Platform.OS === 'web' || !uri.startsWith('file:')) return uri;
  const i = uri.indexOf(`/${DIR}/`);
  if (i < 0) return uri;
  try {
    return new File(Paths.document, DIR, uri.slice(i + DIR.length + 2)).uri;
  } catch {
    return uri;
  }
}

/** Deletes an avatar file this module stored (a replaced or discarded photo). */
export function discardAvatarFile(uri: string | null | undefined): void {
  if (!uri || Platform.OS === 'web' || !uri.startsWith('file:') || !uri.includes(`/${DIR}/`)) return;
  try {
    const f = new File(resolveAvatarUri(uri)!);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}
