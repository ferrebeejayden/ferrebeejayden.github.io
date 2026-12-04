import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '@/services/haptics';
import { useWorkout } from '@/state/workout';

import { Icon, IconButton, Row, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { radius, space, touch } from './tokens';

export const TAB_BAR_HEIGHT = 64;

export interface ScreenProps {
  title?: string;
  subtitle?: string;
  overline?: string;
  /** Show a back button (stack screens). */
  back?: boolean;
  /** Close button instead of back (modals). */
  close?: boolean;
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

export function Screen({ title, subtitle, overline, back, close, right, children, scroll = true, tabBar, footer, contentStyle, refreshing, onRefresh, scrollProps, largeTitle = true }: ScreenProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const workoutActive = useWorkout((s) => !!s.draft);
  const bottomPad = (tabBar ? TAB_BAR_HEIGHT + space.lg + (workoutActive ? 64 : 0) : space.xl) + insets.bottom;
  const header = (title || back || close || right) && <ScreenHeader title={title} subtitle={subtitle} overline={overline} back={back} close={close} right={right} large={largeTitle} />;
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={[{ paddingHorizontal: space.lg, paddingBottom: footer ? space.xl : bottomPad, gap: space.md }, contentStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
      {...scrollProps}
    >
      {header}
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, paddingHorizontal: space.lg }, contentStyle]}>
      {header}
      {children}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
        {footer && (
          <View
            style={{
              paddingHorizontal: space.lg,
              paddingTop: space.sm,
              paddingBottom: Math.max(insets.bottom, space.md) + (tabBar ? TAB_BAR_HEIGHT : 0),
              backgroundColor: c.bg,
              borderTopWidth: 1,
              borderTopColor: c.border,
            }}
          >
            {footer}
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
  right,
  large = true,
}: {
  title?: string;
  subtitle?: string;
  overline?: string;
  back?: boolean;
  close?: boolean;
  right?: ReactNode;
  large?: boolean;
}) {
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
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

export function Section({ title, action, onAction, children, style, hint }: { title?: string; action?: string; onAction?: () => void; children: ReactNode; style?: StyleProp<ViewStyle>; hint?: string }) {
  return (
    <View style={[{ gap: space.sm, marginTop: space.sm }, style]}>
      {(title || action) && (
        <Row justify="space-between" style={{ paddingHorizontal: 2 }}>
          {title ? <Text variant="h2">{title}</Text> : <View />}
          {action && (
            <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" style={{ minHeight: touch.min, minWidth: touch.min, justifyContent: 'center', alignItems: 'flex-end', marginVertical: -12 }}>
              <Text variant="smallStrong" tone="accent">
                {action}
              </Text>
            </Pressable>
          )}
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
}

export function ListRow({ title, subtitle, left, icon, iconColor, value, right, onPress, onLongPress, chevron = !!onPress, destructive, dense, accessibilityLabel }: ListRowProps) {
  const { c } = useTheme();
  const content = (
    <Row gap={space.md} style={{ minHeight: dense ? 44 : 56, paddingVertical: dense ? 6 : space.sm, paddingHorizontal: space.lg }}>
      {left}
      {icon && (
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={iconColor ?? c.accent} />
        </View>
      )}
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong" tone={destructive ? 'danger' : 'default'} numberOfLines={1}>
          {title}
        </Text>
        {subtitle && (
          <Text variant="small" tone="muted" numberOfLines={2}>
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
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={() => {
        haptic('selection');
        onPress?.();
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ backgroundColor: pressed ? c.surface2 : 'transparent' })}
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
      {action && (
        <Pressable onPress={onAction} style={{ marginTop: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: c.accent }} accessibilityRole="button">
          <Text variant="smallStrong" tone="onAccent">
            {action}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Small stat tile (label / value / sub). */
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
      <Text variant="small" tone="muted">
        {label}
      </Text>
      <Text variant="metric" color={accent ? c.accent : c.text} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub && (
        <Text variant="caption" tone="faint" numberOfLines={subLines}>
          {sub}
        </Text>
      )}
    </>
  );
  const s: StyleProp<ViewStyle> = [{ flex: 1, backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.md, gap: 2, minHeight: 84 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${value}${sub ? `, ${sub}` : ''}`} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]}>
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}
