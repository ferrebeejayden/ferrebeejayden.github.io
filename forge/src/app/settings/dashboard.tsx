import { Switch } from 'react-native';

import { DEFAULT_DASHBOARD, updatePreferences, WIDGET_LABELS, type WidgetConfig } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { Group, Screen } from '@/ui/layout';
import { Button, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function DashboardSettings() {
  const { c } = useTheme();
  const p = usePrefs();
  const list = p.dashboard;
  const save = (next: WidgetConfig[]) => updatePreferences({ dashboard: next });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  return (
    <Screen back title="Home dashboard" right={<Button title="Reset" size="sm" variant="ghost" onPress={() => save(DEFAULT_DASHBOARD)} />}>
      <Text variant="small" tone="muted">
        Choose what appears on Home and in which order. Widgets with nothing to show (no habits, no upcoming workouts) hide themselves.
      </Text>
      <Group>
        {list.map((w, i) => (
          <Row key={w.id} gap={space.sm} style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
            <Switch value={w.visible} onValueChange={(v) => save(list.map((x) => (x.id === w.id ? { ...x, visible: v } : x)))} trackColor={{ true: c.accent, false: c.surface3 }} accessibilityLabel={`Show ${WIDGET_LABELS[w.id]}`} />
            <Text style={{ flex: 1 }} tone={w.visible ? 'default' : 'muted'}>
              {WIDGET_LABELS[w.id]}
            </Text>
            <IconButton name="chevron-up" label={`Move ${WIDGET_LABELS[w.id]} up`} onPress={() => move(i, -1)} disabled={i === 0} />
            <IconButton name="chevron-down" label={`Move ${WIDGET_LABELS[w.id]} down`} onPress={() => move(i, 1)} disabled={i === list.length - 1} />
          </Row>
        ))}
      </Group>
    </Screen>
  );
}
