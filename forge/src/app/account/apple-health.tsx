/**
 * Apple Health through the Shortcuts app (no App Store app or developer account needed). The
 * person makes a personal key here, builds a short shortcut that reads today's totals from Health
 * and sends them to their account, and can have it run automatically every day. Each send
 * replaces that day's values; Forge receives them with the next sync.
 *
 * Built and tested against simulated requests only; the shortcut itself must be checked on a
 * physical iPhone (docs/17-APPLE-HEALTH.md).
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Share } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { getOwner } from '@/features/account/ownership';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { createHealthKey, healthLinkStatus, revokeHealthKey, shortcutTarget, type HealthLinkStatus } from '@/services/healthLink';
import { syncNow } from '@/services/sync';
import { confirm, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

async function copy(text: string, what: string) {
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
      return;
    }
    await Share.share({ message: text });
  } catch {
    toast(`Couldn’t copy. Select the ${what.toLowerCase()} and copy it by hand.`);
  }
}

const when = (at: number | null) => {
  if (!at) return 'never';
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return formatDay(dayKey(at), 'short');
};

function CopyRow({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  return (
    <Stack gap={space.xxs}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Row gap={space.sm} style={{ alignItems: 'center' }}>
        <Text variant="small" selectable numberOfLines={secret ? 2 : 3} style={{ flex: 1, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>
          {value}
        </Text>
        <Button title="Copy" size="sm" variant="secondary" onPress={() => void copy(value, label)} accessibilityLabel={`Copy ${label.toLowerCase()}`} />
      </Row>
    </Stack>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Stack gap={space.xxs}>
      <Text variant="smallStrong">{`${n}. ${title}`}</Text>
      {children}
    </Stack>
  );
}

export default function AppleHealthShortcut() {
  const { c } = useTheme();
  const tone = toneColor(c, 'heart');
  const owner = useLive(getOwner, [], ['kv:account.owner']);
  const target = shortcutTarget();
  const [status, setStatus] = useState<HealthLinkStatus | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!owner) return;
    void healthLinkStatus().then((r) => {
      setStatus(r.status);
      setError(r.error);
    });
  }, [owner]);
  useEffect(refresh, [refresh]);

  if (!target)
    return (
      <Screen back title="Apple Health (Shortcuts)">
        <Text tone="muted">This needs Forge accounts, which aren’t set up in this copy. You can still import an Apple Health export file from Health connections.</Text>
      </Screen>
    );

  if (!owner)
    return (
      <Screen back title="Apple Health (Shortcuts)">
        <Card>
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">Sign in first</Text>
            <Text variant="small" tone="muted">
              A shortcut on your iPhone sends today’s steps, sleep and weight from Apple Health to your Forge account, so it needs an account to send them to.
            </Text>
            <Button title="Sign in" onPress={() => router.push('/account/sign-in')} />
            <Button title="Create an account" variant="secondary" onPress={() => router.push('/account/create')} />
          </Stack>
        </Card>
      </Screen>
    );

  const makeKey = async () => {
    if (status?.connected && !(await confirm({ title: 'Make a new key?', message: 'The key in your current shortcut stops working. Paste the new one into the shortcut.', confirm: 'Make a new key' }))) return;
    setBusy('key');
    const r = await createHealthKey();
    setBusy(null);
    if (r.error) return toast(r.error);
    setKey(r.key);
    refresh();
  };

  const last = status?.last;
  return (
    <Screen back title="Apple Health (Shortcuts)" subtitle="Steps, sleep and weight from your iPhone">
      <Card>
        <Stack gap={space.xs}>
          {status === undefined ? (
            <ActivityIndicator color={c.accent} />
          ) : (
            <>
              <Text variant="bodyStrong">{status?.connected ? 'Connected' : 'Not connected'}</Text>
              {status?.connected && (
                <Text variant="small" tone="muted">
                  {status.lastUsedAt ? `Last received ${when(status.lastUsedAt)}${last?.date ? ` (for ${formatDay(last.date as `${number}-${number}-${number}`, 'short')}: ${(last.saved ?? []).join(', ') || 'nothing new'})` : ''}.` : 'Waiting for the shortcut to send something.'}
                </Text>
              )}
              {status?.connected && !!last?.ignored_zero?.length && (
                <Text variant="small" tone="muted">
                  {`Zero ${last.ignored_zero.join(', ')} wasn’t saved, so it can’t replace a real number. Health may not have had those samples yet (a Watch that hadn’t synced, a night not tracked).`}
                </Text>
              )}
              {!!error && (
                <Text variant="small" tone="warning">
                  {error}
                </Text>
              )}
            </>
          )}
        </Stack>
      </Card>

      {key ? (
        <Card>
          <Stack gap={space.md}>
            <Text variant="bodyStrong">Your shortcut details</Text>
            <Text variant="small" tone="warning">
              Copy the key now: it’s shown only once. Anyone with it can send health numbers to your account (they can’t read anything), so keep it in the shortcut only.
            </Text>
            <CopyRow label="Address (URL)" value={target.url} />
            <CopyRow label="Public key (apikey)" value={target.apikey} />
            <CopyRow label="Your personal key" value={key} secret />
            <Button title="Done" variant="secondary" onPress={() => setKey(null)} />
          </Stack>
        </Card>
      ) : (
        <Button title={status?.connected ? 'Make a new key' : 'Connect: make my key'} icon="key-outline" loading={busy === 'key'} onPress={() => void makeKey()} />
      )}

      <InfoSection icon="list-outline" iconColor={tone} title="Build the shortcut (about 5 minutes)">
        <Step n={1} title="New shortcut">
          <Text variant="small" tone="muted">
            Open the Shortcuts app, tap +, and name it “Send to Forge”.
          </Text>
        </Step>
        <Step n={2} title="Today’s steps">
          <Text variant="small" tone="muted">
            Add “Find Health Samples”. Set Type to Steps and Start Date to Today. If it offers “Group By”, choose Day. Then add “Calculate Statistics”, choose Sum, with the Health Samples as input.
          </Text>
        </Step>
        <Step n={3} title="Today’s date">
          <Text variant="small" tone="muted">
            Add “Format Date”: Date = Current Date, Date Format = Custom, format yyyy-MM-dd.
          </Text>
        </Step>
        <Step n={4} title="Send it">
          <Text variant="small" tone="muted">
            Add “Get Contents of URL”. Paste the Address. Tap Show More: Method POST. Headers: add apikey = the public key, and Content-Type = application/json. Request Body: JSON, with two fields: p_token (Text) = your
            personal key, and p_payload (Dictionary) containing date (Text) = Formatted Date and steps (Number) = Statistics.
          </Text>
        </Step>
        <Step n={5} title="Run it">
          <Text variant="small" tone="muted">
            Tap ▶. The first time, allow access to Health and to the Forge server. A result like {'{"ok":true,"saved":["steps"]}'} means it worked; Forge shows it after the next sync (tap Check now below).
          </Text>
        </Step>
        <Step n={6} title="Every day, automatically">
          <Text variant="small" tone="muted">
            In Shortcuts › Automation, tap + › Time of Day, pick a time late in the evening, choose Daily and Run Immediately, then choose “Send to Forge”. iOS only lets shortcuts read Health while the iPhone is unlocked, so a run
            while it’s locked can fail; run it by hand or add a second time if a day is missing.
          </Text>
        </Step>
      </InfoSection>

      <InfoSection icon="add-circle-outline" iconColor={tone} title="More from Health (optional)">
        <Text variant="small" tone="muted">
          Add more fields to p_payload the same way: sleep_minutes (Number; sum of Asleep samples from last night), weight_kg or weight_lb (Number; the latest Weight sample), distance_km, active_kcal and resting_hr. Leave out
          anything you don’t want to send.
        </Text>
        <Text variant="caption" tone="faint">
          With an Apple Watch, steps can be counted twice: the shortcut adds up the samples from the iPhone and the Watch, while the Health app removes the overlap. If Forge shows more steps than the Health app, add a filter to
          Find Health Samples so it reads one Source only (your Watch, or your iPhone).
        </Text>
      </InfoSection>

      <InfoSection icon="shield-checkmark-outline" iconColor={tone} title="How it works">
        <Text variant="small" tone="muted">
          Each send replaces that day’s values; sending the same day again never adds to them. Steps you enter yourself in Forge win over Apple Health for that day. Data for the last 60 days and tomorrow is accepted.
        </Text>
        <Text variant="caption" tone="faint">
          The key can only send numbers to your account; it can’t read anything. The server stores only a fingerprint of it. Making a new key or disconnecting stops the old one at once.
        </Text>
      </InfoSection>

      <Row gap={space.sm}>
        <Button
          title="Check now"
          icon="sync-outline"
          variant="secondary"
          loading={busy === 'sync'}
          style={{ flex: 1 }}
          onPress={async () => {
            setBusy('sync');
            const s = await syncNow();
            setBusy(null);
            refresh();
            toast(s.ok ? (s.pulled ? `Received ${s.pulled} updates` : 'Nothing new yet') : (s.error ?? 'Sync failed'));
          }}
        />
        {status?.connected && (
          <Button
            title="Disconnect"
            variant="danger"
            style={{ flex: 1 }}
            onPress={async () => {
              if (!(await confirm({ title: 'Disconnect Apple Health?', message: 'Your shortcut stops working. Steps, sleep and weight already in Forge stay.', confirm: 'Disconnect', destructive: true }))) return;
              const err = await revokeHealthKey();
              if (err) return toast(err);
              setKey(null);
              refresh();
              toast('Disconnected');
            }}
          />
        )}
      </Row>
    </Screen>
  );
}
