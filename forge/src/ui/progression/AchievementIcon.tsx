/**
 * An achievement badge: an original line glyph (one per achievement icon key) inside its tier's
 * frame (achievementArt.ts). Earned badges take the tier's hue; locked ones keep the tier's
 * outline, dashed and muted, with a small lock, so the collection shows what's ahead.
 *
 * Works in every look, dark and light, with solid or glass panels. Glow adds a faint halo
 * stroke that follows the frame (earned only); progression effects add the holographic tint;
 * with `fx === 'animated'` a newly earned badge (`celebrate`) plays one shine, once. Nothing
 * loops. Reads as one image ("Achievement: 10 workouts, tier 2 of 5, earned").
 */
import { useEffect, useId, useRef } from 'react';
import { Animated, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

import type { AchievementIcon as IconKey, AchievementTier } from '@/core/progression/achievements';

import { withAlpha } from '../color';
import { Gradient } from '../PanelSheen';
import { useTheme } from '../theme';
import { ACHIEVEMENT_GLYPHS, achievementBadgeColors, circlePath, GLYPH_BOX, GLYPH_STROKE, tierFrame } from './achievementArt';

export interface AchievementIconProps {
  icon: IconKey;
  tier: AchievementTier;
  /** Locked badges are muted with a dashed outline and a lock. */
  earned: boolean;
  /** Pixel size (square). Default 56. */
  size?: number;
  /** Just earned: with animated progression effects, one shine across the badge after it appears. */
  celebrate?: boolean;
  /** Read instead of the generated label. */
  accessibilityLabel?: string;
  /** Title for the generated label ("Achievement: 10 workouts…"). */
  title?: string;
  /** Hidden from screen readers (the surrounding control already names it). */
  decorative?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Lock glyph on a 24 grid: shackle and body. */
const LOCK = 'M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11 M6.5 11h11v8h-11z';

export function AchievementIcon({ icon, tier, earned, size = 56, celebrate, accessibilityLabel, title, decorative, style }: AchievementIconProps) {
  const { c, ui } = useTheme();
  const id = `ach${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const colors = achievementBadgeColors(c, tier, earned);
  const frame = tierFrame(tier);
  const glyph = ACHIEVEMENT_GLYPHS[icon] ?? ACHIEVEMENT_GLYPHS.workout;
  const tinted = earned && ui.fx !== 'off';
  const halo = earned && ui.glow !== 'off' ? (ui.glow === 'strong' ? 0.34 : 0.2) * (c.mode === 'light' ? 0.6 : 1) : 0;
  // Thinner lines on small badges are crisper; the 64 box is scaled to `size`.
  const edge = size >= 48 ? 2 : 2.6;
  const label = accessibilityLabel ?? `${title ? `Achievement: ${title}, ` : ''}tier ${tier} of 5, ${earned ? 'earned' : 'not earned yet'}`;
  const g = GLYPH_BOX.size / 24;
  const lockAt = size >= 40;
  return (
    <View
      {...(decorative
        ? { accessible: false, importantForAccessibility: 'no-hide-descendants' as const, accessibilityElementsHidden: true, 'aria-hidden': true }
        : { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label })}
      style={[{ width: size, height: size }, style]}
    >
      <Svg width={size} height={size} viewBox="0 0 64 64">
        {tinted && (
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.fill} />
              <Stop offset="0.5" stopColor={colors.sheen} stopOpacity={c.mode === 'light' ? 0.24 : 0.3} />
              <Stop offset="1" stopColor={colors.fill} />
            </LinearGradient>
          </Defs>
        )}
        {halo > 0 && <Path d={frame.outer} fill="none" stroke={colors.stroke} strokeOpacity={halo} strokeWidth={edge + 5} strokeLinejoin="round" />}
        <Path d={frame.outer} fill={colors.fill} />
        {tinted && <Path d={frame.outer} fill={`url(#${id})`} />}
        <Path d={frame.outer} fill="none" stroke={colors.stroke} strokeWidth={edge} strokeLinejoin="round" strokeDasharray={earned ? undefined : '5 3.5'} />
        {frame.inner && <Path d={frame.inner} fill="none" stroke={colors.stroke} strokeOpacity={earned ? 0.55 : 0.4} strokeWidth={1} />}
        <G transform={`translate(${GLYPH_BOX.x} ${GLYPH_BOX.y}) scale(${g})`} opacity={earned ? 1 : 0.85}>
          {glyph.map((p, i) =>
            p.fill ? (
              <Path key={i} d={p.d} fill={colors.ink} />
            ) : (
              <Path key={i} d={p.d} fill="none" stroke={colors.ink} strokeWidth={GLYPH_STROKE} strokeLinecap="round" strokeLinejoin="round" />
            ),
          )}
        </G>
        {!earned && lockAt && (
          <G>
            <Path d={circlePath(51, 51, 10)} fill={c.surface} stroke={colors.stroke} strokeWidth={1.5} />
            <G transform="translate(43.5 43.5) scale(0.625)">
              <Path d={LOCK} fill="none" stroke={colors.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
            </G>
          </G>
        )}
      </Svg>
      {earned && celebrate && ui.fx === 'animated' && <Shine size={size} />}
    </View>
  );
}

/** One diagonal shine across a newly earned badge, shortly after it appears (never looped). */
function Shine({ size }: { size: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: 700, delay: 250, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [v]);
  const w = size * 0.45;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, overflow: 'hidden', borderRadius: size / 2 }}>
      <Animated.View
        style={{
          position: 'absolute',
          top: -size * 0.25,
          width: w,
          height: size * 1.5,
          opacity: v.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-w * 1.2, size + w * 0.2] }) }, { rotate: '20deg' }],
        }}
      >
        <Gradient colors={[withAlpha('#FFFFFF', 0), withAlpha('#FFFFFF', 0.32), withAlpha('#FFFFFF', 0)]} direction="right" style={{ flex: 1 }} />
      </Animated.View>
    </View>
  );
}
