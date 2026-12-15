import { router, useIsFocused } from 'expo-router';
import { Children, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '@/services/haptics';
import { useWorkout } from '@/state/workout';

import { mixColor, readableOn } from './color';
import { Gradient, PanelSheen } from './PanelSheen';
import { panelSkin, screenBackdrop } from './panels';
import { Button, Icon, IconButton, Row, Text, type IconName } from './primitives';
import { columnsFor, CONTENT_WIDTHS, useBreakpoint, type ContentWidth } from './responsive';
import { useTheme } from './theme';
import { useToastBottom } from './toastHooks';
import { radius, space, touch } from './tokens';
import { insetFocus, useWebKeyboard } from './web';

/**
 * Height of the phone tab bar above the bottom safe area (the home-indicator zone stays clear
 * below it: taps there would fight the system swipe). 1.2 used 64; 54 matches the density of
 * the platform's own bars while keeping 44 pt targets.
 */
export const TAB_BAR_HEIGHT = 54;
/** Space the "workout in progress" bar takes above the tab bar (ActiveWorkoutBar). */
export const WORKOUT_BAR_HEIGHT = 64;
/**
 * Content column width. Phones use the full width; on tablets and desktop browsers screens,
 * the tab bar and sheets are centred at this width instead of stretching edge to edge.
 */
export const CONTENT_MAX_WIDTH = 640;
/** Style for a centred content column (use on custom list screens that don't use Screen). */
export const contentColumn: ViewStyle = { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' };

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  overline?: string;
  /** Show a back button (stack screens). */
  back?: boolean;
  /** Close button instead of back (modals). */
  close?: boolean;
  /** Replaces the default back/close action (e.g. to confirm discarding unsaved changes). */
  onBack?: () => void;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  /** Extra bottom space for the floating tab bar. */
  tabBar?: boolean;
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  refreshing?: boolean;
  onRefresh?: () => void;
  scrollProps?: ScrollViewProps;
  largeTitle?: boolean;
  /**
   * Maximum content width on tablets and desktop: "narrow" (forms, settings; the default),
   * "default" (lists and detail screens) or "wide" (dashboards with columns). Phones always
   * use the full width.
   */
  width?: ContentWidth;
}

/**
 * The side padding Screen gives its content (Appearance › Layout density on phones, wider on
 * tablets and desktop). A horizontal chip row uses it as a negative margin, and as padding on its
 * content, so the row scrolls to the screen edge instead of being cut at the gutter.
 */
export function useSidePad(): number {
  const { ui } = useTheme();
  const { wide } = useBreakpoint();
  return wide ? space.xl : ui.screenPad;
}

export function Screen({
  title,
  subtitle,
  overline,
  back,
  close,
  onBack,
  right,
  children,
  scroll = true,
  tabBar: tabBarProp,
  footer,
  contentStyle,
  refreshing,
  onRefresh,
  scrollProps,
  largeTitle = true,
  width = 'narrow',
}: ScreenProps) {
  const { c, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useWebKeyboard();
  const workoutActive = useWorkout((s) => !!s.draft);
  const { wide } = useBreakpoint();
  // Tablets and desktop navigate with the side bar: no bottom tab bar to leave room for.
  const tabBar = tabBarProp && !wide;
  const column: ViewStyle = { width: '100%', maxWidth: CONTENT_WIDTHS[width], alignSelf: 'center' };
  // Side padding and the gap between blocks follow Appearance → Layout density.
  const sidePad = useSidePad();
  // Room for the tab bar (and the workout bar) plus one gap, so the last card ends just above
  // it; without a tab bar, the safe area plus a small margin.
  const bottomPad = tabBar ? TAB_BAR_HEIGHT + insets.bottom + ui.gap + (workoutActive ? WORKOUT_BAR_HEIGHT : 0) : Math.max(insets.bottom, space.md) + space.md;
  // Toasts sit above the tab bar (and the "workout in progress" bar) or this screen's footer.
  const focused = useIsFocused();
  const [footerH, setFooterH] = useState(0);
  const tabBarTop = tabBar ? TAB_BAR_HEIGHT + insets.bottom + (workoutActive ? WORKOUT_BAR_HEIGHT : 0) : 0;
  useToastBottom(Math.max(tabBarTop, footer ? footerH + keyboard.inset : 0), focused);
  const header = (title || back || close || right) && <ScreenHeader title={title} subtitle={subtitle} overline={overline} back={back} close={close} onBack={onBack} right={right} large={largeTitle} />;
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={[{ paddingHorizontal: sidePad, paddingBottom: footer ? ui.gap : bottomPad, gap: ui.gap }, column, contentStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
      {...scrollProps}
    >
      {header}
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: sidePad }, column, contentStyle]}>
      {header}
      {children}
    </View>
  );
  // Glass panels sit over a faint accent gradient at the top of the screen (static, one element).
  const backdrop = screenBackdrop(c, ui);
  return (
    // On web the on-screen keyboard covers the page instead of resizing it: lift the footer.
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: keyboard.inset }}>
      {backdrop && <Gradient colors={backdrop} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 440 }} />}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {footer && (
          <View
            onLayout={(e) => setFooterH(e.nativeEvent.layout.height)}
            style={{
              paddingTop: space.sm,
              // The safe area already leaves space under the buttons; add a small margin only
              // where there is none (no home indicator, or the keyboard is open).
              paddingBottom: (keyboard.inset ? space.sm : insets.bottom > 0 ? insets.bottom : space.md) + (tabBar ? TAB_BAR_HEIGHT : 0),
              backgroundColor: c.bg,
              borderTopWidth: 1,
              borderTopColor: c.border,
            }}
          >
            <View style={[{ paddingHorizontal: sidePad }, column]}>{footer}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  overline,
  back,
  close,
  onBack,
  right,
  large = true,
}: {
  title?: string;
  subtitle?: string;
  overline?: string;
  back?: boolean;
  close?: boolean;
  onBack?: () => void;
  right?: ReactNode;
  large?: boolean;
}) {
  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  return (
    <View style={{ paddingTop: space.sm, paddingBottom: space.xs, gap: 2 }}>
      {(back || close || right) && (
        <Row justify="space-between" style={{ minHeight: 44, marginHorizontal: -space.sm }}>
          {back || close ? <IconButton name={close ? 'close' : 'chevron-back'} label={close ? 'Close' : 'Back'} onPress={goBack} size={26} /> : <View />}
          <Row gap={space.xs}>{right}</Row>
        </Row>
      )}
      {overline && (
        <Text variant="overline" tone="muted">
          {overline}
        </Text>
      )}
      {title && (
        <Text variant={large ? 'title' : 'h1'} accessibilityRole="header">
          {title}
        </Text>
      )}
      {subtitle && (
        <Text variant="small" tone="muted">
          {subtitle}
        </Text>
      )}
      <View style={{ height: space.xs }} />
    </View>
  );
}

