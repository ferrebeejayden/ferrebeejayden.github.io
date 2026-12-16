/**
 * Image bytes for photo export and backups on iOS and Android: files in the app's private
 * progress-photos folder (see photoStore.ts). The web build uses photoIO.web.ts.
 */
import { Directory, File, Paths } from 'expo-file-system';

import type { PhotoIO } from './photoBackup';
import { resolvePhotoUri } from './photoStore';

const DIR = 'progress-photos';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

function fileFor(uri: string): File | null {
  if (!uri.startsWith('file:')) return null;
  try {
    const f = new File(resolvePhotoUri(uri));
    return f.exists ? f : null;
  } catch {
    return null;
  }
}

export const photoIO: PhotoIO = {
  async read(uri) {
    const f = fileFor(uri);
    return f ? f.bytes() : null;
  },
  async size(uri) {
    const f = fileFor(uri);
    return f ? (f.size ?? null) : null;
  },
  async write(id, bytes, mime) {
    const dir = new Directory(Paths.document, DIR);
    dir.create({ intermediates: true, idempotent: true });
    const f = new File(dir, `${id.replace(/[^\w-]/g, '')}.${EXT[mime]}`);
    if (f.exists) f.delete();
    f.create();
    f.write(bytes);
    return f.uri;
  },
};
