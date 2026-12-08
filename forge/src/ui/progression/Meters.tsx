/**
 * AttributeMeter (an attribute's level and progress, with an optional XP delta), StatTile (one
 * labelled number in a small panel) and ProgressRing (a ring gauge with tick marks). All
 * props-driven: they show exactly the values they are given.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { mixColor, withAlpha } from '../color';
import { IconTile } from '../components';
import { panelSkin } from '../panels';
import { Icon, Row, Text, type IconName } from '../primitives';
import { useTheme } from '../theme';
import { insetFocus } from '../web';
import { formatDelta, xpFraction, xpValueText } from './model';
import { XpBar } from './XpBar';

// ───────────────────────── AttributeMeter ─────────────────────────

export interface AttributeMeterProps {
  /** "Strength", "Consistency"… */
  label: string;
  level: number;
  /** XP into the current level, and what the level needs. */
  value: number;
  max: number;
  /** A recent gain: a number (shown as "+120 XP") or ready-made text. */
  delta?: number | string | null;
  icon?: IconName;
  color?: string;
  segments?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function AttributeMeter({ label, level, value, max, delta, icon, color, segments, onPress, accessibilityLabel, style }: AttributeMeterProps) {
  const { c } = useTheme();
  const tint = color ?? c.accent;
  const d = delta == null || delta === '' || delta === 0 ? null : formatDelta(delta);
  const a11y = accessibilityLabel ?? `${label}, level ${Math.floor(level)}, ${xpValueText(value, max)}${d ? `, ${d}` : ''}`;
  const body = (
    <>
      <Row gap={10}>
        {icon && <IconTile icon={icon} color={tint} size={30} iconSize={16} />}
        <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
          {label}
        </Text>
        {d && (
          <Text variant="caption" weight="700" tabular color={c.success} numberOfLines={1}>
            {d}
          </Text>
        )}
        <Text variant="smallStrong" tone="muted" tabular numberOfLines={1}>
          {`Level ${Math.floor(level)}`}
        </Text>
      </Row>
      <XpBar value={value} max={max} level={level} size="sm" color={tint} segments={segments} accessibilityLabel={`${label} experience`} />
    </>
  );
  const s: StyleProp<ViewStyle> = [{ gap: 8, paddingVertical: 4 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={({ pressed }) => [s, { minHeight: 44 }, pressed && { opacity: 0.8 }]} {...insetFocus}>
        {body}
      </Pressable>
    );
  return (
    <View style={s} accessible accessibilityLabel={a11y}>
      {body}
    </View>
  );
}

// ───────────────────────── StatTile ─────────────────────────

export interface StatTileProps {
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  /** A change, e.g. { text: '+3', tone: 'up' }. Shown with an arrow, never colour alone. */
  delta?: { text: string; tone?: 'up' | 'down' | 'neutral' } | null;
  icon?: IconName;
  /** Colour of the icon and the value (default the text colour). */
  color?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function StatTile({ label, value, unit, sub, delta, icon, color, onPress, accessibilityLabel, style }: StatTileProps) {
  const { c, ui } = useTheme();
  const glass = ui.panels === 'glass';
  // A step above the panel it sits on: a lighter fill (solid) or a faint lift (glass).
  const bg = glass ? (c.mode === 'light' ? withAlpha('#FFFFFF', 0.6) : withAlpha(c.text, 0.04)) : c.surface2;
  const border = glass ? panelSkin(c, ui).borderColor : 'transparent';
  const deltaColor = delta?.tone === 'up' ? c.success : delta?.tone === 'down' ? c.danger : c.textMuted;
  const arrow: IconName | null = delta?.tone === 'up' ? 'arrow-up' : delta?.tone === 'down' ? 'arrow-down' : null;
  const a11y = accessibilityLabel ?? [label, `${value}${unit ? ` ${unit}` : ''}`, delta?.text, sub].filter(Boolean).join(', ');
  const inner = (
    <>
      <Row gap={6}>
        {icon && <Icon name={icon} size={14} color={color ?? c.textMuted} />}
        <Text variant="overline" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </Text>
      </Row>
      <Row gap={4} align="flex-end" style={{ flexWrap: 'wrap' }}>
        <Text variant="metric" tabular color={color ?? c.text} numberOfLines={1} style={{ fontSize: 24, lineHeight: 28 }}>
          {value}
        </Text>
        {unit ? (
          <Text variant="small" tone="muted" style={{ marginBottom: 3 }}>
            {unit}
          </Text>
        ) : null}
      </Row>
      {(delta || sub) && (
        <Row gap={6} wrap>
          {delta && (
            <Row gap={2}>
              {arrow && <Icon name={arrow} size={12} color={deltaColor} />}
              <Text variant="caption" weight="700" tabular color={deltaColor}>
                {delta.text}
              </Text>
            </Row>
          )}
          {sub ? (
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {sub}
            </Text>
          ) : null}
        </Row>
      )}
    </>
  );
  const s: StyleProp<ViewStyle> = [
    { flex: 1, minWidth: 0, backgroundColor: bg, borderRadius: ui.controlRadius, borderWidth: glass ? 1 : 0, borderColor: border, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
    style,
  ];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={({ pressed }) => [s, { minHeight: 44 }, pressed && { opacity: 0.85 }]} {...insetFocus}>
        {inner}
      </Pressable>
    );
  return (
    <View style={s} accessible accessibilityLabel={a11y}>
      {inner}
    </View>
  );
}

// ───────────────────────── ProgressRing ─────────────────────────

/** A value that eases to `target` over `ms` (full motion), or jumps (otherwise). */
function useTween(target: number, ms: number, animate: boolean): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (!animate || typeof requestAnimationFrame === 'undefined') {
      from.current = target;
      setV(target);
      return;
    }
    const start = from.current;
    const t0 = Date.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (Date.now() - t0) / ms);
      const e = 1 - (1 - k) ** 3;
      const now = start + (target - start) * e;
      from.current = now;
      setV(now);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, animate]);
  return v;
}

