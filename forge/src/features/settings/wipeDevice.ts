/**
 * Erases everything personal from this device: the database (settings included), the workout in
 * progress and its crash-safety copies, assistant chats, progress photo files, the restore undo copy
 * and the pre-update safety copies. Used by Profile › Data › Delete everything and by Account ›
 * "Sign out and remove data", so both leave nothing behind for the next person. A sync round still
 * running is stopped first, so it can't write anything back.
 */
import { wipeLocalCopies } from '@/db/open';
import { deleteAllData } from '@/db/repos/backup';
import { deleteAllPhotoFiles } from '@/features/body/photoStore';
import { forgetSnapshot } from '@/features/settings/restoreSafety';
import { snapshotStore } from '@/features/settings/snapshotStore';
import { cancelSync } from '@/services/sync';
import { useAssistant } from '@/state/assistant';
import { useWorkout } from '@/state/workout';

export async function wipeDevice(): Promise<void> {
  await cancelSync();
  // discard() also clears the crash-safety mirrors and the rest timer; clearing only memory let
  // the in-progress workout come back on the next start.
  useWorkout.getState().discard();
  useAssistant.getState().clear();
  deleteAllData();
  deleteAllPhotoFiles();
  await forgetSnapshot(snapshotStore).catch(() => undefined); // the undo copy holds the same data
  void wipeLocalCopies(); // pre-update safety copies + free pages of the stored file
}
