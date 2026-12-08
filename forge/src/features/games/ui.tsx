/**
 * Pieces shared by the rest-time games: the score line, the pause / game-over card, the
 * direction pad, board swipes and the small game pictures. Theme colours only.
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, View, type GestureResponderHandlers, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { haptic } from '@/services/haptics';
import { withAlpha } from '@/ui/color';
import { Badge, Button, Icon, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import type { GameId } from './catalogue';
import { swipeDir, type Dir } from './input';

/** Web: keep the browser from scrolling or zooming while a finger plays on the board. */
export const noTouchScroll = Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' } as unknown as ViewStyle) : null;

/**
 * Web: react-native-web waits 50 ms before `onPressIn` and drops it for a tap shorter than
 * that when there is no `onPress`. Games act on press-in (direction pad, Reaction), so the
 * delay is off. Native Pressable has no press-in delay.
 */
export const instantPress = Platform.OS === 'web' ? ({ delayPressIn: 0 } as object) : null;

/** Score line above a board: a few stats on the left, actions on the right. */
export function GameHud({ stats, children }: { stats: { label: string; value: string; accent?: boolean }[]; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 }}>
      <View style={{ flexDirection: 'row', gap: space.lg, flex: 1, minWidth: 0 }}>
        {stats.map((s) => (
          <View key={s.label} accessible accessibilityLabel={`${s.label} ${s.value}`}>
            <Text variant="overline" tone="muted">
              {s.label}
            </Text>
            <Text variant="h2" tabular tone={s.accent ? 'accent' : 'default'} numberOfLines={1}>
              {s.value}
            </Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space.xs }}>{children}</View>
    </View>
  );
}

/** Square 44 pt action in the score line (pause, new game). */
export function HudButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface3 : c.surface2 })}
    >
      <Icon name={icon} size={20} color={c.text} />
    </Pressable>
  );
}

/** Card over the board: paused, game over, goal reached. Never covers the rest timer. */
export function GameOverlay({
  title,
  message,
  badge,
  primary,
  secondary,
}: {
  title: string;
  message?: string;
  badge?: string | null;
  primary: { label: string; onPress: () => void; icon?: IconName };
  secondary?: { label: string; onPress: () => void } | null;
}) {
  const { c } = useTheme();
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(c.bg, 0.72), borderRadius: radius.lg, padding: space.md }}>
      <View
        accessibilityLiveRegion="polite"
        style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderStrong, padding: space.lg, gap: space.sm, alignItems: 'center', minWidth: 220, maxWidth: 320, width: '100%' }}
      >
        {badge ? <Badge label={badge} tone="gold" style={{ alignSelf: 'center' }} /> : null}
        <Text variant="h2" center accessibilityRole="header">
          {title}
        </Text>
        {message ? (
          <Text variant="small" tone="muted" center>
            {message}
          </Text>
        ) : null}
        <Button title={primary.label} icon={primary.icon} onPress={primary.onPress} full style={{ marginTop: space.xs }} />
        {secondary ? <Button title={secondary.label} variant="ghost" onPress={secondary.onPress} full /> : null}
      </View>
    </View>
  );
}

const PAD_ICONS: Record<Dir, IconName> = { up: 'caret-up', down: 'caret-down', left: 'caret-back', right: 'caret-forward' };
const PAD_LABELS: Record<Dir, string> = { up: 'Up', down: 'Down', left: 'Left', right: 'Right' };

/** Arrow pad for one thumb: ▲ above ◀ ▼ ▶. Fires on press-in for a quick response. */
export function DPad({ onDir, size = 56 }: { onDir: (d: Dir) => void; size?: number }) {
  const { c } = useTheme();
  const btn = (d: Dir) => (
    <Pressable
      key={d}
      {...instantPress}
      onPressIn={() => {
        haptic('selection');
        onDir(d);
      }}
      accessibilityRole="button"
      accessibilityLabel={PAD_LABELS[d]}
      style={({ pressed }) => ({ width: size + 8, height: size, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.surface3 : c.surface2, borderWidth: 1, borderColor: c.border })}
    >
      <Icon name={PAD_ICONS[d]} size={26} color={c.text} />
    </Pressable>
  );
  return (
    <View style={{ alignItems: 'center', gap: space.sm }} accessibilityLabel="Direction buttons">
      {btn('up')}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {btn('left')}
        {btn('down')}
        {btn('right')}
      </View>
    </View>
  );
}

/**
 * Swipe handlers for a board. `continuous`: a long drag can turn several times (Snake);
 * otherwise one swipe is one move (Plate Merge).
 */
export function useSwipe(onDir: (d: Dir) => void, continuous: boolean): GestureResponderHandlers {
  const cb = useRef(onDir);
  useEffect(() => {
    cb.current = onDir;
  });
  const origin = useRef({ x: 0, y: 0, fired: false });
  return useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          origin.current = { x: 0, y: 0, fired: false };
        },
        onPanResponderMove: (_, g) => {
          const o = origin.current;
          if (o.fired && !continuous) return;
          const d = swipeDir(g.dx - o.x, g.dy - o.y, continuous ? 16 : 22);
          if (!d) return;
          origin.current = { x: g.dx, y: g.dy, fired: true };
          cb.current(d);
        },
      }).panHandlers,
    [continuous],
  );
}

/** Small original pictures for the list of games (drawn, no image files). */
export function GameGlyph({ id, size = 28, color }: { id: GameId; size?: number; color?: string }) {
  const { c } = useTheme();
  const k = color ?? c.accent;
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" accessibilityElementsHidden importantForAccessibility="no">
      {id === 'snake' && (
        <>
          <Path d="M5 22 H14 V14 H22 V6" stroke={k} strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Circle cx={22} cy={6} r={3.4} fill={k} />
          <Circle cx={9} cy={8} r={2.4} fill={k} opacity={0.55} />
        </>
      )}
      {id === 'merge' && (
        <>
          <Circle cx={9.5} cy={14} r={6.5} fill="none" stroke={k} strokeWidth={2.4} opacity={0.6} />
          <Circle cx={18.5} cy={14} r={8} fill={k} />
          <Circle cx={18.5} cy={14} r={3} fill={c.surface} />
        </>
      )}
      {id === 'memory' && (
        <>
          <Rect x={3.5} y={6} width={11} height={16} rx={2.6} fill="none" stroke={k} strokeWidth={2.2} opacity={0.6} />
          <Rect x={13.5} y={6} width={11} height={16} rx={2.6} fill={k} />
          <Circle cx={19} cy={14} r={2.4} fill={c.surface} />
        </>
      )}
      {id === 'reaction' && (
        <>
          <Circle cx={14} cy={14} r={10.5} fill="none" stroke={k} strokeWidth={2.2} opacity={0.6} />
          <Path d="M15.5 6.5 L9.5 15 H14 L12.5 21.5 L18.5 13 H14 Z" fill={k} />
        </>
      )}
    </Svg>
  );
}
