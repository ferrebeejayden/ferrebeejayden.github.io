/**
 * Visual pieces of the exercise library: the thumbnail (the user's photo, or a movement
 * pictogram tinted by the main muscle group), equipment glyphs, and the primary/secondary
 * muscle list. Colour is never the only signal: group names are always written out.
 */
import { memo } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MUSCLE_LABELS, type EquipmentType, type MovementPattern, type MuscleGroup, type MuscleId } from '@/core/types';
import { GROUP_OF } from '@/features/summary/muscles';
import { mixColor } from '@/ui/color';
import { Dot, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, type MuscleGroupKey } from '@/ui/tokens';

import { EQUIPMENT_GLYPHS, pictogramFor } from './pictograms';

/** Muscle group of an exercise's first primary muscle (null when it has none). */
export function mainGroup(primary: readonly MuscleId[]): MuscleGroup | null {
  return primary.length ? GROUP_OF[primary[0]] : null;
}

/** Group colour from the theme, or the accent when the exercise has no muscles. */
export function useGroupColor(): (g: MuscleGroup | null) => string {
  const { c } = useTheme();
  return (g) => (g ? (c.muscle[g as MuscleGroupKey] ?? c.accent) : c.accent);
}

export interface ExerciseThumbProps {
  pattern: MovementPattern | null | undefined;
  primary: readonly MuscleId[];
  /** The user's own photo (data URL or file URI), shown instead of the pictogram. */
  mediaUri?: string | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/** Square thumbnail. Decorative: rows and headers carry the exercise name and muscles as text. */
export const ExerciseThumb = memo(function ExerciseThumb({ pattern, primary, mediaUri, size = 48, style }: ExerciseThumbProps) {
  const { c } = useTheme();
  const color = useGroupColor()(mainGroup(primary));
  const r = Math.round(size * 0.26);
  if (mediaUri)
    return (
      <Image
        source={{ uri: mediaUri }}
        accessibilityIgnoresInvertColors
        style={[{ width: size, height: size, borderRadius: r, backgroundColor: c.surface2 }, style as never]}
        resizeMode="cover"
      />
    );
  const p = pictogramFor(pattern);
  const bg = mixColor(c.surface2, color, c.mode === 'light' ? 0.12 : 0.16);
  const stroke = mixColor(color, c.text, c.mode === 'light' ? 0.25 : 0.1);
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[{ width: size, height: size, borderRadius: r, backgroundColor: bg, overflow: 'hidden' }, style]}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {p.motion?.map((d, i) => <Path key={`m${i}`} d={d} stroke={stroke} strokeOpacity={0.55} strokeWidth={1.6} strokeDasharray="2.5 2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        {p.strokes.map((d, i) => <Path key={`s${i}`} d={d} stroke={stroke} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        {p.fills.map((d, i) => <Path key={`f${i}`} d={d} fill={stroke} />)}
      </Svg>
    </View>
  );
});

/** Small line icon for an equipment type (decorative; always shown next to its name). */
export function EquipmentGlyph({ equipment, size = 16, color }: { equipment: EquipmentType; size?: number; color?: string }) {
  const { c } = useTheme();
  const paths = EQUIPMENT_GLYPHS[equipment] ?? EQUIPMENT_GLYPHS.other;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {paths.map((d, i) => (
        <Path key={i} d={d} stroke={color ?? c.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
}

/** "Primary" and "Secondary" muscle lists with group colours and a filled / hollow marker. */
export function MuscleRoleList({ primary, secondary, style }: { primary: readonly MuscleId[]; secondary: readonly MuscleId[]; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const colorOf = useGroupColor();
  const item = (m: MuscleId, role: 'primary' | 'secondary') => {
    const col = colorOf(GROUP_OF[m]);
    return (
      <Row key={`${role}-${m}`} gap={space.xs} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: c.surface2, borderWidth: 1, borderColor: role === 'primary' ? mixColor(c.border, col, 0.6) : c.border }}>
        {role === 'primary' ? <Dot color={col} size={9} /> : <View style={{ width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: col }} />}
        <Text variant="caption" weight={role === 'primary' ? '700' : '500'} color={role === 'primary' ? c.text : c.textMuted}>
          {MUSCLE_LABELS[m]}
        </Text>
      </Row>
    );
  };
  return (
    <Stack gap={space.sm} style={style}>
      <Stack gap={6}>
        <Text variant="overline" tone="muted">
          Primary · main movers
        </Text>
        <Row gap={space.xs} wrap>
          {primary.length ? (
            primary.map((m) => item(m, 'primary'))
          ) : (
            <Text variant="small" tone="muted">
              None listed
            </Text>
          )}
        </Row>
      </Stack>
      <Stack gap={6}>
        <Text variant="overline" tone="muted">
          Secondary · assisting
        </Text>
        <Row gap={space.xs} wrap>
          {secondary.length ? (
            secondary.map((m) => item(m, 'secondary'))
          ) : (
            <Text variant="small" tone="muted">
              None listed
            </Text>
          )}
        </Row>
      </Stack>
    </Stack>
  );
}
