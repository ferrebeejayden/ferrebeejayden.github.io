/**
 * What happens right after a successful sign-in: link the account to this device (see
 * ownership.ts), run the first sync, then go where the person expects: Home when the account
 * already has their setup, otherwise the usual first-run setup.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { today } from '@/core/dates';
import { exportBackup } from '@/db/repos/backup';
import { getProfile } from '@/db/repos/settings';
import { firstDownloadPending, linkDevice, pendingChanges, planLink, removeDeviceData, type LinkMode, type Owner } from '@/features/account/ownership';
import { recordBackup } from '@/features/app/notices';
import { endSession } from '@/services/auth';
import { saveAndShare } from '@/services/files';
import { syncNow } from '@/services/sync';
import { Sheet, toast } from '@/ui/inputs';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export type AccountEntry = 'welcome' | 'account';

/** Saves a backup file of this device's data. True when it was saved or shared. */
export async function exportBackupFile(): Promise<boolean> {
  const b = exportBackup();
  const name = `forge-backup-${today()}.json`;
  try {
    const r = await saveAndShare(name, JSON.stringify(b), 'application/json');
    if (r !== 'shared') toast(r === 'downloaded' ? `Downloaded ${name}` : `Saved ${name}`);
    recordBackup(b.exported_at);
    return true;
  } catch (e) {
    toast((e as Error).message || 'Export failed');
    return false;
  }
}

/**
 * Leaves the account screens for Home, or for setup when the account has none yet. While the
 * account's data hasn't finished downloading, it goes to Account instead (with Try again): setting
 * up from scratch then would make a second, newer setup that wins over the account's.
 */
export function leaveAccountFlow(from: AccountEntry): void {
  if (firstDownloadPending()) {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/account');
    return;
  }
  if (from === 'account') {
    if (router.canGoBack()) router.back();
    else router.replace('/account');
    return;
  }
  const target = getProfile().onboarded_at ? '/' : '/onboarding';
  if (router.canDismiss()) router.dismissAll();
  router.replace(target);
}

type Pending = { kind: 'choose'; user: { id: string; email: string }; cloudItems: number } | { kind: 'other'; user: { id: string; email: string }; owner: Owner; unsynced: number };

/**
 * `begin(user)` after signing in. Asks only when it must (data on both sides, or another
 * account's data on this device); `sheet` renders that question.
 */
export function useAccountLink(from: AccountEntry): { begin: (user: { id: string; email: string }) => Promise<void>; busy: string | null; sheet: ReactNode } {
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const finish = async (user: { id: string; email: string }, mode: LinkMode) => {
    setBusy(mode === 'move' ? 'Moving your data into your account…' : mode === 'fresh' || mode === 'replace' ? 'Downloading your data…' : 'Syncing…');
    const err = await linkDevice(user, mode);
    if (err) {
      setBusy(null);
      toast(err);
      return;
    }
    const s = await syncNow();
    setBusy(null);
    setPending(null);
    if (!s.ok && (mode === 'fresh' || mode === 'replace')) toast(`Signed in, but your data hasn’t finished downloading. ${s.error ?? ''}`.trim());
    else if (!s.ok) toast(`Signed in. ${s.error ?? 'The first sync didn’t finish.'}`);
    else if (mode === 'move') toast(`Your data is in your account (${s.pushed} items).`);
    else if (mode === 'fresh' || mode === 'replace') toast(s.pulled ? `Signed in. ${s.pulled} items downloaded.` : 'Signed in.');
    else toast('Signed in. Sync is on.');
    leaveAccountFlow(from);
  };

  const begin = async (user: { id: string; email: string }) => {
    setBusy('Checking your account…');
    const plan = await planLink(user);
    setBusy(null);
    if ('error' in plan) {
      toast(plan.error);
      await endSession();
      return;
    }
    if (plan.kind === 'choose') return setPending({ kind: 'choose', user, cloudItems: plan.cloudItems });
    if (plan.kind === 'other') return setPending({ kind: 'other', user, owner: plan.owner, unsynced: pendingChanges(1000) });
    await finish(user, plan.kind);
  };

  const cancel = async () => {
    setPending(null);
    await endSession();
    toast('Not signed in. Nothing on this device changed.');
  };

  const sheet = (
    <Sheet visible={!!pending} onClose={() => void cancel()} title={pending?.kind === 'other' ? 'This device has someone else’s data' : 'Your account already has data'}>
      {pending?.kind === 'choose' && (
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            {`${pending.user.email} already holds ${pending.cloudItems} items, and this device has data too.`}
          </Text>
          <Button title="Combine both" icon="git-merge-outline" loading={busy != null} onPress={() => void finish(pending.user, 'combine')} accessibilityHint="Keeps everything from both" />
          <Text variant="caption" tone="faint">
            Keeps everything from this device and the account. For things there is only one of, like a day’s step count or your settings, the most recent edit wins.
          </Text>
          <Button title="Use my account’s data" variant="secondary" icon="cloud-download-outline" disabled={busy != null} onPress={() => void finish(pending.user, 'replace')} />
          <Text variant="caption" tone="faint">
            Replaces what’s on this device with your account’s data. An undo copy of this device is kept (Profile › Data › Undo restore).
          </Text>
          <Button title="Cancel" variant="ghost" disabled={busy != null} onPress={() => void cancel()} />
        </Stack>
      )}
      {pending?.kind === 'other' && (
        <Stack gap={space.md}>
          <Text variant="small" tone="muted">
            {`The data on this device belongs to ${pending.owner.email}. To keep accounts separate, Forge won’t mix it into ${pending.user.email}.`}
          </Text>
          {pending.unsynced > 0 && (
            <Text variant="small" tone="warning">
              {`${pending.unsynced >= 1000 ? '1000+' : pending.unsynced} changes here haven’t reached ${pending.owner.email}’s account yet. Export a backup, or sign in as ${pending.owner.email} and sync, before removing them.`}
            </Text>
          )}
          <Button title="Export a backup first" variant="secondary" icon="download-outline" disabled={busy != null} onPress={() => void exportBackupFile()} />
          <Button
            title={`Remove it and use ${pending.user.email}`}
            variant="danger"
            icon="trash-outline"
            loading={busy != null}
            onPress={async () => {
              await removeDeviceData();
              void finish(pending.user, 'fresh');
            }}
          />
          <Text variant="caption" tone="faint">
            {`Removes ${pending.owner.email}’s data from this device only. Their account and its cloud copy are not touched.`}
          </Text>
          <Button title="Cancel" variant="ghost" disabled={busy != null} onPress={() => void cancel()} />
        </Stack>
      )}
    </Sheet>
  );
  return { begin, busy, sheet };
}
