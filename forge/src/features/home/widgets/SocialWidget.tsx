/**
 * Social widget: the latest workouts and records friends posted (never body weight, food or
 * health data: posts don't carry any). Offered in the catalogue only once Friends is set up
 * (see useWidgetAvailability); offline or signed out, it says so instead of showing nothing.
 */
import { router } from 'expo-router';
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatDay } from '@/core/dates';
import { socialApi } from '@/features/social/api';
import { Avatar, useResult } from '@/features/social/ui';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { WidgetCard, WidgetEmpty } from '../WidgetCard';

export function FriendsWidget({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const feed = useResult(() => socialApi().feed({ limit: 12 }), []);
  const posts = (feed.data ?? []).filter((it) => !it.mine).slice(0, 3);
  const open = () => router.push('/social');
  return (
    <WidgetCard id="friends" title="Friends" action="Open" onAction={open} style={style}>
      {feed.loading && !feed.data ? (
        <ActivityIndicator color={c.accent} style={{ alignSelf: 'flex-start' }} accessibilityLabel="Loading friends’ activity" />
      ) : feed.error ? (
        <WidgetEmpty title="Friends’ activity isn’t available" message={feed.error} action="Try again" onAction={() => void feed.reload()} />
      ) : !posts.length ? (
        <WidgetEmpty title="Nothing from friends yet" message="When friends post a finished workout or a record, it shows up here." action="Invite a friend" onAction={() => router.push('/social/invite')} />
      ) : (
        <Stack gap={space.md}>
          {posts.map((it) => {
            const who = it.author?.display_name ?? 'A friend';
            const what = it.post.kind === 'workout' ? 'finished a workout' : 'set a record';
            return (
              <Row key={it.post.id} gap={space.md} accessible accessibilityLabel={`${who} ${what}: ${it.post.title}, ${formatDay(it.post.performed_on, 'short')}`}>
                <Avatar profile={it.author} size={32} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="smallStrong" numberOfLines={1}>
                    {who}
                    <Text variant="small" tone="muted">
                      {` ${what}`}
                    </Text>
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {it.post.title} · {formatDay(it.post.performed_on, 'short')}
                  </Text>
                </View>
              </Row>
            );
          })}
        </Stack>
      )}
    </WidgetCard>
  );
}
