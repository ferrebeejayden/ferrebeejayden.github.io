/** What the "Restore backup?" sheet shows before anything changes. */
import { useMemo } from 'react';

import { dayKey, formatDay } from '@/core/dates';
import { backupSummary, newerOnDevice, type Backup } from '@/db/repos/backup';
import { Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { newerNote } from './restoreBackup';

export function RestoreBackupDetails({ backup, name }: { backup: Backup; name: string }) {
  const summary = useMemo(() => backupSummary(backup), [backup]);
  const newer = useMemo(() => newerNote(newerOnDevice(backup)), [backup]);
  return (
    <Stack gap={space.xs}>
      <Text variant="small" tone="muted">
        {name} · made {formatDay(dayKey(summary.exportedAt), 'long')}
      </Text>
      <Text variant="body">
        {summary.workouts} workouts · {summary.foodEntries} food entries · {summary.weighIns} weigh-ins ({summary.rows.toLocaleString()} items in total)
      </Text>
      {newer ? (
        <Text variant="small" tone="warning">
          {newer}
        </Text>
      ) : null}
      <Text variant="caption" tone="faint">
        Items you changed on this device after the backup was made are kept.
      </Text>
    </Stack>
  );
}
