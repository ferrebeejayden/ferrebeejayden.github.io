import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { formatDay } from '@/core/dates';
import { dayKey } from '@/core/dates';
import { updatePreferences } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { backendConfigured } from '@/services/supabase';
import { deleteCloudData, lastSyncStatus, sendCode, signOut, syncAccount, syncNow, verifyCode } from '@/services/sync';
import { confirm, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return formatDay(dayKey(at), 'short');
};

export default function SyncSettings() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const status = useLive(lastSyncStatus, [], ['kv:sync.status']);
  const [account, setAccount] = useState<{ email: string | null; anonymous: boolean } | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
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
    <Screen back title="Backup & sync">
      <Text variant="small" tone="muted">
        Forge keeps everything on this device and works offline. Sync is optional: it keeps an encrypted-in-transit copy in your Forge account so you can restore it or use a second device.
      </Text>

      {!configured ? (
        <Card>
          <Text variant="small" tone="muted">
            This build has no sync server configured. You can still back up with Export & import.
          </Text>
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
          <Section title="Account">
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
          </Section>
        </>
      ) : (
        <Section title="Sign in with email" hint="We email you a 6-digit code. No password.">
          <TextField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
          {sent && <TextField label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={8} />}
          <Row gap={space.sm}>
            {!sent ? (
              <Button
                title="Send code"
                disabled={!/^\S+@\S+\.\S+$/.test(email.trim()) || busy}
                loading={busy}
                onPress={async () => {
                  setBusy(true);
                  const err = await sendCode(email);
                  setBusy(false);
                  if (err) toast(err);
                  else setSent(true);
                }}
                style={{ flex: 1 }}
              />
            ) : (
              <>
                <Button title="Back" variant="ghost" onPress={() => (setSent(false), setCode(''))} />
                <Button
                  title="Verify"
                  disabled={code.trim().length < 6 || busy}
                  loading={busy}
                  style={{ flex: 1 }}
                  onPress={async () => {
                    setBusy(true);
                    const err = await verifyCode(email, code);
                    setBusy(false);
                    if (err) return toast(err);
                    refresh();
                    updatePreferences({ sync_enabled: true });
                    void run();
                  }}
                />
              </>
            )}
          </Row>
        </Section>
      )}

      <Section title="What syncs">
        <Text variant="small" tone="muted">
          Workouts, templates, programs, gyms and equipment settings, custom exercises, food log, recipes and meal plans, targets, body measurements, sleep, water, activity, habits, supplements and settings.
        </Text>
        <Text variant="small" tone="muted">
          Not synced: progress photos (they never leave this device) and assistant conversations.
        </Text>
        <Text variant="caption" tone="faint">
          If the same item is edited on two devices, the most recent edit wins. Your health data is never sold or used for advertising.
        </Text>
      </Section>
    </Screen>
  );
}
