import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { formatClock, formatDay } from '@/core/dates';
import { PR_LABELS } from '@/core/training/prs';
import type { MuscleId } from '@/core/types';
import { fromKg } from '@/core/units';
import { getExercises } from '@/db/repos/exercises';
import { getGym } from '@/db/repos/gyms';
import { deleteSession, getSession, type SessionDetail } from '@/db/repos/sessions';
import { templateFromSession } from '@/db/repos/templates';
import { SessionComparison } from '@/features/analytics/SessionComparison';
import { durationText, sessionMuscleGroups } from '@/features/training/historyModel';
import { SessionExercises } from '@/features/training/history/SessionExercises';
import { prValueText, sessionText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { shareMessage, shareText } from '@/services/share';
import { useWorkout } from '@/state/workout';
import { IconTile, InfoButton, MuscleChip } from '@/ui/components';
import { confirm, toast } from '@/ui/inputs';
import { Columns, EmptyState, Group, ListRow, Screen, Split } from '@/ui/layout';
import { Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'sets', 'exercise_logs', 'personal_records'];
/** Records listed before "+n more". */
const MAX_PRS = 8;

function MetricTile({ icon, label, value, sub, color, extra }: { icon: IconName; label: string; value: string; sub?: string; color?: string; extra?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: space.md, gap: 2, minHeight: 92 }}>
      <Row gap={6}>
        <Icon name={icon} size={14} color={color ?? c.textFaint} />
        <Text variant="small" tone="muted" numberOfLines={1}>
          {label}
        </Text>
      </Row>
      <Text variant="metric" color={color ?? c.text} numberOfLines={1}>
        {value}
      </Text>
      <Row justify="space-between">
        <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
          {sub ?? ' '}
        </Text>
        {extra}
      </Row>
    </View>
  );
}

