/**
 * Image bytes for photo export and backups on the web: Blobs in the "forge-photos" IndexedDB
 * store (see photoStore.web.ts). Older rows may still hold an inline data: URI.
 */
import { uuid } from '@/core/ids';

import type { PhotoIO } from './photoBackup';
import { blobIdOf, blobUriFor, dataUriToBlob, isBlobUri } from './photoBlobs';
import { idbBlobs } from './photoStore.web';

async function blobOf(uri: string): Promise<Blob | null> {
  const inline = uri.startsWith('data:');
  if (isBlobUri(uri)) return idbBlobs.get(blobIdOf(uri)).catch(() => null);
  return inline ? dataUriToBlob(uri) : null;
}

export const photoIO: PhotoIO = {
  async read(uri) {
    const b = await blobOf(uri);
    return b ? new Uint8Array(await b.arrayBuffer()) : null;
  },
  async size(uri) {
    const b = await blobOf(uri);
    return b ? b.size : null;
  },
  async write(_id, bytes, mime) {
    const key = uuid();
    await idbBlobs.put(key, new Blob([bytes as BlobPart], { type: mime }));
    if (!(await idbBlobs.get(key))) throw new Error('The photo could not be stored (browser storage may be full).');
    return blobUriFor(key);
  },
};
