/**
 * What the "Restore backup?" sheet shows before anything changes: the file, and a preview of
 * what a merge or a replace would do, per category. Nothing is written until the user confirms.
 */
import { useMemo } from 'react';

import { dayKey, formatDay } from '@/core/dates';
import { countOf } from '@/core/units';
import { backupSummary, CATEGORY_LABELS, previewRestore, RESTORE_CATEGORIES, type Backup, type RestoreCategory, type RestoreMode, type RestorePreview } from '@/db/repos/backup';
import { OptionList, Segmented } from '@/ui/inputs';
import { Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { categoryLine, newerNote } from './restoreBackup';

const CATEGORY_ICONS = { training: 'barbell-outline', nutrition: 'nutrition-outline', body: 'heart-outline', settings: 'person-circle-outline', progression: 'trophy-outline' } as const;

function FileLine({ backup, name }: { backup: Backup; name: string }) {
  const summary = useMemo(() => backupSummary(backup), [backup]);
  return (
    <Stack gap={space.xs}>
      <Text variant="small" tone="muted">
        {name} · made {summary.exportedAt > 0 ? formatDay(dayKey(summary.exportedAt), 'long') : 'on an unknown date'}
      </Text>
      <Text variant="body">
        {countOf(summary.workouts, 'workout')} · {countOf(summary.foodEntries, 'food entry', 'food entries')} · {countOf(summary.weighIns, 'weigh-in')}
        {summary.photos ? ` · ${countOf(summary.photos, 'photo')}` : ''} ({countOf(summary.rows, 'item')} in total)
      </Text>
    </Stack>
  );
}

/** Damaged rows, cleared values and duplicates, in plain words. */
function Problems({ preview }: { preview: RestorePreview }) {
  const invalid = preview.categories.reduce((n, c) => n + c.invalid, 0);
  const dups = preview.categories.reduce((n, c) => n + c.duplicates, 0);
  return (
    <>
      {dups > 0 && (
        <Text variant="small" tone="muted">
          {dups === 1 ? '1 item is' : `${dups.toLocaleString()} items are`} already on this device under another name and will be skipped
          {preview.duplicates.examples.length ? `: ${preview.duplicates.examples.slice(0, 3).join('; ')}` : ''}.
        </Text>
      )}
      {(invalid > 0 || preview.cleared > 0) && (
        <Text variant="small" tone="warning">
          {[invalid ? `${countOf(invalid, 'damaged item')} will be skipped` : '', preview.cleared ? `${countOf(preview.cleared, 'value')} that can’t be right will be left empty` : ''].filter(Boolean).join(', and ')}. Everything else is restored.
        </Text>
      )}
    </>
  );
}

/** Merge-only summary (first-run screen). */
export function RestoreBackupDetails({ backup, name }: { backup: Backup; name: string }) {
  const preview = useMemo(() => previewRestore(backup), [backup]);
  const newer = newerNote(preview.newer);
  return (
    <Stack gap={space.xs}>
      <FileLine backup={backup} name={name} />
      {newer ? (
        <Text variant="small" tone="warning">
          {newer}
        </Text>
      ) : null}
      <Problems preview={preview} />
      {preview.photos > 0 && (
        <Text variant="small" tone="muted">
          This file also has {countOf(preview.photos, 'progress photo')}. To add them, restore it again from Profile → Export & import.
        </Text>
      )}
      <Text variant="caption" tone="faint">
        Items you changed on this device after the backup was made are kept.
      </Text>
    </Stack>
  );
}

/** Mode and category choices with a live preview (Profile → Export & import). */
export function RestoreChoices({
  backup,
  name,
  mode,
  onMode,
  categories,
  onCategories,
  syncOn,
}: {
  backup: Backup;
  name: string;
  mode: RestoreMode;
  onMode: (m: RestoreMode) => void;
  categories: RestoreCategory[];
  onCategories: (c: RestoreCategory[]) => void;
  syncOn: boolean;
}) {
  // All categories are previewed so unticked ones still show what they hold.
  const { c } = useTheme();
  const preview = useMemo(() => previewRestore(backup, { mode }), [backup, mode]);
  const newer = mode === 'merge' ? newerNote(preview.newer) : null;
  return (
    <Stack gap={space.md}>
      <FileLine backup={backup} name={name} />
      <Segmented
        options={[
          { value: 'merge', label: 'Merge' },
          { value: 'replace', label: 'Replace everything' },
        ]}
        value={mode}
        onChange={onMode}
      />
      <Text variant="small" tone="muted">
        {mode === 'merge'
          ? 'Adds what’s new and updates older items. If an item changed in both places, the newer version wins. Nothing else here is removed.'
          : 'Clears your data on this device, then restores the file exactly as it is.'}
      </Text>
      {mode === 'merge' ? (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">What to restore</Text>
          <OptionList
            multi
            options={RESTORE_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c], icon: CATEGORY_ICONS[c], hint: categoryLine(preview.categories.find((p) => p.category === c)!, 'merge') }))}
            value={categories}
            onChange={(c) => onCategories(categories.includes(c) ? categories.filter((x) => x !== c) : [...categories, c])}
          />
        </Stack>
      ) : (
        <Card level={2}>
          <Stack gap={space.xs}>
            {preview.categories.map((p) => (
              <Text key={p.category} variant="small">
                <Text variant="smallStrong">{CATEGORY_LABELS[p.category]}: </Text>
                {categoryLine(p, 'replace')}
              </Text>
            ))}
          </Stack>
        </Card>
      )}
      {newer ? (
        <Text variant="small" tone="muted">
          {newer}
        </Text>
      ) : null}
      <Problems preview={preview} />
      {preview.photos > 0 && (
        <Text variant="small" tone="muted">
          {countOf(preview.photos, 'progress photo')} in the file will be added. Photos already on this device are kept.
        </Text>
      )}
      {mode === 'replace' && syncOn && (
        <Text variant="small" tone="warning">
          Backup & sync is on. Items in your cloud copy that aren’t in this file can come back at the next sync.
        </Text>
      )}
      <Row align="flex-start" gap={space.sm} accessible accessibilityLabel="You can undo this afterwards. A copy of what’s here now is saved first. Progress photos and assistant chats are never removed, and this device’s sync and assistant settings stay as they are.">
        <Icon name="shield-checkmark-outline" size={18} color={c.success} />
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="smallStrong">You can undo this afterwards</Text>
          <Text variant="caption" tone="muted">
            A copy of what’s here now is saved first. Progress photos and assistant chats are never removed, and this device’s sync and assistant settings stay as they are.
          </Text>
        </Stack>
      </Row>
    </Stack>
  );
}