/** Text-style action (e.g. a section's "See all"): small text, 44 pt pressable area. */
export function TextAction({ label, onPress, accessibilityLabel }: { label: string; onPress?: () => void; accessibilityLabel?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => ({ minHeight: touch.min, minWidth: touch.min, marginVertical: -12, paddingHorizontal: space.xs, justifyContent: 'center', alignItems: 'flex-end', opacity: pressed ? 0.6 : 1 })}
    >
      <Text variant="smallStrong" tone="accent">
        {label}
      </Text>
    </Pressable>
  );
}

export function Section({ title, action, onAction, children, style, hint }: { title?: string; action?: string; onAction?: () => void; children: ReactNode; style?: StyleProp<ViewStyle>; hint?: string }) {
  return (
    <View style={[{ gap: space.sm, marginTop: space.sm }, style]}>
      {(title || action) && (
        <Row justify="space-between" style={{ paddingHorizontal: 2 }}>
          {title ? (
            <Text variant="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
              {title}
            </Text>
          ) : (
            <View />
          )}
          {action && <TextAction label={action} onPress={onAction} accessibilityLabel={title ? `${action} · ${title}` : action} />}
        </Row>
      )}
      {hint && (
        <Text variant="small" tone="muted" style={{ paddingHorizontal: 2, marginTop: -4 }}>
          {hint}
        </Text>
      )}
      {children}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  icon?: IconName;
  iconColor?: string;
  value?: string;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  dense?: boolean;
  accessibilityLabel?: string;
  /** Maximum subtitle lines (0 = no limit). */
  subtitleLines?: number;
}

export function ListRow({ title, subtitle, left, icon, iconColor, value, right, onPress, onLongPress, chevron = !!onPress, destructive, dense, accessibilityLabel, subtitleLines = 2 }: ListRowProps) {
  const { c, ui } = useTheme();
  // The icon box follows Appearance → Icons like IconTile: tinted ("colour"), neutral box with a
  // coloured icon ("subtle", the default) or all neutral ("mono"; destructive rows stay red).
  const tint = iconColor ?? (destructive ? c.danger : c.accent);
  const iconFg = ui.icons === 'mono' && !destructive ? c.textMuted : tint;
  const iconBg = ui.icons === 'colour' ? mixColor(c.surface, tint, c.mode === 'light' ? 0.12 : 0.18) : c.surface3;
  const iconRadius = ui.cardRadius <= 4 ? 4 : Math.round(32 * (ui.cardRadius >= 22 ? 0.36 : ui.cardRadius <= 10 ? 0.22 : 0.3));
  const content = (
    <Row gap={space.md} style={{ minHeight: dense ? 44 : 56, paddingVertical: dense ? 6 : space.sm, paddingHorizontal: space.lg }}>
      {left}
      {icon && (
        <View style={{ width: 32, height: 32, borderRadius: iconRadius, backgroundColor: iconBg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={readableOn(iconFg, iconBg)} />
        </View>
      )}
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong" tone={destructive ? 'danger' : 'default'} numberOfLines={2}>
          {title}
        </Text>
        {subtitle && (
          <Text variant="small" tone="muted" numberOfLines={subtitleLines}>
            {subtitle}
          </Text>
        )}
      </View>
      {value && (
        <Text variant="small" tone="muted" numberOfLines={1} style={{ maxWidth: '45%' }}>
          {value}
        </Text>
      )}
      {right}
      {chevron && <Icon name="chevron-forward" size={18} color={c.textFaint} />}
    </Row>
  );
  if (!onPress && !onLongPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (value ? `${title}, ${value}` : title)}
      accessibilityHint={subtitle}
      onPress={() => {
        haptic('selection');
        onPress?.();
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ backgroundColor: pressed ? c.surface2 : 'transparent' })}
      {...insetFocus}
    >
      {content}
    </Pressable>
  );
}

/** Grouped list container (iOS-style inset group). Drawn as a panel (Appearance → Style). */
export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  const items = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  const skin = panelSkin(c, ui);
  return (
    <View style={[{ backgroundColor: skin.backgroundColor, borderRadius: ui.cardRadius, overflow: 'hidden', borderWidth: skin.borderWidth, borderColor: skin.borderColor }, style]}>
      {skin.sheen && <PanelSheen radius={ui.cardRadius} borderWidth={skin.borderWidth} edgeInside />}
      {items.map((child, i) => (
        <View key={i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />}
          {child}
        </View>
      ))}
    </View>
  );
}

