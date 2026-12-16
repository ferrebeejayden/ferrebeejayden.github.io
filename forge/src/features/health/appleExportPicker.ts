/**
 * Choosing an Apple Health export (HH-16). Web only: the browser hands over the File itself, which
 * core/health/appleExport reads in chunks; nothing is read up front, copied or uploaded. (Reading
 * it as text, as pickTextFile does, would hold a file of hundreds of MB in memory at once.)
 */
import * as DocumentPicker from 'expo-document-picker';
import { Platform } from 'react-native';

export async function pickAppleExport(): Promise<{ name: string; size: number; file: Blob } | null> {
  if (Platform.OS !== 'web') throw new Error('On iPhone, connect Apple Health under Health connections instead.');
  const res = await DocumentPicker.getDocumentAsync({ type: ['.zip', '.xml', 'application/zip', 'application/x-zip-compressed', 'application/xml', 'text/xml'], multiple: false, base64: false });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  if (!a.file) throw new Error('Could not open that file.');
  // The picker made an object URL we don't use.
  if (a.uri?.startsWith('blob:')) URL.revokeObjectURL(a.uri);
  return { name: a.name, size: a.file.size, file: a.file };
}
