import { router } from 'expo-router';
import { useState } from 'react';

import { parseWorkoutCsv, type ImportResult } from '@/core/data/importers';
import { dayKey, formatDay, today } from '@/core/dates';
import { countOf, type WeightUnit } from '@/core/units';
import { wipeLocalCopies } from '@/db/open';
import { bodyCsv, deleteAllData, exportBackup, nutritionCsv, parseBackup, planImport, restoreBackup, runImport, workoutsCsv, type Backup, type ImportPlan } from '@/db/repos/backup';
import { deleteAllPhotoFiles } from '@/features/body/photoStore';
import { lastBackupAt, recordBackup } from '@/features/app/notices';
import { RestoreBackupDetails } from '@/features/settings/RestoreBackupDetails';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { pickTextFile, saveAndShare } from '@/services/files';
import { useAssistant } from '@/state/assistant';
import { useWorkout } from '@/state/workout';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Pending = { kind: 'backup'; backup: Backup; name: string } | { kind: 'workouts'; result: ImportResult; plan: ImportPlan; name: string } | null;

export default function DataSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'success');
  const prefs = usePrefs();
  const [unit, setUnit] = useState<WeightUnit>(prefs.unit_weight);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const stamp = today();
  const lastBackup = useLive(() => lastBackupAt(), [], ['kv:backup.lastAt']);

  const share = async (name: string, content: string, mime: string): Promise<boolean> => {
    try {
      const r = await saveAndShare(name, content, mime);
      if (r !== 'shared') toast(r === 'downloaded' ? `Downloaded ${name}` : `Saved ${name}`);
      return true;
    } catch (e) {
      toast((e as Error).message || 'Export failed');
      return false;
    }
  };

  const pick = async (kind: 'backup' | 'workouts') => {
    try {
      const f = await pickTextFile(kind === 'backup' ? ['application/json', '*/*'] : undefined);
      if (!f) return;
      if (kind === 'backup') {
        const b = parseBackup(f.text);
        if ('error' in b) return toast(b.error);
        setPending({ kind, backup: b, name: f.name });
      } else {
        const r = parseWorkoutCsv(f.text, { weightUnit: unit, distanceUnit: prefs.unit_distance });
        if ('error' in r) return toast(r.error);
        if (!r.workouts.length) return toast('No workouts found in that file.');
        setPending({ kind, result: r, plan: planImport(r.workouts), name: f.name });
      }
    } catch (e) {
      toast((e as Error).message || 'Could not read that file');
    }
  };

  const apply = () => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === 'backup') {
        const r = restoreBackup(pending.backup);
        if (pending.backup.exported_at > 0) recordBackup(pending.backup.exported_at);
        toast(`Restored ${r.written} items${r.skipped ? ` · ${r.skipped} already up to date` : ''}`);
      } else {
        const r = runImport(pending.plan, pending.result.format);
        toast(`Imported ${r.imported} workouts${r.createdExercises ? ` · ${r.createdExercises} new exercises` : ''}`);
      }
      setPending(null);
    } catch (e) {
      toast((e as Error).message || 'Import failed. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Export & import" subtitle="Backups, spreadsheets and moving from another app">
      <InfoSection
        icon="download-outline"
        iconColor={tone}
        title="Export"
        hint={`Your data, in open formats. Files are created on this device and shared only where you choose. Last full backup: ${lastBackup ? formatDay(dayKey(new Date(lastBackup)), 'long') : 'never'}.`}
      >
        <Group>
          <ListRow
            icon="archive-outline"
            title="Full backup (JSON)"
            subtitle="Everything except photos. Restore it here or on another device."
            subtitleLines={3}
            onPress={async () => {
              const b = exportBackup();
              if (await share(`forge-backup-${stamp}.json`, JSON.stringify(b), 'application/json')) recordBackup(b.exported_at);
            }}
          />
          <ListRow
            icon="barbell-outline"
            title="Workouts (CSV)"
            subtitle={`Every completed set, weights in ${prefs.unit_weight}`}
            onPress={() => share(`forge-workouts-${stamp}.csv`, workoutsCsv(prefs.unit_weight), 'text/csv')}
          />
          <ListRow icon="nutrition-outline" title="Food log (CSV)" subtitle="Entries with calories and macros; estimates are marked" onPress={() => share(`forge-nutrition-${stamp}.csv`, nutritionCsv(), 'text/csv')} />
          <ListRow icon="body-outline" title="Body measurements (CSV)" onPress={() => share(`forge-body-${stamp}.csv`, bodyCsv(prefs.unit_weight), 'text/csv')} />
        </Group>
      </InfoSection>

      <InfoSection icon="push-outline" iconColor={tone} title="Import">
        <Group>
          <ListRow icon="refresh-circle-outline" title="Restore a Forge backup" subtitle="Merges with what’s here; the newest version of each item wins" subtitleLines={3} onPress={() => pick('backup')} />
          <ListRow icon="swap-horizontal-outline" title="Import workouts from Strong or Hevy" subtitle="CSV export from the other app (Settings → Export data)" onPress={() => pick('workouts')} />
        </Group>
        <Text variant="smallStrong">Weight unit in the file</Text>
        <Segmented
          options={[
            { value: 'kg', label: 'kg' },
            { value: 'lb', label: 'lb' },
          ]}
          value={unit}
          onChange={setUnit}
        />
        <Text variant="caption" tone="faint">
          Used for Strong files, which don’t record the unit. Hevy and Forge files say which unit they use. Importing the same file twice won’t create duplicates.
        </Text>
      </InfoSection>

      <InfoSection icon="trash-outline" iconColor={tone} title="Delete">
        <Button title="Delete all data on this device" variant="danger" icon="trash-outline" onPress={() => setDeleting(true)} />
        <Text variant="caption" tone="faint">
          To delete your cloud copy too, use Backup & sync first.
        </Text>
      </InfoSection>

      <Sheet
        visible={!!pending}
        onClose={() => setPending(null)}
        title={pending?.kind === 'backup' ? 'Restore backup?' : 'Import workouts?'}
        footer={
          <Button
            title={pending?.kind === 'backup' ? 'Restore' : `Import ${pending?.kind === 'workouts' ? pending.plan.newWorkouts : ''} workouts`}
            loading={busy}
            disabled={pending?.kind === 'workouts' && pending.plan.newWorkouts === 0}
            onPress={apply}
          />
        }
      >
        {pending?.kind === 'backup' && <RestoreBackupDetails backup={pending.backup} name={pending.name} />}
        {pending?.kind === 'workouts' && (
          <Stack gap={space.xs}>
            <Text variant="small" tone="muted">
              {pending.name} · {pending.result.format === 'strong' ? 'Strong' : pending.result.format === 'hevy' ? 'Hevy' : 'Forge'} export
            </Text>
            <Text variant="body">
              {countOf(pending.plan.workouts.length, 'workout')} found, {formatDay(dayKey(pending.plan.workouts[0].startedAt), 'short')} –{' '}
              {formatDay(dayKey(pending.plan.workouts[pending.plan.workouts.length - 1].startedAt), 'short')}
              {pending.plan.duplicates ? ` · ${pending.plan.duplicates} already imported` : ''}
            </Text>
            <Text variant="small" tone="muted">
              {pending.plan.matched.size} exercises matched to the library
              {pending.plan.unmatched.length
                ? `; ${pending.plan.unmatched.length} will be added as custom exercises: ${pending.plan.unmatched.slice(0, 8).join(', ')}${pending.plan.unmatched.length > 8 ? '…' : ''}`
                : '.'}
            </Text>
            {pending.result.skippedRows > 0 && (
              <Text variant="caption" tone="faint">
                {pending.result.skippedRows} rows without set data were skipped.
              </Text>
            )}
            {pending.result.warnings.map((w) => (
              <Text key={w} variant="caption" tone="warning">
                {w}
              </Text>
            ))}
            {[...pending.plan.matched.entries()].slice(0, 12).map(([from, to]) => (
              <Text key={from} variant="caption" tone="faint">
                {from} → {to.name}
              </Text>
            ))}
          </Stack>
        )}
      </Sheet>

      <Sheet
        visible={deleting}
        onClose={() => (setDeleting(false), setConfirmText(''))}
        title="Delete all data?"
        footer={
          <Button
            title="Delete everything"
            variant="danger"
            disabled={confirmText.trim().toUpperCase() !== 'DELETE'}
            onPress={async () => {
              if (!(await confirm({ title: 'This cannot be undone', message: 'Workouts, food log, body data, settings and everything else on this device will be erased.', confirm: 'Delete', destructive: true }))) return;
              // discard() also clears the crash-safety mirrors and the rest timer; clearing only
              // memory let the in-progress workout come back on the next start.
              useWorkout.getState().discard();
              useAssistant.getState().clear();
              deleteAllData();
              deleteAllPhotoFiles();
              void wipeLocalCopies(); // pre-update safety copies + free pages of the stored file
              setDeleting(false);
              toast('All data deleted');
              router.replace('/onboarding');
            }}
          />
        }
      >
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Workout history, saved workouts, training plans, food log, body measurements, progress photos, sleep, habits and settings on this device will be erased. Export a backup first if you might want it later.
          </Text>
          <TextField label="Type DELETE to confirm" value={confirmText} onChangeText={setConfirmText} autoCapitalize="characters" />
        </Stack>
      </Sheet>
    </Screen>
  );
}
