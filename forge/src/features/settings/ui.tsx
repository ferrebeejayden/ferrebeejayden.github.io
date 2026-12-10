/**
 * Layout pieces shared by the redesigned Health, Body, Progress, Profile and Settings screens:
 * list rows with a coloured icon tile, section headers with an explanation button, and a
 * main/side split that is composed per screen size (side column on desktop, a two-column grid
 * of side cards on tablets, one column on phones).
 */
import { Children, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import type { ExplanationKey } from '@/core/explanations';
import { ensureContrast, tileTint } from '@/features/health/metrics';
import { haptic } from '@/services/haptics';
import { IconTile, TitleWithInfo } from '@/ui/components';
import { ListRow, Masonry, TextAction, type ListRowProps } from '@/ui/layout';
import { Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, type Palette } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

/**
 * An icon colour that keeps 3:1 against the card, the raised surface and its own tile tint
 * (bright oranges and yellows are darkened on light themes).
 */
export function tileIconColor(c: Palette, color: string): string {
  return ensureContrast(color, (x) => [c.surface, c.surface2, tileTint(c, x)], c.text);
}

/**
 * A list row led by a tinted icon tile in the row's colour (category, metric or setting group).
 * `dense` rows (hub lists) use a 32 pt tile and a 44 pt row; the tile follows Appearance › Icons.
 */
export function TileRow({ icon, color, tileSize, ...rest }: Omit<ListRowProps, 'icon' | 'iconColor' | 'left'> & { icon: IconName; color?: string; tileSize?: number }) {
  const { c } = useTheme();
  const size = tileSize ?? (rest.dense ? 32 : 36);
  return <ListRow subtitleLines={rest.dense ? 1 : undefined} {...rest} left={<IconTile icon={icon} color={tileIconColor(c, color ?? c.accent)} size={size} iconSize={Math.round(size * 0.5)} />} />;
}

/**
 * Compact large title for a tab hub: the title and up to two icon buttons on one line (no
 * subtitle), so the screen's first block starts high on a phone.
 */
export function HubHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <Row justify="space-between" gap={space.sm} style={{ paddingTop: space.sm, minHeight: 52 }}>
      <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
        {title}
      </Text>
      {actions ? (
        <Row gap={space.xs} style={{ marginRight: -space.sm }}>
          {actions}
        </Row>
      ) : null}
    </Row>
  );
}

export interface BarAction {
  key: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  /** Icon colour (defaults to the accent); kept at 3:1 on the bar. */
  color?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Extra props for the action's button, e.g. an app-tour anchor (`tutorialAnchor(id)`). */
  anchor?: Pick<PressableProps, 'onLayout' | 'collapsable'> & { ref?: Ref<ComponentRef<typeof View>> };
}

/**
 * A hub's secondary actions as one row of small buttons in a single container (icon above a
 * short label), instead of a stack of cards. Each cell is at least 64 × 64 pt.
 */
