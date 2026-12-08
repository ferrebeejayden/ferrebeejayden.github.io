/**
 * "My workouts" on the Training tab: the first saved workouts (favourites first) as dense rows
 * with a Start button, and a link to the full list (/templates) for collections, favourites,
 * duplicate, preview and share. Opening a row edits the workout.
 */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { durationLabel, groupsLabel } from '@/core/training/templateStats';
import { listMyWorkouts, MY_WORKOUT_TABLES, type MyWorkout } from '@/features/myworkouts/data';
import { lastDoneLine, orderWorkouts } from '@/features/myworkouts/model';
import { InfoSection } from '@/features/settings/ui';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { haptic } from '@/services/haptics';
import { Group, ListRow } from '@/ui/layout';
import { Button, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

/** Rows shown before "All workouts". */
const SHOWN = 4;

export const newWorkout = () => router.push({ pathname: '/templates/[id]', params: { id: 'new' } });

/** The screen-reader summary of a workout (also what journeys find the row by). */
export function workoutSummary(w: MyWorkout, today: string): string {
  const s = w.stats;
  const names = w.exercise_names?.split(', ').filter(Boolean) ?? [];
  return [
    `${s.exercises} exercise${s.exercises === 1 ? '' : 's'}${names.length ? `: ${names.join(', ')}` : ''}`,
    `${s.workingSets} working set${s.workingSets === 1 ? '' : 's'}`,
    s.minutes ? `about ${durationLabel(s.minutes)}` : null,
    lastDoneLine(w.lastDone, today).replace(/^./, (x) => x.toLowerCase()),
  ]
    .filter(Boolean)
    .join(', ');
}

/** "Legs & Back · 40 min" for the row's one line (the last-done day is in the full list). */
function workoutLine(w: MyWorkout): string {
  const s = w.stats;
  return [groupsLabel(s.groups, 2) || null, s.minutes ? durationLabel(s.minutes) : null, s.minutes ? null : `${s.exercises} exercise${s.exercises === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
}

export function SavedWorkouts() {
  const prefs = usePrefs();
  const today = useToday();
  const list = useLive(() => orderWorkouts(listMyWorkouts(prefs.default_rest_sec)), [prefs.default_rest_sec], MY_WORKOUT_TABLES);
  const shown = list.slice(0, SHOWN);
  return (
    <InfoSection title="My workouts" action={list.length ? 'See all' : undefined} onAction={() => router.push('/templates')}>
      <Group>
        {shown.length ? (
          [
            ...shown.map((w) => <WorkoutRow key={w.id} w={w} today={today} />),
            list.length > SHOWN ? (
              <ListRow key="all" dense title={`All ${list.length} workouts`} subtitle="Collections, favourites, duplicate and share" subtitleLines={1} onPress={() => router.push('/templates')} />
            ) : null,
          ]
        ) : (
          <ListRow dense icon="barbell-outline" title="No saved workouts yet" subtitle="Build one once, then start it in a tap" subtitleLines={1} onPress={newWorkout} />
        )}
      </Group>
    </InfoSection>
  );
}

function WorkoutRow({ w, today }: { w: MyWorkout; today: string }) {
  const { c } = useTheme();
  return (
    <Row gap={0} style={{ paddingRight: space.md }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${w.name}, ${workoutSummary(w, today)}`}
        accessibilityHint="Opens the workout to edit"
        onPress={() => {
          haptic('selection');
          router.push({ pathname: '/templates/[id]', params: { id: w.id } });
        }}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          minHeight: 56,
          justifyContent: 'center',
          paddingVertical: 6,
          paddingLeft: space.lg,
          paddingRight: space.sm,
          backgroundColor: pressed ? c.surface2 : 'transparent',
        })}
        {...insetFocus}
      >
        <Row gap={6}>
          {!!w.favorite && <Icon name="star" size={14} color={c.gold} />}
          <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {w.name}
          </Text>
        </Row>
        <Text variant="small" tone="muted" numberOfLines={1}>
          {workoutLine(w)}
        </Text>
      </Pressable>
      <View>
        <Button title="Start" icon="play" size="sm" variant="tonal" onPress={() => startTemplateFlow(w.id)} accessibilityLabel={`Start ${w.name}`} />
      </View>
    </Row>
  );
}
