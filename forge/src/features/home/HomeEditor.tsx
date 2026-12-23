/**
 * Edit Home: the one editor for the Home widgets, used in place on Home (entered from the
 * header button or a long press) and by Settings › Home dashboard. The widgets are shown as
 * they appear on Home, each with Remove, a drag handle and a size toggle; tapping one opens its
 * options. Add widget opens the catalogue, Layouts the ready-made layouts. Every change saves
 * straight away (Home's Cancel puts back what was there when editing began).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { DayKey } from '@/core/dates';
import { kvSet } from '@/db/helpers';
import { HEALTH_TABLES, todayReadiness } from '@/db/repos/health';
import { getPreferences, updatePreferences, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { toast } from '@/ui/inputs';
import { EmptyState } from '@/ui/layout';
import { Button, Card, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { LayoutsSheet, WidgetCatalog, WidgetOptionsSheet } from './EditSheets';
import { HomeGrid } from './HomeGrid';
import { addWidget, applyLayout, isDefaultLayout, LAYOUT_INFO, removeWidget, reorderShown, setSize, toggleSize, type LayoutKey } from './layout';
import { hiddenNote, homeWidgets, removesStatus, STATUS_NOTICE_KEY } from './progressionWidgets';
import { WIDGET_META } from './widgetMeta';

/** Readiness advice worth showing on today's workout (lighter session, rest day…), or null. */
export function useReadinessHint(date: DayKey): string | null {
  const r = useLive(() => todayReadiness(date), [date], HEALTH_TABLES);
  return r && (r.adviceKey === 'reduce_volume' || r.adviceKey === 'lighter_session' || r.adviceKey === 'rest_day') ? r.advice : null;
}

/**
 * Saves the Home widgets. Taking the status window off Home also answers its "available" notice
 * (HomeNotices), so Home never offers back what the user just removed.
 */
function save(dashboard: WidgetConfig[]) {
  if (removesStatus(getPreferences().dashboard, dashboard)) kvSet(STATUS_NOTICE_KEY, true);
  updatePreferences({ dashboard });
}

/** Save, with an Undo that puts back `before`. */
function saveWithUndo(before: WidgetConfig[], after: WidgetConfig[], message: string) {
  save(after);
  toast(message, { label: 'Undo', onPress: () => save(before) });
}

export function HomeEditor({ date, onDragChange }: { date: DayKey; onDragChange?: (active: boolean) => void }) {
  const prefs = usePrefs();
  const list = prefs.dashboard;
  // What Home draws: visible widgets that Settings → Progression allows.
  const visible = homeWidgets(list, prefs.progression);
  const shownIds = visible.map((w) => w.id);
  const note = hiddenNote(list, prefs.progression);
  const readinessHint = useReadinessHint(date);
  const [sheet, setSheet] = useState<'catalog' | 'layouts' | null>(null);
  const [options, setOptions] = useState<WidgetId | null>(null);

  const remove = (id: WidgetId) => {
    setOptions(null);
    saveWithUndo(list, removeWidget(list, id), `${WIDGET_META[id].title} removed`);
  };
  const add = (id: WidgetId) => {
    save(addWidget(list, id));
    toast(`${WIDGET_META[id].title} added to Home`);
  };
  const applyPreset = (key: LayoutKey) => {
    setSheet(null);
    saveWithUndo(list, applyLayout(list, key), `${LAYOUT_INFO[key].title} layout applied`);
  };

  return (
    <View style={{ gap: space.lg }}>
      <Text variant="small" tone="muted">
        Drag the handle to move a widget, or tap it for more options. Changes save as you go.
      </Text>
      <Row gap={space.sm}>
        <Button title="Add widget" icon="add" style={{ flex: 1 }} onPress={() => setSheet('catalog')} />
        <Button title="Layouts" icon="grid-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setSheet('layouts')} />
      </Row>

      {visible.length ? (
        <HomeGrid
          date={date}
          widgets={visible}
          context={{ readinessHint }}
          editing
          onRemove={remove}
          onToggleSize={(id) => save(toggleSize(list, id))}
          onOptions={setOptions}
          onReorder={(from, to) => save(reorderShown(list, shownIds, from, to))}
          onDragChange={onDragChange}
        />
      ) : (
        <EmptyState icon="grid-outline" title="Nothing on Home" message="Add the widgets you want to see first thing, or start from a layout." action="Add widget" onAction={() => setSheet('catalog')} />
      )}

      {note && (
        <Card level={2} style={{ gap: space.sm }}>
          <Text variant="small" tone="muted">
            {note}
          </Text>
          <Button title="Progression settings" icon="options-outline" size="sm" variant="tonal" style={{ alignSelf: 'flex-start' }} onPress={() => router.push('/settings/progression')} />
        </Card>
      )}

      <Row justify="center">
        <Button
          title="Restore default"
          icon="refresh"
          variant="ghost"
          size="sm"
          disabled={isDefaultLayout(list)}
          accessibilityLabel="Restore the default Home: today’s workout, calories and macros, steps, water, sleep and weight"
          onPress={() => saveWithUndo(list, applyLayout(list, 'minimal'), 'Default Home restored')}
        />
      </Row>

      <WidgetCatalog visible={sheet === 'catalog'} onClose={() => setSheet(null)} list={list} onAdd={add} />
      <LayoutsSheet visible={sheet === 'layouts'} onClose={() => setSheet(null)} list={list} onApply={applyPreset} />
      <WidgetOptionsSheet
        id={options}
        list={visible}
        onClose={() => setOptions(null)}
        onSize={(id, size) => save(setSize(list, id, size))}
        onMove={(id, delta) => {
          const i = shownIds.indexOf(id);
          if (i >= 0) save(reorderShown(list, shownIds, i, i + delta));
        }}
        onRemove={remove}
      />
    </View>
  );
}
