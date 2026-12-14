/**
 * Shared visual building blocks for the Phase 9 redesign: hero and icon tiles, muscle chips,
 * meta rows, loading skeletons, a gentle fade-in and the coaching info button. Kept small and
 * themed from the palette so every theme (and the custom accent) applies everywhere.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { EXPLANATIONS, type Explanation, type ExplanationKey } from '@/core/explanations';
import type { MuscleGroup } from '@/core/types';
import { haptic } from '@/services/haptics';

import { mixColor, readableOn } from './color';
import { Sheet } from './inputs';
import { PanelSheen } from './PanelSheen';
import { glow, heroSkin } from './panels';
import { Icon, Row, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { motion, radius, space, touch, type MuscleGroupKey } from './tokens';
import { insetFocus } from './web';

/** Colour for a muscle group (validated categorical palette, theme-aware). */
export function useMuscleColor(): (g: MuscleGroup | MuscleGroupKey) => string {
  const { c } = useTheme();
  return (g) => c.muscle[g as MuscleGroupKey] ?? c.accent;
}

/**
 * Rounded icon tile (quick actions, categories, list leading icons). Appearance → Icons sets
 * the look: `colour` tints the tile with the icon's colour, `subtle` (default) keeps the
 * colour on the icon only, `mono` is neutral.
 */
export function IconTile({ icon, color, size = 40, iconSize, style }: { icon: IconName; color?: string; size?: number; iconSize?: number; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  const tint = color ?? c.accent;
  const fg = ui.icons === 'mono' ? c.textMuted : tint;
  const bg = ui.icons === 'colour' ? mixColor(c.surface, tint, c.mode === 'light' ? 0.12 : 0.18) : c.surface2;
  const r = ui.cardRadius <= 4 ? 4 : Math.round(size * (ui.cardRadius >= 22 ? 0.36 : ui.cardRadius <= 10 ? 0.22 : 0.3));
  return (
    <View style={[{ width: size, height: size, borderRadius: r, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }, style]}>
      {/* Light colours (teal, pink, orange) on their own pale tint fall under 3:1 in light mode. */}
      <Icon name={icon} size={iconSize ?? Math.round(size * 0.5)} color={readableOn(fg, bg)} />
    </View>
  );
}

/**
 * The most important card on a screen (today's workout, the active plan). A faint accent tint
 * and a stronger border lift it above ordinary cards without a gradient. With glass panels it
 * is a tinted translucent panel with a luminous edge (and a halo when Glow is on).
 */
export function HeroCard({ children, style, color, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; color?: string; onPress?: () => void; accessibilityLabel?: string }) {
  const { c, ui } = useTheme();
  const tint = color ?? c.accent;
  const skin = heroSkin(c, ui, tint);
  const halo = glow(tint, ui.glow, 'panel', c.mode);
  const s: StyleProp<ViewStyle> = [
    {
      backgroundColor: skin.backgroundColor,
      borderRadius: ui.cardRadius,
      borderWidth: skin.borderWidth,
      borderColor: skin.borderColor,
      padding: ui.cardPad,
      gap: ui.gap,
    },
    halo ? { boxShadow: halo } : null,
    style,
  ];
  const inner = skin.sheen ? (
    <>
      <PanelSheen radius={ui.cardRadius} borderWidth={skin.borderWidth} />
      {children}
    </>
  ) : (
    children
  );
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.9 }]} {...insetFocus}>
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}

/** Small pill naming a muscle group in its colour, optionally with a set count. */
export function MuscleChip({ group, sets, style }: { group: MuscleGroup | MuscleGroupKey; sets?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const color = c.muscle[group as MuscleGroupKey] ?? c.accent;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }, style]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text variant="caption" weight="600">
        {group}
        {sets != null ? ` · ${Number.isInteger(sets) ? sets : sets.toFixed(1)}` : ''}
      </Text>
    </View>
  );
}

