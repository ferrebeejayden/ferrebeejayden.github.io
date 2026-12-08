/**
 * The Home widget grid. Two columns on phones (compact = half width, expanded = full width),
 * four on tablets, six on wide desktops (layout.ts). Widgets keep the user's order, row by row;
 * widgets in a row share its height.
 *
 * Outside edit mode a long press on a widget opens edit mode. In edit mode each widget gets a
 * bar with Remove, a drag handle and (where it comes in two sizes) Compact/Expanded; tapping
 * the widget opens its options (size, move earlier/later, remove), which is also how screen
 * reader and keyboard users reorder. Dragging works with touch (iOS Safari included) and a
 * mouse: the widget follows the pointer and the others make room; it is placed on release.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import type { DayKey } from '@/core/dates';
import type { WidgetConfig, WidgetId } from '@/db/repos/settings';
import { haptic } from '@/services/haptics';
import { FadeIn } from '@/ui/components';
import { CardFrameContext, Icon, IconButton } from '@/ui/primitives';
import { CONTENT_WIDTHS, useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

import { cellRects, dragTarget, gridCells, gridColumns, moveIndex, packRows, rowHeightsFor, type Rect } from './layout';
import { renderWidget, WidgetBoundary, type WidgetContext } from './registry';
import { useWidgetChrome, WidgetPressContext } from './WidgetCard';
import { canResize, effectiveSize, SIZE_LABELS, spanOf, WIDGET_META } from './widgetMeta';

export interface HomeGridProps {
  date: DayKey;
  /** Visible widgets, in order. */
  widgets: readonly WidgetConfig[];
  context?: Omit<WidgetContext, 'date' | 'style'>;
  editing?: boolean;
  /** Outside edit mode: a long press on a widget. */
  onLongPress?: () => void;
  onRemove?: (id: WidgetId) => void;
  onToggleSize?: (id: WidgetId) => void;
  onOptions?: (id: WidgetId) => void;
  /** Drag finished: move the widget at `from` to `to` (indexes among visible widgets). */
  onReorder?: (from: number, to: number) => void;
  onDragChange?: (active: boolean) => void;
}

interface Drag {
  id: WidgetId;
  from: number;
  target: number;
  dx: number;
  dy: number;
  /** Where the widget was when the drag started. */
  start: Rect;
}

const fill = { flex: 1 } as const;

