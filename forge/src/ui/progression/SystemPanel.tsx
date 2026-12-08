/**
 * Status-window panel for progression (levels, attributes, mastery). Anatomy:
 *
 *   ┌╴ ▍TITLE ───────────────── right ╶┐   header: accent tick, overline title, fading rule
 *   │  content                          │
 *   └╴                                 ╶┘   corner accents (glass panels only)
 *
 * With glass panels it is a translucent panel with a luminous edge, corner accents and (with
 * Glow on) a soft halo; with solid panels it is the user's normal card with the same header, so
 * it fits every look. `tone` tints it like a hero card (one emphasised panel per screen).
 */
import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { withAlpha } from '../color';
import { Gradient, PanelSheen } from '../PanelSheen';
import { edgeColor, glow, heroSkin, panelSkin } from '../panels';
import { Text } from '../primitives';
import { useTheme } from '../theme';
import { insetFocus } from '../web';

export interface SystemPanelProps {
  /** Overline title ("Status", "Attributes"). */
  title?: string;
  /** Trailing element on the header row (a badge, a text action). */
  right?: ReactNode;
  /** `accent` or `gold` tints the panel; `default` is a plain panel. */
  tone?: 'default' | 'accent' | 'gold';
  /** Corner accents (drawn only with glass panels). Default on. */
  corners?: boolean;
  /** Padding inside (default the card padding for the density). */
  padded?: boolean | number;
  gap?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

export function SystemPanel({ title, right, tone = 'default', corners = true, padded = true, gap, onPress, accessibilityLabel, style, children }: SystemPanelProps) {
  const { c, ui } = useTheme();
  const tint = tone === 'gold' ? c.gold : c.accent;
  const skin = tone === 'default' ? panelSkin(c, ui) : heroSkin(c, ui, tint);
  const glass = ui.panels === 'glass';
  const halo = glow(tint, ui.glow, glass || tone !== 'default' ? 'panel' : 'card', c.mode);
  const pad = padded === true ? ui.cardPad : padded === false ? 0 : padded;
  const s: StyleProp<ViewStyle> = [
    { backgroundColor: skin.backgroundColor, borderRadius: ui.cardRadius, borderWidth: skin.borderWidth, borderColor: skin.borderColor, padding: pad, gap: gap ?? Math.min(ui.gap, 12) },
    halo ? { boxShadow: halo } : null,
    style,
  ];
  const inner = (
    <>
      {skin.sheen && <PanelSheen radius={ui.cardRadius} borderWidth={skin.borderWidth} />}
      {glass && corners && <Corners radius={ui.cardRadius} borderWidth={skin.borderWidth} color={tone === 'gold' ? c.gold : edgeColor(c)} />}
      {(title || right) && <PanelHeader title={title} right={right} tint={tint} />}
      {children}
    </>
  );
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.88 }]} {...insetFocus}>
        {inner}
      </Pressable>
    );
  return (
    <View style={s} accessibilityLabel={accessibilityLabel}>
      {inner}
    </View>
  );
}

/** Header row: a short accent tick, the overline title and a hairline rule fading to the right. */
export function PanelHeader({ title, right, tint }: { title?: string; right?: ReactNode; tint?: string }) {
  const { c, ui } = useTheme();
  const t = tint ?? c.accent;
  const rule = ui.fx !== 'off' ? [withAlpha(t, 0.55), withAlpha(c.accent2, 0.3), withAlpha(c.accent2, 0)] : [c.borderStrong, withAlpha(c.text, 0)];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 }}>
      {title ? (
        <>
          <View style={{ width: 3, height: 12, borderRadius: 1.5, backgroundColor: t }} />
          <Text variant="overline" tone="muted" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
            {title}
          </Text>
        </>
      ) : null}
      <Gradient colors={rule as [string, string, ...string[]]} direction="right" style={{ flex: 1, height: 1, minWidth: 12 }} />
      {right}
    </View>
  );
}

/**
 * Corner accents: short brighter segments of the outline tracing each corner (they sit on the
 * border, so they never overlap the content).
 */
function Corners({ radius, color, borderWidth }: { radius: number; color: string; borderWidth: number }) {
  const len = Math.max(12, radius + 6);
  const w = Math.max(1, borderWidth) + 0.5;
  const col = withAlpha(color, 0.85);
  const at = -Math.max(0, borderWidth);
  const base: ViewStyle = { position: 'absolute', width: len, height: len, borderColor: col };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[base, { left: at, top: at, borderLeftWidth: w, borderTopWidth: w, borderTopLeftRadius: radius }]} />
      <View style={[base, { right: at, top: at, borderRightWidth: w, borderTopWidth: w, borderTopRightRadius: radius }]} />
      <View style={[base, { left: at, bottom: at, borderLeftWidth: w, borderBottomWidth: w, borderBottomLeftRadius: radius }]} />
      <View style={[base, { right: at, bottom: at, borderRightWidth: w, borderBottomWidth: w, borderBottomRightRadius: radius }]} />
    </View>
  );
}
