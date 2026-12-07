/**
 * Turns the share card SVG into a PNG and hands it to the system share sheet. Nothing leaves
 * the device except through the share sheet the user opens.
 *
 *  - Web: the SVG is drawn onto a canvas and saved as PNG. Browsers with the Web Share API
 *    and file sharing (iOS Safari, Android Chrome) get the share sheet; others download it.
 *    The PNG is prepared ahead of the tap so the share call keeps the user's gesture.
 *  - Native: react-native-svg renders the PNG (`toDataURL`), expo-file-system writes it to the
 *    cache folder and expo-sharing opens the share sheet. If that fails, callers fall back to
 *    sharing the card as text.
 */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { ShareOutcome } from '@/services/share';

import { SHARE_CARD_SIZE } from './shareCard';

/** A PNG ready to share: a File on the web, a base64 string on native. */
export type PreparedImage = { kind: 'web'; file: globalThis.File } | { kind: 'native'; base64: string };

/** Web only: rasterises an SVG document to a PNG file. */
export async function svgToPngFile(svg: string, filename: string): Promise<globalThis.File> {
  const { width, height } = SHARE_CARD_SIZE;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not draw the image'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not draw the image');
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not draw the image');
    return new globalThis.File([blob], filename, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(file: globalThis.File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Shares a prepared PNG. Returns how it went; 'failed' means the caller should offer text. */
export async function shareImage(img: PreparedImage, opts: { title: string; filename: string }): Promise<ShareOutcome> {
  if (img.kind === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav?.share && typeof nav.canShare === 'function' && nav.canShare({ files: [img.file] })) {
      try {
        await nav.share({ files: [img.file], title: opts.title });
        return 'shared';
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
        // Not allowed here (e.g. the gesture expired): fall back to a download.
      }
    }
    try {
      download(img.file);
      return 'downloaded';
    } catch {
      return 'failed';
    }
  }
  try {
    if (!(await Sharing.isAvailableAsync())) return 'failed';
    const file = new File(Paths.cache, opts.filename);
    if (file.exists) file.delete();
    file.create();
    await file.write(img.base64, { encoding: 'base64' });
    await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: opts.title });
    return 'shared';
  } catch {
    return 'failed';
  }
}

/** Native: asks a rendered react-native-svg `Svg` for a PNG of the card. */
export function nativePngFromSvgRef(ref: { toDataURL?: (cb: (base64: string) => void, options?: object) => void } | null, timeoutMs = 4000): Promise<string | null> {
  if (Platform.OS === 'web' || !ref?.toDataURL) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      ref.toDataURL!(
        (base64) => {
          clearTimeout(timer);
          resolve(base64 ? base64.replace(/^data:[^,]+,/, '') : null);
        },
        { width: SHARE_CARD_SIZE.width, height: SHARE_CARD_SIZE.height },
      );
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** "forge-push-a-2026-12-07.png" */
export function shareFilename(name: string, date: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'workout';
  return `forge-${slug}-${date}.png`;
}
