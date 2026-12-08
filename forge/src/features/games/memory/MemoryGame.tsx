/**
 * Memory match screen: 16 cards (8 pairs) in a 4 × 4 grid, each a 44 pt+ button. A missed pair
 * turns back after a moment; the only timer is that one short timeout, cleared when the
 * screen is left (and the pair settles at once).
 */
import { useEffect, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';

import { haptic } from '@/services/haptics';
import { Icon, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { faceColor, matchedCardBg } from '../colors';
import { bestText, useGames } from '../store';
import { GameHud, GameOverlay, HudButton } from '../ui';
import { FACE_LABELS, isFaceUp, type MemoryFace } from './logic';

const MISS_MS = 750;
const COLS = 4;
const GAP = 8;
const HINT_H = 18;
const SIDE_W = 260;

export function MemoryGame({ visible, wide }: { visible: boolean; wide: boolean }) {
  const { c } = useTheme();
  const s = useGames((x) => x.memory);
  const best = useGames((x) => x.best.memory);
  const newBest = useGames((x) => x.newBest === 'memory');
  const g = useGames.getState();
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);

  // A missed pair stays up briefly, then turns back (at once if the screen is left).
  const pending = !!s?.pending;
  useEffect(() => {
    if (!pending) return;
    if (!visible) {
      useGames.getState().memorySettle();
      return;
    }
    const id = setTimeout(() => useGames.getState().memorySettle(), MISS_MS);
    return () => clearTimeout(id);
  }, [pending, visible]);

  if (!s) return null;
  const rows = Math.ceil(s.cards.length / COLS);
  // Cards are a little taller than wide; the grid fits the space it has (beside the score when wide, above the hint on phones).
  const avail = area ? (wide ? { w: area.w - SIDE_W - space.xl, h: area.h } : { w: area.w, h: area.h - HINT_H - space.md }) : null;
  const cw = avail ? Math.floor(Math.min((avail.w - GAP * (COLS - 1)) / COLS, ((avail.h - GAP * (rows - 1)) / rows) * 0.82, 120)) : 0;
  const ch = cw / 0.82;
  const matched = matchedCardBg(c);

  const onCard = (i: number) => {
    const before = useGames.getState().memory;
    g.memoryFlip(i);
    const after = useGames.getState().memory;
    if (!after || after === before) return;
    if (after.done) haptic('success');
    else if (after.pairs > (before?.pairs ?? 0)) haptic('light');
    else haptic('selection');
  };

  const board = (
    <>
      {cw > 0 && (
        <View style={{ width: cw * COLS + GAP * (COLS - 1) }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
            {s.cards.map((card) => {
              const up = isFaceUp(s, card.index);
              const missed = s.pending && s.open.includes(card.index);
              const bg = card.matched ? matched : up ? c.surface : c.surface2;
              const label = `Card ${card.index + 1}${up ? `, ${FACE_LABELS[card.face]}` : ', face down'}${card.matched ? ', matched' : ''}`;
              return (
                <Pressable
                  key={card.index}
                  onPress={() => onCard(card.index)}
                  disabled={card.matched}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  aria-disabled={card.matched}
                  style={({ pressed }) => ({
                    width: cw,
                    height: ch,
                    borderRadius: radius.md,
                    backgroundColor: pressed && !up ? c.surface3 : bg,
                    borderWidth: up ? 2 : 1,
                    borderColor: missed ? c.danger : card.matched ? c.accent : up ? c.borderStrong : c.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  })}
                >
                  {up ? <Icon name={card.face as IconName} size={Math.min(40, cw * 0.46)} color={faceColor(c, card.face as MemoryFace, bg)} /> : <CardBack size={cw} />}
                  {card.matched && (
                    <View style={{ position: 'absolute', top: 5, right: 5 }}>
                      <Icon name="checkmark-circle" size={14} color={c.accent} />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
          {s.done && (
            <GameOverlay
              title="All pairs found"
              badge={newBest ? 'New best' : null}
              message={`${s.moves} moves · ${bestText('memory', best)}`}
              primary={{ label: 'Play again', icon: 'refresh', onPress: () => g.newGame('memory') }}
            />
          )}
        </View>
      )}
    </>
  );

  const hud = (
    <GameHud
      stats={[
        { label: 'Moves', value: String(s.moves), accent: true },
        { label: 'Pairs', value: `${s.pairs}/${s.cards.length / 2}` },
        { label: 'Best', value: best != null ? String(best) : '—' },
      ]}
    >
      <HudButton icon="refresh" label="New game" onPress={() => g.newGame('memory')} />
    </GameHud>
  );

  const hint = (
    <Text variant="caption" tone="muted" center>
      Turn two cards per move. Matching pairs stay up.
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
          </View>
        </View>
      </View>
    );
  return (
    <View style={{ flex: 1, paddingHorizontal: space.md, paddingBottom: space.md, gap: space.xs }}>
      {hud}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }} onLayout={measure}>
        {board}
        {hint}
      </View>
    </View>
  );
}

/** Card back: a small plate mark in the theme colours (original, no image files). */
function CardBack({ size }: { size: number }) {
  const { c } = useTheme();
  const d = Math.min(30, size * 0.36);
  return (
    <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: d * 0.34, height: d * 0.34, borderRadius: d, backgroundColor: c.accent, opacity: 0.7 }} />
    </View>
  );
}
