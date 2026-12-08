/** The list of rest-time games, with each one's best score and whether one is part way through. */
import { Pressable, ScrollView, View } from 'react-native';

import { confirm } from '@/ui/inputs';
import { TextAction } from '@/ui/layout';
import { Badge, Icon, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { GAME_IDS, GAMES } from './catalogue';
import { bestText, inProgress, useGames } from './store';
import { GameGlyph } from './ui';

export function GamePicker() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const state = useGames();
  const cols = bp === 'phone' ? 2 : 4;
  const hasBest = GAME_IDS.some((id) => state.best[id] != null);
  return (
    <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, width: '100%', maxWidth: 920, alignSelf: 'center' }}>
      <Text variant="small" tone="muted">
        A quick game while you rest. The timer keeps running and your workout stays exactly where you left it.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {GAME_IDS.map((id) => {
          const g = GAMES[id];
          const going = inProgress(state, id);
          return (
            <Pressable
              key={id}
              onPress={() => state.choose(id)}
              accessibilityRole="button"
              accessibilityLabel={`${g.name}. ${g.blurb} ${bestText(id, state.best[id])}.${going ? ' Game in progress.' : ''}`}
              style={({ pressed }) => ({
                flexBasis: `${100 / cols - 3}%`,
                flexGrow: 1,
                minHeight: 150,
                borderRadius: radius.lg,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: pressed ? c.surface2 : c.surface,
                padding: space.md,
                gap: space.xs,
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <GameGlyph id={id} size={26} />
                </View>
                {going ? <Badge label="Continue" tone="accent" /> : null}
              </View>
              <Text variant="h3" style={{ marginTop: space.xs }}>
                {g.name}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={3} style={{ flex: 1 }}>
                {g.blurb}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="trophy-outline" size={12} color={c.textFaint} />
                <Text variant="caption" tone="faint" tabular numberOfLines={1}>
                  {bestText(id, state.best[id])}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', paddingHorizontal: space.xs }}>
        <Icon name="information-circle-outline" size={16} color={c.textFaint} style={{ marginTop: 1 }} />
        <Text variant="caption" tone="faint" style={{ flex: 1 }}>
          Just for fun: games don’t earn XP, levels, achievements or rewards. Best scores stay on this device. Turn games off in Workout settings.
        </Text>
      </View>
      {hasBest && (
        <View style={{ alignItems: 'flex-start' }}>
          <TextAction
            label="Reset best scores"
            onPress={async () => {
              if (await confirm({ title: 'Reset best scores?', message: 'Best scores for all four games are cleared on this device. Your workouts aren’t affected.', confirm: 'Reset', destructive: true })) state.clearBest();
            }}
          />
        </View>
      )}
    </ScrollView>
  );
}
