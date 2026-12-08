/**
 * The rest timer on the game screen: always visible, with −30 s, +30 s, pause and skip as on
 * the workout screen. When rest ends it turns into a clear "Rest over — Back to workout"
 * action, but never covers or stops the game and never navigates by itself. The end-of-rest
 * alert itself still comes from RestWatcher at the app root, as everywhere else.
 *
 * It only reads the timer and calls the timer store's own user actions (the same buttons as
 * the workout screen); the games never write the timer.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { formatDuration } from '@/core/dates';
import { overtimeMs, progress, remainingMs } from '@/core/training/timer';
import { usePrefs } from '@/hooks/usePrefs';
import { useRestTimer } from '@/state/timer';
import { Button, Icon, ProgressBar, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { useRestNow } from './hooks';

/** Same height in every state, so the board above never jumps when rest ends. */
const BAR_H = 55;

export function GameRestBar({ visible, onBack, bottomInset }: { visible: boolean; onBack: () => void; bottomInset: number }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const timer = useRestTimer((s) => s.timer);
  const now = useRestNow(timer, prefs.timer_count_up, visible);
  const { adjust, skip, pause, resume } = useRestTimer.getState();
  const wrap = (children: ReactNode, tint?: boolean) => (
    <View
      style={{
        paddingHorizontal: space.md,
        paddingTop: space.sm,
        paddingBottom: Math.max(bottomInset, space.sm),
        backgroundColor: tint ? c.accentSoft : c.bg,
        borderTopWidth: 1,
        borderTopColor: tint ? c.accent : c.border,
      }}
    >
      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center' }}>{children}</View>
    </View>
  );

  if (!timer)
    return wrap(
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: BAR_H }}>
        <Icon name="timer-outline" size={18} color={c.textMuted} />
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          No rest timer running
        </Text>
        <Button title="Back to workout" size="sm" variant="secondary" onPress={onBack} />
      </View>,
    );

  const paused = timer.pausedRemainingMs != null;
  const rem = remainingMs(timer, now);
  const finished = rem <= 0 && !paused;
  const next = timer.reason ?? timer.label;

  if (finished) {
    const over = Math.floor(overtimeMs(timer, now) / 1000);
    const extra = prefs.timer_count_up && over > 0 ? `+${formatDuration(over)}` : null;
    return wrap(
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: BAR_H }} accessibilityLiveRegion="assertive">
        <Icon name="checkmark-circle" size={26} color={c.accent} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyStrong" tone="accent" numberOfLines={1}>
            Rest over
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1} tabular>
            {[extra, next].filter(Boolean).join(' · ') || 'Time for your next set'}
          </Text>
        </View>
        <Button title="Back to workout" onPress={onBack} />
      </View>,
      true,
    );
  }

  const display = formatDuration(Math.ceil(rem / 1000));
  return wrap(
    <View style={{ gap: space.xs, minHeight: BAR_H }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <BarButton label="−30" a11y="Subtract 30 seconds" onPress={() => adjust(-30)} />
        <Pressable
          onPress={() => (paused ? resume() : pause())}
          accessibilityRole="button"
          accessibilityLabel={`Rest ${paused ? 'paused ' : ''}${display}. ${next}. ${paused ? 'Resume' : 'Pause'} timer`}
          style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text variant="metricLarge" tabular style={{ fontSize: 28, lineHeight: 32 }}>
              {display}
            </Text>
            <Icon name={paused ? 'play' : 'pause'} size={13} color={c.textMuted} />
          </View>
          <Text variant="caption" tone="muted" numberOfLines={1} accessibilityElementsHidden importantForAccessibility="no">
            {paused ? 'Paused' : ''}
            {paused && next ? ' · ' : ''}
            {next || (paused ? '' : 'Rest')}
          </Text>
        </Pressable>
        <BarButton label="+30" a11y="Add 30 seconds" onPress={() => adjust(30)} />
        <Pressable onPress={skip} accessibilityRole="button" accessibilityLabel="Skip rest" style={{ minWidth: 52, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="smallStrong" tone="accent">
            Skip
          </Text>
        </Pressable>
      </View>
      <ProgressBar value={progress(timer, now)} height={3} />
    </View>,
  );
}

function BarButton({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => ({ width: 52, height: 48, borderRadius: radius.md, backgroundColor: pressed ? c.surface3 : c.surface2, alignItems: 'center', justifyContent: 'center' })}
    >
      <Text variant="bodyStrong" tabular>
        {label}
      </Text>
    </Pressable>
  );
}
