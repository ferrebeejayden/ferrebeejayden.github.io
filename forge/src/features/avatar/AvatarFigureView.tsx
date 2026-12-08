/**
 * Renders a custom avatar (AvatarFigure) with react-native-svg, locally and offline.
 *
 *   <AvatarFigureView figure={f} />                      full body, 240 pt tall, with its backdrop
 *   <AvatarFigureView figure={f} variant="bust" size={40} />  head and shoulders (no backdrop: the
 *                                                         round container paints it, see ui/Avatar)
 *
 * The drawing is built once per figure and variant (render.ts caches it), and the component
 * is memoised, so a list of 40 pt avatars costs one small SVG each.
 */
import { memo, useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import type { AvatarFigure } from '@/core/avatar/figure';

import { describeFigure, normalizeFigure } from './catalog';
import { drawFigure, type FigureVariant } from './render';

export interface AvatarFigureViewProps {
  figure: AvatarFigure | null | undefined;
  /** `full` (whole body, the default) or `bust` (head and shoulders, square). */
  variant?: FigureVariant;
  /** Height in pt. Full: the width follows the figure's aspect (about 0.6); bust: a square. */
  size?: number;
  /** Paint the figure's background colour and scene (default: true for full, false for bust). */
  backdrop?: boolean;
  /** Round the backdrop's corners (pt). */
  radius?: number;
  /** Show only part of the figure: a window in figure units (builder thumbnails, see focusBox). */
  box?: readonly [number, number, number, number];
  style?: StyleProp<ViewStyle>;
  /** Screen reader label; defaults to a short description. Pass "" when a parent already labels it. */
  accessibilityLabel?: string;
}

/** Width ÷ height of a figure drawing (full ≈ 0.6, bust = 1). */
export function figureAspect(figure: AvatarFigure | null | undefined, variant: FigureVariant = 'full'): number {
  const [, , w, h] = drawFigure(figure, variant).viewBox;
  return w / h;
}

/** The colour behind a figure (null when its background is "None"). */
export function figureBackdrop(figure: AvatarFigure | null | undefined): string | null {
  return drawFigure(figure, 'bust').backdrop;
}

export const AvatarFigureView = memo(function AvatarFigureView({ figure, variant = 'full', size = 240, backdrop, radius = 0, box, style, accessibilityLabel }: AvatarFigureViewProps) {
  // A stable key per figure, so equal figures share one drawing.
  const key = JSON.stringify(normalizeFigure(figure));
  const drawing = useMemo(() => drawFigure(JSON.parse(key) as AvatarFigure, variant), [key, variant]);
  const vb = box ?? drawing.viewBox;
  const width = size * (vb[2] / vb[3]);
  const paintBg = (backdrop ?? variant === 'full') && !!drawing.backdrop;
  const label = accessibilityLabel ?? describeFigure(JSON.parse(key) as AvatarFigure);
  const paths = useMemo(
    () =>
      drawing.shapes.map((s, i) =>
        s.stroke ? (
          <Path key={i} d={s.d} fill="none" stroke={s.stroke} strokeWidth={s.sw} strokeLinecap="round" strokeLinejoin="round" opacity={s.opacity} />
        ) : (
          <Path key={i} d={s.d} fill={s.fill} opacity={s.opacity} fillRule={s.rule} />
        ),
      ),
    [drawing],
  );
  return (
    <View
      style={[{ width, height: size, borderRadius: radius, overflow: radius ? 'hidden' : undefined }, style]}
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label || undefined}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    >
      <Svg width={width} height={size} viewBox={vb.join(' ')}>
        {paintBg && <Rect x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]} fill={drawing.backdrop!} />}
        {paths}
      </Svg>
    </View>
  );
});
