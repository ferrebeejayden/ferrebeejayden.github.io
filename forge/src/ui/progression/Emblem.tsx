/**
 * Shared drawing for LevelBadge and RankBadge: an outlined shape (SVG) with a number or letter
 * in the display type on top. Glow is a wider, faint stroke under the outline (crisp, cheap,
 * and it follows the shape, unlike a box shadow). Progression effects add a holographic tint
 * to the fill and, with full motion, one shine across the emblem when `pulseKey` changes.
 */
import { useEffect, useId, useRef } from 'react';
import { Animated, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { withAlpha } from '../color';
import { Gradient } from '../PanelSheen';
import { Text } from '../primitives';
import { useTheme } from '../theme';
import { EMBLEM_SHEEN_ALPHA, type EmblemColors } from './model';

export function Emblem({
  path,
  box,
  colors,
  label,
  font,
  caption,
  captionSize = 10,
  holo,
  pulseKey,
  accessibilityLabel,
  style,
}: {
  /** Outline path in a `box` × `box` view box. */
  path: string;
  box: number;
  colors: EmblemColors;
  /** The number or letter. */
  label: string;
  font: number;
  /** Small uppercase word under the label (large emblems only). */
  caption?: string;
  captionSize?: number;
  /** Holographic tint even without progression effects (the top rank). */
  holo?: boolean;
  /** A change (a new level or rank) plays one shine with full motion and effects on. */
  pulseKey?: string | number;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, ui } = useTheme();
  const id = `em${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const tinted = holo || ui.fx !== 'off';
  const stroke = box >= 60 ? 2 : 1.5;
  const halo = ui.glow === 'off' ? 0 : ui.glow === 'strong' ? 0.32 : 0.18;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={[{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width={box} height={box} style={{ position: 'absolute', left: 0, top: 0 }}>
        {tinted && (
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.fill} />
              <Stop offset="0.5" stopColor={colors.sheen} stopOpacity={c.mode === 'light' ? EMBLEM_SHEEN_ALPHA.light : EMBLEM_SHEEN_ALPHA.dark} />
              <Stop offset="1" stopColor={colors.fill} />
            </LinearGradient>
          </Defs>
        )}
        {halo > 0 && <Path d={path} fill="none" stroke={colors.stroke} strokeOpacity={halo * (c.mode === 'light' ? 0.6 : 1)} strokeWidth={stroke + (box >= 60 ? 6 : 4)} strokeLinejoin="round" />}
        <Path d={path} fill={colors.fill} />
        {tinted && <Path d={path} fill={`url(#${id})`} />}
        <Path d={path} fill="none" stroke={colors.stroke} strokeWidth={stroke} strokeLinejoin="round" />
      </Svg>
      {ui.fx === 'animated' && pulseKey != null && <Shine box={box} pulseKey={pulseKey} />}
      <View style={{ alignItems: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text variant="metric" tabular color={colors.ink} style={{ fontSize: font, lineHeight: Math.round(font * 1.15), letterSpacing: 0 }} maxFontSizeMultiplier={1.2} numberOfLines={1}>
          {label}
        </Text>
        {caption ? (
          <Text variant="overline" color={colors.ink} style={{ fontSize: captionSize, lineHeight: captionSize + 2, marginTop: -2 }} maxFontSizeMultiplier={1.1}>
            {caption}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** One diagonal shine across the emblem when `pulseKey` changes (never on the first render, never looped). */
function Shine({ box, pulseKey }: { box: number; pulseKey: string | number }) {
  const v = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: 650, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [pulseKey, v]);
  const w = box * 0.5;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: box, height: box, overflow: 'hidden', borderRadius: box * 0.2 }}>
      <Animated.View
        style={{
          position: 'absolute',
          top: -box * 0.25,
          width: w,
          height: box * 1.5,
          opacity: v.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-w * 1.2, box + w * 0.2] }) }, { rotate: '20deg' }],
        }}
      >
        <Gradient colors={[withAlpha('#FFFFFF', 0), withAlpha('#FFFFFF', 0.35), withAlpha('#FFFFFF', 0)]} direction="right" style={{ flex: 1 }} />
      </Animated.View>
    </View>
  );
}
