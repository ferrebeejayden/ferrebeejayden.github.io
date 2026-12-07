/**
 * Customize Home: the widgets on Home (drag the handle or use the arrows to reorder; Compact or
 * Expanded; hide), the hidden widgets grouped by area (add back), and Restore defaults. Used in
 * Settings › Home dashboard and in Home's own edit mode. Changes save immediately.
 */
import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, View, type ViewStyle } from 'react-native';

import { updatePreferences, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Segmented, toast } from '@/ui/inputs';
import { Button, Icon, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { hiddenWidgets, isDefaultLayout, moveWidget, reorderTarget, reorderVisible, restoreDefaults, setSize, setVisible, shiftFor, visibleWidgets } from './layout';
import { tintColor, WidgetInfo } from './WidgetCard';
import { GROUP_LABELS, WIDGET_META, type WidgetGroup } from './widgetMeta';

const GROUP_ORDER: WidgetGroup[] = ['training', 'nutrition', 'health', 'progress', 'other'];

/** Pointer/touch drag on a handle; reports the vertical distance moved. */
function DragHandle({ label, onStart, onMove, onEnd }: { label: string; onStart: () => void; onMove: (dy: number) => void; onEnd: (dy: number, cancelled?: boolean) => void }) {
  const { c } = useTheme();
  const cb = useRef({ onStart, onMove, onEnd });
  useEffect(() => {
    cb.current = { onStart, onMove, onEnd };
  });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => cb.current.onStart(),
      onPanResponderMove: (_, g) => cb.current.onMove(g.dy),
      onPanResponderRelease: (_, g) => cb.current.onEnd(g.dy),
      onPanResponderTerminate: (_, g) => cb.current.onEnd(g.dy, true),
    }),
  ).current;
  // Pointer-only affordance: screen reader and keyboard users have Move up / Move down.
  const web = Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as unknown as ViewStyle) : null;
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel={label}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md }, web]}
    >
      <Icon name="reorder-three" size={24} color={c.textFaint} />
    </View>
  );
}

