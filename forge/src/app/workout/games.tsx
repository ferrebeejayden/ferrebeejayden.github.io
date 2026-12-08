/**
 * Rest-time games (/workout/games). Opened from the rest timer with "Play while resting", on
 * top of the active workout, which stays mounted underneath: going back returns to exactly
 * where the lifter was (scroll position, typed values, open sets). The rest timer stays on
 * screen; games never write it or the workout. Games are just for fun: no XP, levels,
 * achievements or rewards.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GAMES } from '@/features/games/catalogue';
import { GamePicker } from '@/features/games/GamePicker';
import { GameRestBar } from '@/features/games/GameRestBar';
import { gamesEnabled } from '@/features/games/gate';
import { useGameVisible } from '@/features/games/hooks';
import { MemoryGame } from '@/features/games/memory/MemoryGame';
import { MergeGame } from '@/features/games/merge/MergeGame';
import { ReactionGame } from '@/features/games/reaction/ReactionGame';
import { SnakeGame } from '@/features/games/snake/SnakeGame';
import { useGames } from '@/features/games/store';
import { usePrefs } from '@/hooks/usePrefs';
import { useWorkout } from '@/state/workout';
import { EmptyState } from '@/ui/layout';
import { Icon, IconButton, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

export default function RestGames() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const prefs = usePrefs();
  const enabled = gamesEnabled(prefs);
  const hasWorkout = useWorkout((s) => !!s.draft);
  const current = useGames((s) => s.current);
  const visible = useGameVisible();
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => useGames.getState().loadBest(), []);
  // Hidden, covered or left: anything that runs on a clock stops (Snake pauses, a reaction round is dropped).
  useEffect(() => {
    if (!visible) useGames.getState().suspend();
  }, [visible]);
  useEffect(() => () => useGames.getState().suspend(), []);

  const back = () => {
    useGames.getState().suspend();
    if (router.canGoBack()) router.back();
    else router.replace(hasWorkout ? '/workout' : '/');
  };

  // Landscape tablets and wide windows: board on the left, score and controls beside it.
  const wide = !!area && area.w >= 640 && area.w > area.h * 1.2;
  const game = current ? GAMES[current] : null;
  const props = { visible: visible && enabled, wide };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingVertical: space.xs, gap: space.xs }}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back to workout"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, minWidth: 96, paddingRight: space.sm, borderRadius: radius.md, opacity: pressed ? 0.6 : 1 })}
        >
          <Icon name="chevron-back" size={24} color={c.accent} />
          <Text variant="bodyStrong" tone="accent">
            Workout
          </Text>
        </Pressable>
        <Text variant="bodyStrong" center numberOfLines={1} style={{ flex: 1 }} accessibilityRole="header">
          {game ? game.name : 'Rest games'}
        </Text>
        <View style={{ minWidth: 96, alignItems: 'flex-end' }}>
          {game && enabled ? <IconButton name="grid-outline" label="All games" onPress={() => useGames.getState().choose(null)} /> : null}
        </View>
      </View>

      <View style={{ flex: 1 }} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {!enabled ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <EmptyState icon="game-controller-outline" title="Rest games are off" message="Turn on “Games while resting” in Workout settings to play during rest." action="Back to workout" onAction={back} />
          </View>
        ) : current === 'snake' ? (
          <SnakeGame {...props} />
        ) : current === 'merge' ? (
          <MergeGame {...props} />
        ) : current === 'memory' ? (
          <MemoryGame {...props} />
        ) : current === 'reaction' ? (
          <ReactionGame {...props} />
        ) : (
          <GamePicker />
        )}
      </View>

      <GameRestBar visible={visible} onBack={back} bottomInset={insets.bottom} />
    </View>
  );
}
