import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { WidgetConfig } from '@/db/repos/settings';
import { updatePreferences } from '@/db/repos/settings';
import { HomeNotices } from '@/features/app/HomeNotices';
import { HomeEditor, useReadinessHint } from '@/features/home/HomeEditor';
import { HomeGrid } from '@/features/home/HomeGrid';
import { EditHeader, HomeHeader } from '@/features/home/HomeHeader';
import { hiddenBySwitches, homeWidgets } from '@/features/home/progressionWidgets';
import { ProgressionWaitsForPaint } from '@/features/progression/useProgression';
import { useRollingPlan } from '@/features/training/useRollingPlan';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Row } from '@/ui/primitives';

/**
 * Home: a short greeting and the user's widgets (by default the daily essentials: today's
 * workout, calories and macros, steps, water, sleep and weight; progression widgets follow
 * Settings › Progression, and the level sits in the header's line).
 * The header button, a long press on a widget, or Settings › Home dashboard opens the same
 * editor; here it opens in place. Edits save as they're made; Cancel puts Home back as it was.
 */
export default function Home() {
  const prefs = usePrefs();
  // Rolls over at midnight, so Home left open overnight shows the new day.
  const t = useToday();
  // A plan that waits for you moves its upcoming days forward when you open the app.
  useRollingPlan(t);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const before = useRef<WidgetConfig[] | null>(null);
  const readinessHint = useReadinessHint(t);
  // Visible widgets the Settings → Progression switches allow (progression widgets follow them).
  const visible = homeWidgets(prefs.dashboard, prefs.progression);
  const switchedOff = hiddenBySwitches(prefs.dashboard, prefs.progression).length;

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
    // Progression (the status window, its widgets) fills in just after Home first paints.
    <ProgressionWaitsForPaint value>
      <Screen tabBar width="wide" scrollProps={{ scrollEnabled: !dragging }}>
        {editing ? (
          <>
            <EditHeader onCancel={cancel} onDone={done} />
            <HomeEditor date={t} onDragChange={setDragging} />
          </>
        ) : (
          <>
            <TutorialAnchor id="home.main">
              <HomeHeader date={t} onEdit={startEditing} />
            </TutorialAnchor>
            <HomeNotices />
            {visible.length ? (
              <HomeGrid date={t} widgets={visible} context={{ readinessHint }} onLongPress={startEditing} />
            ) : (
              <EmptyState
                icon="grid-outline"
                title="Your Home is empty"
                message={
                  switchedOff
                    ? 'Your progression widgets are hidden because those parts of progression are off in Settings → Progression. Add other widgets, or switch progression back on.'
                    : 'Add the widgets you want to see first thing: steps, sleep, today’s workout, calories and more.'
                }
                action="Add widgets"
                onAction={startEditing}
              />
            )}
            {visible.length > 0 && (
              <Row justify="center">
                <Button title="Edit Home" icon="options-outline" variant="ghost" size="sm" onPress={startEditing} />
              </Row>
            )}
          </>
        )}
      </Screen>
    </ProgressionWaitsForPaint>
  );
}