/**
 * Empty state: what this place is for and the one thing to do next. Never placeholder numbers.
 */
export function EmptyState({
  icon = 'sparkles-outline',
  title,
  message,
  action,
  onAction,
  secondary,
  onSecondary,
  compact,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: string;
  onAction?: () => void;
  secondary?: string;
  onSecondary?: () => void;
  /** Smaller version for use inside a card or widget. */
  compact?: boolean;
}) {
  const { c } = useTheme();
  const size = compact ? 44 : 64;
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? space.lg : space.xxl, paddingHorizontal: compact ? space.md : space.xl, gap: space.sm }}>
      <View style={{ width: size + 16, height: size + 16, borderRadius: (size + 16) / 2, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs }}>
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={compact ? 20 : 28} color={c.accent} />
        </View>
      </View>
      <Text variant={compact ? 'bodyStrong' : 'h3'} center>
        {title}
      </Text>
      {message && (
        <Text variant="small" tone="muted" center style={{ maxWidth: 420 }}>
          {message}
        </Text>
      )}
      {(action || secondary) && (
        <Row gap={space.sm} wrap justify="center" style={{ marginTop: space.sm }}>
          {action && <Button title={action} onPress={onAction} size={compact ? 'sm' : 'md'} />}
          {secondary && <Button title={secondary} variant="secondary" onPress={onSecondary} size={compact ? 'sm' : 'md'} />}
        </Row>
      )}
    </View>
  );
}