export interface ProgressRingProps {
  /** 0–1. Or pass `value` and `max`. */
  progress?: number;
  value?: number;
  max?: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  /** Tick marks around the ring (status-gauge style); 0 for none. */
  ticks?: number;
  /** Content in the middle (a number, a badge). */
  children?: ReactNode;
  /** Name for screen readers. */
  accessibilityLabel?: string;
  /** Value read out ("72 percent" by default, or e.g. "340 of 500 XP"). */
  valueText?: string;
  style?: StyleProp<ViewStyle>;
}

export function ProgressRing({ progress, value, max, size = 88, stroke = 8, color, track, ticks = 0, children, accessibilityLabel, valueText, style }: ProgressRingProps) {
  const { c, ui, motion } = useTheme();
  const target = progress != null ? xpFraction(progress, 1) : xpFraction(value ?? 0, max ?? 0);
  const shown = useTween(target, 700, motion === 'full');
  const col = color ?? c.accent;
  const r = (size - stroke) / 2 - (ticks ? 4 : 0);
  const circ = 2 * Math.PI * r;
  const cx = size / 2;
  const halo = ui.glow === 'off' ? 0 : ui.glow === 'strong' ? 0.3 : 0.16;
  const trackColor = track ?? (c.mode === 'light' ? c.surface3 : mixColor(c.surface, c.text, 0.1));
  const pct = Math.round(target * 100);
  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={valueText ?? `${pct} percent`}
    >
      <Svg width={size} height={size}>
        {ticks > 0 &&
          Array.from({ length: ticks }, (_, i) => {
            const a = (i / ticks) * 2 * Math.PI - Math.PI / 2;
            const r1 = size / 2 - 1;
            const r0 = r1 - 3;
            const on = i / ticks < shown;
            return (
              <Line
                key={i}
                x1={cx + r0 * Math.cos(a)}
                y1={cx + r0 * Math.sin(a)}
                x2={cx + r1 * Math.cos(a)}
                y2={cx + r1 * Math.sin(a)}
                stroke={on ? col : c.textFaint}
                strokeOpacity={on ? 0.9 : 0.35}
                strokeWidth={1.2}
                strokeLinecap="round"
              />
            );
          })}
        <Circle cx={cx} cy={cx} r={r} stroke={trackColor} strokeWidth={stroke} fill="none" />
        {shown > 0.001 && halo > 0 && (
          <Circle cx={cx} cy={cx} r={r} stroke={col} strokeOpacity={halo} strokeWidth={stroke + 6} fill="none" strokeDasharray={`${circ * shown} ${circ}`} strokeLinecap="round" transform={`rotate(-90 ${cx} ${cx})`} />
        )}
        {shown > 0.001 && <Circle cx={cx} cy={cx} r={r} stroke={col} strokeWidth={stroke} fill="none" strokeDasharray={`${circ * shown} ${circ}`} strokeLinecap="round" transform={`rotate(-90 ${cx} ${cx})`} />}
      </Svg>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {children}
      </View>
    </View>
  );
}
