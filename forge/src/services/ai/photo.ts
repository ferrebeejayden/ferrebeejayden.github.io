/**
 * Picks or takes a photo for the assistant (a meal or a nutrition label) and shrinks it so the
 * request stays small. The photo is sent with one message and is not saved by Forge.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { MAX_IMAGE_CHARS, type ProxyImage } from '@shared/aiTools';

const MAX_EDGE = 1024;

export type PhotoOutcome = { ok: true; image: ProxyImage } | { ok: false; reason: 'canceled' | 'denied' | 'too_large' | 'error'; message?: string };

export async function pickAssistantPhoto(source: 'camera' | 'library'): Promise<PhotoOutcome> {
  try {
    if (Platform.OS !== 'web') {
      const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return { ok: false, reason: 'denied' };
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return { ok: false, reason: 'canceled' };
    const asset = res.assets[0];
    const landscape = (asset.width ?? 0) >= (asset.height ?? 0);
    const ctx = ImageManipulator.manipulate(asset.uri);
    if (Math.max(asset.width ?? 0, asset.height ?? 0) > MAX_EDGE) ctx.resize(landscape ? { width: MAX_EDGE } : { height: MAX_EDGE });
    const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
    const data = (out.base64 ?? '').replace(/^data:[^,]+,/, '');
    if (!data) return { ok: false, reason: 'error', message: 'Could not read the photo' };
    if (data.length > MAX_IMAGE_CHARS) return { ok: false, reason: 'too_large' };
    return { ok: true, image: { media_type: 'image/jpeg', data } };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}
