import { router } from 'expo-router';
import { useState } from 'react';

import { relativeDay } from '@/core/dates';
import { kvGet } from '@/db/helpers';
import { socialApi } from '@/features/social/api';
import type { Challenge, ChallengeMetric, FeedItem, PublicProfile } from '@/features/social/types';
import { Avatar, challengeDates, ErrorCard, isoDay, METRIC_LABEL, PostCard, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection, TileRow } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Tab = 'feed' | 'friends' | 'challenges';

export default function Friends() {
  const [tab, setTab] = useState<Tab>('feed');
  return (
    <Screen
      back
      title="Friends"
      subtitle="Share workouts, cheer each other on and run challenges"
      right={<IconButton name="settings-outline" label="Friends settings and privacy" onPress={() => router.push('/social/settings')} />}
    >
      <SocialGate
        intro={
          <Text variant="small" tone="muted">
            Train with friends: share workouts and training plans, cheer each other on, and run small challenges. Nothing is shared until you choose to.
          </Text>
        }
      >
        {(me) => (
          <Stack gap={space.lg}>
            <PendingInvite />
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'feed', label: 'Feed' },
                { value: 'friends', label: 'Friends' },
                { value: 'challenges', label: 'Challenges' },
              ]}
            />
            {tab === 'feed' ? <Feed /> : tab === 'friends' ? <FriendsList me={me} /> : <Challenges />}
          </Stack>
        )}
      </SocialGate>
    </Screen>
  );
}

/** An invite link opened before signing in is remembered so it can be finished here. */
function PendingInvite() {
  const code = kvGet<string | null>('social.pendingInvite', null);
  if (!code) return null;
  return (
    <Group>
      <ListRow icon="mail-unread-outline" title="Finish accepting an invite" subtitle="You opened a friend invite earlier." onPress={() => router.push({ pathname: '/invite/[code]', params: { code } })} />
    </Group>
  );
}

function Feed() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const feed = useResult(() => socialApi().feed({ limit: 50 }), []);
  const inbox = useResult(() => socialApi().inbox(), []);
  const [menu, setMenu] = useState<FeedItem | null>(null);

  const kudos = async (it: FeedItem) => {
    const r = await socialApi().kudos(it.post.id, !it.kudosByMe);
    if (!r.ok) return toast(r.error);
    void feed.reload();
  };

  return (
    <Stack gap={space.md}>
      {!!inbox.data?.length && (
        <InfoSection title="Shared with you" icon="gift-outline" iconColor={toneColor(c, 'info')}>
          <Group>
            {inbox.data.map((s) => (
              <TileRow
                key={s.id}
                icon={s.kind === 'program' ? 'calendar-outline' : 'barbell-outline'}
                color={toneColor(c, s.kind === 'program' ? 'hypertrophy' : 'strength')}
                title={s.title}
                subtitle={`${s.kind === 'program' ? 'Training plan' : 'Workout'} from ${s.owner?.display_name ?? 'a friend'} · ${relativeDay(s.created_at.slice(0, 10))}`}
                onPress={() => router.push({ pathname: '/social/shared/[id]', params: { id: s.id } })}
              />
            ))}
          </Group>
        </InfoSection>
      )}
      <Row gap={space.sm}>
        <Button title="Post a workout" icon="share-outline" variant="tonal" style={{ flex: 1 }} onPress={() => router.push('/social/post')} />
      </Row>
      {feed.error && <ErrorCard error={feed.error} onRetry={() => void feed.reload()} />}
      {feed.data && !feed.data.length && (
        <>
          <Card padded={false}>
            <EmptyState icon="newspaper-outline" title="No posts yet" message="When you or your friends post a finished workout or a PR, it shows up here. Only friends ever see posts." />
          </Card>
          <Button title="Invite a friend" icon="person-add-outline" onPress={() => router.push('/social/invite')} />
        </>
      )}
      {feed.data?.map((it) => (
        <PostCard key={it.post.id} item={it} unit={prefs.unit_weight} onKudos={it.mine ? undefined : () => void kudos(it)} onMenu={() => setMenu(it)} />
      ))}
      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.post.title}>
        {menu?.mine ? (
          <Group>
            <ListRow
              icon="trash-outline"
              title="Delete this post"
              destructive
              onPress={async () => {
                const id = menu.post.id;
                setMenu(null);
                const r = await socialApi().deletePost(id);
                toast(r.ok ? 'Post deleted' : r.error);
                void feed.reload();
              }}
            />
          </Group>
        ) : (
          menu && (
            <Group>
              <ListRow
                icon="hand-left-outline"
                title={`Block ${menu.author?.display_name ?? 'this person'}`}
                subtitle="Removes them as a friend. They can’t see anything of yours."
                destructive
                onPress={async () => {
                  const who = menu.author;
                  setMenu(null);
                  if (!who) return;
                  if (
                    !(await confirm({
                      title: `Block ${who.display_name}?`,
                      message: 'They are removed from your friends and can no longer see your posts, shares or challenges. You can unblock in Friends settings.',
                      confirm: 'Block',
                      destructive: true,
                    }))
                  )
                    return;
                  const r = await socialApi().block(who.id);
                  toast(r.ok ? 'Blocked' : r.error);
                  void feed.reload();
                }}
              />
            </Group>
          )
        )}
      </Sheet>
    </Stack>
  );
}

