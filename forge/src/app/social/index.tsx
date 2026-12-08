import { router } from 'expo-router';
import { useState } from 'react';

import { relativeDay, today } from '@/core/dates';
import { kvGet } from '@/db/helpers';
import { socialApi } from '@/features/social/api';
import { prMasteryRank, progressChallengeDates } from '@/features/social/progression';
import { isProgressMetric, ok, PROGRESS_CHALLENGE_METRICS, type Challenge, type ChallengeMetric, type FeedItem, type PublicProfile } from '@/features/social/types';
import { Avatar, challengeDates, ErrorCard, isoDay, METRIC_LABEL, PostCard, SocialGate, useResult } from '@/features/social/ui';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection, TileRow } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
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
  // Authors' shared progression: mastery ranks on PRs and drawn avatars, only where they share them.
  const authors = [...new Set((feed.data ?? []).map((it) => it.post.author_id))].sort();
  const progress = useResult(async () => {
    if (!authors.length) return ok([]);
    const r = await socialApi().progress(authors);
    return r.ok ? r : ok([]); // optional extras: a server without the progression update just shows none
  }, [authors.join(',')]);
  const sharedOf = (id: string) => progress.data?.find((p) => p.user_id === id) ?? null;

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
      {feed.data?.map((it) => {
        const shared = sharedOf(it.post.author_id);
        return (
          <PostCard
            key={it.post.id}
            item={it}
            unit={prefs.unit_weight}
            rank={prMasteryRank(it.post, shared, prefs.progression)}
            figure={shared?.avatar_figure}
            onKudos={it.mine ? undefined : () => void kudos(it)}
            onMenu={() => setMenu(it)}
          />
        );
      })}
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
              <ListRow key={f.id} left={<Avatar profile={f} size={36} />} title={f.display_name} subtitle={`@${f.handle}`} onPress={() => router.push({ pathname: '/social/friend/[id]', params: { id: f.id } })} />
            ))}
          </Group>
        </InfoSection>
      )}
    </Stack>
  );
}

const WORKOUT_METRICS: { value: ChallengeMetric; label: string }[] = [
  { value: 'workouts', label: 'Workouts' },
  { value: 'sets', label: 'Sets' },
  { value: 'volume', label: 'Volume' },
];
const PROGRESS_METRIC_LABEL: Record<(typeof PROGRESS_CHALLENGE_METRICS)[number], string> = {
  consistency: 'Training days',
  improvement: 'Improvement',
  plan: 'Plan completion',
  mastery: 'Mastery',
};

function Challenges() {
  const { c } = useTheme();
  const progression = usePrefs().progression;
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

  const progressMetric = isProgressMetric(metric);
  const metricOptions = progression.social ? [...WORKOUT_METRICS, ...PROGRESS_CHALLENGE_METRICS.map((m) => ({ value: m, label: PROGRESS_METRIC_LABEL[m] }))] : WORKOUT_METRICS;

  return (
    <Stack gap={space.md}>
      <Text variant="small" tone="muted">
        Friendly competitions between friends, scored only from what members chose to share. Join to appear on the leaderboard.
      </Text>
      {progression.social && (
        <Group>
          <TileRow
            icon="podium-outline"
            color={toneColor(c, 'info')}
            title="Progression leaderboards"
            subtitle="Training days, improvement, plan completion, mastery and workouts. Opt-in."
            onPress={() => router.push('/social/leaderboard')}
          />
        </Group>
      )}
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
              const dates = progressMetric ? progressChallengeDates(today(), weeks) : { starts_on: isoDay(0), ends_on: isoDay(weeks * 7 - 1) };
              const r = await socialApi().createChallenge({ title: title.trim(), metric, ...dates });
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
          <Row gap={space.xs} wrap>
            {metricOptions.map((o) => (
              <Chip key={o.value} label={o.label} selected={metric === o.value} onPress={() => setMetric(o.value)} accessibilityLabel={`Scored by ${o.label}`} />
            ))}
          </Row>
          {progressMetric && (
            <Text variant="caption" tone="muted">
              Scored from weekly summaries members share while they’re in the challenge (only members who turn on “Appear in challenges”). Runs whole weeks, Monday to Sunday.
            </Text>
          )}
          <Text variant="smallStrong" tone="muted">
            {progressMetric ? 'Length (starts this Monday)' : 'Length (starts today)'}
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
