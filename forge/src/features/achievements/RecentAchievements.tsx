/**
 * Compact achievement pieces for other screens (Home owns where they go):
 *
 *  - RecentAchievements: the pinned achievements, or else the last few earned, as a strip of
 *    badges with a link to the collection.
 *  - NextMilestone: the next achievement to aim for, with honest progress.
 *
 * Both follow Settings → Progression → Achievements and render nothing (no empty frame) when it
 * is off or there is nothing real to show. `framed` (default) wraps them in a SystemPanel; pass
 * `framed={false}` to drop them into a card or widget that has its own frame and title.
 */
import { router } from 'expo-router';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { usePrefs } from '@/hooks/usePrefs';
import { TextAction } from '@/ui/layout';
import { Row, Stack } from '@/ui/primitives';
import { SystemPanel } from '@/ui/progression';
import { space } from '@/ui/tokens';

import { stripEntries } from './model';
import { AchievementChip, UpcomingRow } from './parts';
import { useAchievements } from './useAchievements';

const openAll = () => router.push('/progress/achievements');

export function RecentAchievements({
  limit = 3,
  source = 'auto',
  framed = true,
  title,
  style,
}: {
  /** Most badges shown (default 3). */
  limit?: number;
  /** `auto`: pinned when any are pinned, else the most recent. */
  source?: 'auto' | 'recent' | 'pinned';
  framed?: boolean;
  title?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const on = usePrefs().progression.achievements;
  const data = useAchievements(0);
  if (!on || !data) return null;
  const entries = stripEntries(data.board, source, limit);
  if (!entries.length) return null;
  const pinned = entries[0]?.earned?.pinnedAt != null && source !== 'recent';
  const strip = (
    <Row gap={space.xs} justify="flex-start" align="flex-start">
      {entries.map((e) => (
        <AchievementChip key={e.achievement.id} entry={e} onPress={openAll} />
      ))}
    </Row>
  );
  if (!framed) return <View style={style}>{strip}</View>;
  return (
    <SystemPanel title={title ?? (pinned ? 'Pinned achievements' : 'Recent achievements')} right={<TextAction label="See all" onPress={openAll} accessibilityLabel="See all achievements" />} style={style}>
      {strip}
    </SystemPanel>
  );
}

export function NextMilestone({ count = 1, framed = true, title = 'Next milestone', style }: { /** How many to list (default 1). */ count?: number; framed?: boolean; title?: string; style?: StyleProp<ViewStyle> }) {
  const on = usePrefs().progression.achievements;
  const data = useAchievements(Math.max(1, count));
  if (!on || !data || !data.upcoming.length) return null;
  const list = (
    <Stack gap={space.sm}>
      {data.upcoming.slice(0, Math.max(1, count)).map((u) => (
        <UpcomingRow key={u.achievement.id} achievement={u.achievement} progress={u.progress} onPress={openAll} compact />
      ))}
    </Stack>
  );
  if (!framed) return <View style={style}>{list}</View>;
  return (
    <SystemPanel title={title} right={<TextAction label="All" onPress={openAll} accessibilityLabel="See all achievements" />} style={style}>
      {list}
    </SystemPanel>
  );
}
