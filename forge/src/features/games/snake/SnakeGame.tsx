/**
 * Snake screen: SVG board (one path for the body, so a step redraws a handful of elements),
 * swipes on the board, an arrow pad for one thumb and arrow keys / WASD on the web. The step
 * interval runs only while the game is visible, started, not paused and not over.
 */
import { useEffect, useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { haptic } from '@/services/haptics';
import { Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { useInterval, useKeys } from '../hooks';
import { keyDir } from '../input';
import { bestText, useGames } from '../store';
import { DPad, GameHud, GameOverlay, HudButton, noTouchScroll, useSwipe } from '../ui';
import { tickMs, type Point, type SnakeState } from './logic';

/** Checkerboard cells as one path (drawn once per board size). */
function checker(w: number, h: number): string {
  let d = '';
  for (let y = 0; y < h; y++) for (let x = y % 2; x < w; x += 2) d += `M${x} ${y}h1v1h-1z`;
  return d;
}

function bodyPath(snake: readonly Point[]): string {
  return snake.map((p, i) => `${i ? 'L' : 'M'}${p.x + 0.5} ${p.y + 0.5}`).join('');
}

/** Arrow pad height (two 56 pt rows and the gap) and the side column in the wide layout. */
const PAD_H = 56 * 2 + space.sm;
const SIDE_W = 260;

const EYE: Record<SnakeState['dir'], [number, number, number, number]> = {
  right: [0.16, -0.17, 0.16, 0.17],
  left: [-0.16, -0.17, -0.16, 0.17],
  up: [-0.17, -0.16, 0.17, -0.16],
  down: [-0.17, 0.16, 0.17, 0.16],
};

export function SnakeGame({ visible, wide }: { visible: boolean; wide: boolean }) {
  const { c } = useTheme();
  const s = useGames((x) => x.snake);
  const paused = useGames((x) => x.paused);
  const best = useGames((x) => x.best.snake);
  const newBest = useGames((x) => x.newBest === 'snake');
  const g = useGames.getState();
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);

  const running = !!s && visible && s.started && !paused && !s.over;
  useInterval(() => useGames.getState().snakeTick(), tickMs(s?.score ?? 0), running);

  // Feedback: a light tap on eating, a buzz on a crash.
  const last = useRef({ score: s?.score ?? 0, over: s?.over ?? false });
  useEffect(() => {
    if (!s) return;
    if (s.score > last.current.score) haptic('light');
    if (s.over && !last.current.over) haptic(s.won ? 'success' : 'warning');
    last.current = { score: s.score, over: s.over };
  }, [s]);

  const swipe = useSwipe((d) => useGames.getState().snakeTurn(d), true);
  useKeys((key) => {
    const st = useGames.getState();
    const d = keyDir(key);
    if (d) {
      st.snakeTurn(d);
      return true;
    }
    if (key === ' ' || key === 'p' || key === 'P') {
      if (st.snake?.over) st.newGame('snake');
      else if (st.paused) st.resume();
      else st.pause();
      return true;
    }
    if (key === 'Enter' && st.snake?.over) {
      st.newGame('snake');
      return true;
    }
    return false;
  }, visible);

  if (!s) return null;
  // The board is as big as fits beside (wide) or above (phone) the arrow pad, in whole cells.
  const avail = area ? (wide ? { w: area.w - SIDE_W - space.xl, h: area.h } : { w: area.w, h: area.h - PAD_H - space.lg }) : null;
  const size = avail ? Math.max(120, Math.floor(Math.min(avail.w, avail.h) / s.w) * s.w) : 0;
  const head = s.snake[0];
  const eye = EYE[s.dir];

  const board = (
    <>
      {size > 0 && (
        <View style={{ width: size, height: size }}>
          <View
            {...swipe}
            style={[{ width: size, height: size, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: c.border }, noTouchScroll]}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Snake board, ${s.w} by ${s.h}. Length ${s.snake.length}. ${s.over ? 'Game over.' : s.started ? 'Swipe or use the arrow buttons to turn.' : 'Swipe or press an arrow to start.'}`}
          >
            <Svg width={size} height={size} viewBox={`0 0 ${s.w} ${s.h}`}>
              <Rect x={0} y={0} width={s.w} height={s.h} fill={c.surface} />
              <Path d={checker(s.w, s.h)} fill={c.surface2} opacity={0.55} />
              {s.food && (
                <>
                  <Circle cx={s.food.x + 0.5} cy={s.food.y + 0.5} r={0.36} fill={c.accent2} />
                  <Circle cx={s.food.x + 0.5} cy={s.food.y + 0.5} r={0.13} fill={c.surface} />
                </>
              )}
              <Path d={bodyPath(s.snake)} stroke={s.over && !s.won ? c.danger : c.accent} strokeWidth={0.74} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <Circle cx={head.x + 0.5} cy={head.y + 0.5} r={0.44} fill={s.over && !s.won ? c.danger : c.accent} />
              <Circle cx={head.x + 0.5 + eye[0]} cy={head.y + 0.5 + eye[1]} r={0.085} fill={c.bg} />
              <Circle cx={head.x + 0.5 + eye[2]} cy={head.y + 0.5 + eye[3]} r={0.085} fill={c.bg} />
            </Svg>
            {!s.started && !s.over && (
              <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: space.lg, alignItems: 'center' }}>
                <View style={{ backgroundColor: c.surface3, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs }}>
                  <Text variant="smallStrong">Swipe or press an arrow to start</Text>
                </View>
              </View>
            )}
          </View>
          {paused && !s.over && (
            <GameOverlay title="Paused" message="The rest timer keeps running." primary={{ label: 'Resume', icon: 'play', onPress: g.resume }} secondary={{ label: 'New game', onPress: () => g.newGame('snake') }} />
          )}
          {s.over && (
            <GameOverlay
              title={s.won ? 'Board cleared!' : 'Game over'}
              badge={newBest ? 'New best' : null}
              message={`Score ${s.score} · ${bestText('snake', best)}`}
              primary={{ label: 'Play again', icon: 'refresh', onPress: () => g.newGame('snake') }}
            />
          )}
        </View>
      )}
    </>
  );

  const hud = (
    <GameHud
      stats={[
        { label: 'Score', value: String(s.score), accent: true },
        { label: 'Best', value: best != null ? String(Math.max(best, s.score)) : '—' },
      ]}
    >
      {s.started && !s.over && <HudButton icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} onPress={paused ? g.resume : g.pause} />}
      <HudButton icon="refresh" label="New game" onPress={() => g.newGame('snake')} />
    </GameHud>
  );

  const pad = <DPad onDir={(d) => useGames.getState().snakeTurn(d)} />;
  const measure = (e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  if (wide)
    return (
      <View style={{ flex: 1, padding: space.md }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl }} onLayout={measure}>
          {board}
          <View style={{ width: SIDE_W, gap: space.xl }}>
            {hud}
            {pad}
          </View>
        </View>
      </View>
    );
  return (
    <View style={{ flex: 1, paddingHorizontal: space.md, paddingBottom: space.md, gap: space.xs }}>
      {hud}
      {/* Board and pad stay together, centred in the space left. */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }} onLayout={measure}>
        {board}
        {pad}
      </View>
    </View>
  );
}
