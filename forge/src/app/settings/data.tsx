import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { parseWorkoutCsv, type ImportResult } from '@/core/data/importers';
import { dayKey, formatClock, formatDay, today } from '@/core/dates';
import { countOf, type WeightUnit } from '@/core/units';
import { wipeLocalCopies } from '@/db/open';
import { listPhotos } from '@/db/repos/body';
import { bodyCsv, deleteAllData, exportBackup, nutritionCsv, parseBackup, planImport, RESTORE_CATEGORIES, runImport, workoutsCsv, type Backup, type ImportPlan, type RestoreCategory, type RestoreMode } from '@/db/repos/backup';
import { backupPhotos, estimatePhotos, photoZip, restorePhotos, type PhotoEstimate } from '@/features/body/photoBackup';
import { photoIO } from '@/features/body/photoIO';
import { deleteAllPhotoFiles, removeProgressPhoto } from '@/features/body/photoStore';
import { lastBackupAt, recordBackup } from '@/features/app/notices';
import { restoreResult, undoMessage } from '@/features/settings/restoreBackup';
import { RestoreChoices } from '@/features/settings/RestoreBackupDetails';
import { changedSince, forgetSnapshot, restoreWithUndo, SNAPSHOT_KEY, snapshotInfo, undoRestore, type SafeRestoreOptions } from '@/features/settings/restoreSafety';
import { snapshotStore } from '@/features/settings/snapshotStore';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { pickTextFile, saveAndShare } from '@/services/files';
import { formatBytes } from '@/services/pwaEnv';
import { useAssistant } from '@/state/assistant';
import { useWorkout } from '@/state/workout';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { confirm, Segmented, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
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
  const undoInfo = useLive(() => snapshotInfo(), [], [`kv:${SNAPSHOT_KEY}`]);
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [categories, setCategories] = useState<RestoreCategory[]>([...RESTORE_CATEGORIES]);
  const [replaceStep, setReplaceStep] = useState(false);
  const [replaceText, setReplaceText] = useState('');
  const closePending = () => {
    setPending(null);
    setReplaceStep(false);
    setReplaceText('');
  };
  const when = (at: number) => `${formatDay(dayKey(at), 'long')} at ${formatClock(at)}`;

  const undo = async () => {
    const info = snapshotInfo();
    if (!info) return;
    const ok = await confirm({ title: 'Undo restore?', message: undoMessage(info, changedSince(info.at), when(info.at)), confirm: 'Undo restore', destructive: true });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await undoRestore(snapshotStore, removeProgressPhoto);
      toast(r.ok ? 'Restore undone. Your data is back as it was.' : r.message);
    } catch (e) {
      toast((e as Error).message || 'Could not undo. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  const photoCount = useLive(() => listPhotos().length, [], ['progress_photos']);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [estimate, setEstimate] = useState<PhotoEstimate | null>(null);
  useEffect(() => {
    if (!includePhotos) return setEstimate(null);
    let live = true;
    void estimatePhotos(photoIO, JSON.stringify(exportBackup()).length).then((e) => live && setEstimate(e));
    return () => {
      live = false;
    };
  }, [includePhotos, photoCount]);

  const exportFull = async () => {
    const b = exportBackup();
    if (!includePhotos) {
      if (await share(`forge-backup-${stamp}.json`, JSON.stringify(b), 'application/json')) recordBackup(b.exported_at);
      return;
    }
    if (estimate?.tooLarge) return toast('Too large with photos. Export photos separately instead.');
    setBusy(true);
    try {
      const { photos, missing } = await backupPhotos(photoIO);
      if (await share(`forge-backup-with-photos-${stamp}.json`, JSON.stringify({ ...b, photos }), 'application/json')) {
        recordBackup(b.exported_at);
        if (missing) toast(`${countOf(missing, 'photo')} couldn’t be found and ${missing === 1 ? 'was' : 'were'} left out`);
      }
    } finally {
      setBusy(false);
    }
  };

  const exportPhotos = async () => {
    setBusy(true);
    try {
      const r = await photoZip(photoIO);
      if (await share(`forge-photos-${stamp}.zip`, r.zip, 'application/zip')) {
        if (r.missing.length) toast(`${countOf(r.count, 'photo')} exported · ${r.missing.length} couldn’t be found`);
      }
    } finally {
      setBusy(false);
    }
  };

  const share = async (name: string, content: string | Uint8Array, mime: string): Promise<boolean> => {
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
      // Backups with photos can be large; the parser refuses anything over its own limit.
      const f = await pickTextFile(kind === 'backup' ? ['application/json', '*/*'] : undefined, kind === 'backup' ? 160 : 50);
      if (!f) return;
      if (kind === 'backup') {
        const b = parseBackup(f.text);
        if ('error' in b) return toast(b.error);
        setMode('merge');
        setCategories([...RESTORE_CATEGORIES]);
        setReplaceStep(false);
        setReplaceText('');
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

  const restore = async (b: Backup, name: string) => {
    const opts: SafeRestoreOptions = {
      mode,
      categories,
      file: name,
      store: snapshotStore,
      restorePhotos: b.photos?.length ? async (bk) => (await restorePhotos(bk.photos ?? [], photoIO)).added : undefined,
    };
    let out = await restoreWithUndo(b, opts);
    if (!out.ok && mode === 'merge' && out.reason !== 'save-failed') {
      const anyway = await confirm({
        title: 'Restore without undo?',
        message: `${out.message} You can still merge this backup, but it can’t be undone. Export a backup first if you’re not sure.`,
        confirm: 'Restore anyway',
      });
      if (!anyway) return;
      out = await restoreWithUndo(b, { ...opts, withoutUndo: true });
    }
    if (!out.ok) return toast(out.message);
    if (b.exported_at > 0) recordBackup(b.exported_at);
    closePending();
    toast(restoreResult(out.report, out.photos), out.undo ? { label: 'Undo', onPress: () => void undo() } : undefined);
  };

  const apply = async () => {
    if (!pending) return;
    if (pending.kind === 'backup' && mode === 'replace' && !replaceStep) return setReplaceStep(true);
    setBusy(true);
    try {
      if (pending.kind === 'backup') await restore(pending.backup, pending.name);
      else {
        const r = runImport(pending.plan, pending.result.format);
        toast(`Imported ${r.imported} workouts${r.createdExercises ? ` · ${r.createdExercises} new exercises` : ''}`);
        closePending();
      }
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
            subtitle={includePhotos ? 'Everything, with your progress photos. Restore it here or on another device.' : 'Everything except photos. Restore it here or on another device.'}
            subtitleLines={3}
            onPress={() => void exportFull()}
          />
          {photoCount > 0 && (
            <SwitchRow
              icon="images-outline"
              label="Include progress photos"
              value={includePhotos}
              onChange={setIncludePhotos}
              hint={
                !includePhotos
                  ? 'Off: photos stay only on this device.'
                  : !estimate
                    ? 'Working out the size…'
                    : estimate.tooLarge
                      ? 'Too large to restore with every photo. Use Export photos instead.'
                      : `${countOf(estimate.count, 'photo')}, about ${formatBytes(Math.ceil(estimate.bytes / 3) * 4)} more.${estimate.missing ? ` ${estimate.missing} can’t be found.` : ''} Anyone with the file can see them.`
              }
            />
          )}
          {photoCount > 0 && (
            <ListRow icon="images-outline" title="Progress photos (ZIP)" subtitle="The images, with a list of dates, poses and weights. They’re private: keep the file somewhere safe." subtitleLines={3} onPress={() => void exportPhotos()} />
          )}
          <ListRow
            icon="barbell-outline"
            title="Workouts (CSV)"
            subtitle={`Every completed set, weights in ${prefs.unit_weight}`}
            onPress={() => share(`forge-workouts-${stamp}.csv`, workoutsCsv(prefs.unit_weight), 'text/csv')}
          />
          <ListRow icon="nutrition-outline" title="Food log (CSV)" subtitle="Entries with calories and macros; estimates are marked" onPress={() => share(`forge-nutrition-${stamp}.csv`, nutritionCsv(), 'text/csv')} />
          <ListRow icon="body-outline" title="Body measurements (CSV)" onPress={() => share(`forge-body-${stamp}.csv`, bodyCsv(prefs.unit_weight), 'text/csv')} />
        </Group>
        <Text variant="small" tone="muted">
          Forge keeps your data on this device{prefs.sync_enabled ? ' and in your cloud copy' : ''}. Deleting the installed app, or clearing this site’s data in the browser, can delete all of it. Export a full backup now and then, and keep it somewhere safe.
        </Text>
      </InfoSection>

      <InfoSection icon="push-outline" iconColor={tone} title="Import">
        <Group>
          <ListRow icon="refresh-circle-outline" title="Restore a Forge backup" subtitle="See what changes first. Merge with what’s here, or replace everything" subtitleLines={3} onPress={() => pick('backup')} />
          {undoInfo && (
            <ListRow
              icon="arrow-undo-outline"
              title="Undo restore"
              subtitle={`You restored ${undoInfo.file} on ${when(undoInfo.at)}. Puts back what was here before.`}
              subtitleLines={3}
              onPress={() => void undo()}
            />
          )}
          {undoInfo && (
            <ListRow
              icon="checkmark-done-outline"
              title="Keep the restored data"
              subtitle="Deletes the undo copy to free space"
              onPress={async () => {
                if (!(await confirm({ title: 'Keep the restored data?', message: 'The copy from before the restore is deleted, so the restore can no longer be undone.', confirm: 'Keep restored data' }))) return;
                await forgetSnapshot(snapshotStore);
                toast('Undo copy deleted');
              }}
            />
          )}
          <ListRow icon="share-outline" title="Import a shared workout or plan" subtitle="From a .forge.json file or a pasted message. Added as a new copy." subtitleLines={3} onPress={() => router.push('/share/import')} />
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
        onClose={closePending}
        title={pending?.kind === 'backup' ? (replaceStep ? 'Replace everything?' : 'Restore backup?') : 'Import workouts?'}
        footer={
          pending?.kind === 'backup' ? (
            replaceStep ? (
              <Stack gap={space.sm}>
                <Button title="Replace everything" variant="danger" icon="swap-horizontal" loading={busy} disabled={replaceText.trim().toUpperCase() !== 'REPLACE'} onPress={() => void apply()} />
                <Button title="Back" variant="secondary" onPress={() => (setReplaceStep(false), setReplaceText(''))} />
              </Stack>
            ) : (
              <Button title={mode === 'replace' ? 'Continue' : 'Restore'} loading={busy} disabled={mode === 'merge' && !categories.length} onPress={() => void apply()} />
            )
          ) : (
            <Button
              title={`Import ${pending?.kind === 'workouts' ? pending.plan.newWorkouts : ''} workouts`}
              loading={busy}
              disabled={pending?.kind === 'workouts' && pending.plan.newWorkouts === 0}
              onPress={() => void apply()}
            />
          )
        }
      >
        {pending?.kind === 'backup' && !replaceStep && (
          <ErrorBoundary label="the preview of this backup">
            <RestoreChoices backup={pending.backup} name={pending.name} mode={mode} onMode={setMode} categories={categories} onCategories={setCategories} syncOn={prefs.sync_enabled} />
          </ErrorBoundary>
        )}
        {pending?.kind === 'backup' && replaceStep && (
          <Stack gap={space.sm}>
            <Text variant="body">Everything on this device is replaced by {pending.name}: workouts, plans, food log, body data and settings.</Text>
            <Text variant="small" tone="muted">
              A copy of what’s here now is saved first. Until you restore again, you can put it back with Undo restore in Export & import. Progress photos stay.
            </Text>
            <TextField label="Type REPLACE to confirm" value={replaceText} onChangeText={setReplaceText} autoCapitalize="characters" autoCorrect={false} />
          </Stack>
        )}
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
              void forgetSnapshot(snapshotStore); // the undo copy holds the same data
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