function SideHeading({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <Row justify="space-between" style={{ paddingHorizontal: 2, marginTop: space.sm }}>
      <Text variant="h2" accessibilityRole="header">
        {title}
      </Text>
      {right}
    </Row>
  );
}

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const { bp } = useBreakpoint();
  const d = useLive(() => getSession(id), [id], TABLES);
  const gymId = d?.session.gym_id ?? null;
  const gymName = useLive(() => (gymId ? (getGym(gymId)?.name ?? null) : null), [gymId], ['gyms']);
  const exKey = d ? d.logs.map((l) => l.exercise_id).join(',') : '';
  const exercises = useLive(() => (exKey ? getExercises(exKey.split(',')) : new Map()), [exKey], ['exercises']);
  if (!d)
    return (
      <Screen back title="Workout">
        <EmptyState icon="time-outline" title="Workout not found" message="It may have been deleted." action="Workout history" onAction={() => router.replace('/history')} />
      </Screen>
    );
  const s = d.session;
  const u = prefs.unit_weight;
  const desktop = bp === 'desktop';
  const primary = new Map<string, readonly MuscleId[]>([...exercises].map(([k, x]) => [k, (x.primary ?? []) as MuscleId[]]));
  const groups = sessionMuscleGroups(
    d.logs.map((l) => ({
      primary: (exercises.get(l.exercise_id)?.primary ?? []) as MuscleId[],
      secondary: (exercises.get(l.exercise_id)?.secondary ?? []) as MuscleId[],
      supersetGroup: l.superset_group,
      sets: l.sets.map((x) => ({ setType: x.set_type, completed: !!x.completed })),
    })),
  );
  const workingSets = d.logs.reduce((n, l) => n + l.sets.filter((x) => x.completed && x.set_type !== 'warmup').length, 0);
  const busy = () => {
    if (useWorkout.getState().draft) {
      toast('Finish or discard your current workout first');
      return true;
    }
    return false;
  };
  const repeat = () => !busy() && useWorkout.getState().startRepeat(id) && router.push('/workout');

  const stats = (
    <Columns cols={bp === 'phone' ? 2 : 4} gap={space.sm}>
      <MetricTile icon="time-outline" label="Duration" value={durationText(s.duration_sec) ?? '—'} sub={s.ended_at ? `${formatClock(s.started_at)} – ${formatClock(s.ended_at)}` : formatClock(s.started_at)} />
      <MetricTile
        icon="barbell-outline"
        label="Volume"
        value={Math.round(fromKg(d.volumeKg, u)).toLocaleString()}
        sub={u}
        extra={<InfoButton topic="training_session_volume" size={16} label="About workout volume" />}
      />
      <MetricTile icon="layers-outline" label="Working sets" value={String(workingSets)} sub={`${d.logs.length} exercise${d.logs.length === 1 ? '' : 's'}`} />
      <MetricTile icon="trophy-outline" label="Records" value={String(d.prs.length)} sub={d.prs.length ? 'personal records' : 'none this time'} color={d.prs.length ? c.gold : undefined} />
    </Columns>
  );

  const repeatButton = (
    <Stack gap={4}>
      <Button title="Repeat this workout" icon="repeat" onPress={repeat} />
      <Text variant="caption" tone="faint" center>
        Same exercises, with targets from your latest numbers
      </Text>
    </Stack>
  );

  const muscles = groups.length > 0 && (
    <Card>
      <Stack gap={space.sm}>
        <Text variant="smallStrong" tone="muted">
          Muscles worked · working sets
        </Text>
        <Row gap={6} wrap>
          {groups.map((g) => (
            <MuscleChip key={g.group} group={g.group} sets={g.sets} />
          ))}
        </Row>
      </Stack>
    </Card>
  );

  const records = d.prs.length > 0 && <RecordsCard d={d} />;

  const notes = s.notes ? (
    <Card>
      <Stack gap={4}>
        <Text variant="smallStrong" tone="muted">
          Notes
        </Text>
        <Text>{s.notes}</Text>
      </Stack>
    </Card>
  ) : null;

  const exerciseList = (
    <Stack gap={space.sm}>
      <SideHeading title="Exercises" right={<Text variant="small" tone="muted">{`${d.logs.length} · ${workingSets} working set${workingSets === 1 ? '' : 's'}`}</Text>} />
      {d.logs.length ? <SessionExercises detail={d} unit={u} primary={primary} /> : <EmptyState compact icon="barbell-outline" title="No exercises logged" />}
    </Stack>
  );

  const actions = (
    <Group>
      <ListRow icon="create-outline" title="Edit workout" subtitle="Fix weights, reps or exercises" onPress={() => !busy() && useWorkout.getState().startEdit(id) && router.push('/workout')} />
      <ListRow
        icon="bookmark-outline"
        title="Save workout for later"
        subtitle="Adds it to My workouts to start again any time"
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
  );

  return (
    <Screen back width={desktop ? 'wide' : 'default'} overline={formatDay(s.date, 'long')} title={s.name} subtitle={[formatClock(s.started_at), gymName].filter(Boolean).join(' · ')}>
      {desktop ? (
        <Split
          sideWidth={340}
          main={
            <>
              {stats}
              {exerciseList}
              <SessionComparison sessionId={id} />
            </>
          }
          side={
            <>
              {repeatButton}
              {muscles}
              {records}
              {notes}
              <SideHeading title="Options" />
              {actions}
            </>
          }
        />
      ) : (
        <>
          {stats}
          {repeatButton}
          {muscles}
          {records}
          {notes}
          {exerciseList}
          <SessionComparison sessionId={id} />
          <SideHeading title="Options" />
          {actions}
        </>
      )}
    </Screen>
  );
}

function RecordsCard({ d }: { d: SessionDetail }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const names = new Map(d.logs.map((l) => [l.exercise_id, l.exercise_name]));
  const shown = d.prs.slice(0, MAX_PRS);
  return (
    <Card>
      <Stack gap={space.sm}>
        <Row gap={space.sm}>
          <IconTile icon="trophy" color={c.gold} size={32} />
          <Text variant="h3" style={{ flex: 1 }}>
            {d.prs.length} personal record{d.prs.length === 1 ? '' : 's'}
          </Text>
        </Row>
        {shown.map((p) => (
          <Row key={p.id} gap={space.sm} align="flex-start">
            <Icon name="trophy-outline" size={14} color={c.gold} style={{ marginTop: 3 }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong">{names.get(p.exercise_id) ?? 'Exercise'}</Text>
              <Text variant="small" tone="muted">
                {PR_LABELS[p.kind]}: {prValueText(p, prefs.unit_weight, prefs.unit_distance)}
              </Text>
            </View>
          </Row>
        ))}
        {d.prs.length > MAX_PRS && (
          <Text variant="caption" tone="faint">
            +{d.prs.length - MAX_PRS} more, marked in the exercises
          </Text>
        )}
      </Stack>
    </Card>
  );
}
