import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';

import { formatClock, relativeDay, dayKey } from '@/core/dates';
import { useMetricColors } from '@/features/health/dashboard';
import type { HealthMetric } from '@/features/health/metrics';
import { Note } from '@/features/health/ui';
import { InfoSection, TileRow } from '@/features/settings/ui';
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
import { IconTile } from '@/ui/components';
import { Columns, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { backendConfigured } from '@/services/supabase';

const REQUIREMENTS = {
  ios: [
    'The Forge app installed on an iPhone. The web app, even added to the Home Screen, can’t read Apple Health.',
    'Permission for each type of data, given in the Health sheet. iOS doesn’t tell apps which types you declined; that data just won’t appear.',
  ],
  android: [
    'The Forge app installed on an Android phone. The web app can’t read Health Connect.',
    'The Health Connect app: built into Android 14 and later, or from Google Play on Android 9–13.',
    'Permission for each type of data, given in Health Connect.',
  ],
} as const;

const MANUAL_LINKS: readonly { title: string; sub: string; icon: IconName; href: Href; metric: HealthMetric }[] = [
  { title: 'Sleep & naps', sub: 'Bedtime, wake time, quality', icon: 'moon-outline', href: '/health/sleep', metric: 'sleep' },
  { title: 'Steps & active energy', sub: 'Daily totals from any tracker', icon: 'footsteps-outline', href: '/health/activity', metric: 'steps' },
  { title: 'Resting heart rate & HRV', sub: 'Under Recovery → What went into it', icon: 'heart-outline', href: '/health/recovery', metric: 'heart' },
  { title: 'Weight & body fat', sub: 'Weigh-ins and body-fat readings', icon: 'scale-outline', href: '/body/weight', metric: 'weight' },
  { title: 'Measurements', sub: 'Waist, hips, arms and more', icon: 'resize-outline', href: '/body/measurements', metric: 'measurements' },
  { title: 'Cardio', sub: 'Type, duration, distance, heart rate', icon: 'bicycle-outline', href: '/health/cardio/new', metric: 'cardio' },
  { title: 'Water & drinks', sub: 'Amount, drink and electrolytes', icon: 'water-outline', href: '/health/water', metric: 'water' },
];

export default function ConnectionsScreen() {
  const { c } = useTheme();
  const colors = useMetricColors();
  const p = nativeProvider();
  return (
    <Screen title="Health connections" subtitle="Apple Health, Health Connect and other ways to add data" back width="default">
      {p ? (
        <ProviderCard p={p} />
      ) : (
        <Card style={{ gap: space.sm }}>
          <Row gap={space.md}>
            <IconTile icon="phone-portrait-outline" color={c.textMuted} size={40} iconSize={20} />
            <Text variant="h3" style={{ flex: 1 }}>
              {Platform.OS === 'web' ? 'No live sync in the web app' : 'Not available on this device'}
            </Text>
          </Row>
          <Text variant="small" tone="muted">
            {Platform.OS === 'web'
              ? 'Browsers can’t read Apple Health or Health Connect, so nothing syncs here automatically. Live sync needs a native Forge app, which isn’t published: the version you’re using is the web app.'
              : 'Apple Health and Health Connect need the Forge app on a supported phone.'}
          </Text>
          <Text variant="small" tone="muted">
            {Platform.OS === 'web'
              ? 'You can still bring data in from a file: the export from the Health app on iPhone, or a CSV from a scale, tracker or spreadsheet. A file import is a one-time copy; import a newer file to add more.'
              : 'You can still enter values by hand, or import a CSV file from a scale, tracker or spreadsheet.'}
          </Text>
          <Row gap={space.sm} wrap>
            <Button title={Platform.OS === 'web' ? 'Import a file' : 'Import a CSV file'} icon="document-outline" style={{ flexGrow: 1 }} onPress={() => router.push('/health/import')} />
          </Row>
        </Card>
      )}

      <InfoSection title="Add data without a connection" hint="Imported entries are labelled with their source. Everything can be edited or deleted.">
        <Group>
          {MANUAL_LINKS.map((l) => (
            <TileRow key={l.title} title={l.title} subtitle={l.sub} icon={l.icon} color={colors[l.metric]} onPress={() => router.push(l.href)} />
          ))}
          {Platform.OS === 'web' && backendConfigured() && (
            <TileRow
              title="Apple Health through Shortcuts"
              subtitle="Your iPhone sends each day’s steps (and optionally sleep and weight) to your account. Needs an account"
              subtitleLines={3}
              icon="phone-portrait-outline"
              color={colors.import}
              onPress={() => router.push('/account/apple-health')}
            />
          )}
          {Platform.OS === 'web' && (
            <TileRow
              title="Import an Apple Health export"
              subtitle="Steps, resting heart rate, weigh-ins, sleep and workouts from the Health app’s export file"
              subtitleLines={3}
              icon="heart-outline"
              color={colors.import}
              onPress={() => router.push('/health/import')}
            />
          )}
          <TileRow
            title="Import a CSV file"
            subtitle="Weight, body fat, measurements, steps, energy, heart rate, HRV, sleep"
            subtitleLines={3}
            icon="document-outline"
            color={colors.import}
            onPress={() => router.push('/health/import')}
          />
        </Group>
      </InfoSection>

      <Section title={Platform.OS === 'web' ? 'What a native app would need' : 'Live sync needs'}>
        <Columns max={2}>
          {(['ios', 'android'] as const).map((os) => (
            <Card key={os} style={{ gap: space.sm, flex: 1 }}>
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
        </Columns>
      </Section>

      <Section title="How imported data is used">
        <Group>
          <ListRow title="Source priority" subtitle="Choose which source wins when two record the same day" icon="swap-vertical-outline" onPress={() => router.push('/health/activity')} />
        </Group>
        <Note>Syncing or importing again never duplicates entries, and anything you delete in Forge stays deleted. Entries you made in Forge aren’t imported back as duplicates.</Note>
      </Section>

      <Note icon="lock-closed-outline">Health data is stored in Forge’s database on this device. It only leaves the device if you turn on account sync, and it is never sold or shared. Tracking works offline.</Note>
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
