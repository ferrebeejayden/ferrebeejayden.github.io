/**
 * Full-screen states shown by the root layout before the app can run:
 *   - another tab/window is the active writer (this one waits, or was paused);
 *   - the database could not be opened or updated (with a raw-data download as escape hatch).
 */
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { readRawDatabase } from '@/db/open';
import { useWriterState } from '@/db/persistence';
import { writerLock } from '@/db/writerLock';
import { Button, Icon, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

function Frame({ icon, title, children }: { icon: Parameters<typeof Icon>[0]['name']; title: string; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: space.xxl }}>
      <Stack gap={space.lg} style={{ width: '100%', maxWidth: 420, alignItems: 'center' }}>
        <View style={{ width: 56, height: 56, borderRadius: radius.lg, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={28} color={c.accent} />
        </View>
        <Text variant="h1" center accessibilityRole="header">
          {title}
        </Text>
        {children}
      </Stack>
    </View>
  );
}

/** Shown while another tab holds the database ('waiting') or after this tab handed it over ('lost'). */
export function OtherTabScreen() {
  const w = useWriterState();
  const [busy, setBusy] = useState(false);
  const lost = w.status === 'lost';

  // A paused tab's in-memory data is stale: if it becomes the writer again, start fresh.
  useEffect(() => {
    if (lost) return writerLock().subscribe((s) => s.status === 'active' && window.location.reload());
  }, [lost]);

  const takeOver = async () => {
    setBusy(true);
    const r = await writerLock().takeOver();
    setBusy(false);
    if (r === 'acquired' && lost) window.location.reload();
  };
  const force = async () => {
    setBusy(true);
    const ok = await writerLock().forceTakeOver();
    setBusy(false);
    if (ok && lost) window.location.reload();
  };

  return (
    <Frame icon="albums-outline" title={lost ? 'Forge is open somewhere else' : 'Forge is open in another tab'}>
      <Text tone="muted" center>
        {lost
          ? 'You opened Forge in another tab or window, so this one has been paused. That keeps it from overwriting your newer data. Everything is saved.'
          : 'To keep your data safe, Forge can only be used in one tab or window at a time. This tab will continue by itself when you close the other one.'}
      </Text>
      <Button title="Use Forge here" icon="swap-horizontal" full loading={busy && !w.unresponsive} onPress={() => void takeOver()} accessibilityHint="Asks the other tab to save and pause" />
      {w.unresponsive && (
        <Stack gap={space.sm} style={{ width: '100%' }}>
          <Text variant="small" tone="muted" center>
            The other tab or window didn’t answer — it may be asleep in the background. You can take over anyway; anything changed there in the last second might not be saved.
          </Text>
          <Button title="Take over anyway" variant="secondary" full loading={busy} onPress={() => void force()} />
        </Stack>
      )}
    </Frame>
  );
}

function downloadBytes(name: string, bytes: Uint8Array) {
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.sqlite3' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function StartupErrorScreen({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const message = error instanceof Error ? error.message : String(error);
  const download = async () => {
    const bytes = await readRawDatabase().catch(() => null);
    if (!bytes) return setNote('No saved database was found on this device.');
    downloadBytes(`forge-${new Date().toISOString().slice(0, 10)}.sqlite`, bytes);
    setNote('Downloaded. Keep this file: it contains all of your Forge data.');
  };
  return (
    <Frame icon="alert-circle-outline" title="Couldn’t open your data">
      <Text tone="muted" center>
        {message}
      </Text>
      <Button title="Try again" icon="refresh" full onPress={onRetry} />
      {Platform.OS === 'web' && <Button title="Download a copy of my data" icon="download-outline" variant="secondary" full onPress={() => void download()} />}
      {note && (
        <Text variant="small" tone="muted" center>
          {note}
        </Text>
      )}
    </Frame>
  );
}
