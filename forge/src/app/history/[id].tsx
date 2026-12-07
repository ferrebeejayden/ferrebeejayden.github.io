import { router, useLocalSearchParams } from 'expo-router';

import { formatClock, formatDay, formatDuration } from '@/core/dates';
import { fromKg } from '@/core/units';
import { getGym } from '@/db/repos/gyms';
import { deleteSession, getSession } from '@/db/repos/sessions';
import { templateFromSession } from '@/db/repos/templates';
import { SessionComparison } from '@/features/analytics/SessionComparison';
import { sessionText } from '@/features/workout/format';
import { SessionView } from '@/features/workout/SessionView';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { shareMessage, shareText } from '@/services/share';
import { useWorkout } from '@/state/workout';
import { confirm, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, StatTile } from '@/ui/layout';
import { Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prefs = usePrefs();
  const d = useLive(() => getSession(id), [id], ['workout_sessions', 'sets', 'exercise_logs', 'personal_records']);
  const gymId = d?.session.gym_id ?? null;
  const gymName = useLive(() => (gymId ? (getGym(gymId)?.name ?? null) : null), [gymId], ['gyms']);
  if (!d)
    return (
      <Screen back title="Workout">
        {<EmptyState title="Workout not found" message="It may have been deleted." />}
      </Screen>
    );
  const s = d.session;
  const busy = () => {
    if (useWorkout.getState().draft) {
      toast('Finish or discard your current workout first');
      return true;
    }
    return false;
  };
  return (
    <Screen back title={s.name} subtitle={[formatDay(s.date, 'long'), formatClock(s.started_at), gymName].filter(Boolean).join(' · ')}>
      <Row gap={space.sm}>
        <StatTile label="Duration" value={formatDuration(s.duration_sec ?? 0)} style={{ flex: 1 }} />
        <StatTile label="Volume" value={`${Math.round(fromKg(d.volumeKg, prefs.unit_weight)).toLocaleString()}`} sub={prefs.unit_weight} style={{ flex: 1 }} />
        <StatTile label="PRs" value={String(d.prs.length)} style={{ flex: 1 }} />
      </Row>
      {s.notes ? <Text tone="muted">{s.notes}</Text> : null}
      <SessionView detail={d} />
      <SessionComparison sessionId={id} />
      <Group>
        <ListRow icon="repeat" title="Repeat this workout" subtitle="Same exercises with targets from your latest numbers" onPress={() => !busy() && useWorkout.getState().startRepeat(id) && router.push('/workout')} />
        <ListRow icon="create-outline" title="Edit workout" subtitle="Fix weights, reps or exercises" onPress={() => !busy() && useWorkout.getState().startEdit(id) && router.push('/workout')} />
        <ListRow
          icon="bookmark-outline"
          title="Save workout for later"
          onPress={() => {
            const tid = templateFromSession(id);
            if (tid) toast('Saved to My workouts', { label: 'Open', onPress: () => router.push({ pathname: '/templates/[id]', params: { id: tid } }) });
          }}
        />
        <ListRow
          icon="share-outline"
          title="Share workout"
          subtitle="As text, to messages, notes or a coach"
          onPress={async () => {
            const msg = shareMessage(await shareText({ message: sessionText(d, prefs.unit_weight, prefs.unit_distance), title: s.name, filename: `forge-workout-${s.date}.txt` }));
            if (msg) toast(msg);
          }}
        />
        <ListRow
          icon="trash-outline"
          title="Delete workout"
          destructive
          onPress={async () => {
            if (!(await confirm({ title: 'Delete workout?', message: 'Records will be recalculated without it.', confirm: 'Delete', destructive: true }))) return;
            deleteSession(id);
            toast('Workout deleted');
            if (router.canGoBack()) router.back();
            else router.replace('/history');
          }}
        />
      </Group>
    </Screen>
  );
}
