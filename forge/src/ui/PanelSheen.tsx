/**
 * Decoration for glass panels (Appearance → Style → Panels → Glass) and a light gradient
 * primitive. Purely visual: hidden from screen readers and never takes a touch.
 *
 * On the web a gradient is a plain CSS background on one element (expo-linear-gradient's web
 * view measures itself on every layout, which adds up across a long list of cards); native
 * uses expo-linear-gradient.
 */
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { sheenColors } from './panels';
import { useTheme } from './theme';
import type { WidgetFrame } from './tokens';

export type GradientDirection = 'down' | 'right' | 'diagonal';

const POINTS: Record<GradientDirection, { start: { x: number; y: number }; end: { x: number; y: number }; deg: number }> = {
  down: { start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 }, deg: 180 },
  right: { start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 }, deg: 90 },
  diagonal: { start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, deg: 135 },
};

const hidden = { pointerEvents: 'none' as const, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true };

/** A decorative linear gradient (colours top → bottom, left → right or corner to corner). */
export function Gradient({
  colors,
  direction = 'down',
  locations,
  style,
}: {
  colors: readonly [string, string, ...string[]];
  direction?: GradientDirection;
  locations?: readonly [number, number, ...number[]];
  style?: StyleProp<ViewStyle>;
}) {
  const p = POINTS[direction];
  if (Platform.OS === 'web') {
    const stops = colors.map((col, i) => (locations ? `${col} ${Math.round(locations[i] * 100)}%` : col)).join(', ');
    return <View {...hidden} style={[style, { backgroundImage: `linear-gradient(${p.deg}deg, ${stops})` } as unknown as ViewStyle]} />;
  }
  return <LinearGradient {...hidden} colors={colors} locations={locations} start={p.start} end={p.end} style={style} />;
}

/**
 * The inside of a glass panel: a soft highlight over the top half and a luminous hairline
 * along the top edge, fading out before the corners. Place it as the first child of a panel
 * (it is absolutely positioned, so it never affects layout or gaps).
 */
export function PanelSheen({
  radius,
  borderWidth = 1,
  edge = true,
  edgeInside = false,
}: {
  radius: number;
  borderWidth?: number;
  edge?: boolean;
  /** Draw the edge just inside the border (panels that clip their content). */
  edgeInside?: boolean;
}) {
  const { c } = useTheme();
  const s = sheenColors(c);
  const inner = Math.max(0, radius - borderWidth);
  return (
    <>
      <Gradient colors={s.highlight} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '55%', borderTopLeftRadius: inner, borderTopRightRadius: inner }} />
      {edge && <Gradient colors={s.edge} direction="right" style={{ position: 'absolute', top: edgeInside ? 0 : -borderWidth, left: Math.max(8, inner), right: Math.max(8, inner), height: 1 }} />}
    </>
  );
}

/**
 * A view drawn as a Home widget frame (`widgetFrame`): its fill, border, padding and gap, plus
 * the glass sheen and the glow. `style` goes underneath the frame (the frame's own values win),
 * as when the frame is spread into a style array after it.
 */
export function FrameView({ frame, style, children }: { frame: WidgetFrame; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { sheen, boxShadow, ...box } = frame;
  return (
    <View style={[style, box, boxShadow ? { boxShadow } : null]}>
      {sheen && <PanelSheen radius={frame.borderRadius} borderWidth={frame.borderWidth} edgeInside />}
      {children}
    </View>
  );
}
