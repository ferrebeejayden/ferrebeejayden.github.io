import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, forwardRef, memo, useContext, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, Text as RNText, View, type PressableProps, type StyleProp, type TextProps as RNTextProps, type TextStyle, type ViewProps, type ViewStyle } from 'react-native';

import { haptic } from '@/services/haptics';

import { PanelSheen } from './PanelSheen';
import { displayFace, glow, panelSkin } from './panels';
import { useTheme } from './theme';
import { badgeColors, radius, space, touch, type, type BadgeTone, type TypeVariant } from './tokens';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 20, color, style }: { name: IconName; size?: number; color?: string; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? c.text} style={style} />;
}

export type Tone = 'default' | 'muted' | 'faint' | 'accent' | 'danger' | 'success' | 'warning' | 'onAccent' | 'info';

export interface TextProps extends RNTextProps {
  variant?: TypeVariant;
  tone?: Tone;
  color?: string;
  center?: boolean;
  tabular?: boolean;
  weight?: TextStyle['fontWeight'];
}

/**
 * Heading level for screen readers when a heading doesn't set one: screen titles are level 1,
 * section headings level 2, headings inside cards and sheets level 3. Without it react-native-web
 * renders every heading as <h1>.
 */
export function headingLevel(variant: TypeVariant): 1 | 2 | 3 {
  if (variant === 'display' || variant === 'title' || variant === 'h1') return 1;
  if (variant === 'h2' || variant === 'overline') return 2;
  return 3;
}

export const Text = memo(function Text({ variant = 'body', tone = 'default', color, center, tabular, weight, style, ...rest }: TextProps) {
  const { c, textScale, ui } = useTheme();
  // Appearance → Style → Typography → Display: headings, levels and metrics in the display face
  // once it has loaded (the system font until then). Body text is never changed.
  const face = ui.displayFont ? displayFace(variant, weight as string | undefined) : null;
  const t = type[variant];
  const toneColor = {
    default: c.text,
    muted: c.textMuted,
    faint: c.textFaint,
    accent: c.accent,
    danger: c.danger,
    success: c.success,
    warning: c.warning,
    onAccent: c.onAccent,
    info: c.info,
  }[tone];
  return (
    <RNText
      maxFontSizeMultiplier={1.6}
      {...(rest.accessibilityRole === 'header' && (rest as { 'aria-level'?: number })['aria-level'] == null ? { 'aria-level': headingLevel(variant) } : null)}
      {...rest}
      style={[
        t,
        { color: color ?? toneColor, fontSize: t.fontSize * textScale, lineHeight: t.lineHeight * textScale },
        center && { textAlign: 'center' },
        tabular && { fontVariant: ['tabular-nums'] },
        weight != null && { fontWeight: weight },
        face,
        style,
      ]}
    />
  );
});

export interface CardProps extends ViewProps {
  level?: 1 | 2 | 3;
  padded?: boolean | number;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
}

/**
 * Frame for the outermost card below it. Home sets it to the widget style (Appearance → Widgets:
 * filled, outlined or minimal), so screens reused as widgets (today's workout, coach…) are drawn
 * like every other widget. A Card clears it for its own children, so nested cards are unchanged.
 */
export interface CardFrame {
  backgroundColor: string;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  padding: number;
  /** Glass panels: draw the highlight and luminous edge inside. */
  sheen?: boolean;
  boxShadow?: string;
}
export const CardFrameContext = createContext<CardFrame | null>(null);

