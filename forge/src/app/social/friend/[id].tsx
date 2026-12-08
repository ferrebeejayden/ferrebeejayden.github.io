import { router, useLocalSearchParams } from 'expo-router';

import { socialApi } from '@/features/social/api';
import { friendProgressView } from '@/features/social/progression';
import { ProgressionOffNotice, SharedProgressView } from '@/features/social/progressUi';
import { ok } from '@/features/social/types';
import { Avatar, ErrorCard, SocialGate, useResult } from '@/features/social/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function FriendProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen back title="Friend">
      <SocialGate>{() => <Body id={String(id)} />}</SocialGate>
    </Screen>
  );
}

function Body({ id }: { id: string }) {
  const prefs = usePrefs().progression;
  const friends = useResult(() => socialApi().friends(), []);
  const friend = friends.data?.find((f) => f.id === id);
  // Only friends' rows are readable on the server; nothing is fetched while progression is off here.
  const progress = useResult(async () => (friend && prefs.social ? socialApi().progress([friend.id]) : ok([])), [friend?.id, prefs.social]);
  const shared = progress.data?.find((p) => p.user_id === id) ?? null;
  const view = friendProgressView(shared, prefs);

  if (friends.error) return <ErrorCard error={friends.error} onRetry={() => void friends.reload()} />;
  if (!friends.data) return null;
  if (!friend) return <EmptyState icon="person-outline" title="Not a friend" message="You’re no longer friends with this person, or the link is out of date." />;

  return (
    <Stack gap={space.lg}>
      <Card>
        <Row gap={space.md}>
          <Avatar profile={friend} size={64} figure={shared?.avatar_figure} />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="h2" numberOfLines={2}>
              {friend.display_name}
            </Text>
            <Text variant="small" tone="muted">
              @{friend.handle}
            </Text>
          </Stack>
        </Row>
      </Card>

      {!prefs.social ? (
        <ProgressionOffNotice what="Friends’ progression is hidden" />
      ) : progress.error ? (
        <ErrorCard error={progress.error} onRetry={() => void progress.reload()} />
      ) : progress.data ? (
        <SharedProgressView view={view} name={friend.display_name} asOf={shared?.as_of} />
      ) : null}

      {prefs.social && !view.empty && <Button title="Compare with me" icon="git-compare-outline" variant="tonal" onPress={() => router.push({ pathname: '/social/compare/[id]', params: { id: friend.id } })} />}

      <Group>
        <ListRow
          icon="person-remove-outline"
          title="Remove friend"
          subtitle="Shares between you are withdrawn. You can invite each other again."
          onPress={async () => {
            if (!(await confirm({ title: `Remove ${friend.display_name}?`, message: 'You stop seeing each other’s posts, shared items and progression.', confirm: 'Remove', destructive: true }))) return;
            const r = await socialApi().removeFriend(friend.id);
            toast(r.ok ? 'Removed' : r.error);
            if (r.ok) router.back();
          }}
        />
        <ListRow
          icon="hand-left-outline"
          title="Block"
          subtitle="They can’t see you or invite you again."
          destructive
          onPress={async () => {
            if (
              !(await confirm({
                title: `Block ${friend.display_name}?`,
                message: 'They are removed from your friends and can no longer see anything of yours or send you invites. You can unblock in Friends settings.',
                confirm: 'Block',
                destructive: true,
              }))
            )
              return;
            const r = await socialApi().block(friend.id);
            toast(r.ok ? 'Blocked' : r.error);
            if (r.ok) router.back();
          }}
        />
      </Group>
    </Stack>
  );
}