function FriendsList({ me }: { me: PublicProfile }) {
  const { c } = useTheme();
  const friends = useResult(() => socialApi().friends(), []);
  const [code, setCode] = useState('');
  const [sel, setSel] = useState<PublicProfile | null>(null);
  const cleaned = code.toUpperCase().replace(/[^A-Z0-9]/g, '');

  return (
    <Stack gap={space.md}>
      <Group>
        <ListRow left={<Avatar profile={me} size={36} />} title={`${me.display_name} (you)`} subtitle={`@${me.handle}`} onPress={() => router.push('/social/settings')} />
      </Group>
      <Button title="Invite a friend" icon="person-add-outline" onPress={() => router.push('/social/invite')} />
      <InfoSection title="Have an invite code?" icon="key-outline" iconColor={toneColor(c, 'info')}>
        <Row gap={space.sm} align="flex-end">
          <TextField label="Invite code" accessibilityLabel="Invite code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} containerStyle={{ flex: 1 }} placeholder="ABCD-EFGH-JKMN" />
          <Button title="Open" variant="secondary" disabled={cleaned.length !== 12} onPress={() => router.push({ pathname: '/invite/[code]', params: { code: cleaned } })} />
        </Row>
      </InfoSection>
      {friends.error && <ErrorCard error={friends.error} onRetry={() => void friends.reload()} />}
      {friends.data && !friends.data.length && (
        <Card padded={false}>
          <EmptyState icon="people-outline" title="No friends yet" message="Send an invite link. Friends are only added through invites, so nobody can find you by searching." />
        </Card>
      )}
      {!!friends.data?.length && (
        <InfoSection title={`Friends · ${friends.data.length}`} icon="people-outline" iconColor={toneColor(c, 'info')}>
          <Group>
            {friends.data.map((f) => (
              <ListRow key={f.id} left={<Avatar profile={f} size={36} />} title={f.display_name} subtitle={`@${f.handle}`} onPress={() => setSel(f)} />
            ))}
          </Group>
        </InfoSection>
      )}
      <Sheet visible={!!sel} onClose={() => setSel(null)} title={sel?.display_name}>
        {sel && (
          <Group>
            <ListRow
              icon="person-remove-outline"
              title="Remove friend"
              subtitle="Shares between you are withdrawn. You can invite each other again."
              onPress={async () => {
                const f = sel;
                setSel(null);
                if (!(await confirm({ title: `Remove ${f.display_name}?`, message: 'You stop seeing each other’s posts and shared items.', confirm: 'Remove', destructive: true }))) return;
                const r = await socialApi().removeFriend(f.id);
                toast(r.ok ? 'Removed' : r.error);
                void friends.reload();
              }}
            />
            <ListRow
              icon="hand-left-outline"
              title="Block"
              subtitle="They can’t see you or invite you again."
              destructive
              onPress={async () => {
                const f = sel;
                setSel(null);
                if (
                  !(await confirm({
                    title: `Block ${f.display_name}?`,
                    message: 'They are removed from your friends and can no longer see anything of yours or send you invites. You can unblock in Friends settings.',
                    confirm: 'Block',
                    destructive: true,
                  }))
                )
                  return;
                const r = await socialApi().block(f.id);
                toast(r.ok ? 'Blocked' : r.error);
                void friends.reload();
              }}
            />
          </Group>
        )}
      </Sheet>
    </Stack>
  );
}

