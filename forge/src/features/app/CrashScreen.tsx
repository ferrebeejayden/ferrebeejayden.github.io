/**
 * Shown by the root layout's error boundary when a screen throws while rendering, instead of a
 * blank page. It works without the app's providers (dialogs and toasts are not mounted here):
 * try again, reload, save a copy of the data, undo the last restore, or report the problem.
 * It uses the saved theme when it can be read, else the system light/dark setting; if even that
 * fails, it renders with the built-in dark theme.
 */
import { useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';

import { hasDb } from '@/db/driver';
import { readRawDatabase } from '@/db/open';
import { exportBackup } from '@/db/repos/backup';
import { getPreferences } from '@/db/repos/settings';
import { removeProgressPhoto } from '@/features/body/photoStore';
import { snapshotInfo, undoRestore } from '@/features/settings/restoreSafety';
import { snapshotStore } from '@/features/settings/snapshotStore';
import { saveAndShare } from '@/services/files';
import { shareMessage, shareText } from '@/services/share';
import { ErrorBoundary, toError } from '@/ui/ErrorBoundary';
import { Button, Icon, Stack, Text } from '@/ui/primitives';
import { ThemeProvider, useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { crashIssueUrl, crashReportText, crashSummary } from './crashReport';
import { diagnostics } from './diagnostics';

const stamp = () => new Date().toISOString().slice(0, 10);

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

type CrashProps = { error: unknown; retry: () => void };

export function CrashScreen(props: CrashProps) {
  const p = safe(() => (hasDb() ? getPreferences() : null), null);
  return (
    <ErrorBoundary fallback={() => <CrashBody {...props} />}>
      <ThemeProvider pref={p?.theme ?? 'system'} accent={p?.accent ?? 'theme'} customAccent={p?.custom_accent ?? null} textScale={p?.text_scale ?? 1} appearance={p?.appearance}>
        <CrashBody {...props} />
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function CrashBody({ error: raw, retry }: CrashProps) {
  const { c } = useTheme();
  const error = toError(raw);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const undo = safe(() => (hasDb() ? snapshotInfo() : null), null);
  const diag = () => safe(() => diagnostics(), ['Diagnostics unavailable']);

  const run = async (key: string, fn: () => Promise<string | null>) => {
    setBusy(key);
    try {
      setNote(await fn());
    } catch (e) {
      setNote(toError(e).message || 'That didn’t work.');
    } finally {
      setBusy(null);
    }
  };

  const exportData = () =>
    run('export', async () => {
      if (hasDb()) {
        const r = await saveAndShare(`forge-backup-${stamp()}.json`, JSON.stringify(exportBackup()), 'application/json');
        return r === 'shared' ? 'Backup shared.' : 'Backup saved. Keep this file: it holds all of your Forge data except photos.';
      }
      const bytes = Platform.OS === 'web' ? await readRawDatabase().catch(() => null) : null;
      if (!bytes) return 'No saved data was found to export.';
      await saveAndShare(`forge-${stamp()}.sqlite`, bytes, 'application/vnd.sqlite3');
      return 'Database copy saved.';
    });

  const undoRestoreNow = () =>
    run('undo', async () => {
      const r = await undoRestore(snapshotStore, removeProgressPhoto);
      setConfirmUndo(false);
      return r.ok ? 'Restore undone. Try again to continue.' : r.message;
    });

  const copyDetails = () =>
    run('copy', async () => {
      const r = crashReportText(error, diag());
      return shareMessage(await shareText({ title: r.title, message: `${r.title}\n\n${r.body}` })) ?? null;
    });

  const report = () =>
    run('report', async () => {
      await Linking.openURL(crashIssueUrl(error, diag()));
      return null;
    });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
      <Stack gap={space.lg} style={{ width: '100%', maxWidth: 440 }}>
        <Stack gap={space.md} style={{ alignItems: 'center' }}>
          <View style={{ width: 56, height: 56, borderRadius: radius.lg, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="alert-circle-outline" size={28} color={c.accent} />
          </View>
          <Text variant="h1" center accessibilityRole="header">
            Something went wrong
          </Text>
          <Text tone="muted" center>
            Forge hit a problem showing this screen. Your saved data hasn’t been changed.
          </Text>
        </Stack>
        <View style={{ backgroundColor: c.surface2, borderRadius: radius.md, padding: space.md }}>
          <Text variant="caption" tone="muted" numberOfLines={4} selectable>
            {crashSummary(error).split('\n')[0]}
          </Text>
        </View>
        <Stack gap={space.sm}>
          <Button title="Try again" icon="refresh" full onPress={retry} />
          {Platform.OS === 'web' && <Button title="Reload Forge" icon="reload-outline" variant="secondary" full onPress={() => window.location.reload()} />}
          <Button title="Export my data" icon="download-outline" variant="secondary" full loading={busy === 'export'} onPress={() => void exportData()} />
          {undo &&
            (confirmUndo ? (
              <Stack gap={space.xs}>
                <Text variant="small" tone="warning">
                  This puts back your data as it was before you restored {undo.file}. Anything added since then is lost.
                </Text>
                <Button title="Yes, undo the restore" icon="arrow-undo-outline" variant="danger" full loading={busy === 'undo'} onPress={() => void undoRestoreNow()} />
                <Button title="Cancel" variant="ghost" full onPress={() => setConfirmUndo(false)} />
              </Stack>
            ) : (
              <Button title="Undo last restore" icon="arrow-undo-outline" variant="secondary" full onPress={() => setConfirmUndo(true)} accessibilityHint="Puts back your data as it was before the last backup restore" />
            ))}
          <Button title="Report the problem" icon="logo-github" variant="secondary" full loading={busy === 'report'} onPress={() => void report()} accessibilityHint="Opens a pre-filled public GitHub issue you can check before posting" />
          <Button title="Copy problem details" icon="copy-outline" variant="ghost" full loading={busy === 'copy'} onPress={() => void copyDetails()} />
        </Stack>
        {note && (
          <Text variant="small" center accessibilityLiveRegion="polite">
            {note}
          </Text>
        )}
        <Text variant="caption" tone="faint" center>
          Reports open a public GitHub issue that you can read before posting. They hold the app version, device type and this error, never your workouts, food or body data.
        </Text>
      </Stack>
    </ScrollView>
  );
}
