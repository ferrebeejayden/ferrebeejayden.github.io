import { router, useIsFocused } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '@/services/haptics';
import { useWorkout } from '@/state/workout';

import { Button, Icon, IconButton, Row, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { useToastBottom } from './toastHooks';
import { radius, space, touch } from './tokens';
import { insetFocus, useWebKeyboard } from './web';

export const TAB_BAR_HEIGHT = 64;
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
}

export function Screen({ title, subtitle, overline, back, close, onBack, right, children, scroll = true, tabBar, footer, contentStyle, refreshing, onRefresh, scrollProps, largeTitle = true }: ScreenProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useWebKeyboard();
  const workoutActive = useWorkout((s) => !!s.draft);
  const bottomPad = (tabBar ? TAB_BAR_HEIGHT + space.lg + (workoutActive ? 64 : 0) : space.xl) + insets.bottom;
  // Toasts sit above the tab bar (and the "workout in progress" bar) or this screen's footer.
  const focused = useIsFocused();
  const [footerH, setFooterH] = useState(0);
  const tabBarTop = tabBar ? TAB_BAR_HEIGHT + insets.bottom + (workoutActive ? 64 : 0) : 0;
  useToastBottom(Math.max(tabBarTop, footer ? footerH + keyboard.inset : 0), focused);
  const header = (title || back || close || right) && <ScreenHeader title={title} subtitle={subtitle} overline={overline} back={back} close={close} onBack={onBack} right={right} large={largeTitle} />;
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={[{ paddingHorizontal: space.lg, paddingBottom: footer ? space.xl : bottomPad, gap: space.md }, contentColumn, contentStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
      {...scrollProps}
    >
      {header}
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: space.lg }, contentColumn, contentStyle]}>
      {header}
      {children}
    </View>
  );
  return (
    // On web the on-screen keyboard covers the page instead of resizing it: lift the footer.
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: keyboard.inset }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {footer && (
          <View
            onLayout={(e) => setFooterH(e.nativeEvent.layout.height)}
            style={{
              paddingTop: space.sm,
              paddingBottom: (keyboard.inset ? space.sm : Math.max(insets.bottom, space.md)) + (tabBar ? TAB_BAR_HEIGHT : 0),
              backgroundColor: c.bg,
              borderTopWidth: 1,
              borderTopColor: c.border,
            }}
          >
            <View style={[{ paddingHorizontal: space.lg }, contentColumn]}>{footer}</View>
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
  const { c } = useTheme();
  const content = (
    <Row gap={space.md} style={{ minHeight: dense ? 44 : 56, paddingVertical: dense ? 6 : space.sm, paddingHorizontal: space.lg }}>
      {left}
      {icon && (
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={iconColor ?? (destructive ? c.danger : c.accent)} />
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

/** Grouped list container (iOS-style inset group). */
export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const items = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <View style={[{ backgroundColor: c.surface, borderRadius: radius.xl, overflow: 'hidden', borderWidth: c.mode === 'light' ? 1 : 0, borderColor: c.border }, style]}>
      {items.map((child, i) => (
        <View key={i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: c.border, marginLeft: space.lg }} />}
          {child}
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ icon = 'sparkles-outline', title, message, action, onAction }: { icon?: IconName; title: string; message?: string; action?: string; onAction?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.xl, gap: space.sm }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color={c.accent} />
      </View>
      <Text variant="h3" center>
        {title}
      </Text>
      {message && (
        <Text variant="small" tone="muted" center>
          {message}
        </Text>
      )}
      {action && <Button title={action} onPress={onAction} style={{ marginTop: space.sm }} />}
    </View>
  );
}

/** Small stat tile (label / value / sub). */
/** react-native-web ignores adjustsFontSizeToFit, so long values ("1:02:33") would be cut off in narrow tiles. */
function webMetricFit(value: string) {
  if (Platform.OS !== 'web' || value.length <= 5) return undefined;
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
  const { c } = useTheme();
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
  const s: StyleProp<ViewStyle> = [{ flex: 1, alignSelf: 'stretch', backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: 2, minHeight: 84 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}${sub ? `, ${sub}` : ''}`} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]}>
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}