export function Card({ level = 1, padded = true, style, onPress, onLongPress, children, ...rest }: CardProps) {
  const { c, ui } = useTheme();
  const frame = useContext(CardFrameContext);
  const framed = level === 1 && frame;
  // Top-level cards follow Appearance → Style (solid: the surface colour, exactly as 1.3; glass:
  // a layered translucent panel). Nested cards stay solid steps of the surface.
  const skin = level === 1 && !framed ? panelSkin(c, ui) : null;
  const bg = framed ? frame.backgroundColor : skin ? skin.backgroundColor : level === 2 ? c.surface2 : c.surface3;
  // Padding, corners and borders follow Appearance → Layout (density, corner style, borders).
  const pad = padded === true ? (framed ? frame.padding : ui.cardPad) : padded === false ? 0 : padded;
  const sheen = framed ? !!frame.sheen : !!skin?.sheen;
  const halo = framed ? frame.boxShadow : skin ? glow(c.accent, ui.glow, 'card', c.mode) : undefined;
  const r = framed ? frame.borderRadius : level === 1 ? ui.cardRadius : ui.controlRadius;
  const bw = framed ? frame.borderWidth : level === 1 ? ui.borderWidth : 0;
  // Top-level cards get a hairline border unless borders are turned off: depth without shadows.
  const s: StyleProp<ViewStyle> = [
    framed
      ? { backgroundColor: bg, borderRadius: r, padding: pad, borderWidth: bw, borderColor: frame.borderColor }
      : { backgroundColor: bg, borderRadius: r, padding: pad, borderWidth: bw, borderColor: skin ? skin.borderColor : c[ui.borderTone] },
    halo ? { boxShadow: halo } : null,
    style,
  ];
  const content = sheen ? (
    <>
      <PanelSheen radius={r} borderWidth={bw} />
      {children}
    </>
  ) : (
    children
  );
  const inner = frame ? <CardFrameContext.Provider value={null}>{content}</CardFrameContext.Provider> : content;
  if (onPress || onLongPress) {
    return (
      <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" style={({ pressed }) => [s, pressed && { opacity: 0.85, transform: [{ scale: 0.995 }] }]} {...(rest as PressableProps)}>
        {inner}
      </Pressable>
    );
  }
  return (
    <View style={s} {...rest}>
      {inner}
    </View>
  );
}

export function Row({ gap = space.sm, align = 'center', justify, wrap, style, children, ...rest }: ViewProps & { gap?: number; align?: ViewStyle['alignItems']; justify?: ViewStyle['justifyContent']; wrap?: boolean }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap, flexWrap: wrap ? 'wrap' : undefined }, style]} {...rest}>
      {children}
    </View>
  );
}

export function Stack({ gap = space.sm, style, children, ...rest }: ViewProps & { gap?: number }) {
  return (
    <View style={[{ gap }, style]} {...rest}>
      {children}
    </View>
  );
}

export const Spacer = ({ size, flex }: { size?: number; flex?: boolean }) => <View style={flex ? { flex: 1 } : { height: size ?? space.md, width: size ?? space.md }} />;

export function Divider({ inset = 0, vertical }: { inset?: number; vertical?: boolean }) {
  const { c } = useTheme();
  return <View style={vertical ? { width: 1, alignSelf: 'stretch', backgroundColor: c.border } : { height: 1, backgroundColor: c.border, marginLeft: inset }} />;
}

/**
 * `raised`: a secondary button for a raised surface (a level-2 card, a card inside a sheet),
 * where the secondary fill is the surface's own colour and would vanish: one step lighter fill
 * and a hairline border, so it still reads as a button in every theme.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'tonal' | 'raised';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  title?: string;
  icon?: IconName;
  iconRight?: IconName;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  hapticFeedback?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<ComponentRef<typeof View>, ButtonProps>(function Button(
  { title, icon, iconRight, variant = 'primary', size = 'md', loading, full, disabled, style, onPress, hapticFeedback = true, children, ...rest },
  ref,
) {
  const { c, ui } = useTheme();
  const h = size === 'sm' ? 36 : size === 'lg' ? touch.large + 4 : touch.min + 2;
  // Appearance → Style → Glow: a soft halo under the primary action.
  const halo = variant === 'primary' && !disabled ? glow(c.accent, ui.glow, 'button', c.mode) : undefined;
  // The dark-theme danger tone is a light red for text on dark surfaces; white on it is only
  // 2.8:1, so filled danger buttons use the deeper red (5.2:1 with white) in every theme.
  const bg = { primary: c.accent, secondary: c.surface2, ghost: 'transparent', danger: c.mode === 'light' ? c.danger : '#C93636', tonal: c.accentDim, raised: c.mode === 'light' ? c.surface : c.surface3 }[variant];
  const fg = { primary: c.onAccent, secondary: c.text, ghost: c.accent, danger: '#fff', tonal: c.accent, raised: c.text }[variant];
  // Small buttons keep their 36 pt look, but the pressable area extends to 44 pt; the extra
  // 4 pt above and below is cancelled by negative margins, so layouts don't move.
  const slop = size === 'sm' ? (touch.min - h) / 2 : 0;
  const face: ViewStyle = {
    height: h,
    paddingHorizontal: size === 'sm' ? space.md : space.lg,
    borderRadius: size === 'sm' ? Math.max(4, ui.controlRadius - 2) : ui.controlRadius,
    backgroundColor: bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    ...(variant === 'raised' ? { borderWidth: 1, borderColor: c.borderStrong } : null),
    ...(halo ? { boxShadow: halo } : null),
  };
  const content = loading ? (
    <ActivityIndicator color={fg} />
  ) : (
    <>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} color={fg} />}
      {title != null && (
        <Text variant={size === 'sm' ? 'smallStrong' : 'bodyStrong'} color={fg} numberOfLines={1}>
          {title}
        </Text>
      )}
      {children}
      {iconRight && <Icon name={iconRight} size={size === 'sm' ? 16 : 18} color={fg} />}
    </>
  );
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      aria-disabled={!!disabled || !!loading}
      aria-busy={!!loading}
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={(e) => {
        if (hapticFeedback) haptic('light');
        onPress?.(e);
      }}
      style={({ pressed }) => [
        slop > 0 ? { minHeight: touch.min, minWidth: touch.min, marginVertical: -slop, justifyContent: 'center', borderRadius: ui.controlRadius } : face,
        { alignSelf: full ? 'stretch' : 'auto', opacity: disabled ? 0.45 : pressed ? 0.82 : 1 },
        style,
      ]}
      {...rest}
    >
      {slop > 0 ? <View style={face}>{content}</View> : content}
    </Pressable>
  );
});

/**
 * Round icon button. `box` is the visible size; the pressable area is never smaller than
 * 44 × 44 pt (negative margins keep the layout footprint at `box`).
 */
