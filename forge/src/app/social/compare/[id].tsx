import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { today } from '@/core/dates';
import { LEVEL_DISCLAIMER, type Rank } from '@/core/progression/rules';
import { socialApi } from '@/features/social/api';
import { buildProgressProfile, compareProgress, friendProgressView, sharedSummary } from '@/features/social/progression';
import { pinnedAchievements, useLocalProgression } from '@/features/social/progressionSource';
import { ProgressionOffNotice } from '@/features/social/progressUi';
import { ok, type PublicProfile } from '@/features/social/types';
import { Avatar, ErrorCard, RankBadge, SocialGate, useResult } from '@/features/social/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Divider, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function CompareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen back title="Compare" subtitle="Only what you both share">
      <SocialGate>{(me) => <Body id={String(id)} me={me} />}</SocialGate>
    </Screen>
  );
}

function Body({ id, me }: { id: string; me: PublicProfile }) {
  const prefs = usePrefs().progression;
  const local = useLocalProgression();
  const friends = useResult(() => socialApi().friends(), []);
  const settings = useResult(() => socialApi().getSettings(), []);
  const friend = friends.data?.find((f) => f.id === id);
  const rows = useResult(async () => (friend && prefs.social ? socialApi().progress([friend.id, me.id]) : ok([])), [friend?.id, me.id, prefs.social]);

  if (friends.error || settings.error || rows.error) {
    const error = friends.error ?? settings.error ?? rows.error!;
    return (
      <ErrorCard
        error={error}
        onRetry={() => {
          void friends.reload();
          void settings.reload();
          void rows.reload();
        }}
      />
    );
  }
  if (!friends.data || !settings.data || !rows.data) return null;
  if (!friend) return <EmptyState icon="person-outline" title="Not a friend" message="You can only compare with friends." />;
  if (!prefs.social) return <ProgressionOffNotice what="Comparisons are hidden" />;

  const theirs = rows.data.find((r) => r.user_id === friend.id) ?? null;
  // Mine: what my switches share, from this device; else what the server last got from me.
  const mine = (local && buildProgressProfile(local, { settings: settings.data, prefs, pinned: pinnedAchievements(), figure: null, today: today() })) || rows.data.find((r) => r.user_id === me.id) || null;
  const cmp = compareProgress(mine, theirs, prefs);
  const mineShared = sharedSummary(settings.data).filter((s) => s !== 'leaderboards' && s !== 'drawn avatar');
  const theirView = friendProgressView(theirs, prefs);

  return (
    <Stack gap={space.lg}>
      <Card>
        <Row gap={space.md}>
          <Person profile={me} label="You" />
          <Person profile={friend} label={friend.display_name} figure={theirs?.avatar_figure} />
        </Row>
      </Card>
      {!cmp.any ? (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="bodyStrong">Nothing to compare yet</Text>
            <Text variant="small" tone="muted">
              A comparison shows only what you both share. {mineShared.length ? `You share your ${mineShared.join(', ')}.` : 'You aren’t sharing any progression.'}{' '}
              {theirView.empty ? `${friend.display_name} isn’t sharing any progression.` : `${friend.display_name} shares different things from you.`}
            </Text>
            <Button title="Choose what I share" variant="secondary" onPress={() => router.push('/social/settings')} />
          </Stack>
        </Card>
      ) : (
        <Card padded={false}>
          <Header name={friend.display_name} />
          {cmp.level && <Line name={friend.display_name} label="Level" mine={String(cmp.level.mine)} theirs={String(cmp.level.theirs)} />}
          {cmp.attributes.map((a) => (
            <Line key={a.key} name={friend.display_name} label={a.label} mine={`Level ${a.mine}`} theirs={`Level ${a.theirs}`} />
          ))}
          {cmp.streak && <Line name={friend.display_name} label="Weekly streak" mine={weeks(cmp.streak.mine)} theirs={weeks(cmp.streak.theirs)} />}
          {!!cmp.mastery.length && (
            <View style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
              <Text variant="smallStrong" tone="muted">
                Exercises you both share
              </Text>
            </View>
          )}
          {cmp.mastery.map((m) => (
            <Line key={m.exercise_id} name={friend.display_name} label={m.name} mine={m.mine} theirs={m.theirs} />
          ))}
        </Card>
      )}
      <Text variant="caption" tone="faint">
        Everyone starts somewhere and trains for their own reasons. This shows only what you both chose to share. {LEVEL_DISCLAIMER}
      </Text>
    </Stack>
  );
}

const weeks = (n: number) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

function Person({ profile, label, figure }: { profile: PublicProfile; label: string; figure?: Parameters<typeof Avatar>[0]['figure'] }) {
  return (
    <Stack gap={space.xs} style={{ flex: 1, alignItems: 'center' }}>
      <Avatar profile={profile} size={48} figure={figure} />
      <Text variant="smallStrong" numberOfLines={1}>
        {label}
      </Text>
    </Stack>
  );
}

function Header({ name }: { name: string }) {
  return (
    <Row gap={space.sm} style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs }}>
      <View style={{ flex: 1.3 }} />
      <Text variant="caption" tone="muted" style={{ flex: 1, textAlign: 'center' }}>
        You
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
        {name}
      </Text>
    </Row>
  );
}

type Cell = string | { rank: Rank; level: number };

function CellView({ v }: { v: Cell }) {
  if (typeof v === 'string')
    return (
      <Text variant="bodyStrong" style={{ textAlign: 'center' }}>
        {v}
      </Text>
    );
  return (
    <Stack gap={2} style={{ alignItems: 'center' }}>
      <RankBadge rank={v.rank} />
      <Text variant="caption" tone="muted">
        Level {v.level}
      </Text>
    </Stack>
  );
}

const cellText = (v: Cell) => (typeof v === 'string' ? v : `rank ${v.rank}, mastery level ${v.level}`);

function Line({ label, mine, theirs, name }: { label: string; mine: Cell; theirs: Cell; name: string }) {
  return (
    <>
      <Divider inset={space.lg} />
      <View accessible accessibilityLabel={`${label}: you ${cellText(mine)}; ${name} ${cellText(theirs)}`}>
        <Row gap={space.sm} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 52 }}>
          <Text variant="small" numberOfLines={2} style={{ flex: 1.3 }}>
            {label}
          </Text>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <CellView v={mine} />
          </View>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <CellView v={theirs} />
          </View>
        </Row>
      </View>
    </>
  );
}
