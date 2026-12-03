/**
 * Invite link landing page: https://<site>/forge/invite/<code> (web) or forge://invite/<code>.
 * The code is remembered on this device until the invite is accepted or declined, so signing in
 * on the way (email code) never loses it.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { kvSet } from '@/db/helpers';
import { socialApi } from '@/features/social/api';
import { Avatar, ErrorCard, prettyCode, SocialGate, useResult } from '@/features/social/ui';
import { toast } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const PENDING = 'social.pendingInvite';
const clean = (c: unknown) =>
  String(Array.isArray(c) ? c[0] : (c ?? ''))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

export default function InviteLanding() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = clean(params.code);
  useEffect(() => {
    if (code.length === 12) kvSet(PENDING, code);
  }, [code]);
  return (
    <Screen back title="Friend invite">
      {code.length !== 12 ? (
        <EmptyState icon="link-outline" title="This invite link is incomplete" message="Ask your friend to send it again, or type the code in Profile → Friends." />
      ) : (
        <SocialGate
          intro={
            <Text variant="small" tone="muted">
              Someone invited you to be friends on Forge. Sign in and create a Friends profile to see who it is. Nothing from your training log is shared unless you choose to.
            </Text>
          }
        >
          {() => <Preview code={code} />}
        </SocialGate>
      )}
    </Screen>
  );
}

function Preview({ code }: { code: string }) {
  const preview = useResult(() => socialApi().previewInvite(code), [code]);
  const [busy, setBusy] = useState(false);
  const done = (msg: string) => {
    kvSet(PENDING, null);
    toast(msg);
    router.replace('/social');
  };

  if (preview.error) return <ErrorCard error={preview.error} onRetry={() => void preview.reload()} />;
  const p = preview.data;
  if (!p) return null;
  if (p.status === 'invalid' || p.status === 'expired')
    return (
      <Stack gap={space.md}>
        <EmptyState icon="time-outline" title={p.status === 'expired' ? 'This invite has expired or was used up' : 'This invite isn’t valid'} message="Ask your friend for a new link." />
        <Button title="Close" variant="secondary" onPress={() => done('Invite closed')} />
      </Stack>
    );
  if (p.status === 'own')
    return (
      <Stack gap={space.md}>
        <EmptyState icon="person-outline" title="This is your own invite" message="Send it to a friend; when they open it, you’ll be connected." />
        <Button title="Done" variant="secondary" onPress={() => done('That was your own invite')} />
      </Stack>
    );
  if (p.status === 'already_friends') return <Button title={`You’re already friends with ${p.inviter.display_name}`} variant="secondary" onPress={() => done('Already friends')} />;
  if (p.status !== 'ok') return null;

  return (
    <Card>
      <Stack gap={space.md} style={{ alignItems: 'center' }}>
        <Avatar profile={p.inviter} size={72} />
        <Stack gap={2} style={{ alignItems: 'center' }}>
          <Text variant="h2" center>
            {p.inviter.display_name}
          </Text>
          <Text variant="small" tone="muted">
            @{p.inviter.handle} · code {prettyCode(code)}
          </Text>
        </Stack>
        <Text variant="small" tone="muted" center>
          Friends can see what each of you chooses to share (workouts, PRs, templates) and invite each other to challenges. You can remove or block a friend at any time.
        </Text>
        <Button
          title="Accept"
          icon="checkmark"
          full
          loading={busy}
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            const r = await socialApi().redeemInvite(code);
            setBusy(false);
            if (!r.ok) return toast(r.error);
            if (r.data.status === 'ok' || r.data.status === 'already_friends') return done(`You and ${r.data.friend.display_name} are now friends`);
            done(r.data.status === 'own' ? 'That was your own invite' : 'This invite is no longer valid');
          }}
        />
        <Button title="Decline" variant="ghost" full onPress={() => done('Invite declined')} />
        <Text variant="caption" tone="faint" center>
          Declining just closes the invite on this device; {p.inviter.display_name} isn’t told.
        </Text>
      </Stack>
    </Card>
  );
}
