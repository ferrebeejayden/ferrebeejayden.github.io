/**
 * Saving exports and reading imports. On native, exports are written to the cache folder and
 * handed to the system share sheet (Files, AirDrop, Drive, email…). On web, the browser downloads
 * them. Nothing is uploaded by Forge.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

function isAppleTouch(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export async function saveAndShare(filename: string, content: string, mimeType: string): Promise<'shared' | 'downloaded' | 'saved'> {
  if (Platform.OS === 'web') {
    const blob = new Blob([content], { type: mimeType });
    // iPhone/iPad: the share sheet ("Save to Files") is more dependable than a download,
    // especially in the installed app. Cancelling it throws, so nothing is reported as saved.
    if (isAppleTouch() && typeof navigator.canShare === 'function') {
      const file = new globalThis.File([blob], filename, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: filename });
          return 'shared';
        } catch (e) {
          if ((e as Error)?.name === 'AbortError') throw new Error('Not saved: the share sheet was closed.');
          // Not allowed here (e.g. no recent tap): fall back to a download.
        }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  }
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: filename, UTI: mimeType === 'application/json' ? 'public.json' : 'public.comma-separated-values-text' });
    return 'shared';
  }
  return 'saved';
}

/** Lets the user pick a text file (JSON or CSV). Returns null when cancelled. */
export async function pickTextFile(types: string[] = ['application/json', 'text/csv', 'text/comma-separated-values', 'text/plain', '*/*']): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  if (asset.size != null && asset.size > 50 * 1024 * 1024) throw new Error('That file is larger than 50 MB.');
  let text: string;
  if (Platform.OS === 'web') text = asset.file ? await asset.file.text() : await (await fetch(asset.uri)).text();
  else text = await new File(asset.uri).text();
  return { name: asset.name, text };
}
