/**
 * Reaction screen: one big panel. Tap to start, wait for the colour change, tap. The only
 * timer is the wait before the change; it is cleared when the screen is hidden or left, and
 * that round is dropped (it can't be timed fairly).
 */
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';

import { haptic } from '@/services/haptics';
import { Icon, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { monotonicNow } from '../hooks';
import { useGames } from '../store';
import { GameHud, HudButton, instantPress } from '../ui';
import { average } from './logic';

export function ReactionGame({ visible, wide }: { visible: boolean; wide: boolean }) {
  const { c } = useTheme();
  const s = useGames((x) => x.reaction);
  const best = useGames((x) => x.best.reaction);
  const newBest = useGames((x) => x.newBest === 'reaction');
  const g = useGames.getState();

  const phase = s?.phase;
  const delay = s?.delayMs ?? 0;
  useEffect(() => {
    if (phase !== 'waiting' || !visible) return;
    const id = setTimeout(() => useGames.getState().reactionShow(monotonicNow()), delay);
    return () => clearTimeout(id);
  }, [phase, delay, visible]);

  if (!s) return null;
  const avg = average(s);
  const go = s.phase === 'go';
  const view = {
    ready: { title: 'Tap to start', body: 'When the panel changes colour, tap as fast as you can.', icon: 'flash' as const },
    waiting: { title: 'Wait for it…', body: 'Tap when the colour changes.', icon: 'hourglass-outline' as const },
    go: { title: 'Tap!', body: '', icon: 'flash' as const },
    result: { title: `${s.lastMs ?? 0} ms`, body: newBest ? 'New best! Tap to go again.' : 'Tap to go again.', icon: 'speedometer-outline' as const },
    early: { title: 'Too soon', body: 'Wait for the colour to change. Tap to try again.', icon: 'alert-circle-outline' as const },
  }[s.phase];
  const fg = go ? c.onAccent : s.phase === 'early' ? c.warning : c.text;

  const panel = (
    <Pressable
      {...instantPress}
      onPressIn={() => {
        const st = useGames.getState();
        const before = st.reaction?.phase;
        st.reactionTap(monotonicNow());
        const after = useGames.getState().reaction?.phase;
        if (after === 'result') haptic('selection');
        else if (after === 'early' && before === 'waiting') haptic('warning');
      }}
      accessibilityRole="button"
      accessibilityLabel={`${view.title}. ${view.body}`}
      accessibilityLiveRegion="assertive"
      style={{
        flex: 1,
        minHeight: 220,
        borderRadius: radius.xl,
        backgroundColor: go ? c.accent : s.phase === 'waiting' ? c.surface3 : c.surface2,
        borderWidth: s.phase === 'early' ? 2 : 1,
        borderColor: s.phase === 'early' ? c.warning : go ? c.accent : c.border,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space.xl,
        gap: space.md,
      }}
    >
      <Icon name={view.icon} size={go ? 64 : 40} color={go ? c.onAccent : s.phase === 'result' ? c.accent : c.textMuted} />
      <Text variant={go || s.phase === 'result' ? 'display' : 'h1'} color={fg} center tabular>
        {view.title}
      </Text>
      {view.body ? (
        <Text variant="body" tone="muted" center style={{ maxWidth: 300 }}>
          {view.body}
        </Text>
      ) : null}
    </Pressable>
  );

  const hud = (
    <GameHud
      stats={[
        { label: 'Last', value: s.lastMs != null ? `${s.lastMs} ms` : '—', accent: true },
        { label: 'Average', value: avg != null ? `${avg} ms` : '—' },
        { label: 'Best', value: best != null ? `${best} ms` : '—' },
      ]}
    >
      <HudButton icon="refresh" label="Clear this session’s times" onPress={() => g.newGame('reaction')} />
    </GameHud>
  );
  const note = (
    <Text variant="caption" tone="muted" center>
      Average covers your last 5 tries. Taps before the change don’t count.
    </Text>
  );

  if (wide)
    return (
      <View style={{ flex: 1, flexDirection: 'row', gap: space.xl, padding: space.md }}>
        {panel}
        <View style={{ width: 280, justifyContent: 'center', gap: space.lg }}>
          {hud}
          {note}
        </View>
      </View>
    );
  return (
    <View style={{ flex: 1, paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm }}>
      {hud}
      {panel}
      {note}
    </View>
  );
}
