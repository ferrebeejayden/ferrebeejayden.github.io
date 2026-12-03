import { View } from 'react-native';

import { DEFAULT_DASHBOARD, updatePreferences, WIDGET_LABELS, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented, toast, Toggle } from '@/ui/inputs';
import { Group, Screen } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** What "Compact" changes for each widget (widgets not listed look the same at both sizes). */
const SIZE_HINT: Partial<Record<WidgetId, string>> = {
  today_workout: 'One line with the main action',
  nutrition: 'Calories bar and macro totals',
  quick_stats: 'Four small tiles in one row',
  readiness: 'Fewer reasons',
  weight_trend: 'No 30-day change',
  consistency: 'Week dots only',
  upcoming: 'Next workout only',
  habits: 'First three habits',
  prs: 'Three latest records',
  week_summary: 'Five headline numbers',
};

export default function DashboardSettings() {
  const p = usePrefs();
  const list = p.dashboard;
  const save = (next: WidgetConfig[]) => updatePreferences({ dashboard: next });
  const patch = (id: WidgetId, change: Partial<WidgetConfig>) => save(list.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const reset = () => {
    const before = list;
    save(DEFAULT_DASHBOARD);
    toast('Dashboard reset', { label: 'Undo', onPress: () => save(before) });
  };
  return (
    <Screen back title="Home dashboard" right={<Button title="Reset" size="sm" variant="ghost" onPress={reset} />}>
      <Text variant="small" tone="muted">
        Choose what appears on Home, how much detail each card shows and in which order. Widgets with nothing to show (no habits, no upcoming workouts) hide themselves.
      </Text>
      <Group>
        {list.map((w, i) => {
          const label = WIDGET_LABELS[w.id];
          const hint = SIZE_HINT[w.id];
          return (
            <Stack key={w.id} gap={space.xs} style={{ paddingLeft: space.lg, paddingRight: space.md, paddingVertical: space.sm }}>
              <Row gap={space.sm}>
                <Text variant="bodyStrong" style={{ flex: 1 }} tone={w.visible ? 'default' : 'muted'}>
                  {label}
                </Text>
                <Toggle value={w.visible} onChange={(v) => patch(w.id, { visible: v })} label={`Show ${label}`} />
              </Row>
              <Row gap={space.sm}>
                {w.visible && hint ? (
                  <Segmented
                    size="sm"
                    style={{ flex: 1, maxWidth: 220 }}
                    accessibilityLabel={`${label} size`}
                    options={[
                      { value: 'compact', label: 'Compact' },
                      { value: 'full', label: 'Full' },
                    ]}
                    value={w.size}
                    onChange={(size) => patch(w.id, { size })}
                  />
                ) : (
                  <View />
                )}
                <Row gap={0} style={{ marginLeft: 'auto' }}>
                  <IconButton name="chevron-up" label={`Move ${label} up`} onPress={() => move(i, -1)} disabled={i === 0} />
                  <IconButton name="chevron-down" label={`Move ${label} down`} onPress={() => move(i, 1)} disabled={i === list.length - 1} />
                </Row>
              </Row>
              {w.visible && hint && w.size === 'compact' && (
                <Text variant="caption" tone="muted">
                  {hint}
                </Text>
              )}
            </Stack>
          );
        })}
      </Group>
    </Screen>
  );
}
