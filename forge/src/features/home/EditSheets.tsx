/**
 * Sheets used while editing Home: the widget catalogue (grouped by Training, Nutrition, Health,
 * Progress, Progression and Social, one line each), the ready-made layouts, and one widget's
 * options (size, move earlier or later, remove). Progression widgets whose switch is off in
 * Settings → Progression are left out of the catalogue, and it says why (catalogNote).
 */
import { router } from 'expo-router';
import { Fragment, useEffect, useState } from 'react';
import { View } from 'react-native';

import type { WidgetConfig, WidgetId, WidgetSize } from '@/db/repos/settings';
import { socialApi } from '@/features/social/api';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { IconTile } from '@/ui/components';
import { Segmented, Sheet } from '@/ui/inputs';
import { Group } from '@/ui/layout';
import { Badge, Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { LAYOUT_INFO, matchesLayout, visibleWidgets, type LayoutKey } from './layout';
import { catalogNote } from './progressionWidgets';
import { tintColor } from './WidgetCard';
import { canResize, catalogGroups, effectiveSize, SIZE_LABELS, sizesText, supportedSizes, WIDGET_META, type WidgetRequirement } from './widgetMeta';

/**
 * What optional widgets need: Friends set up and signed in on this device (checked when the
 * catalogue opens; offline it stays hidden), and the assistant turned on and available.
 */
export function useWidgetAvailability(active: boolean): Record<WidgetRequirement, boolean> {
  const prefs = usePrefs();
  const [friends, setFriends] = useState(false);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    socialApi()
      .account()
      .then((a) => alive && setFriends(a.configured && a.signedIn))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active]);
  return { friends, assistant: prefs.ai_enabled && aiAvailable() };
}

