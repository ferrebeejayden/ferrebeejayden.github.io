/**
 * Building blocks for achievements: a tile for the collection grid, a row with a progress bar for
 * what's next, and a compact badge for strips. All draw the real stored achievements and the
 * engine's progress (features/achievements/model.ts); nothing is invented.
 */
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Achievement, AchievementProgress } from '@/core/progression/achievements';
import { Badge, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { AchievementIcon } from '@/ui/progression';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { earnedDate, entryA11y, hasProgressBar, progressShare, progressText, type BoardEntry } from './model';

/** A cell of the collection: badge, title, earned day or progress. */
export function AchievementTile({ entry, onPress, fresh, style }: { entry: BoardEntry; onPress: () => void; /** Earned since last seen: a "New" badge. */ fresh?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  const a = entry.achievement;
  const earned = !!entry.earned;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${entryA11y(entry)}${fresh ? ', new' : ''}`}
      accessibilityHint="Opens the achievement"
      style={({ pressed }) => [
        {
          flex: 1,
          minWidth: 0,
          alignItems: 'center',
          gap: 6,
          paddingVertical: space.sm,
          paddingHorizontal: 4,
          borderRadius: ui.controlRadius,
          backgroundColor: pressed ? c.surface2 : 'transparent',
        },
        style,
      ]}
      {...insetFocus}
    >
      <View>
        <AchievementIcon icon={a.icon} tier={a.tier} earned={earned} size={56} decorative />
        {entry.earned?.pinnedAt != null && (
          <View style={{ position: 'absolute', top: -2, right: -4, width: 20, height: 20, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="pin" size={11} color={c.accent} />
          </View>
        )}
      </View>
      <Text variant="caption" weight="700" center numberOfLines={2} color={earned ? c.text : c.textMuted}>
        {a.title}
      </Text>
      {fresh ? (
        <Badge label="New" tone="accent" />
      ) : earned ? (
        <Text variant="caption" tone="faint" center numberOfLines={1} tabular style={{ fontSize: 11 }}>
          {earnedDate(entry.earned!.earnedOn)}
        </Text>
      ) : hasProgressBar(a) ? (
        <View style={{ alignSelf: 'stretch', paddingHorizontal: 8, gap: 3 }}>
          <ProgressBar value={progressShare(entry.progress)} color={c.textMuted} height={3} />
          <Text variant="caption" tone="faint" center numberOfLines={1} tabular style={{ fontSize: 11 }}>
            {`${Math.floor(entry.progress.value).toLocaleString('en-GB')}/${entry.progress.target.toLocaleString('en-GB')}`}
          </Text>
        </View>
      ) : (
        <Text variant="caption" tone="faint" center numberOfLines={1} style={{ fontSize: 11 }}>
          Not yet
        </Text>
      )}
    </Pressable>
  );
}

/** A row for something to aim for: badge, title, what it takes, a progress bar and the count. */
export function UpcomingRow({ achievement: a, progress, onPress, compact }: { achievement: Achievement; progress: AchievementProgress; onPress?: () => void; compact?: boolean }) {
  const { c, ui } = useTheme();
  const text = progressText({ achievement: a, progress, earned: null });
  const body = (
    <Row gap={space.md} align="center">
      <AchievementIcon icon={a.icon} tier={a.tier} earned={false} size={compact ? 40 : 48} decorative />
      <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Row gap={space.sm}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
            {a.title}
          </Text>
          <Text variant="caption" tone="muted" tabular numberOfLines={1}>
            {hasProgressBar(a) ? `${Math.round(progressShare(progress) * 100)}%` : ''}
          </Text>
        </Row>
        {!compact && (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {a.description}
          </Text>
        )}
        {hasProgressBar(a) && <ProgressBar value={progressShare(progress)} color={c.accent} height={5} />}
        <Text variant="caption" tone="faint" tabular numberOfLines={1}>
          {text}
        </Text>
      </Stack>
    </Row>
  );
  const label = `${a.title}. ${a.description} ${text}`;
  if (!onPress)
    return (
      <View accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ borderRadius: ui.controlRadius, paddingVertical: 4, opacity: pressed ? 0.8 : 1 })}
      {...insetFocus}
    >
      {body}
    </Pressable>
  );
}

/** Small badge with its title underneath, for horizontal strips (recent or pinned). */
export function AchievementChip({ entry, onPress, width = 84 }: { entry: BoardEntry; onPress?: () => void; width?: number }) {
  const { c } = useTheme();
  const a = entry.achievement;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'image'}
      accessibilityLabel={entryA11y(entry)}
      style={({ pressed }) => ({ width, alignItems: 'center', gap: 4, paddingVertical: 4, borderRadius: radius.md, opacity: pressed ? 0.8 : 1 })}
      {...insetFocus}
    >
      <AchievementIcon icon={a.icon} tier={a.tier} earned={!!entry.earned} size={48} decorative />
      <Text variant="caption" weight="600" center numberOfLines={2} color={c.text} style={{ fontSize: 11, lineHeight: 14 }}>
        {a.title}
      </Text>
    </Pressable>
  );
}
