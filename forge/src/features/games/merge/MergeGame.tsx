/**
 * Plate Merge screen: a 4 × 4 rack of plates. Swipe on the rack, use the arrow pad, or the
 * arrow keys on the web. Plates slide with a short CSS transition on the web (none with
 * reduced motion); nothing runs between moves.
 */
import { useState } from 'react';
import { Platform, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';

import { haptic } from '@/services/haptics';
import { Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { plateColors } from '../colors';
import { useKeys } from '../hooks';
import { keyDir, type Dir } from '../input';
import { bestText, useGames } from '../store';
import { DPad, GameHud, GameOverlay, HudButton, noTouchScroll, useSwipe } from '../ui';
import { GOAL_LEVEL, plateLabel, toGrid, topLevel } from './logic';

const GAP = 8;
/** Arrow pad button height on phones; the hint line plus the pad (two rows and the gap). */
const PAD = 48;
const CONTROLS_H = 18 + PAD * 2 + space.sm;
const SIDE_W = 280;

export function MergeGame({ visible, wide }: { visible: boolean; wide: boolean }) {
  const { c, reduceMotion } = useTheme();
  const s = useGames((x) => x.merge);
  const best = useGames((x) => x.best.merge);
  const newBest = useGames((x) => x.newBest === 'merge');
  const g = useGames.getState();
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);

  const go = (d: Dir) => {
    const st = useGames.getState();
    const before = st.merge;
    if (!st.mergeMove(d)) return;
    const after = useGames.getState().merge;
    if (after?.over) haptic('warning');
    else if (after?.won && !before?.won) haptic('success');
    else if (after && before && after.score > before.score) haptic('light');
  };
  const swipe = useSwipe(go, false);
  useKeys((key) => {
    const d = keyDir(key);
    if (d) go(d);
    return !!d;
  }, visible);

  if (!s) return null;
  // The rack is as big as fits beside (wide) or above (phone) the hint and arrow pad.
  const avail = area ? (wide ? { w: area.w - SIDE_W - space.xl, h: area.h } : { w: area.w, h: area.h - CONTROLS_H - space.md * 2 }) : null;
  const size = avail ? Math.max(200, Math.floor(Math.min(avail.w, avail.h))) : 0;
  const cell = (size - GAP * (s.size + 1)) / s.size;
  const pos = (i: number) => GAP + i * (cell + GAP);
  const grid = toGrid(s);
  const slideStyle = Platform.OS === 'web' && !reduceMotion ? ({ transitionProperty: 'transform', transitionDuration: '110ms', transitionTimingFunction: 'ease-out' } as unknown as ViewStyle) : null;
  const rowsText = grid.map((row, r) => `Row ${r + 1}: ${row.map((v) => (v == null ? 'empty' : plateLabel(v))).join(', ')}`).join('. ');

  const board = (
    <>
      {size > 0 && (
        <View style={{ width: size, height: size }}>
          <View
            {...swipe}
            style={[{ width: size, height: size, borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }, noTouchScroll]}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Plate rack. ${rowsText}. Swipe or use the arrow buttons to slide the plates.`}
          >
            {grid.map((row, r) =>
              row.map((_, col) => (
                <View key={`slot-${r}-${col}`} style={{ position: 'absolute', left: pos(col), top: pos(r), width: cell, height: cell, borderRadius: radius.md, backgroundColor: c.surface2 }} />
              )),
            )}
            {s.tiles.map((t) => {
              const k = plateColors(c, t.level);
              const d = cell * Math.min(0.96, 0.74 + 0.028 * t.level);
              const label = plateLabel(t.level);
              const font = cell * (label.length >= 4 ? 0.25 : label.length === 3 ? 0.29 : 0.34);
              return (
                <View
                  key={t.id}
                  style={[{ position: 'absolute', left: 0, top: 0, width: cell, height: cell, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: pos(t.col) }, { translateY: pos(t.row) }] }, slideStyle]}
                >
                  <View
                    style={{
                      width: d,
                      height: d,
                      borderRadius: d / 2,
                      backgroundColor: k.bg,
                      borderWidth: Math.max(2, cell * 0.035),
                      borderColor: k.ring,
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: t.merged && !reduceMotion ? [{ scale: 1.04 }] : undefined,
                    }}
                  >
                    <Text tabular weight="800" color={k.fg} style={{ fontSize: font, lineHeight: font * 1.15 }} numberOfLines={1}>
                      {label}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
          {s.won && !s.keepGoing && !s.over && (
            <GameOverlay
              title={`${plateLabel(GOAL_LEVEL)} loaded!`}
              badge={newBest ? 'New best' : null}
              message={`You made the goal plate. Score ${s.score.toLocaleString('en-GB')}.`}
              primary={{ label: 'Keep going', icon: 'play', onPress: g.mergeKeepGoing }}
              secondary={{ label: 'New game', onPress: () => g.newGame('merge') }}
            />
          )}
          {s.over && (
            <GameOverlay
              title="No moves left"
              badge={newBest ? 'New best' : null}
              message={`Score ${s.score.toLocaleString('en-GB')} · heaviest plate ${plateLabel(topLevel(s))} · ${bestText('merge', best)}`}
              primary={{ label: 'Play again', icon: 'refresh', onPress: () => g.newGame('merge') }}
            />
          )}
        </View>
      )}
    </>
  );

  const hud = (
    <GameHud
      stats={[
        { label: 'Score', value: s.score.toLocaleString('en-GB'), accent: true },
        { label: 'Best', value: best != null ? Math.max(best, s.score).toLocaleString('en-GB') : '—' },
        { label: 'Heaviest', value: plateLabel(Math.max(0, topLevel(s))) },
      ]}
    >
      <HudButton icon="refresh" label="New game" onPress={() => g.newGame('merge')} />
    </GameHud>
  );
  const hint = (
    <Text variant="caption" tone="muted" center numberOfLines={wide ? undefined : 1}>
      Matching plates join into one twice as heavy. Goal: {plateLabel(GOAL_LEVEL)}.
    </Text>
  );

  const measure = (e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  if (wide)
    return (
      <View style={{ flex: 1, padding: space.md }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl }} onLayout={measure}>
          {board}
          <View style={{ width: SIDE_W, gap: space.lg }}>
            {hud}
            {hint}
            <DPad onDir={go} />
          </View>
        </View>
      </View>
    );
  return (
    <View style={{ flex: 1, paddingHorizontal: space.md, paddingBottom: space.md, gap: space.xs }}>
      {hud}
      {/* Rack, hint and pad stay together, centred in the space left. */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }} onLayout={measure}>
        {board}
        {hint}
        <DPad onDir={go} size={PAD} />
      </View>
    </View>
  );
}
