import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { formatDuration } from '@/core/dates';
import { remainingMs } from '@/core/training/timer';
import { activeMs, isPaused } from '@/core/training/workoutTime';
import { draftStats } from '@/core/workout';
import { useNow } from '@/hooks/useNow';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';
import { Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

export const ACTIVE_BAR_HEIGHT = 56;

/** Floating "workout in progress" bar shown above the tab bar. */
export function ActiveWorkoutBar() {
  const draft = useWorkout((s) => s.draft);
  const timer = useRestTimer((s) => s.timer);
  const paused = isPaused(draft);
  const now = useNow(1000, !!draft && !paused);
  const { c } = useTheme();
  if (!draft) return null;
  const st = draftStats(draft);
  const elapsed = formatDuration(Math.floor(activeMs(draft, paused ? Date.now() : now) / 1000));
  const rest = timer ? Math.ceil(remainingMs(timer, now) / 1000) : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${paused ? 'Paused: ' : 'Resume '}${draft.name}`}
      onPress={() => router.push('/workout')}
      style={{ marginHorizontal: space.md, marginBottom: space.sm, height: ACTIVE_BAR_HEIGHT, borderRadius: radius.lg, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong, paddingHorizontal: space.md, justifyContent: 'center' }}
    >
      <Row justify="space-between">
        <Row gap={space.sm} style={{ flex: 1 }}>
          {paused ? <Icon name="pause" size={12} color={c.warning} /> : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />}
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong" numberOfLines={1}>
              {draft.name}
            </Text>
            <Text variant="caption" tone={paused ? 'warning' : 'muted'} tabular>
              {paused ? 'Paused · ' : ''}
              {elapsed} · {st.done}/{st.sets} sets
            </Text>
          </View>
        </Row>
        {timer && rest > 0 ? (
          <Row gap={4}>
            <Icon name="timer-outline" size={16} color={c.accent} />
            <Text variant="smallStrong" tone="accent" tabular>
              {formatDuration(rest)}
            </Text>
          </Row>
        ) : (
          <Icon name="chevron-up" size={20} color={c.textMuted} />
        )}
      </Row>
    </Pressable>
  );
}
