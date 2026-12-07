/**
 * Picks or takes the user's own photo for a custom exercise (their machine, their setup) and
 * shrinks it on the device to a small JPEG data URL. Nothing is uploaded; photos.ts stores it.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { MAX_EXERCISE_PHOTO_CHARS } from './photos';

/** Longest edge of the stored photo; enough for the detail hero on a phone. */
export const EXERCISE_PHOTO_EDGE = 480;

export type ExercisePhotoOutcome = { ok: true; uri: string } | { ok: false; reason: 'canceled' | 'denied' | 'too_large' | 'error'; message?: string };

/** Picks (or takes) a photo and returns it as a compressed JPEG data URL. */
export async function pickExercisePhoto(source: 'camera' | 'library' = 'library'): Promise<ExercisePhotoOutcome> {
  try {
    if (Platform.OS !== 'web') {
      const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return { ok: false, reason: 'denied' };
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: Platform.OS !== 'web', aspect: [1, 1], exif: false };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return { ok: false, reason: 'canceled' };
    const asset = res.assets[0];
    const landscape = (asset.width ?? 0) >= (asset.height ?? 0);
    const ctx = ImageManipulator.manipulate(asset.uri);
    if (!asset.width || Math.max(asset.width, asset.height ?? 0) > EXERCISE_PHOTO_EDGE) ctx.resize(landscape ? { width: EXERCISE_PHOTO_EDGE } : { height: EXERCISE_PHOTO_EDGE });
    const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
    const data = (out.base64 ?? '').replace(/^data:[^,]+,/, '');
    if (!data) return { ok: false, reason: 'error', message: 'Could not read the photo' };
    const uri = `data:image/jpeg;base64,${data}`;
    if (uri.length > MAX_EXERCISE_PHOTO_CHARS) return { ok: false, reason: 'too_large' };
    return { ok: true, uri };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}