/** Row of icon + text facts ("6 exercises · 18 sets · 55 min"). */
export function MetaRow({ items, style }: { items: ({ icon: IconName; label: string } | null | false)[]; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const list = items.filter((x): x is { icon: IconName; label: string } => !!x);
  // Nothing to show: no empty row (it would still take a gap in a stack).
  if (!list.length) return null;
  return (
    <Row gap={space.md} wrap style={style}>
      {list.map((x) => (
        <Row key={x.label} gap={4}>
          <Icon name={x.icon} size={14} color={c.textFaint} />
          <Text variant="small" tone="muted">
            {x.label}
          </Text>
        </Row>
      ))}
    </Row>
  );
}

/** Placeholder block while data loads (static with reduced motion). */
export function Skeleton({ width = '100%', height = 16, radius: r = radius.sm, style }: { width?: number | `${number}%`; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { c, reduceMotion } = useTheme();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }), Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: Platform.OS !== 'web' })]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no" style={[{ width, height, borderRadius: r, backgroundColor: c.surface3, opacity: pulse }, style]} />;
}

/** A card-shaped skeleton (title line and two text lines). */
export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  const { c } = useTheme();
  return (
    <View accessibilityLabel="Loading" style={{ backgroundColor: c.surface, borderRadius: radius.xl, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: c.border }}>
      <Skeleton width="45%" height={20} />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? '70%' : '100%'} height={14} />
      ))}
    </View>
  );
}

/**
 * Fades content in once, on mount: up by a few points with full motion, a short fade in place
 * with reduced motion, and instantly with motion off.
 */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const { motion: level } = useTheme();
  const v = useRef(new Animated.Value(level === 'off' ? 1 : 0)).current;
  useEffect(() => {
    if (level === 'off') return;
    const a = Animated.timing(v, { toValue: 1, duration: level === 'reduced' ? motion.fast : motion.base, delay: level === 'reduced' ? 0 : delay, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [v, delay, level]);
  const lift = level === 'full' ? 6 : 0;
  return <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [lift, 0] }) }] }, style]}>{children}</Animated.View>;
}

/**
 * "i" button that opens a short, plain-language explanation (free; no AI needed). Use next to
 * a number or recommendation the user may want to understand.
 */
export function InfoButton({ topic, size = 18, label }: { topic: ExplanationKey; size?: number; label?: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const e = EXPLANATIONS[topic];
  const pad = Math.max(0, (touch.min - size) / 2);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? `About ${e.title.toLowerCase()}`}
        onPress={() => {
          haptic('selection');
          setOpen(true);
        }}
        // A 44 pt box drawn around the small icon: react-native-web ignores hitSlop, so the
        // padding makes the target and the negative margin keeps the icon's place in the layout.
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, borderRadius: radius.pill, padding: pad, margin: -pad, alignItems: 'center', justifyContent: 'center' })}
        {...insetFocus}
      >
        <Icon name="information-circle-outline" size={size} color={c.textMuted} />
      </Pressable>
      <ExplanationSheet topic={topic} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function ExplanationSheet({ topic, visible, onClose }: { topic: ExplanationKey; visible: boolean; onClose: () => void }) {
  const e: Explanation = EXPLANATIONS[topic];
  return (
    <Sheet visible={visible} onClose={onClose} title={e.title}>
      {e.body.map((p, i) => (
        <Text key={i} variant="body" tone={i === 0 ? 'default' : 'muted'}>
          {p}
        </Text>
      ))}
      {e.tip && (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Icon name="bulb-outline" size={18} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {e.tip}
          </Text>
        </View>
      )}
    </Sheet>
  );
}

/** Section title with an optional info button and trailing action. */
export function TitleWithInfo({ title, topic, variant = 'h2' }: { title: string; topic?: ExplanationKey; variant?: 'h2' | 'h3' | 'bodyStrong' }) {
  return (
    <Row gap={6} style={{ flexShrink: 1 }}>
      <Text variant={variant} accessibilityRole="header" style={{ flexShrink: 1 }}>
        {title}
      </Text>
      {topic && <InfoButton topic={topic} />}
    </Row>
  );
}