/**
 * Equal-width grid: one column on phones, two on tablets, up to `max` on desktop. Children in
 * a row share its height; give a child `flex: 1` to fill it.
 */
export function Columns({ children, max = 3, cols, gap = space.md, style }: { children: ReactNode; max?: number; cols?: number; gap?: number; style?: StyleProp<ViewStyle> }) {
  const { bp } = useBreakpoint();
  const n = cols ?? columnsFor(bp, max);
  const items = Children.toArray(children).filter(Boolean);
  if (n <= 1) return <View style={[{ gap }, style]}>{items}</View>;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap / 2, rowGap: gap }, style]}>
      {items.map((child, i) => (
        <View key={i} style={{ width: `${100 / n}%`, paddingHorizontal: gap / 2 }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/**
 * Dashboard columns for cards of different heights: items fill the columns in order (1, 2, 3,
 * 1, 2, 3…), each column stacking its own. One column on phones.
 */
export function Masonry({ children, max = 3, cols, gap = space.md }: { children: ReactNode; max?: number; cols?: number; gap?: number }) {
  const { bp } = useBreakpoint();
  const n = cols ?? columnsFor(bp, max);
  const items = Children.toArray(children).filter(Boolean);
  if (n <= 1) return <View style={{ gap }}>{items}</View>;
  const columns: ReactNode[][] = Array.from({ length: n }, () => []);
  items.forEach((child, i) => columns[i % n]!.push(child));
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      {columns.map((col, i) => (
        <View key={i} style={{ flex: 1, minWidth: 0, gap }}>
          {col}
        </View>
      ))}
    </View>
  );
}

/** Main content with a side column on tablets and desktop; stacked (main first) on phones. */
export function Split({ main, side, gap = space.lg, sideWidth = 360 }: { main: ReactNode; side: ReactNode; gap?: number; sideWidth?: number }) {
  const { wide } = useBreakpoint();
  if (!wide)
    return (
      <View style={{ gap: space.md }}>
        {main}
        {side}
      </View>
    );
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      <View style={{ flex: 1, minWidth: 0, gap: space.md }}>{main}</View>
      <View style={{ width: sideWidth, gap: space.md }}>{side}</View>
    </View>
  );
}

/** Small stat tile (label / value / sub). */
/** react-native-web ignores adjustsFontSizeToFit, so long values ("1:02:33") would be cut off in narrow tiles. */
function webMetricFit(value: string) {
  // Web has no adjustsFontSizeToFit. Three tiles in a row on a 375 pt phone leave about 75 px of
  // text width, so five characters ("2,335") already need a smaller size.
  if (Platform.OS !== 'web' || value.length <= 4) return undefined;
  if (value.length <= 5) return { fontSize: 24, lineHeight: 30 };
  return value.length <= 7 ? { fontSize: 20, lineHeight: 28 } : { fontSize: 18, lineHeight: 24 };
}

export function StatTile({
  label,
  value,
  sub,
  subLines = 1,
  onPress,
  style,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  /** Lines the sub text may wrap to before it is truncated (default 1). */
  subLines?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accent?: boolean;
}) {
  const { c, ui } = useTheme();
  const inner = (
    <>
      {/* Labels may wrap ("Week streak" in a row of three on a 360 pt phone); tiles in a row stretch to match. */}
      <Text variant="small" tone="muted" numberOfLines={2}>
        {label}
      </Text>
      <Text variant="metric" color={accent ? c.accent : c.text} numberOfLines={1} adjustsFontSizeToFit style={webMetricFit(value)}>
        {value}
      </Text>
      {sub && (
        <Text variant="caption" tone="faint" numberOfLines={subLines}>
          {sub}
        </Text>
      )}
    </>
  );
  const s: StyleProp<ViewStyle> = [{ flex: 1, alignSelf: 'stretch', backgroundColor: c.surface2, borderRadius: ui.controlRadius, padding: space.md, gap: 2, minHeight: 84 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}${sub ? `, ${sub}` : ''}`} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]}>
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}
