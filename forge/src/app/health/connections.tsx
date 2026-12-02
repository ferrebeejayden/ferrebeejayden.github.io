import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { formatClock, relativeDay, dayKey } from '@/core/dates';
import { Note } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import {
  connect,
  connectionKey,
  disconnect,
  getConnection,
  nativeProvider,
  READ_SCOPES,
  SCOPE_LABELS,
  summarize,
  syncNow,
  WRITE_SCOPES,
  type HealthProvider,
  type HealthScope,
  type ProviderStatus,
} from '@/services/health';
import { confirm, SwitchRow, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const REQUIREMENTS = {
  ios: [
    'A development or App Store build of Forge with the HealthKit capability (Expo Go can’t access Health).',
    'A physical iPhone — the Simulator has limited Health data.',
    'Permission for each data type, granted in the Health sheet. iOS doesn’t tell apps which read types you declined; missing data just won’t appear.',
  ],
  android: [
    'A development or Play build of Forge with the Health Connect permissions declared (Expo Go can’t access it).',
    'The Health Connect app — built into Android 14 and later, or installed from Google Play on Android 9–13.',
    'Permission for each data type, granted in Health Connect.',
  ],
} as const;

export default function ConnectionsScreen() {
  const p = nativeProvider();
  return (
    <Screen title="Health connections" back>
      {p ? (
        <ProviderCard p={p} />
      ) : (
        <Card style={{ gap: space.sm }}>
          <Text variant="h3">Not available here</Text>
          <Text variant="small" tone="muted">
            Apple Health and Health Connect can only be reached from the iPhone or Android app. Everything else in Health works without them — log steps, sleep, weight and cardio by hand.
          </Text>
        </Card>
      )}

      <Section title="Requirements">
        {(['ios', 'android'] as const).map((os) => (
          <Card key={os} style={{ gap: space.sm }}>
            <Text variant="bodyStrong">{os === 'ios' ? 'Apple Health (iPhone)' : 'Health Connect (Android)'}</Text>
            {REQUIREMENTS[os].map((r) => (
              <Row key={r} gap={space.sm} align="flex-start">
                <Text variant="small" tone="muted">
                  •
                </Text>
                <Text variant="small" tone="muted" style={{ flex: 1 }}>
                  {r}
                </Text>
              </Row>
            ))}
          </Card>
        ))}
      </Section>

      <Section title="How imported data is used">
        <Group>
          <ListRow title="Source priority" subtitle="Choose which source wins when two record the same day" icon="swap-vertical-outline" onPress={() => router.push('/health/activity')} />
        </Group>
        <Note>Re-syncing never duplicates entries, and anything you delete in Forge stays deleted. Entries you made in Forge aren’t imported back as duplicates.</Note>
      </Section>

      <Note icon="lock-closed-outline">Health data is read on this device and stored only in Forge’s local database. It is never uploaded, sold or shared, and Forge works fully offline without any connection.</Note>
    </Screen>
  );
}

function ProviderCard({ p }: { p: HealthProvider }) {
  const conn = useLive(() => getConnection(p.id), [p.id], [`kv:${connectionKey(p.id)}`]);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [busy, setBusy] = useState<'connect' | 'sync' | null>(null);
  const [read, setRead] = useState<HealthScope[]>(conn.read.length ? conn.read : READ_SCOPES);
  const [write, setWrite] = useState<HealthScope[]>(conn.write);

  useEffect(() => {
    let live = true;
    p.status()
      .then((s) => live && setStatus(s))
      .catch((e: unknown) => live && setStatus({ available: false, reason: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [p]);

  const toggle = (list: HealthScope[], set: (v: HealthScope[]) => void, s: HealthScope) => set(list.includes(s) ? list.filter((x) => x !== s) : [...list, s]);
  const changed = conn.enabled && (read.join() !== conn.read.join() || write.join() !== conn.write.join());

  const doConnect = async () => {
    if (!read.length) return toast('Choose at least one type of data to read');
    setBusy('connect');
    try {
      const r = await connect(p.id, read, write);
      if (!r.ok) toast(r.error ?? 'Could not connect');
      else if (r.result) {
        const s = summarize(r.result);
        toast(`Connected · ${s.added} new, ${s.updated} updated`);
      }
    } finally {
      setBusy(null);
    }
  };
  const doSync = async () => {
    setBusy('sync');
    try {
      const r = await syncNow(p.id);
      const s = summarize(r);
      toast(r.errors.length && !s.added && !s.updated ? 'Sync had problems — see details below' : `Synced · ${s.added} new, ${s.updated} updated${s.deleted ? `, ${s.deleted} removed` : ''}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Sync failed');
    } finally {
      setBusy(null);
    }
  };
  const doDisconnect = async () => {
    if (!(await confirm({ title: `Disconnect ${p.label}?`, message: 'Forge will stop importing. Data already imported stays unless you remove it.', confirm: 'Disconnect' }))) return;
    const removeData = await confirm({
      title: 'Also remove imported data?',
      message: `Deletes steps, sleep, weigh-ins and workouts that came from ${p.label}. Your own entries are kept. This can’t be undone, but reconnecting will import them again.`,
      confirm: 'Remove data',
      cancel: 'Keep data',
      destructive: true,
    });
    const n = disconnect(p.id, { removeData });
    toast(removeData ? `Disconnected · removed ${n} imported entr${n === 1 ? 'y' : 'ies'}` : 'Disconnected');
  };
  const openSettings = () => {
    if (p.openSettings) p.openSettings();
    else if (Platform.OS === 'ios') void Linking.openURL('x-apple-health://').catch(() => toast('Open the Health app → your profile → Apps → Forge'));
    else void Linking.openSettings();
  };

  const last = conn.lastResult;
  const s = last ? summarize(last) : null;
  const available = status?.available ?? false;

  return (
    <>
      <Card style={{ gap: space.md }}>
        <Row justify="space-between">
          <Text variant="h2">{p.label}</Text>
          {status == null ? (
            <Badge label="Checking…" tone="muted" />
          ) : conn.enabled ? (
            <Badge label="Connected" tone="success" />
          ) : available ? (
            <Badge label="Not connected" tone="muted" />
          ) : (
            <Badge label="Unavailable" tone="warning" />
          )}
        </Row>
        {status && !available && (
          <Text variant="small" tone="muted">
            {status.reason ?? 'Not available on this device.'}
          </Text>
        )}
        {conn.enabled && (
          <View style={{ gap: 2 }}>
            <Text variant="small" tone="muted" tabular>
              Last sync: {conn.lastSyncAt ? `${relativeDay(dayKey(conn.lastSyncAt))} at ${formatClock(conn.lastSyncAt)}` : 'never'}
            </Text>
            {s && (
              <Text variant="caption" tone="faint" tabular>
                {s.added} new · {s.updated} updated · {s.skipped} skipped (already in Forge or deleted by you){s.deleted ? ` · ${s.deleted} removed upstream` : ''}
              </Text>
            )}
            {last?.errors.map((e) => (
              <Text key={e} variant="caption" tone="danger">
                {e}
              </Text>
            ))}
          </View>
        )}
        {available && (
          <Row gap={space.sm}>
            {conn.enabled && <Button title="Sync now" icon="sync-outline" variant="secondary" loading={busy === 'sync'} disabled={!!busy} style={{ flex: 1 }} onPress={doSync} />}
            {(!conn.enabled || changed) && <Button title={conn.enabled ? 'Update permissions' : 'Connect'} icon="link-outline" loading={busy === 'connect'} disabled={!!busy} style={{ flex: 1 }} onPress={doConnect} />}
          </Row>
        )}
      </Card>

      {available && (
        <>
          <Section title="Read from" hint="Forge only asks for what you switch on here.">
            <Group>
              {READ_SCOPES.map((sc) => (
                <SwitchRow key={sc} label={SCOPE_LABELS[sc].label} hint={SCOPE_LABELS[sc].why} value={read.includes(sc)} onChange={() => toggle(read, setRead, sc)} />
              ))}
            </Group>
          </Section>
          <Section title="Write to (optional)" hint={`Save what you log in Forge to ${p.label} so other apps can see it.`}>
            <Group>
              {WRITE_SCOPES.map((sc) => (
                <SwitchRow key={sc} label={sc === 'workouts' ? 'Cardio sessions' : SCOPE_LABELS[sc].label} value={write.includes(sc)} onChange={() => toggle(write, setWrite, sc)} />
              ))}
            </Group>
          </Section>
          {conn.enabled && (
            <Section title="Manage">
              <Group>
                <ListRow
                  title={p.id === 'health_connect' ? 'Open Health Connect permissions' : 'Manage in the Health app'}
                  subtitle={p.id === 'apple_health' ? 'Health → your profile → Apps → Forge' : undefined}
                  icon="settings-outline"
                  onPress={openSettings}
                />
                <ListRow title="Disconnect" icon="close-circle-outline" destructive onPress={doDisconnect} />
              </Group>
            </Section>
          )}
        </>
      )}
    </>
  );
}
