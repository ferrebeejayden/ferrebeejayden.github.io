/**
 * Shared chrome for Home widgets: one header style (tinted icon, title, optional "i" and an
 * action), the card (drawn as Appearance → Widgets says: filled, outlined or minimal), the
 * compact tile used for half-width widgets, and compact empty states with the one action
 * that fixes them. Long-pressing a widget on Home opens edit mode (see WidgetPressContext).
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { EXPLANATIONS, type ExplanationKey } from '@/core/explanations';
import type { WidgetId } from '@/db/repos/settings';
import { haptic } from '@/services/haptics';
import { ExplanationSheet, IconTile } from '@/ui/components';
import { TextAction } from '@/ui/layout';
import { PanelSheen } from '@/ui/PanelSheen';
import { Button, CardFrameContext, Icon, ProgressBar, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch, type Palette } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { widgetChrome } from './chrome';
import { WIDGET_META, type WidgetTint } from './widgetMeta';

export function tintColor(c: Palette, tint: WidgetTint): string {
  switch (tint) {
    case 'accent':
      return c.accent;
    case 'accent2':
      return c.accent2;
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

/** Card style and grid gap for the current appearance. */
export function useWidgetChrome() {
  const { c, ui } = useTheme();
  return widgetChrome(ui, c);
}

/**
 * Long press on a widget (Home, outside edit mode): enters edit mode. Cards that are buttons
 * read it so a long press on them opens the editor instead of the widget.
 */
export const WidgetPressContext = createContext<{ onLongPress?: () => void }>({});

/** Smallest height of a compact tile, so tiles side by side and in rows below line up. */
export const TILE_MIN_HEIGHT = 112;
/** Visible size of a compact tile's quick action (its pressable area is still 44 pt); every tile header is this tall, so titles line up across a row. */
export const TILE_ACTION_BOX = 30;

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

export function WidgetHeader({ id, title, info, action, onAction, right, small }: { id: WidgetId; title?: string; info?: ExplanationKey; action?: string; onAction?: () => void; right?: ReactNode; small?: boolean }) {
  const meta = WIDGET_META[id];
  const color = useWidgetTint(id);
  const name = title ?? meta.title;
  return (
    <Row justify="space-between" gap={space.sm} style={{ minHeight: small ? TILE_ACTION_BOX : 28 }}>
      <Row gap={small ? 8 : 10} style={{ flexShrink: 1, minWidth: 0 }}>
        <IconTile icon={meta.icon} color={color} size={small ? 24 : 28} iconSize={small ? 14 : 16} />
        <Text variant={small ? 'caption' : 'smallStrong'} tone={small ? 'muted' : 'default'} weight={small ? '600' : undefined} accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
        </Text>
        {info && <WidgetInfo topic={info} />}
      </Row>
      {right}
      {action && onAction && <TextAction label={action} onPress={onAction} accessibilityLabel={`${action} · ${name}`} />}
    </Row>
  );
}

const noSelect = Platform.OS === 'web' ? ({ userSelect: 'none', WebkitTouchCallout: 'none' } as unknown as ViewStyle) : null;

