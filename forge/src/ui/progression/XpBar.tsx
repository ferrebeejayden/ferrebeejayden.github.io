/**
 * Experience bar: progress through the current level, continuous or in segments. The fill
 * animates when the value changes (full motion only; reduced or no motion jumps straight to
 * the new value). When `level` goes up it fills to the end, empties and fills to the new
 * value. With progression effects the fill has a holographic tint and, with full motion, one
 * sheen passes along it after an increase. Screen readers get a progress bar with
 * "340 of 500 XP".
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native';

import { withAlpha } from '../color';
import { glow } from '../panels';
import { Gradient } from '../PanelSheen';
import { Row, Text } from '../primitives';
import { useTheme } from '../theme';
import { clampSegments, wrapsLevel, xpFraction, xpValueText } from './model';

export interface XpBarProps {
  /** XP into the current level. */
  value: number;
  /** XP the level needs. */
  max: number;
  /** The level the bar belongs to: when it goes up, the bar fills, empties and refills. */
  level?: number;
  /** 2–24 segments; omit for a continuous bar. */
  segments?: number;
  size?: 'sm' | 'md' | 'lg';
  /** Fill colour (default the accent). */
  color?: string;
  /** Text above the bar on the left ("Level 12"). */
  label?: string;
  /** "340 / 500 XP" above the bar on the right. */
  showValue?: boolean;
  unit?: string;
  /** Name for screen readers (default `label`, or "Experience"). */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

const HEIGHTS = { sm: 5, md: 8, lg: 12 } as const;

export function XpBar({ value, max, level, segments, size = 'md', color, label, showValue, unit = 'XP', accessibilityLabel, style }: XpBarProps) {
  const { c, ui, motion } = useTheme();
  const target = xpFraction(value, max);
  const h = HEIGHTS[size];
  const n = clampSegments(segments);
  const gap = n > 12 ? 2 : 3;
  const fill = color ?? c.accent;
  const anim = useRef(new Animated.Value(target)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  const prev = useRef({ target, level });
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const was = prev.current;
    prev.current = { target, level };
    if (was.target === target && was.level === level) return;
    if (motion !== 'full') {
      anim.setValue(target);
      return;
    }
    const to = (v: number, duration: number) => Animated.timing(anim, { toValue: v, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    const steps = wrapsLevel(was.level, level) ? [to(1, 320), Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: false }), to(target, 420)] : [to(target, 600)];
    const grew = wrapsLevel(was.level, level) || target > was.target;
    if (grew && ui.fx === 'animated') {
      sweep.setValue(0);
      steps.push(Animated.timing(sweep, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: false }));
    }
    const a = Animated.sequence(steps);
    a.start();
    return () => a.stop();
  }, [target, level, motion, anim, sweep, ui.fx]);

  const valueText = xpValueText(value, max, unit);
  const halo = target > 0 ? glow(fill, ui.glow, 'fill', c.mode) : undefined;
  const holo = ui.fx !== 'off';
  const track = c.mode === 'light' ? c.surface3 : withAlpha(c.text, 0.09);
  const fillFace = holo ? <Gradient colors={[fill, c.accent2, fill]} direction="right" style={{ flex: 1 }} /> : null;

  const continuous = (
    <View style={{ height: h, borderRadius: h, backgroundColor: track, overflow: 'hidden' }}>
      <Animated.View style={[{ height: h, borderRadius: h, backgroundColor: fill, overflow: 'hidden', width: anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }, halo ? { boxShadow: halo } : null]}>
        {fillFace}
      </Animated.View>
      {ui.fx === 'animated' && width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: Math.max(24, width * 0.18),
            opacity: sweep.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] }),
            transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-Math.max(24, width * 0.18), width] }) }],
          }}
        >
          <Gradient colors={[withAlpha('#FFFFFF', 0), withAlpha('#FFFFFF', 0.45), withAlpha('#FFFFFF', 0)]} direction="right" style={{ flex: 1 }} />
        </Animated.View>
      )}
    </View>
  );

  const segmented = (
    <View style={{ flexDirection: 'row', gap, height: h }}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ flex: 1, height: h, borderRadius: Math.min(h, 3), backgroundColor: track, overflow: 'hidden' }}>
          <Animated.View
            style={[{ height: h, backgroundColor: fill, width: anim.interpolate({ inputRange: [i / n, (i + 1) / n], outputRange: ['0%', '100%'], extrapolate: 'clamp' }) }, halo ? { boxShadow: halo } : null]}
          />
        </View>
      ))}
    </View>
  );

  return (
    <View style={[{ gap: 6 }, style]}>
      {(label || showValue) && (
        // The bar itself carries the name and value for screen readers.
        <Row justify="space-between" gap={8} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
          {label ? (
            <Text variant="overline" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {label}
            </Text>
          ) : (
            <View />
          )}
          {showValue && (
            <Text variant="caption" tone="muted" tabular numberOfLines={1}>
              {`${Math.round(value).toLocaleString('en-GB')} / ${Math.round(max).toLocaleString('en-GB')}${unit ? ` ${unit}` : ''}`}
            </Text>
          )}
        </Row>
      )}
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={accessibilityLabel ?? label ?? 'Experience'}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, Math.round(max)) || 0}
        aria-valuenow={Math.max(0, Math.round(value)) || 0}
        aria-valuetext={valueText}
        onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      >
        {n ? segmented : continuous}
      </View>
    </View>
  );
}
