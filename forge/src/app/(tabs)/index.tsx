import { router } from 'expo-router';
import { useState } from 'react';

import { formatDay } from '@/core/dates';
import { HomeNotices } from '@/features/app/HomeNotices';
import { DashboardEditor } from '@/features/home/DashboardEditor';
import { greeting } from '@/features/home/dates';
import { HomeDashboard } from '@/features/home/HomeDashboard';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { Screen } from '@/ui/layout';
import { Button, IconButton, Row } from '@/ui/primitives';

/**
 * Home: the user's dashboard of widgets (see features/home). "Customize" switches Home into
 * edit mode in place (the same editor as Settings › Home dashboard); Done returns to it.
 */
export default function Home() {
  const prefs = usePrefs();
  const profile = useProfile();
  // Rolls over at midnight, so Home left open overnight shows the new day.
  const t = useToday();
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);

  return (
    <Screen
      tabBar
      width={editing ? 'narrow' : 'wide'}
      overline={formatDay(t, 'long')}
      title={editing ? 'Customize Home' : greeting(profile.display_name)}
      scrollProps={{ scrollEnabled: !dragging }}
      right={
        editing ? (
          <Button title="Done" size="sm" onPress={() => setEditing(false)} accessibilityLabel="Done customizing Home" />
        ) : (
          <>
            <IconButton name="sparkles-outline" label="Assistant" onPress={() => router.push('/assistant')} />
            <IconButton name="options-outline" label="Customize dashboard" onPress={() => setEditing(true)} />
          </>
        )
      }
    >
      {editing ? (
        <DashboardEditor onDragChange={setDragging} />
      ) : (
        <>
          <HomeNotices />
          <HomeDashboard date={t} widgets={prefs.dashboard} onCustomize={() => setEditing(true)} />
          <Row justify="center">
            <Button title="Customize Home" icon="options-outline" variant="ghost" size="sm" onPress={() => setEditing(true)} />
          </Row>
        </>
      )}
    </Screen>
  );
}
