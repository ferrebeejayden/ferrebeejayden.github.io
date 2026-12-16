/**
 * Where the "Undo restore" copy is kept on native: one JSON file in the app's private documents
 * folder. Only the latest copy is kept. The web build uses snapshotStore.web.ts (IndexedDB).
 */
import { File, Paths } from 'expo-file-system';

import type { SnapshotStore } from './restoreSafety';

const NAME = 'restore-snapshot.json';

const file = () => new File(Paths.document, NAME);

export const snapshotStore: SnapshotStore = {
  async save(text) {
    const f = file();
    if (f.exists) f.delete();
    f.create();
    f.write(text);
  },
  async load() {
    const f = file();
    return f.exists ? f.text() : null;
  },
  async clear() {
    const f = file();
    if (f.exists) f.delete();
  },
  async freeBytes() {
    try {
      return Paths.availableDiskSpace;
    } catch {
      return null;
    }
  },
};