export function DashboardEditor({ onDragChange }: { onDragChange?: (active: boolean) => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const list = prefs.dashboard;
  const vis = visibleWidgets(list);
  const hid = hiddenWidgets(list);
  const heights = useRef(new Map<WidgetId, number>());
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);

  const save = (next: WidgetConfig[]) => updatePreferences({ dashboard: next });
  const heightList = () => vis.map((w) => heights.current.get(w.id) ?? 72);
  const target = drag ? reorderTarget(heightList(), drag.from, drag.dy) : -1;
  const draggedH = drag ? (heights.current.get(vis[drag.from]?.id) ?? 72) : 0;

  const reset = () => {
    const before = list;
    save(restoreDefaults());
    toast('Home restored to the default layout', { label: 'Undo', onPress: () => save(before) });
  };
  const hide = (id: WidgetId) => {
    const before = list;
    save(setVisible(list, id, false));
    toast(`${WIDGET_META[id].title} hidden`, { label: 'Undo', onPress: () => save(before) });
  };

  const hiddenGroups = GROUP_ORDER.map((g) => ({ g, items: hid.filter((w) => WIDGET_META[w.id].group === g) })).filter((x) => x.items.length);

  return (
    <View style={{ gap: space.lg }}>
      <Row gap={space.sm} align="flex-start">
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          Choose what Home shows and in which order. Drag the handle or use the arrows to reorder; Compact keeps a widget to a glance.
        </Text>
        <WidgetInfo topic="home_dashboard" size={18} />
      </Row>

      <View style={{ gap: space.sm }}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            On Home · {vis.length}
          </Text>
        </Row>
        {vis.length ? (
          <View style={{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border }}>
            {vis.map((w, i) => {
              const meta = WIDGET_META[w.id];
              const dragging = drag?.from === i;
              const shift = drag ? (dragging ? drag.dy : shiftFor(i, drag.from, target, draggedH)) : 0;
              return (
                <View
                  key={w.id}
                  onLayout={(e) => heights.current.set(w.id, e.nativeEvent.layout.height)}
                  style={{
                    transform: [{ translateY: shift }],
                    zIndex: dragging ? 10 : 0,
                    backgroundColor: dragging ? c.surface2 : 'transparent',
                    borderTopWidth: i ? 1 : 0,
                    borderTopColor: c.border,
                    borderRadius: dragging ? radius.lg : 0,
                    borderWidth: dragging ? 1 : 0,
                    borderColor: dragging ? c.borderStrong : 'transparent',
                    paddingVertical: space.sm,
                    paddingLeft: space.xs,
                    paddingRight: space.md,
                    gap: space.xs,
                  }}
                >
                  <Row gap={space.sm}>
                    <DragHandle
                      label={`Drag to reorder ${meta.title}`}
                      onStart={() => {
                        haptic('selection');
                        setDrag({ from: i, dy: 0 });
                        onDragChange?.(true);
                      }}
                      onMove={(dy) => setDrag({ from: i, dy })}
                      onEnd={(dy, cancelled) => {
                        const to = cancelled ? i : reorderTarget(heightList(), i, dy);
                        setDrag(null);
                        onDragChange?.(false);
                        if (to !== i) {
                          haptic('light');
                          save(reorderVisible(list, i, to));
                        }
                      }}
                    />
                    <IconTile icon={meta.icon} color={tintColor(c, meta.tint)} size={32} iconSize={16} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {meta.title}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {meta.sizes ? meta.sizes[w.size] : meta.description}
                      </Text>
                    </View>
                    <IconButton name="eye-off-outline" label={`Hide ${meta.title}`} color={c.textMuted} box={36} onPress={() => hide(w.id)} />
                  </Row>
                  <Row gap={space.sm} style={{ paddingLeft: touch.min + space.sm }}>
                    {meta.sizes ? (
                      <Segmented
                        size="sm"
                        style={{ flex: 1, maxWidth: 260 }}
                        accessibilityLabel={`${meta.title} size`}
                        options={[
                          { value: 'compact', label: 'Compact' },
                          { value: 'full', label: 'Expanded' },
                        ]}
                        value={w.size}
                        onChange={(size) => save(setSize(list, w.id, size))}
                      />
                    ) : (
                      <Text variant="caption" tone="faint" style={{ flex: 1 }}>
                        One size
                      </Text>
                    )}
                    <Row gap={0} style={{ marginLeft: 'auto' }}>
                      <IconButton name="chevron-up" label={`Move ${meta.title} up`} box={36} onPress={() => save(moveWidget(list, w.id, -1))} disabled={i === 0} />
                      <IconButton name="chevron-down" label={`Move ${meta.title} down`} box={36} onPress={() => save(moveWidget(list, w.id, 1))} disabled={i === vis.length - 1} />
                    </Row>
                  </Row>
                </View>
              );
            })}
          </View>
        ) : (
          <Text variant="small" tone="muted">
            Nothing on Home yet. Add widgets below.
          </Text>
        )}
      </View>

      {hiddenGroups.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text variant="overline" tone="muted">
            More widgets · {hid.length}
          </Text>
          <View style={{ backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
            {hiddenGroups.map(({ g, items }, gi) => (
              <View key={g} style={{ borderTopWidth: gi ? 1 : 0, borderTopColor: c.border, paddingTop: space.sm }}>
                <Text variant="caption" tone="faint" weight="700" style={{ paddingHorizontal: space.lg, paddingBottom: 2 }}>
                  {GROUP_LABELS[g]}
                </Text>
                {items.map((w) => {
                  const meta = WIDGET_META[w.id];
                  return (
                    <Row key={w.id} gap={space.md} style={{ minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
                      <IconTile icon={meta.icon} color={tintColor(c, meta.tint)} size={32} iconSize={16} />
                      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {meta.title}
                        </Text>
                        <Text variant="caption" tone="muted" numberOfLines={2}>
                          {meta.description}
                        </Text>
                      </View>
                      <Button title="Add" icon="add" size="sm" variant="tonal" accessibilityLabel={`Add ${meta.title} to Home`} onPress={() => save(setVisible(list, w.id, true))} />
                    </Row>
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      )}

      <Button title="Restore defaults" icon="refresh" variant="secondary" onPress={reset} disabled={isDefaultLayout(list)} />
    </View>
  );
}
