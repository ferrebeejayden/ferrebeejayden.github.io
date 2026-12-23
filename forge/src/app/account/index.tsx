/**
 * Account: sign-in state, sync status and controls, and account management (email, password,
 * sign out, delete). Without an account it explains that data stays on this device and offers
 * to create one. Replaces the earlier Backup & sync screen (settings/sync redirects here).
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { updatePreferences } from '@/db/repos/settings';
import { EmailField, PasswordField } from '@/features/account/fields';
import { listPhotos } from '@/db/repos/body';
import { exportBackupFile, useAccountLink } from '@/features/account/link';
import { firstDownloadPending, pendingChanges, refreshOwnerEmail, removeDeviceData } from '@/features/account/ownership';
import { SYNC_ICON, SYNC_TONE, useSyncState } from '@/features/account/syncState';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { changeEmail, changePassword, confirmPassword, deleteServerAccount, endSession, passwordProblem, refreshAccount, sendPasswordReset, validEmail } from '@/services/auth';
import { backendConfigured } from '@/services/supabase';
import { deleteCloudData, lastSyncStatus, syncNow } from '@/services/sync';
import { forgetSocialCache } from '@/features/social/autopost';
import { confirm, Sheet, SwitchRow, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { Ionicons } from '@expo/vector-icons';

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

type Account = { id: string; email: string; pendingEmail: string | null } | null;
type SheetKind = 'email' | 'password' | 'delete' | null;

export default function AccountScreen() {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const prefs = usePrefs();
  const status = useLive(lastSyncStatus, [], ['kv:sync.status']);
  const sync = useSyncState(prefs.sync_enabled);
  const [account, setAccount] = useState<Account | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const configured = backendConfigured();
  const owner = sync.owner;
  const link = useAccountLink('account');
  const downloading = useLive(firstDownloadPending, [], ['kv:sync.firstDownload', 'kv:account.owner']);

  const refresh = useCallback(() => {
    void refreshAccount().then((a) => {
      if (a) refreshOwnerEmail(a);
      setAccount(a);
    });
  }, []);
  // On focus too, and when the device's owner changes: coming back from signing in shows it.
  useFocusEffect(refresh);
  useEffect(refresh, [refresh, owner?.id]);
  // Signed in as the device's owner, or signed in on a device not linked yet (Set up sync).
  const signedIn = !!account && (!owner || owner.id === account.id);

  const run = async () => {
    setBusy('sync');
    const s = await syncNow();
    setBusy(null);
    toast(s.ok ? (s.pushed || s.pulled ? `Synced · ${s.pushed} sent · ${s.pulled} received` : 'Up to date') : (s.error ?? 'Sync failed'));
  };

  const signOut = async (removeData: boolean) => {
    if (removeData) {
      // Send what's waiting first, so nothing is lost when this device's copy goes.
      setBusy('signout');
      if (prefs.sync_enabled) await syncNow();
      const left = pendingChanges(1000);
      const photos = listPhotos().length;
      const tooLarge = lastSyncStatus()?.tooLarge ?? 0;
      setBusy(null);
      const lost = [
        left ? `${left >= 1000 ? '1000+' : left} changes haven’t reached your account yet.` : null,
        photos ? `${photos === 1 ? '1 progress photo' : `${photos} progress photos`} (photos never sync) will be deleted.` : null,
        tooLarge ? `${tooLarge === 1 ? '1 item' : `${tooLarge} items`} too large to sync will be deleted.` : null,
      ].filter(Boolean);
      const ok = await confirm({
        title: 'Sign out and remove your data from this device?',
        message: lost.length
          ? `${lost.join(' ')} Export a backup first (with photos) if you want to keep them; or connect and sync.`
          : 'Everything is in your account. Removing it here doesn’t touch your account; sign in again to get it back.',
        confirm: lost.length ? 'Remove anyway' : 'Sign out and remove',
        destructive: true,
      });
      if (!ok) return;
    }
    updatePreferences({ sync_enabled: false });
    await endSession();
    forgetSocialCache();
    if (removeData) {
      await removeDeviceData();
      toast('Signed out. This device’s copy was removed.');
      router.replace('/onboarding');
      return;
    }
    refresh();
    toast('Signed out. Your data stays on this device.');
  };

  return (
    <Screen back title="Account" subtitle={signedIn ? account.email : 'Optional: your data stays on this device either way'}>
      {!configured ? (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">Saved on this device</Text>
            <Text variant="small" tone="muted">
              Accounts aren’t set up in this copy of Forge. Everything is saved on this device and works offline. Export a backup now and then to keep it safe.
            </Text>
            <Button title="Export a backup" icon="download-outline" variant="secondary" size="sm" onPress={() => router.push('/settings/data')} style={{ alignSelf: 'flex-start' }} />
          </Stack>
        </Card>
      ) : account === undefined ? (
        <ActivityIndicator color={c.accent} />
      ) : signedIn && !owner ? (
        <>
          <Card>
            <Stack gap={space.sm}>
              <Text variant="bodyStrong">Set up sync on this device</Text>
              <Text variant="small" tone="muted">
                {`You’re signed in as ${account.email}, but this device isn’t linked to your account yet. Choose how its data joins your account; nothing is sent until you do.`}
              </Text>
              <Button title="Set up sync" icon="cloud-upload-outline" loading={!!link.busy} onPress={() => void link.begin(account)} />
              {!!link.busy && (
                <Text variant="caption" tone="faint">
                  {link.busy}
                </Text>
              )}
            </Stack>
          </Card>
          {link.sheet}
          <Button title="Sign out" variant="secondary" icon="log-out-outline" loading={busy === 'signout'} onPress={() => void signOut(false)} />
        </>
      ) : signedIn ? (
        <>
          <Card>
            <Stack gap={space.xs}>
              <Row gap={space.sm}>
                <Ionicons name={SYNC_ICON[sync.kind]} size={18} color={toneColor(c, SYNC_TONE[sync.kind])} />
                <Text variant="bodyStrong">{sync.label}</Text>
              </Row>
              <Text variant="small" tone="muted">
                {sync.detail}
              </Text>
              <Text variant="caption" tone="faint">
                {status?.ok ? `Last synced ${ago(status.at)}` : status ? `Last attempt ${ago(status.at)}` : 'Not synced yet'}
              </Text>
              {downloading && (
                <Text variant="small" tone="warning">
                  Your account’s data hasn’t finished downloading. Nothing from this device is sent until it has. Tap Sync now when you’re connected.
                </Text>
              )}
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
          <Button title={busy === 'sync' ? 'Syncing…' : 'Sync now'} icon="sync-outline" loading={busy === 'sync'} onPress={run} />
          <SwitchRow
            label="Sync this device"
            value={prefs.sync_enabled}
            onChange={(v) => (updatePreferences({ sync_enabled: v }), v && void run())}
            hint="Saves to your account when the app opens, shortly after changes and when you’re back online. Off: changes stay on this device until you turn it on again."
            icon="cloud-outline"
          />

          <InfoSection icon="heart-outline" iconColor={toneColor(c, 'heart')} title="Apple Health">
            <Text variant="small" tone="muted">
              Send steps, sleep and weight from your iPhone with a shortcut. Each send replaces that day’s numbers.
            </Text>
            <Button title="Set up Apple Health" variant="secondary" icon="heart-outline" onPress={() => router.push('/account/apple-health')} />
          </InfoSection>

          <InfoSection icon="person-circle-outline" iconColor={tone} title="Sign-in">
            <Text variant="small" tone="muted">
              {account.pendingEmail ? `Changing to ${account.pendingEmail}: open the confirmation links we emailed to finish.` : `Signed in as ${account.email}.`}
            </Text>
            <Button title="Change email" variant="secondary" icon="mail-outline" onPress={() => setSheet('email')} />
            <Button title="Change password" variant="secondary" icon="key-outline" onPress={() => setSheet('password')} />
            <Button title="Sign out" variant="secondary" icon="log-out-outline" loading={busy === 'signout'} onPress={() => void signOut(false)} />
            <Text variant="caption" tone="faint">
              Signing out keeps your data on this device. To hand the device to someone else, remove it as you sign out.
            </Text>
            <Button title="Sign out and remove data from this device" variant="ghost" onPress={() => void signOut(true)} />
          </InfoSection>

          <InfoSection icon="warning-outline" iconColor={toneColor(c, 'danger')} title="Delete">
            <Button
              title="Delete cloud copy"
              variant="danger"
              onPress={async () => {
                if (!(await confirm({ title: 'Delete your cloud copy?', message: 'Removes all synced data from Forge’s server and turns sync off. Data on this device is not affected.', confirm: 'Delete', destructive: true }))) return;
                updatePreferences({ sync_enabled: false });
                const err = await deleteCloudData();
                toast(err ?? 'Cloud copy deleted. Sync is off.');
              }}
            />
            <Button title="Delete account" variant="danger" icon="trash-outline" onPress={() => setSheet('delete')} />
          </InfoSection>
        </>
      ) : (
        <SignedOut ownerEmail={owner?.email ?? null} otherAccount={account && owner && owner.id !== account.id ? account.email : null} onSignedOutOther={refresh} />
      )}

      <InfoSection icon="cloud-outline" iconColor={tone} title="What syncs">
        <Text variant="small" tone="muted">
          Workouts and sets, saved workouts and plans, calendar, custom exercises, gyms and machine settings, food log, custom foods, recipes and saved meals, targets, water, sleep, steps and cardio, weight and measurements,
          habits, achievements and levels, appearance and your Home layout.
        </Text>
        <Text variant="small" tone="muted">
          Not synced: progress photos (they stay on this device), assistant conversations, and the assistant and sync switches (each device decides for itself).
        </Text>
        <Text variant="caption" tone="faint">
          Everything is saved on this device first, so logging works offline. If the same item is edited on two devices, the most recent edit wins. The copy is encrypted in transit but not end-to-end, so whoever runs the
          Forge server can see it; other users can’t. Never sold or used for advertising.
        </Text>
      </InfoSection>

      {signedIn && <AccountSheets kind={sheet} email={account.email} onClose={() => setSheet(null)} onChanged={refresh} />}
    </Screen>
  );
}

function SignedOut({ ownerEmail, otherAccount, onSignedOutOther }: { ownerEmail: string | null; otherAccount: string | null; onSignedOutOther: () => void }) {
  if (otherAccount && ownerEmail)
    return (
      <Card>
        <Stack gap={space.sm}>
          <Text variant="bodyStrong">{`Signed in as ${otherAccount}`}</Text>
          <Text variant="small" tone="muted">
            {`The data on this device belongs to ${ownerEmail}, so it isn’t syncing. Sign in as ${ownerEmail}, or remove that data from this device and sign in again.`}
          </Text>
          <Button
            title="Sign out"
            variant="secondary"
            onPress={async () => {
              await endSession();
              onSignedOutOther();
            }}
          />
        </Stack>
      </Card>
    );
  return (
    <>
      <Card>
        <Stack gap={space.sm}>
          <Text variant="bodyStrong">{ownerEmail ? 'Signed out' : 'Saved on this device'}</Text>
          <Text variant="small" tone="muted">
            {ownerEmail
              ? `This device’s data belongs to ${ownerEmail}. Sign in again to keep it in sync. Anything you log meanwhile is kept and syncs when you sign in.`
              : 'You’re using Forge without an account. Everything is saved on this device. With a free account it’s also kept in the cloud, so it survives a lost phone and appears on your other devices.'}
          </Text>
        </Stack>
      </Card>
      {ownerEmail ? (
        <Button title={`Sign in as ${ownerEmail}`} icon="log-in-outline" onPress={() => router.push({ pathname: '/account/sign-in', params: { email: ownerEmail } })} />
      ) : (
        <>
          <Button title="Create an account" icon="person-add-outline" onPress={() => router.push('/account/create')} />
          <Button title="Sign in" variant="secondary" icon="log-in-outline" onPress={() => router.push('/account/sign-in')} />
          <Text variant="caption" tone="faint">
            Your data on this device moves into the account when you sign in. Nothing is lost.
          </Text>
        </>
      )}
    </>
  );
}

function AccountSheets({ kind, email, onClose, onChanged }: { kind: SheetKind; email: string; onClose: () => void; onChanged: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setA('');
    setB('');
  }, [kind]);
  const close = () => !busy && onClose();

  if (kind === 'email')
    return (
      <Sheet visible onClose={close} title="Change email">
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            {`We’ll email a confirmation link to the new address${' '}(and one to ${email}). The change happens once you open them.`}
          </Text>
          <EmailField value={a} onChange={setA} />
          <Button
            title="Send confirmation"
            loading={busy}
            disabled={!validEmail(a) || a.trim().toLowerCase() === email.toLowerCase()}
            onPress={async () => {
              setBusy(true);
              const err = await changeEmail(a);
              setBusy(false);
              if (err) return toast(err);
              toast('Check your email to confirm the change.');
              onChanged();
              onClose();
            }}
          />
        </Stack>
      </Sheet>
    );

  if (kind === 'password') {
    const problem = b ? passwordProblem(b, email) : null;
    return (
      <Sheet visible onClose={close} title="Change password">
        <Stack gap={space.md}>
          <PasswordField value={a} onChange={setA} label="Current password" />
          <PasswordField value={b} onChange={setB} label="New password" isNew error={problem} />
          <Button
            title="Save new password"
            loading={busy}
            disabled={!b || !!problem || !a}
            onPress={async () => {
              setBusy(true);
              const err = await changePassword(a, b);
              setBusy(false);
              if (err) return toast(err);
              toast('Password changed.');
              onClose();
            }}
          />
          <NoPasswordLink email={email} />
        </Stack>
      </Sheet>
    );
  }

  if (kind === 'delete')
    return (
      <Sheet visible onClose={close} title="Delete your account?">
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            Permanently deletes your sign-in and everything stored on the server: the cloud copy, Apple Health connection, Friends profile, friendships, posts, shared workouts, plans and challenges. This can’t be undone.
          </Text>
          <Text variant="small" tone="muted">
            Data on this device stays, and Forge keeps working without an account. Export a backup first if you want a copy.
          </Text>
          <Button title="Export a backup" variant="secondary" icon="download-outline" disabled={busy} onPress={() => void exportBackupFile()} />
          <PasswordField value={a} onChange={setA} label="Your password" />
          <Button
            title="Delete account"
            variant="danger"
            icon="trash-outline"
            loading={busy}
            disabled={!a}
            onPress={async () => {
              setBusy(true);
              const wrong = await confirmPassword(a);
              if (wrong) {
                setBusy(false);
                return toast(wrong);
              }
              const err = await deleteServerAccount();
              setBusy(false);
              if (err) return toast(err);
              toast('Account deleted. Your data stays on this device.');
              onClose();
              onChanged();
            }}
          />
          <NoPasswordLink email={email} />
        </Stack>
      </Sheet>
    );
  return null;
}

/**
 * Accounts from before 1.8 signed in with an emailed code and have no password. Changing the
 * password or deleting the account always asks for the current one (so an unlocked phone isn't
 * enough); without one, the reset email proves the person can read the account's inbox.
 */
function NoPasswordLink({ email }: { email: string }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  return sent ? (
    <Text variant="caption" tone="faint">
      {`We emailed ${email} a link to choose a password. Open it, then come back here.`}
    </Text>
  ) : (
    <Button
      title="No password yet? Email me a link to set one"
      variant="ghost"
      size="sm"
      loading={busy}
      onPress={async () => {
        setBusy(true);
        const err = await sendPasswordReset(email);
        setBusy(false);
        if (err) return toast(err);
        setSent(true);
      }}
    />
  );
}
