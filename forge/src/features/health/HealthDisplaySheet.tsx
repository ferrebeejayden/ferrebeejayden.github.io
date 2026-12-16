/**
 * "Customise Health": which items the Health tab shows and in what order (HH-7). Stored in
 * preferences.health_visible_json, separately from Home's widgets. Hiding never deletes data, and
 * a hidden item's screen stays under "More health".
 */
import { View } from 'react-native';

import { DEFAULT_HEALTH_DISPLAY, HEALTH_TODAY_LABELS, isShown, moveItem, setShown, type HealthDisplay, type HealthTodayItem } from '@/core/health/prefs';
import { setHealthDisplay } from '@/db/repos/health';
import { Sheet, toast, Toggle } from '@/ui/inputs';
import { Group } from '@/ui/layout';
import { Button, IconButton, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

import { useHealthPrefs } from './healthPrefs';
import { Note } from './ui';

const HINTS: Partial<Record<HealthTodayItem, string>> = {
  readiness: 'An estimate from your check-in and sleep',
  heart: 'Shown when a reading is logged',
  habits: 'Today’s habits with a check-off',
  supplements: 'Shown on days with something scheduled',
};

export function HealthDisplaySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const d = useHealthPrefs().display;
  const save = (next: HealthDisplay) => setHealthDisplay(next);
  const shownCount = d.order.filter((x) => isShown(d, x)).length;
  return (
    <Sheet visible={visible} onClose={onClose} title="Customise Health" footer={<Button title="Done" full onPress={onClose} />}>
      <Text variant="small" tone="muted">
        Choose what the Health tab shows. Home is set up separately.
      </Text>
      <Group>
        {d.order.map((item, i) => (
          <ItemRow
            key={item}
            item={item}
            shown={isShown(d, item)}
            first={i === 0}
            last={i === d.order.length - 1}
            onToggle={(v) => save(setShown(d, item, v))}
            onMove={(dir) => save(moveItem(d, item, dir))}
          />
        ))}
      </Group>
      {shownCount === 0 && (
        <Text variant="small" tone="muted">
          Everything is hidden. The health screens are still listed under More health.
        </Text>
      )}
      <Note>Hiding something only changes this screen. Nothing you logged is deleted, and its screen stays under More health.</Note>
      <Button
        title="Show everything in the usual order"
        variant="ghost"
        size="sm"
        onPress={() => {
          const before = d;
          save({ ...DEFAULT_HEALTH_DISPLAY, order: [...DEFAULT_HEALTH_DISPLAY.order], readinessHoldsProgression: d.readinessHoldsProgression });
          toast('Health reset', { label: 'Undo', onPress: () => save(before) });
        }}
      />
    </Sheet>
  );
}

/** One item: name and state in words, a switch, and earlier/later buttons. */
function ItemRow({ item, shown, first, last, onToggle, onMove }: { item: HealthTodayItem; shown: boolean; first: boolean; last: boolean; onToggle: (v: boolean) => void; onMove: (dir: -1 | 1) => void }) {
  const label = HEALTH_TODAY_LABELS[item];
  return (
    <Row gap={space.xs} style={{ paddingLeft: space.lg, paddingRight: space.xs, minHeight: touch.min + 8 }}>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: space.xs }}>
        <Text variant="body" tone={shown ? 'default' : 'muted'}>
          {label}
        </Text>
        <Text variant="caption" tone="faint">
          {shown ? (HINTS[item] ?? 'Shown') : 'Hidden · data kept'}
        </Text>
      </View>
      <Toggle value={shown} onChange={onToggle} label={`Show ${label} on Health`} />
      <IconButton name="arrow-up" label={`Move ${label} earlier`} disabled={first} onPress={() => onMove(-1)} />
      <IconButton name="arrow-down" label={`Move ${label} later`} disabled={last} onPress={() => onMove(1)} />
    </Row>
  );
}
