import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { WidgetConfig } from '@/db/repos/settings';
import { updatePreferences } from '@/db/repos/settings';
import { HomeNotices } from '@/features/app/HomeNotices';
import { HomeEditor, useReadinessHint } from '@/features/home/HomeEditor';
import { HomeGrid } from '@/features/home/HomeGrid';
import { EditHeader, HomeHeader } from '@/features/home/HomeHeader';
import { visibleWidgets } from '@/features/home/layout';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Row } from '@/ui/primitives';

/**
 * Home: a short greeting and the user's widgets (by default steps, sleep, water and weight).
 * The header button, a long press on a widget, or Settings › Home dashboard opens the same
 * editor; here it opens in place. Edits save as they're made; Cancel puts Home back as it was.
 */
export default function Home() {
  const prefs = usePrefs();
  // Rolls over at midnight, so Home left open overnight shows the new day.
  const t = useToday();
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const before = useRef<WidgetConfig[] | null>(null);
  const readinessHint = useReadinessHint(t);
  const visible = visibleWidgets(prefs.dashboard);

  const startEditing = () => {
    before.current = prefs.dashboard.map((w) => ({ ...w }));
    setEditing(true);
  };
  const done = () => {
    before.current = null;
    setEditing(false);
  };
  const cancel = () => {
    const snap = before.current;
    if (snap && JSON.stringify(snap) !== JSON.stringify(prefs.dashboard)) updatePreferences({ dashboard: snap });
    done();
  };
  // Leaving Home (another tab, a pushed screen) ends edit mode, keeping what was changed.
  useFocusEffect(
    useCallback(
      () => () => {
        before.current = null;
        setEditing(false);
        setDragging(false);
      },
      [],
    ),
  );

  return (
    <Screen tabBar width="wide" scrollProps={{ scrollEnabled: !dragging }}>
      {editing ? (
        <>
          <EditHeader onCancel={cancel} onDone={done} />
          <HomeEditor date={t} onDragChange={setDragging} />
        </>
      ) : (
        <>
          <HomeHeader date={t} onEdit={startEditing} />
          <HomeNotices />
          {visible.length ? (
            <HomeGrid date={t} widgets={visible} context={{ readinessHint }} onLongPress={startEditing} />
          ) : (
            <EmptyState icon="grid-outline" title="Your Home is empty" message="Add the widgets you want to see first thing: steps, sleep, today’s workout, calories and more." action="Add widgets" onAction={startEditing} />
          )}
          {visible.length > 0 && (
            <Row justify="center">
              <Button title="Edit Home" icon="options-outline" variant="ghost" size="sm" onPress={startEditing} />
            </Row>
          )}
        </>
      )}
    </Screen>
  );
}