export function WidgetCatalog({ visible, onClose, list, onAdd }: { visible: boolean; onClose: () => void; list: readonly WidgetConfig[]; onAdd: (id: WidgetId) => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const available = useWidgetAvailability(visible);
  const groups = catalogGroups(list, available, prefs.progression);
  const note = catalogNote(prefs.progression);
  // The note goes under the Progression heading; with every progression widget hidden there is no
  // such group, so it gets its own heading where the group would be (before Social).
  const standalone = !!note && !groups.some((g) => g.group === 'progression');
  const socialAt = groups.findIndex((g) => g.group === 'social');
  const noteBody = note ? (
    <>
      <Text variant="small" tone="muted">
        {note}
      </Text>
      <Button
        title="Progression settings"
        icon="options-outline"
        size="sm"
        variant="tonal"
        style={{ alignSelf: 'flex-start' }}
        onPress={() => {
          onClose();
          router.push('/settings/progression');
        }}
      />
    </>
  ) : null;
  const noteSection = (
    <Stack gap={space.xs}>
      <Text variant="overline" tone="muted" accessibilityRole="header">
        Progression
      </Text>
      {noteBody}
    </Stack>
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Add widgets" footer={<Button title="Done" onPress={onClose} full />}>
      <Text variant="small" tone="muted">
        Widgets are added at the end of Home. Move, resize or remove them at any time.
      </Text>
      {groups.map(({ group, label, entries }, gi) => (
        <Fragment key={group}>
          {standalone && gi === socialAt && noteSection}
          <Stack gap={space.xs}>
            <Text variant="overline" tone="muted" accessibilityRole="header">
              {label}
            </Text>
            <Group>
              {entries.map(({ meta, onHome }) => (
                <Row key={meta.id} gap={space.md} style={{ minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
                  <IconTile icon={meta.icon} color={tintColor(c, meta.tint)} size={32} iconSize={16} />
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Text variant="bodyStrong">{meta.title}</Text>
                    <Text variant="caption" tone="muted">
                      {meta.description}
                    </Text>
                    <Text variant="caption" tone="faint">
                      {sizesText(meta.id)}
                    </Text>
                  </View>
                  {onHome ? (
                    <Row gap={4} accessible accessibilityLabel={`${meta.title} is on Home`}>
                      <Icon name="checkmark-circle" size={18} color={c.success} />
                      <Text variant="caption" tone="muted">
                        On Home
                      </Text>
                    </Row>
                  ) : (
                    <Button title="Add" icon="add" size="sm" variant="tonal" accessibilityLabel={`Add ${meta.title} to Home`} onPress={() => onAdd(meta.id)} />
                  )}
                </Row>
              ))}
            </Group>
            {group === 'progression' && noteBody}
          </Stack>
        </Fragment>
      ))}
      {standalone && socialAt < 0 && noteSection}
    </Sheet>
  );
}

export function LayoutsSheet({ visible, onClose, list, onApply }: { visible: boolean; onClose: () => void; list: readonly WidgetConfig[]; onApply: (key: LayoutKey) => void }) {
  const { c } = useTheme();
  const keys: LayoutKey[] = ['minimal', 'detailed'];
  return (
    <Sheet visible={visible} onClose={onClose} title="Layouts">
      <Text variant="small" tone="muted">
        Start from a ready-made Home, then change it however you like. Widgets you take off stay in the catalogue.
      </Text>
      <Group>
        {keys.map((k) => {
          const current = matchesLayout(list, k);
          return (
            <Row key={k} gap={space.md} style={{ minHeight: 72, paddingHorizontal: space.lg, paddingVertical: space.md }}>
              <IconTile icon={k === 'minimal' ? 'grid-outline' : 'apps-outline'} color={c.accent} size={36} iconSize={18} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Row gap={space.sm}>
                  <Text variant="bodyStrong">{LAYOUT_INFO[k].title}</Text>
                  {k === 'minimal' && <Badge label="Default" tone="muted" />}
                </Row>
                <Text variant="caption" tone="muted">
                  {LAYOUT_INFO[k].description}
                </Text>
              </View>
              {current ? (
                <Text variant="caption" tone="muted" accessibilityLabel={`${LAYOUT_INFO[k].title} is the current layout`}>
                  Current
                </Text>
              ) : (
                <Button title="Use" size="sm" variant="tonal" accessibilityLabel={`Use the ${LAYOUT_INFO[k].title} layout`} onPress={() => onApply(k)} />
              )}
            </Row>
          );
        })}
      </Group>
    </Sheet>
  );
}

export function WidgetOptionsSheet({
  id,
  list,
  onClose,
  onSize,
  onMove,
  onRemove,
}: {
  id: WidgetId | null;
  list: readonly WidgetConfig[];
  onClose: () => void;
  onSize: (id: WidgetId, size: WidgetSize) => void;
  onMove: (id: WidgetId, delta: -1 | 1) => void;
  onRemove: (id: WidgetId) => void;
}) {
  const w = id ? list.find((x) => x.id === id) : null;
  const vis = visibleWidgets(list);
  const i = id ? vis.findIndex((x) => x.id === id) : -1;
  const meta = id ? WIDGET_META[id] : null;
  return (
    <Sheet visible={!!w && !!meta} onClose={onClose} title={meta?.title}>
      {w && meta && (
        <>
          <Text variant="small" tone="muted">
            {meta.description}
          </Text>
          <Stack gap={space.sm}>
            <Text variant="overline" tone="muted">
              Size
            </Text>
            {canResize(w.id) ? (
              <Segmented accessibilityLabel={`${meta.title} size`} options={supportedSizes(w.id).map((s) => ({ value: s, label: SIZE_LABELS[s] }))} value={effectiveSize(w)} onChange={(s) => onSize(w.id, s)} />
            ) : (
              <Text variant="small">{SIZE_LABELS[effectiveSize(w)]} only</Text>
            )}
            <Text variant="caption" tone="muted">
              {meta.sizes[effectiveSize(w)]}
              {effectiveSize(w) === 'compact' ? ' · half the width on phones' : ' · the full width on phones'}
            </Text>
          </Stack>
          <Stack gap={space.sm}>
            <Text variant="overline" tone="muted">
              Position · {i + 1} of {vis.length}
            </Text>
            <Row gap={space.sm}>
              <Button title="Move earlier" icon="arrow-back" variant="secondary" size="sm" style={{ flex: 1 }} disabled={i <= 0} onPress={() => onMove(w.id, -1)} />
              <Button title="Move later" iconRight="arrow-forward" variant="secondary" size="sm" style={{ flex: 1 }} disabled={i < 0 || i >= vis.length - 1} onPress={() => onMove(w.id, 1)} />
            </Row>
          </Stack>
          <Button title="Remove from Home" icon="remove-circle-outline" variant="ghost" onPress={() => onRemove(w.id)} accessibilityLabel={`Remove ${meta.title} from Home`} />
        </>
      )}
    </Sheet>
  );
}
