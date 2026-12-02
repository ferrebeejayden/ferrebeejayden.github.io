import { Pressable, View } from 'react-native';

import { formatDuration } from '@/core/dates';
import { overtimeMs, progress, remainingMs } from '@/core/training/timer';
import { useNow } from '@/hooks/useNow';
import { usePrefs } from '@/hooks/usePrefs';
import { useRestTimer } from '@/state/timer';
import { Icon, ProgressBar, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

/** Rest timer dock (−30s · countdown · +30s), matching the active-workout mockup. */
export function RestTimerPanel() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const timer = useRestTimer((s) => s.timer);
  const { adjust, skip, pause, resume, restart } = useRestTimer.getState();
  const now = useNow(250, !!timer);
  if (!timer) return null;
  const rem = remainingMs(timer, now);
  const over = overtimeMs(timer, now);
  const finished = rem <= 0 && timer.pausedRemainingMs == null;
  const paused = timer.pausedRemainingMs != null;
  const display = finished ? (prefs.timer_count_up ? `+${formatDuration(Math.floor(over / 1000))}` : '00:00') : formatDuration(Math.ceil(rem / 1000));

  return (
    <View style={{ backgroundColor: c.surface2, borderRadius: radius.xl, padding: space.md, gap: space.sm }} accessibilityLiveRegion="polite">
      <Row justify="space-between">
        <Text variant="overline" tone={finished ? 'accent' : 'muted'}>
          {finished ? 'Rest complete' : paused ? 'Rest paused' : 'Rest'}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1, textAlign: 'right', marginLeft: space.sm }}>
          {timer.reason ?? timer.label}
        </Text>
      </Row>
      <Row justify="space-between">
        <TimerButton label="−30s" a11y="Subtract 30 seconds" onPress={() => adjust(-30)} disabled={finished} />
        <Pressable onPress={() => (finished ? restart() : paused ? resume() : pause())} accessibilityRole="button" accessibilityLabel={`${display}. ${paused ? 'Resume' : finished ? 'Restart' : 'Pause'} timer`} style={{ alignItems: 'center', minWidth: 130 }}>
          <Text variant="metricLarge" style={{ color: finished ? c.accent : c.text, fontSize: 44, lineHeight: 50 }}>
            {display}
          </Text>
          <Row gap={4}>
            <Icon name={finished ? 'refresh' : paused ? 'play' : 'pause'} size={12} color={c.textMuted} />
            <Text variant="caption" tone="muted">
              {finished ? 'Restart' : paused ? 'Resume' : 'Pause'}
            </Text>
          </Row>
        </Pressable>
        <TimerButton label="+30s" a11y="Add 30 seconds" onPress={() => adjust(30)} />
      </Row>
      <Row gap={space.sm}>
        <ProgressBar value={finished ? 1 : progress(timer, now)} style={{ flex: 1 }} height={4} />
        <Pressable onPress={skip} accessibilityRole="button" accessibilityLabel={finished ? 'Dismiss timer' : 'Skip rest'} hitSlop={10} style={{ paddingHorizontal: space.sm, minHeight: 32, justifyContent: 'center' }}>
          <Text variant="smallStrong" tone="accent">
            {finished ? 'Dismiss' : 'Skip'}
          </Text>
        </Pressable>
      </Row>
    </View>
  );
}

function TimerButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={a11y} style={({ pressed }) => ({ width: 72, height: 48, borderRadius: radius.lg, backgroundColor: pressed ? c.surface3 : c.surface, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 })}>
      <Text variant="bodyStrong" tabular>
        {label}
      </Text>
    </Pressable>
  );
}