function Challenges() {
  const { c } = useTheme();
  const list = useResult(() => socialApi().challenges(), []);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [metric, setMetric] = useState<ChallengeMetric>('workouts');
  const [weeks, setWeeks] = useState(4);
  const [busy, setBusy] = useState(false);

  const row = (ch: Challenge) => (
    <TileRow
      key={ch.id}
      icon="trophy-outline"
      color={toneColor(c, 'gold')}
      title={ch.title}
      subtitle={`${METRIC_LABEL[ch.metric]} · ${challengeDates(ch)} · ${ch.members} joined${ch.joined ? ' · you’re in' : ''}`}
      onPress={() => router.push({ pathname: '/social/challenge/[id]', params: { id: ch.id } })}
    />
  );

  return (
    <Stack gap={space.md}>
      <Text variant="small" tone="muted">
        Friendly competitions between friends, scored only from workouts members chose to post. Join to appear on the leaderboard.
      </Text>
      <Button title="New challenge" icon="add" onPress={() => setCreating(true)} />
      {list.error && <ErrorCard error={list.error} onRetry={() => void list.reload()} />}
      {list.data && !list.data.length && (
        <Card padded={false}>
          <EmptyState icon="trophy-outline" title="No challenges" message="Start one, like “most workouts this month”, and your friends can join." />
        </Card>
      )}
      {!!list.data?.length && <Group>{list.data.map(row)}</Group>}
      <Sheet
        visible={creating}
        onClose={() => setCreating(false)}
        title="New challenge"
        footer={
          <Button
            title="Create"
            disabled={!title.trim() || busy}
            loading={busy}
            onPress={async () => {
              setBusy(true);
              const r = await socialApi().createChallenge({ title: title.trim(), metric, starts_on: isoDay(0), ends_on: isoDay(weeks * 7 - 1) });
              setBusy(false);
              if (!r.ok) return toast(r.error);
              setCreating(false);
              setTitle('');
              void list.reload();
              router.push({ pathname: '/social/challenge/[id]', params: { id: r.data } });
            }}
          />
        }
      >
        <Stack gap={space.md}>
          <TextField label="Name" accessibilityLabel="Challenge name" value={title} onChangeText={setTitle} maxLength={60} placeholder="December consistency" />
          <Text variant="smallStrong" tone="muted">
            Scored by
          </Text>
          <Segmented
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'workouts', label: 'Workouts' },
              { value: 'sets', label: 'Sets' },
              { value: 'volume', label: 'Volume' },
            ]}
          />
          <Text variant="smallStrong" tone="muted">
            Length (starts today)
          </Text>
          <Segmented
            value={weeks}
            onChange={setWeeks}
            options={[
              { value: 1, label: '1 week' },
              { value: 2, label: '2 weeks' },
              { value: 4, label: '4 weeks' },
              { value: 8, label: '8 weeks' },
            ]}
          />
          <Text variant="caption" tone="faint">
            Friends of yours can see and join it. Only members who switched on “Appear in challenges” are listed. Volume counts weight on the bar only, never body weight.
          </Text>
        </Stack>
      </Sheet>
    </Stack>
  );
}
