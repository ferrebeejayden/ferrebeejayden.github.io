import { useState } from 'react';
import { Share } from 'react-native';

import { socialApi } from '@/features/social/api';
import type { Invite } from '@/features/social/types';
import { ErrorCard, inviteLink, prettyCode, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { Segmented, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const left = (i: Invite) => {
  const ms = Date.parse(i.expires_at) - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.round(ms / 3600_000);
  return h < 48 ? `${h} h left` : `${Math.round(h / 24)} days left`;
};

export default function InviteScreen() {
  return (
    <Screen back title="Invite a friend" subtitle="Friends are only added through invites">
      <SocialGate>{(me) => <Body name={me.display_name} />}</SocialGate>
    </Screen>
  );
}

function Body({ name }: { name: string }) {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const invites = useResult(() => socialApi().invites(), []);
  const [uses, setUses] = useState(1);
  const [days, setDays] = useState(7);
  const [made, setMade] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);

  const share = async (i: Invite) => {
    const message = `${name} invited you to be friends on Forge. Open ${inviteLink(i.code)} or enter the code ${prettyCode(i.code)} in Forge → Profile → Friends.`;
    try {
      await Share.share({ message, title: 'Forge invite' });
    } catch {
      toast('Could not open the share sheet. Copy the link instead.');
    }
  };

  return (
    <Stack gap={space.lg}>
      <Text variant="small" tone="muted">
        Friends are only added through invites, so nobody can find you by searching. Send the link to someone you know; when they accept, you both become friends.
      </Text>
      {!made ? (
        <Card>
          <Stack gap={space.md}>
            <Text variant="smallStrong" tone="muted">
              How many people can use it
            </Text>
            <Segmented
              value={uses}
              onChange={setUses}
              options={[
                { value: 1, label: '1 person' },
                { value: 3, label: '3' },
                { value: 5, label: '5' },
                { value: 10, label: '10' },
              ]}
            />
            <Text variant="smallStrong" tone="muted">
              Expires after
            </Text>
            <Segmented
              value={days}
              onChange={setDays}
              options={[
                { value: 1, label: '1 day' },
                { value: 7, label: '7 days' },
                { value: 30, label: '30 days' },
              ]}
            />
            <Button
              title="Create invite link"
              icon="link-outline"
              loading={busy}
              disabled={busy}
              onPress={async () => {
                setBusy(true);
                const r = await socialApi().createInvite(uses, days);
                setBusy(false);
                if (!r.ok) return toast(r.error);
                setMade(r.data);
                void invites.reload();
              }}
            />
          </Stack>
        </Card>
      ) : (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="overline" tone="muted">
              Invite code
            </Text>
            <Text variant="h1" selectable accessibilityLabel={`Invite code ${made.code.split('').join(' ')}`}>
              {prettyCode(made.code)}
            </Text>
            <Text variant="small" tone="muted" selectable>
              {inviteLink(made.code)}
            </Text>
            <Text variant="caption" tone="faint">
              Works for {made.max_uses === 1 ? '1 person' : `${made.max_uses} people`} · {left(made)}
            </Text>
            <Button title="Share invite" icon="share-outline" onPress={() => void share(made)} />
            <Button title="Make another" variant="ghost" onPress={() => setMade(null)} />
          </Stack>
        </Card>
      )}

      <InfoSection icon="mail-outline" iconColor={tone} title="Your invites">
        {invites.error && <ErrorCard error={invites.error} onRetry={() => void invites.reload()} />}
        {invites.data && !invites.data.length && <Text tone="muted">No open invites.</Text>}
        {!!invites.data?.length && (
          <Group>
            {invites.data.map((i) => (
              <ListRow
                key={i.id}
                icon="link-outline"
                title={prettyCode(i.code)}
                subtitle={`${i.uses}/${i.max_uses} used · ${left(i)}`}
                onPress={() => void share(i)}
                right={
                  <Button
                    title="Revoke"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={`Revoke invite ${prettyCode(i.code)}`}
                    onPress={async () => {
                      const r = await socialApi().revokeInvite(i.id);
                      if (!r.ok) return toast(r.error);
                      if (made?.id === i.id) setMade(null);
                      void invites.reload();
                    }}
                  />
                }
              />
            ))}
          </Group>
        )}
      </InfoSection>
    </Stack>
  );
}