export function HomeGrid({ date, widgets, context, editing, onLongPress, onRemove, onToggleSize, onOptions, onReorder, onDragChange }: HomeGridProps) {
  const { c, ui, motion } = useTheme();
  const ch = useWidgetChrome();
  const gap = ch.gap;
  const { wide, contentWidth } = useBreakpoint();
  // Until the grid is measured, assume the screen's content width (Screen's side padding).
  const estimate = Math.min(contentWidth - 2 * (wide ? space.xl : ui.screenPad), CONTENT_WIDTHS.wide);
  const [measured, setMeasured] = useState(0);
  const width = measured || Math.max(0, Math.floor(estimate));
  const cols = gridColumns(width);
  const [heights, setHeights] = useState<ReadonlyMap<WidgetId, number>>(new Map());
  const [drag, setDrag] = useState<Drag | null>(null);

  const ids = widgets.map((w) => w.id);
  const byId = new Map(widgets.map((w) => [w.id, w]));
  const order = drag ? moveIndex(ids, drag.from, drag.target) : ids;
  const cells = gridCells(
    packRows(
      order.map((id) => ({ id, span: spanOf(byId.get(id)!) })),
      cols,
    ),
    cols,
    width,
    gap,
  );
  const rects = cellRects(cells, rowHeightsFor(cells, heights), gap);
  const rectOf = new Map(rects.map((r) => [r.id, r]));

  // Pan callbacks read the latest layout through a ref (the responders are created once).
  const live = useRef({ ids, rects, drag });
  useEffect(() => {
    live.current = { ids, rects, drag };
  });

  const startDrag = (id: WidgetId) => {
    const from = live.current.ids.indexOf(id);
    const r = live.current.rects.find((x) => x.id === id);
    if (from < 0 || !r) return;
    haptic('selection');
    setDrag({ id, from, target: from, dx: 0, dy: 0, start: r });
    onDragChange?.(true);
  };
  const moveDrag = (dx: number, dy: number) => {
    const d = live.current.drag;
    if (!d) return;
    const centre = { x: d.start.x + d.start.width / 2 + dx, y: d.start.y + d.start.height / 2 + dy };
    const target = dragTarget(live.current.rects, d.id, d.target, centre);
    if (target !== d.target) haptic('selection');
    const next = { ...d, dx, dy, target };
    live.current.drag = next;
    setDrag(next);
  };
  const endDrag = (cancelled: boolean) => {
    const d = live.current.drag;
    live.current.drag = null;
    setDrag(null);
    onDragChange?.(false);
    if (d && !cancelled && d.target !== d.from) {
      haptic('light');
      onReorder?.(d.from, d.target);
    }
  };

  const onCellLayout = (id: WidgetId, h: number) =>
    setHeights((prev) => {
      if (Math.abs((prev.get(id) ?? -1) - h) < 0.5) return prev;
      const next = new Map(prev);
      next.set(id, h);
      return next;
    });

  let n = 0;
  return (
    <View
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 0 && w !== measured) setMeasured(w);
      }}
      style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap, alignItems: 'stretch', alignContent: 'flex-start' }}
    >
      {drag && rectOf.get(drag.id) && (
        <View
          style={{
            pointerEvents: 'none',
            position: 'absolute',
            left: rectOf.get(drag.id)!.x,
            top: rectOf.get(drag.id)!.y,
            width: rectOf.get(drag.id)!.width,
            height: rectOf.get(drag.id)!.height,
            borderRadius: ch.borderRadius,
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: c.borderStrong,
          }}
        />
      )}
      {order.map((id) => {
        const w = byId.get(id)!;
        const cell = cells.find((x) => x.id === id)!;
        const ctx: WidgetContext = { date, ...context, style: fill };
        const content = (
          <CardFrameContext.Provider value={ch}>
            <WidgetBoundary id={id}>{renderWidget(w, ctx)}</WidgetBoundary>
          </CardFrameContext.Provider>
        );
        const layout = (e: { nativeEvent: { layout: { height: number } } }) => onCellLayout(id, e.nativeEvent.layout.height);
        if (!editing)
          return (
            <View key={id} style={{ width: cell.width }} onLayout={layout}>
              <FadeIn delay={Math.min(n++, 6) * 35} style={fill}>
                <LongPressArea onLongPress={onLongPress}>{content}</LongPressArea>
              </FadeIn>
            </View>
          );
        const dragging = drag?.id === id;
        const now = rectOf.get(id);
        const shift = dragging && now ? { x: drag.start.x + drag.dx - now.x, y: drag.start.y + drag.dy - now.y } : null;
        return (
          <View
            key={id}
            onLayout={layout}
            style={[
              { width: cell.width },
              shift && {
                zIndex: 20,
                transform: [{ translateX: shift.x }, { translateY: shift.y }, ...(motion === 'full' ? [{ scale: 1.02 }] : [])],
                opacity: 0.96,
                ...(Platform.OS === 'web' ? ({ boxShadow: '0 12px 32px rgba(0,0,0,0.35)' } as unknown as ViewStyle) : { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }),
              },
            ]}
          >
            <EditSlot
              id={id}
              size={SIZE_LABELS[effectiveSize(w)]}
              compact={effectiveSize(w) === 'compact'}
              onRemove={() => onRemove?.(id)}
              onToggleSize={canResize(id) ? () => onToggleSize?.(id) : undefined}
              onOptions={() => onOptions?.(id)}
              onDragStart={() => startDrag(id)}
              onDragMove={moveDrag}
              onDragEnd={endDrag}
            >
              {content}
            </EditSlot>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Web: a long press opens edit mode while the finger is still down, so the controls move under
 * it; browsers then send a click to whatever is under the finger on release. This drops that one
 * click (the next click within a moment of lifting the finger).
 */
function swallowReleaseClick() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const block = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const release = () => {
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('touchend', release, true);
    document.addEventListener('click', block, true);
    setTimeout(() => document.removeEventListener('click', block, true), 450);
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('touchend', release, true);
}

/** Long press anywhere on a widget (cards that are buttons get it through WidgetPressContext). */
function LongPressArea({ onLongPress, children }: { onLongPress?: () => void; children: ReactNode }) {
  const press = onLongPress
    ? () => {
        haptic('medium');
        swallowReleaseClick();
        onLongPress();
      }
    : undefined;
  if (!press) return <View style={fill}>{children}</View>;
  return (
    <WidgetPressContext.Provider value={{ onLongPress: press }}>
      <Pressable onLongPress={press} delayLongPress={450} accessible={false} focusable={false} style={[fill, noSelect]}>
        {children}
      </Pressable>
    </WidgetPressContext.Provider>
  );
}

const noSelect = Platform.OS === 'web' ? ({ userSelect: 'none', WebkitTouchCallout: 'none', cursor: 'auto' } as unknown as ViewStyle) : null;

function EditSlot({
  id,
  size,
  compact,
  onRemove,
  onToggleSize,
  onOptions,
  onDragStart,
  onDragMove,
  onDragEnd,
  children,
}: {
  id: WidgetId;
  size: string;
  compact: boolean;
  onRemove: () => void;
  onToggleSize?: () => void;
  onOptions: () => void;
  onDragStart: () => void;
  onDragMove: (dx: number, dy: number) => void;
  onDragEnd: (cancelled: boolean) => void;
  children: ReactNode;
}) {
  const { c, ui } = useTheme();
  const title = WIDGET_META[id].title;
  return (
    <View style={[fill, { gap: space.xs }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: touch.min, borderRadius: ui.controlRadius, backgroundColor: c.surface2 }}>
        <IconButton name="remove-circle" color={c.danger} size={24} label={`Remove ${title}`} onPress={onRemove} />
        <DragHandle label={`Drag to move ${title}`} onStart={onDragStart} onMove={onDragMove} onEnd={onDragEnd} />
        {onToggleSize ? (
          <IconButton name={compact ? 'expand-outline' : 'contract-outline'} color={c.textMuted} size={20} label={`Make ${title} ${compact ? 'expanded' : 'compact'}`} onPress={onToggleSize} />
        ) : (
          <View style={{ width: touch.min }} />
        )}
      </View>
      <View style={fill}>
        <View style={[fill, { pointerEvents: 'none' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {children}
        </View>
        <Pressable
          onPress={() => {
            haptic('selection');
            onOptions();
          }}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${size.toLowerCase()}. Widget options`}
          style={({ pressed }) => [StyleSheet.absoluteFill, { borderRadius: ui.cardRadius, backgroundColor: pressed ? c.overlay : 'transparent', opacity: pressed ? 0.25 : 1 }]}
        />
      </View>
    </View>
  );
}

/** Pointer/touch drag on a handle; reports how far it has moved. */
function DragHandle({ label, onStart, onMove, onEnd }: { label: string; onStart: () => void; onMove: (dx: number, dy: number) => void; onEnd: (cancelled: boolean) => void }) {
  const { c } = useTheme();
  const cb = useRef({ onStart, onMove, onEnd });
  useEffect(() => {
    cb.current = { onStart, onMove, onEnd };
  });
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => cb.current.onStart(),
      onPanResponderMove: (_, g) => cb.current.onMove(g.dx, g.dy),
      onPanResponderRelease: () => cb.current.onEnd(false),
      onPanResponderTerminate: () => cb.current.onEnd(true),
    }),
  );
  // Pointer-only: screen reader and keyboard users move widgets from the widget's options.
  const web = Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as unknown as ViewStyle) : null;
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel={label}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ flex: 1, height: touch.min, alignItems: 'center', justifyContent: 'center' }, web]}
    >
      <Icon name="move-outline" size={20} color={c.textMuted} />
    </View>
  );
}