/**
 * A widget card. With `onPress` the card is one button (give it an accessibilityLabel that reads
 * the key numbers). Controls never sit inside that button (a button inside a button is invalid
 * on the web and confusing to screen readers): when the header has a control (the "i", an action
 * or `right`) the header stays outside it, and `footer` (a row of actions) goes after it. Only
 * `children` must be free of controls.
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
  small,
  footer,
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
  /** Compact tile: a smaller header. */
  small?: boolean;
  /** Controls under the content (outside the card's button). */
  footer?: ReactNode;
}) {
  const ch = useWidgetChrome();
  const { onLongPress } = useContext(WidgetPressContext);
  const pad = small ? Math.min(ch.padding, space.md) : ch.padding;
  const s: StyleProp<ViewStyle> = [
    {
      backgroundColor: ch.backgroundColor,
      borderRadius: ch.borderRadius,
      borderWidth: ch.borderWidth,
      borderColor: ch.borderColor,
      padding: flush ? 0 : pad,
      paddingBottom: flush ? space.xs : pad,
      gap: flush ? space.xs : gap,
      overflow: 'hidden',
    },
    ch.boxShadow ? { boxShadow: ch.boxShadow } : null,
    style,
  ];
  // List rows (flush) bring their own 16 pt side padding: the header lines up with them.
  const header = <WidgetHeader id={id} title={title} info={info} action={action} onAction={onAction} right={right} small={small} />;
  // Cards inside a widget are the widget's content, not widgets: they keep their own frame.
  const inner = (
    <CardFrameContext.Provider value={null}>
      {ch.sheen && <PanelSheen radius={ch.borderRadius} borderWidth={ch.borderWidth} edgeInside />}
      {flush ? <View style={{ paddingHorizontal: space.lg, paddingTop: Math.max(pad, space.sm), paddingBottom: space.xs }}>{header}</View> : header}
      {children}
      {footer}
    </CardFrameContext.Provider>
  );
  const headerControls = !!(info || right || (action && onAction));
  if (onPress && (headerControls || footer)) {
    const head = flush ? <View style={{ paddingHorizontal: space.lg, paddingTop: Math.max(pad, space.sm), paddingBottom: space.xs }}>{header}</View> : header;
    return (
      <View style={s}>
        <CardFrameContext.Provider value={null}>
          {ch.sheen && <PanelSheen radius={ch.borderRadius} borderWidth={ch.borderWidth} edgeInside />}
          {head}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
            onLongPress={onLongPress}
            delayLongPress={450}
            style={({ pressed }) => [{ flexGrow: 1, gap: flush ? space.xs : gap }, noSelect, pressed && { opacity: 0.85 }]}
            {...insetFocus}
          >
            {children}
          </Pressable>
          {footer}
        </CardFrameContext.Provider>
      </View>
    );
  }
  if (onPress)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={450}
        style={({ pressed }) => [s, noSelect, pressed && { opacity: 0.85 }]}
        {...insetFocus}
      >
        {inner}
      </Pressable>
    );
  return <View style={s}>{inner}</View>;
}

/**
 * Half-width tile: icon and label, one big value, an optional progress bar and one short line
 * under it. `empty` replaces the value with what's missing and the one action that adds it.
 * `footer` holds one-tap controls under the tile (outside its button), e.g. water containers.
 */
export function CompactTile({
  id,
  title,
  value,
  unit,
  sub,
  progress,
  progressColor,
  action,
  onPress,
  accessibilityLabel,
  empty,
  children,
  footer,
  style,
}: {
  id: WidgetId;
  title?: string;
  value?: string;
  unit?: string;
  sub?: string;
  progress?: number | null;
  progressColor?: string;
  /** A small control on the header row (e.g. + water). */
  action?: ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  empty?: { message: string; action?: string; onAction?: () => void; icon?: IconName };
  children?: ReactNode;
  /** Controls under the tile, outside its button (shown with the value or the empty state). */
  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const color = useWidgetTint(id);
  // The empty state's button goes in the footer, outside the card's own button.
  const emptyAction =
    empty?.action && empty.onAction ? (
      <Button
        title={empty.action}
        icon={empty.icon ?? 'add'}
        size="sm"
        variant="tonal"
        onPress={empty.onAction}
        style={{ alignSelf: 'flex-start' }}
        accessibilityLabel={`${empty.action} · ${title ?? WIDGET_META[id].title}`}
      />
    ) : undefined;
  return (
    <WidgetCard
      id={id}
      title={title}
      small
      right={action}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      gap={space.xs}
      footer={
        emptyAction || footer ? (
          <>
            {emptyAction}
            {footer}
          </>
        ) : undefined
      }
      style={[{ minHeight: TILE_MIN_HEIGHT }, style]}
    >
      {empty ? (
        <View style={{ flex: 1, paddingBottom: emptyAction ? space.xs : 0 }}>
          <Text variant="smallStrong" tone="muted">
            {empty.message}
          </Text>
        </View>
      ) : (
        // The value sits under the title and the details at the bottom, so tiles side by side
        // line up whether or not they have a progress bar.
        <View style={{ flex: 1, justifyContent: 'space-between', gap: 6 }}>
          {value != null && (
            <Text variant="metric" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {value}
              {unit ? (
                <Text variant="small" tone="muted">
                  {' '}
                  {unit}
                </Text>
              ) : null}
            </Text>
          )}
          <View style={{ gap: 6 }}>
            {children}
            {progress != null && <ProgressBar value={progress} color={progressColor ?? color} height={5} />}
            {sub ? (
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {sub}
              </Text>
            ) : null}
          </View>
        </View>
      )}
    </WidgetCard>
  );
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
