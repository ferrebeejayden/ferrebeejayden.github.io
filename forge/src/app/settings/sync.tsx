import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { formatDay } from '@/core/dates';
import { dayKey } from '@/core/dates';
import { updatePreferences } from '@/db/repos/settings';
import { EmailSignIn } from '@/features/account/EmailSignIn';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { deleteAccount } from '@/services/account';
import { backendConfigured } from '@/services/supabase';
import { deleteCloudData, lastSyncStatus, signOut, syncAccount, syncNow } from '@/services/sync';
import { confirm, SwitchRow, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return formatDay(dayKey(at), 'short');
};

const minutes = (ms: number) => {
  const m = Math.round(Math.abs(ms) / 60000);
  return m >= 120 ? `${Math.round(m / 60)} hours` : `${m} minutes`;
};

export default function SyncSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const prefs = usePrefs();
  const status = useLive(lastSyncStatus, [], ['kv:sync.status']);
  const [account, setAccount] = useState<{ email: string | null; anonymous: boolean } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const configured = backendConfigured();

  const refresh = useCallback(() => void syncAccount().then(setAccount), []);
  useEffect(refresh, [refresh]);
  const signedIn = !!account && !account.anonymous;

  const run = async () => {
    setBusy(true);
    const s = await syncNow();
    setBusy(false);
    toast(s.ok ? `Synced · ${s.pushed} sent · ${s.pulled} received` : (s.error ?? 'Sync failed'));
  };

  return (
    <Screen back title="Backup & sync" subtitle="An optional copy in your account">
      <Text variant="small" tone="muted">
        Forge keeps everything on this device, and tracking works offline. Sync is optional: it keeps a copy in your Forge account so you can restore it or use a second device. The copy is encrypted in transit but not end-to-end,
        so whoever runs the Forge server can see it; other users can’t.
      </Text>

      {!configured ? (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="small" tone="muted">
              Sync isn’t set up in this copy of Forge: it needs an online service that whoever hosts Forge sets up. A backup file keeps your data just as safe.
            </Text>
            <Button title="Export a backup" icon="download-outline" variant="secondary" size="sm" onPress={() => router.push('/settings/data')} style={{ alignSelf: 'flex-start' }} />
          </Stack>
        </Card>
      ) : account === undefined ? (
        <ActivityIndicator color={c.accent} />
      ) : signedIn ? (
        <>
          <Card>
            <Stack gap={space.xs}>
              <Text variant="overline" tone="muted">
                Signed in
              </Text>
              <Text variant="bodyStrong">{account.email}</Text>
              <Text variant="small" tone={status?.ok === false ? 'warning' : 'muted'}>
                {status ? (status.ok ? `Last synced ${ago(status.at)}` : `Last attempt ${ago(status.at)}: ${status.error}`) : 'Not synced yet'}
              </Text>
              {status?.clockSkewMs != null && (
                <Text variant="small" tone="warning">
                  This device’s clock is about {minutes(status.clockSkewMs)} {status.clockSkewMs > 0 ? 'fast' : 'slow'}. Set the date and time automatically so the newest edit wins on every device.
                </Text>
              )}
              {!!status?.tooLarge && (
                <Text variant="small" tone="warning">
                  {status.tooLarge === 1 ? '1 item is' : `${status.tooLarge} items are`} too large to sync (very long notes). They stay on this device and in file backups.
                </Text>
              )}
            </Stack>
          </Card>
          <SwitchRow
            label="Sync automatically"
            value={prefs.sync_enabled}
            onChange={(v) => (updatePreferences({ sync_enabled: v }), v && void run())}
            hint="When the app opens and shortly after changes. Uses a small amount of data."
            icon="sync-outline"
          />
          <Button title={busy ? 'Syncing…' : 'Sync now'} icon="cloud-upload-outline" loading={busy} onPress={run} />
          <InfoSection icon="person-circle-outline" iconColor={tone} title="Account">
            <Button
              title="Sign out"
              variant="secondary"
              onPress={async () => {
                updatePreferences({ sync_enabled: false });
                await signOut();
                refresh();
                toast('Signed out. Your data stays on this device.');
              }}
            />
            <Button
              title="Delete cloud copy"
              variant="danger"
              onPress={async () => {
                if (!(await confirm({ title: 'Delete your cloud copy?', message: 'Removes all synced data from Forge’s server. Data on this device is not affected.', confirm: 'Delete', destructive: true }))) return;
                updatePreferences({ sync_enabled: false });
                const err = await deleteCloudData();
                toast(err ?? 'Cloud copy deleted');
              }}
            />
            <Button
              title="Delete account"
              variant="danger"
              icon="trash-outline"
              onPress={async () => {
                const ok = await confirm({
                  title: 'Delete your Forge account?',
                  message:
                    'Permanently deletes your sign-in and everything stored on the server: the cloud copy, your Friends profile, friendships, posts, kudos, shared workouts, training plans and challenges. Data on this device stays and Forge keeps working offline.',
                  confirm: 'Delete account',
                  destructive: true,
                });
                if (!ok) return;
                setBusy(true);
                const err = await deleteAccount();
                setBusy(false);
                refresh();
                toast(err ?? 'Account deleted. Your data stays on this device.');
              }}
            />
          </InfoSection>
        </>
      ) : (
        <InfoSection icon="mail-outline" iconColor={tone} title="Sign in with email" hint="We email you a 6-digit code. No password.">
          <EmailSignIn
            onSignedIn={() => {
              refresh();
              updatePreferences({ sync_enabled: true });
              void run();
            }}
          />
        </InfoSection>
      )}

      <InfoSection icon="cloud-outline" iconColor={tone} title="What syncs">
        <Text variant="small" tone="muted">
          Workout history, saved workouts, training plans, gyms and equipment settings, custom exercises, food log, recipes and meal plans, targets, body measurements, sleep, water, activity, habits, supplements and
          settings.
        </Text>
        <Text variant="small" tone="muted">
          Not synced: progress photos (they never leave this device), assistant conversations, and the assistant and sync switches (each device asks for itself).
        </Text>
        <Text variant="caption" tone="faint">
          If the same item is edited on two devices, the most recent edit wins. Your health data is never sold or used for advertising.
        </Text>
      </InfoSection>
    </Screen>
  );
}
