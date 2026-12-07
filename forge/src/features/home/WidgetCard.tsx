/**
 * Shared chrome for Home widgets: one header style (tinted icon, title, optional "i" and a
 * "See all" action) and a compact empty state with the one action that fixes it.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { EXPLANATIONS, type ExplanationKey } from '@/core/explanations';
import type { WidgetId } from '@/db/repos/settings';
import { haptic } from '@/services/haptics';
import { ExplanationSheet, IconTile } from '@/ui/components';
import { TextAction } from '@/ui/layout';
import { Button, Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch, type Palette } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { WIDGET_META, type WidgetTint } from './widgetMeta';

export function tintColor(c: Palette, tint: WidgetTint): string {
  switch (tint) {
    case 'accent':
      return c.accent;
    case 'info':
      return c.info;
    case 'gold':
      return c.gold;
    case 'protein':
      return c.protein;
    default:
      return c.category[tint];
  }
}

export function useWidgetTint(id: WidgetId): string {
  const { c } = useTheme();
  return tintColor(c, WIDGET_META[id].tint);
}

/**
 * The "i" next to a widget title. Same behaviour as the shared InfoButton, but the pressable
 * box itself is a full 44 pt square (hitSlop doesn't enlarge targets on web); negative margins
 * keep the header as tight as a bare icon.
 */
export function WidgetInfo({ topic, size = 16, label }: { topic: ExplanationKey; size?: number; label?: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const pad = (touch.min - size) / 2;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? `About ${EXPLANATIONS[topic].title.toLowerCase()}`}
        onPress={() => {
          haptic('selection');
          setOpen(true);
        }}
        style={({ pressed }) => ({ width: touch.min, height: touch.min, margin: -pad, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, opacity: pressed ? 0.6 : 1 })}
        {...insetFocus}
      >
        <Icon name="information-circle-outline" size={size} color={c.textMuted} />
      </Pressable>
      <ExplanationSheet topic={topic} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function WidgetHeader({ id, title, info, action, onAction, right }: { id: WidgetId; title?: string; info?: ExplanationKey; action?: string; onAction?: () => void; right?: ReactNode }) {
  const meta = WIDGET_META[id];
  const color = useWidgetTint(id);
  const name = title ?? meta.title;
  return (
    <Row justify="space-between" gap={space.sm} style={{ minHeight: 28 }}>
      <Row gap={10} style={{ flexShrink: 1, minWidth: 0 }}>
        <IconTile icon={meta.icon} color={color} size={28} iconSize={16} />
        <Text variant="smallStrong" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
        </Text>
        {info && <WidgetInfo topic={info} />}
      </Row>
      {right}
      {action && onAction && <TextAction label={action} onPress={onAction} accessibilityLabel={`${action} · ${name}`} />}
    </Row>
  );
}

/**
 * A widget card. With `onPress` the whole card is one button (give it an accessibilityLabel
 * that reads the key numbers); controls inside stay separately pressable.
 */
export function WidgetCard({
  id,
  title,
  info,
  action,
  onAction,
  right,
  onPress,
  accessibilityLabel,
  children,
  style,
  gap = space.md,
  flush,
}: {
  id: WidgetId;
  title?: string;
  info?: ExplanationKey;
  action?: string;
  onAction?: () => void;
  right?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  gap?: number;
  /** Children run edge to edge (list rows with their own padding). */
  flush?: boolean;
}) {
  const { c } = useTheme();
  const s: StyleProp<ViewStyle> = [
    { backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, padding: flush ? 0 : space.lg, paddingBottom: flush ? space.xs : space.lg, gap: flush ? space.xs : gap, overflow: 'hidden' },
    style,
  ];
  const header = <WidgetHeader id={id} title={title} info={info} action={action} onAction={onAction} right={right} />;
  const inner = (
    <>
      {flush ? <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs }}>{header}</View> : header}
      {children}
    </>
  );
  if (onPress)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.9 }]} {...insetFocus}>
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}

/** Compact empty state inside a widget: what's missing and the one thing that fills it. */
export function WidgetEmpty({ icon, title, message, action, onAction, actionIcon }: { icon?: IconName; title: string; message?: string; action?: string; onAction?: () => void; actionIcon?: IconName }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <Row gap={space.md} align="flex-start">
        {icon && (
          <View style={{ width: 36, height: 36, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={18} color={c.textMuted} />
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong">{title}</Text>
          {message && (
            <Text variant="small" tone="muted">
              {message}
            </Text>
          )}
        </View>
      </Row>
      {action && onAction && <Button title={action} icon={actionIcon} size="sm" variant="tonal" onPress={onAction} style={{ alignSelf: 'flex-start' }} />}
    </View>
  );
}