export function ActionBar({ actions, style }: { actions: BarAction[]; style?: StyleProp<ViewStyle> }) {
  const { c, ui } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: c.surface, borderRadius: ui.cardRadius, borderWidth: ui.borderWidth, borderColor: c[ui.borderTone], overflow: 'hidden' }, style]}>
      {actions.map((a, i) => (
        <Pressable
          key={a.key}
          {...a.anchor}
          accessibilityRole="button"
          accessibilityLabel={a.accessibilityLabel ?? a.label}
          accessibilityHint={a.accessibilityHint}
          onPress={() => {
            haptic('selection');
            a.onPress();
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 64,
            paddingVertical: space.sm,
            paddingHorizontal: 2,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            backgroundColor: pressed ? c.surface2 : 'transparent',
            borderLeftWidth: i ? 1 : 0,
            borderLeftColor: c.border,
          })}
          {...insetFocus}
        >
          <Icon name={a.icon} size={22} color={ui.icons === 'mono' ? c.textMuted : tileIconColor(c, a.color ?? c.accent)} />
          <Text variant="caption" weight="600" center numberOfLines={2}>
            {a.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Section with a header that can carry an "i" explanation, a hint line and a trailing action. */
export function InfoSection({
  title,
  topic,
  action,
  onAction,
  hint,
  children,
  style,
  right,
  icon,
  iconColor,
}: {
  title: string;
  topic?: ExplanationKey;
  action?: string;
  onAction?: () => void;
  hint?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Custom trailing element (instead of a text action). */
  right?: ReactNode;
  /** Small tinted icon before the title (settings screens). */
  icon?: IconName;
  iconColor?: string;
}) {
  const { c } = useTheme();
  return (
    <View style={[{ gap: space.sm, marginTop: space.sm }, style]}>
      <Row justify="space-between" style={{ paddingHorizontal: 2, minHeight: 28 }}>
        {icon ? (
          <Row gap={space.sm} style={{ flexShrink: 1 }}>
            <IconTile icon={icon} color={tileIconColor(c, iconColor ?? c.accent)} size={28} iconSize={15} />
            <TitleWithInfo title={title} topic={topic} />
          </Row>
        ) : (
          <TitleWithInfo title={title} topic={topic} />
        )}
        {right ?? (action ? <TextAction label={action} onPress={onAction} accessibilityLabel={`${action} · ${title}`} /> : null)}
      </Row>
      {hint && (
        <Text variant="small" tone="muted" style={{ paddingHorizontal: 2, marginTop: -4 }}>
          {hint}
        </Text>
      )}
      {children}
    </View>
  );
}

/** Dashboard card with its own header (title, optional "i" button and action) and hint line. */
export function PanelCard({
  title,
  topic,
  action,
  onAction,
  hint,
  icon,
  iconColor,
  children,
  style,
}: {
  title: string;
  topic?: ExplanationKey;
  action?: string;
  onAction?: () => void;
  hint?: string;
  icon?: IconName;
  iconColor?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  return (
    <View style={[{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, padding: space.lg, gap: space.md }, style]}>
      <View style={{ gap: 4 }}>
        <Row justify="space-between" gap={space.sm} style={{ minHeight: 28 }}>
          <Row gap={space.sm} style={{ flexShrink: 1 }}>
            {icon && <IconTile icon={icon} color={tileIconColor(c, iconColor ?? c.accent)} size={32} iconSize={17} />}
            <TitleWithInfo title={title} topic={topic} variant="h3" />
          </Row>
          {action && <TextAction label={action} onPress={onAction} accessibilityLabel={`${action} · ${title}`} />}
        </Row>
        {hint && (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

/**
 * Main content plus secondary cards. Desktop: the side cards form a column beside the main
 * content. Tablet: they follow the main content in two columns. Phone: one column.
 */
export function ResponsiveSplit({ main, side, sideWidth = 360, tabletColumns = 2 }: { main: ReactNode; side: ReactNode; sideWidth?: number; tabletColumns?: number }) {
  const { bp } = useBreakpoint();
  const items = Children.toArray(side).filter(Boolean);
  if (bp === 'desktop')
    return (
      <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, gap: space.md }}>{main}</View>
        <View style={{ width: sideWidth, gap: space.md }}>{items}</View>
      </View>
    );
  return (
    <View style={{ gap: space.md }}>
      {main}
      {bp === 'tablet' && tabletColumns > 1 ? <Masonry cols={tabletColumns}>{items}</Masonry> : items}
    </View>
  );
}

/** Chart and history side by side on desktop (history scrolls with the page), stacked otherwise. */
export function DetailSplit({ main, side, sideWidth = 380 }: { main: ReactNode; side: ReactNode; sideWidth?: number }) {
  const { desktop } = useBreakpoint();
  if (!desktop)
    return (
      <View style={{ gap: space.md }}>
        {main}
        {side}
      </View>
    );
  return (
    <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
      <View style={{ flex: 1, minWidth: 0, gap: space.md }}>{main}</View>
      <View style={{ width: sideWidth, gap: space.md }}>{side}</View>
    </View>
  );
}

/**
 * Cards in rows of `cols`; a short last row shares its width (one card left over fills the row)
 * so a grid never ends with an empty hole. Cards in a row share its height.
 */
export function RowGrid({ cols, gap = space.sm, children }: { cols: number; gap?: number; children: ReactNode }) {
  const items = Children.toArray(children).filter(Boolean);
  const n = Math.max(1, cols);
  const rows: ReactNode[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return (
    <View style={{ gap }}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap }}>
          {r.map((child, j) => (
            <View key={j} style={{ flex: 1, minWidth: 0 }}>
              {child}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Small "Label: value" pairs in a row (used under hero numbers). */
export function FactRow({ items }: { items: ({ label: string; value: string } | null | false)[] }) {
  const { c } = useTheme();
  const list = items.filter((x): x is { label: string; value: string } => !!x);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm }}>
      {list.map((x, i) => (
        <View key={x.label} style={{ flexGrow: 1, flexBasis: 0, minWidth: 92, paddingLeft: i ? space.md : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.border, gap: 2 }}>
          <Text variant="h3" tabular numberOfLines={1}>
            {x.value}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {x.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