export function IconButton({
  name,
  onPress,
  size = 22,
  color,
  bg,
  label,
  disabled,
  style,
  box = touch.min,
}: {
  name: IconName;
  onPress?: () => void;
  size?: number;
  color?: string;
  bg?: string;
  label: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  box?: number;
}) {
  const { c } = useTheme();
  const hit = Math.max(box, touch.min);
  const slop = (hit - box) / 2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={() => {
        haptic('selection');
        onPress?.();
      }}
      style={({ pressed }) => [{ width: hit, height: hit, margin: -slop, borderRadius: hit / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }, style]}
    >
      <View style={{ width: box, height: box, borderRadius: box / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg ?? 'transparent' }}>
        <Icon name={name} size={size} color={color ?? c.text} />
      </View>
    </Pressable>
  );
}

export function Badge({ label, tone = 'accent', style }: { label: string; tone?: BadgeTone; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  const [bg, fg] = badgeColors(c)[tone];
  return (
    <View style={[{ backgroundColor: bg, borderRadius: Math.min(ui.chipRadius, radius.pill), paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }, style]}>
      <Text variant="caption" color={fg} weight="700">
        {label}
      </Text>
    </View>
  );
}

/**
 * Selectable pill. The pill is 36 pt tall (`style` applies to the pill); the pressable area
 * extends to 44 pt without changing the layout.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  style,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { c, ui } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      // A toggle chip: "pressed" on the web (aria-selected is not valid on a button), "selected" on native.
      {...(selected == null ? null : Platform.OS === 'web' ? { 'aria-pressed': selected } : { 'aria-selected': selected })}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={() => {
        haptic('selection');
        onPress?.();
      }}
      style={{ minHeight: touch.min, marginVertical: -4, justifyContent: 'center', borderRadius: ui.chipRadius, maxWidth: '100%' }}
    >
      {({ pressed }) => (
        <View
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              minHeight: 36,
              // Short labels ("1", "g") still get a 44 pt wide target.
              minWidth: touch.min,
              justifyContent: 'center',
              paddingHorizontal: 14,
              borderRadius: ui.chipRadius,
              backgroundColor: selected ? c.accent : c.surface2,
              borderWidth: 1,
              borderColor: selected ? c.accent : c.border,
              opacity: pressed ? 0.8 : 1,
            },
            style,
          ]}
        >
          {icon && <Icon name={icon} size={15} color={selected ? c.onAccent : c.textMuted} />}
          <Text variant="smallStrong" color={selected ? c.onAccent : c.text} style={{ flexShrink: 1 }}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function ProgressBar({ value, color, height = 6, track, style }: { value: number; color?: string; height?: number; track?: string; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const fill = color ?? c.accent;
  const halo = pct > 0 ? glow(fill, ui.glow, 'fill', c.mode) : undefined;
  return (
    <View style={[{ height, borderRadius: height, backgroundColor: track ?? c.surface3, overflow: 'hidden' }, style]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}>
      <View style={[{ width: `${pct * 100}%`, height, borderRadius: height, backgroundColor: fill }, halo ? { boxShadow: halo } : null]} />
    </View>
  );
}

export function Pill({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ backgroundColor: c.surface2, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }, style]}>{children}</View>;
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}
