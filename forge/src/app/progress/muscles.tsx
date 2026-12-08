/**
 * Muscle map: front and back figures coloured by recent weekly sets, with a worded legend. Tap a
 * muscle (or pick it from the list, the accessible alternative) to see how often and how much
 * it has been trained, which exercises trained it, records on those exercises and the strength
 * trend of its most-trained exercise. Everything comes from logged sets, so it describes
 * training activity, not muscle growth; the screen says so first.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { type LayoutChangeEvent, type ScrollViewProps, View } from 'react-native';

import { dayKey, diffDays, formatDay, MONTHS_SHORT, parseDay, today } from '@/core/dates';
import { PR_LABELS } from '@/core/training/prs';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { activityBucket, ACTIVITY_BUCKETS, muscleActivityDetail, muscleActivityOverview, type MuscleActivityDetail, type MuscleActivitySummary } from '@/db/repos/muscleActivity';
import { groupOf, MUSCLE_SECTIONS } from '@/features/exercises/filters';
import { ACTIVITY_NOTE, MuscleActivityMap } from '@/features/muscles/MuscleActivityMap';
import { tileIconColor } from '@/features/settings/ui';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, LineChart } from '@/ui/charts';
import { IconTile } from '@/ui/components';
import { Segmented } from '@/ui/inputs';
import { Group, ListRow, Screen, StatTile } from '@/ui/layout';
import type { MuscleMapView } from '@/ui/MuscleMap';
import { MUSCLE_VIEWS } from '@/ui/muscleMapPaths';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['sets', 'workout_sessions', 'exercise_logs', 'personal_records', 'exercises', 'exercise_muscles', 'body_measurements'];

type Period = 'avg' | 'week';
const MEASURE: Record<Period, string> = { avg: 'sets a week, average of the last 4 weeks', week: 'sets this week so far' };

const isMuscle = (v: unknown): v is MuscleId => typeof v === 'string' && (MUSCLES as readonly string[]).includes(v);
/** Sets with at most one decimal ("6", "6.5"). */
const sets = (n: number) => trimNumber(Math.round(n * 2) / 2, 1);
const perWeek = (n: number) => trimNumber(Math.round(n * 10) / 10, 1);

function sinceText(days: number | null): string {
  if (days == null) return 'Not yet';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 70) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

const shortDate = (k: string) => {
  const d = parseDay(k);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};

export default function MuscleMapScreen() {
  const { c, ui } = useTheme();
  const prefs = usePrefs();
  const { wide } = useBreakpoint();
  const params = useLocalSearchParams<{ muscle?: string }>();
  const [selected, setSelected] = useState<MuscleId | null>(isMuscle(params.muscle) ? params.muscle : null);
  const [period, setPeriod] = useState<Period>('avg');
  const [view, setView] = useState<MuscleMapView>('both');
  const [mapWidth, setMapWidth] = useState(0);
  const scroll = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  // Bottom of the map card in the scroll content (phones), where the details start. Measured on
  // the map card because it changes size as the map draws (the web reports positions only on
  // size changes, so the details' own position can be stale).
  const mapBottom = useRef(0);
  const t = today();
  const overview = useLive(() => muscleActivityOverview(t, prefs.week_start), [t, prefs.week_start], TABLES);
  const detail = useLive(() => (selected ? muscleActivityDetail(selected, t, prefs.week_start) : null), [selected, t, prefs.week_start], TABLES);

  const value = (s: MuscleActivitySummary | undefined) => (s ? (period === 'avg' ? s.weeklyAvg : s.thisWeek) : 0);
  const data: Partial<Record<MuscleId, number>> = {};
  for (const m of MUSCLES) data[m] = value(overview.get(m));
  const anyTraining = [...overview.values()].some((s) => s.weeklyAvg > 0 || s.thisWeek > 0 || s.lastTrainedAt != null);

  const select = (m: MuscleId | null, fromList = false) => {
    setSelected(m);
    // A single figure that doesn't show the muscle switches to the side that does.
    if (m && view !== 'both' && !MUSCLE_VIEWS[m]?.includes(view)) setView(MUSCLE_VIEWS[m]?.[0] ?? 'both');
    // Picked from the list below: bring the details into view (phones; wide screens show them beside the list).
    if (m && fromList && !wide) requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0, mapBottom.current + ui.gap - space.md), animated: false }));
  };

  const mapCard = (
    <Card style={{ gap: space.md }}>
      <Segmented
        options={[
          { value: 'avg', label: 'Last 4 weeks' },
          { value: 'week', label: 'This week' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <View style={{ alignItems: 'center' }} onLayout={(e: LayoutChangeEvent) => setMapWidth(e.nativeEvent.layout.width)}>
        {mapWidth > 0 && (
          <MuscleActivityMap data={data} measure={MEASURE[period]} selected={selected} onSelect={(m) => select(m)} view={view} width={view === 'both' ? Math.min(360, mapWidth) : Math.min(180, mapWidth)} />
        )}
      </View>
      <Segmented
        options={[
          { value: 'both', label: 'Both' },
          { value: 'front', label: 'Front' },
          { value: 'back', label: 'Back' },
        ]}
        value={view}
        onChange={setView}
      />
      <Text variant="caption" tone="muted">
        Tap a muscle to see its details, or pick one from the list. Hard sets only; sets where a muscle assists count as half.
      </Text>
    </Card>
  );

  const detailCard = detail ? (
    <MuscleDetail d={detail} onClear={() => setSelected(null)} unit={prefs.unit_weight} />
  ) : (
    <Card level={2}>
      <Text variant="small" tone="muted">
        {anyTraining ? 'Pick a muscle on the map or in the list to see how often you train it, your weekly sets, the exercises you use and your records.' : 'Log a few workouts and each muscle’s sets, frequency and records will show up here.'}
      </Text>
    </Card>
  );

  const list = (
    <Stack gap={space.sm}>
      <Text variant="h3" accessibilityRole="header">
        All muscles
      </Text>
      {MUSCLE_SECTIONS.map((sec) => (
        <Stack key={sec.title} gap={space.xs}>
          <Text variant="overline" tone="muted">
            {sec.title}
          </Text>
          <Group>
            {sec.muscles.map((m) => {
              const s = overview.get(m);
              const v = value(s);
              const days = s?.lastTrainedAt != null ? Math.max(0, diffDays(dayKey(s.lastTrainedAt), t)) : null;
              return (
                <ListRow
                  key={m}
                  title={MUSCLE_LABELS[m]}
                  subtitle={`${ACTIVITY_BUCKETS[activityBucket(v)].label === 'None' ? 'No sets' : `${sets(v)} ${period === 'avg' ? 'sets a week' : 'sets this week'}`} · last trained: ${sinceText(days).toLowerCase()}`}
                  value={selected === m ? 'Selected' : undefined}
                  accessibilityLabel={`${MUSCLE_LABELS[m]}: ${v > 0 ? `${sets(v)} ${MEASURE[period]}` : `no ${MEASURE[period]}`}; last trained ${sinceText(days).toLowerCase()}${selected === m ? '; selected' : ''}`}
                  onPress={() => select(selected === m ? null : m, true)}
                />
              );
            })}
          </Group>
        </Stack>
      ))}
    </Stack>
  );

  const note = (
    <Card>
      <Row gap={space.md} align="flex-start">
        <IconTile icon="information-circle-outline" color={tileIconColor(c, c.info)} size={36} iconSize={19} />
        <Text variant="small" style={{ flex: 1 }}>
          {ACTIVITY_NOTE}
        </Text>
      </Row>
    </Card>
  );

  return (
    <Screen back title="Muscle map" subtitle="Training activity from your logged sets" width={wide ? 'wide' : 'default'} scrollProps={{ ref: scroll } as unknown as ScrollViewProps}>
      {note}
      {wide ? (
        <Row gap={space.lg} align="flex-start">
          <View style={{ width: 400 }}>{mapCard}</View>
          <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
            {detailCard}
            {list}
          </Stack>
        </Row>
      ) : (
        <>
          <View onLayout={(e) => (mapBottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>{mapCard}</View>
          {detailCard}
          {list}
        </>
      )}
    </Screen>
  );
}

function MuscleDetail({ d, onClear, unit }: { d: MuscleActivityDetail; onClear: () => void; unit: 'kg' | 'lb' }) {
  const { c } = useTheme();
  const name = MUSCLE_LABELS[d.muscle];
  const group = groupOf(d.muscle);
  const last4 = d.weeks.slice(-4).reduce((n, w) => n + w.effective, 0) / 4;
  const bars = d.weeks.map((w, i) => ({ label: i % 3 === 2 ? shortDate(w.week) : '', value: w.effective, color: c.accent }));
  const trained = d.weeks.some((w) => w.effective > 0);
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.sm} align="flex-start">
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="h2" accessibilityRole="header">
            {name}
          </Text>
          <Text variant="caption" tone="muted">
            {group ? `${group} · ` : ''}last 12 weeks
          </Text>
        </Stack>
        <Button size="sm" variant="ghost" title="Clear" accessibilityLabel={`Clear the selection (${name})`} onPress={onClear} />
      </Row>
      <Row gap={space.sm}>
        <StatTile label="This week" value={sets(d.thisWeek.effective)} sub={`${sets(d.thisWeek.direct)} main · ${sets(d.thisWeek.secondary)} assisting`} subLines={2} />
        <StatTile label="Weekly sets" value={sets(last4)} sub="average, last 4 weeks" subLines={2} />
      </Row>
      <Row gap={space.sm}>
        <StatTile label="Days trained a week" value={perWeek(d.daysPerWeek4)} sub={`last 4 weeks · ${perWeek(d.daysPerWeek12)} over 12`} subLines={2} />
        <StatTile label="Last trained" value={sinceText(d.daysSince)} sub={d.lastTrainedAt ? formatDay(dayKey(d.lastTrainedAt)) : 'as a main mover'} subLines={2} />
      </Row>
      {d.anyDaysPerWeek4 > d.daysPerWeek4 && (
        <Text variant="caption" tone="muted">
          Counting days it only assisted: {perWeek(d.anyDaysPerWeek4)} a week (last 4 weeks), {perWeek(d.anyDaysPerWeek12)} over 12 weeks.
        </Text>
      )}

      <Stack gap={space.xs}>
        <Text variant="smallStrong">Weekly sets, last 12 weeks</Text>
        {trained ? (
          <View accessible accessibilityLabel={`Weekly sets for ${name}, oldest first: ${d.weeks.map((w) => `week of ${shortDate(w.week)}, ${sets(w.effective)}`).join('; ')}.`}>
            <BarChart bars={bars} height={130} formatValue={(v) => sets(v)} />
          </View>
        ) : (
          <Text variant="small" tone="muted">
            No hard sets for {name.toLowerCase()} in the last 12 weeks.
          </Text>
        )}
      </Stack>

      {d.exercises.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Exercises that trained it</Text>
          <Group>
            {d.exercises.slice(0, 8).map((e) => (
              <ListRow
                key={e.exerciseId}
                icon="barbell-outline"
                iconColor={e.role === 'primary' ? c.accent : c.textMuted}
                title={e.name}
                subtitle={`${e.role === 'primary' ? 'Main mover' : 'Assisting'} · ${sets(e.sets)} sets on ${e.days} ${e.days === 1 ? 'day' : 'days'} · last ${formatDay(dayKey(e.lastAt))}`}
                accessibilityLabel={`${e.name}, ${e.role === 'primary' ? 'main mover' : 'assisting'}, ${sets(e.sets)} sets on ${e.days} days`}
                onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: e.exerciseId } })}
              />
            ))}
          </Group>
        </Stack>
      )}

      {d.trend && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Best est. 1RM · {d.trend.name}</Text>
          <Text variant="caption" tone="muted">
            {trimNumber(fromKg(d.trend.first, unit), 1)} → {trimNumber(fromKg(d.trend.last, unit), 1)} {unit} ({signed(fromKg(d.trend.last - d.trend.first, unit))} {unit}) over {d.trend.points.length} sessions. Its most-trained exercise; an estimate from
            weight and reps, not a test.
          </Text>
          <LineChart
            series={[{ points: d.trend.points.map((p) => ({ x: p.at, y: fromKg(p.e1rm, unit) })), color: c.success }]}
            height={140}
            formatX={(x) => shortDate(dayKey(x))}
            formatTooltip={(p) => `${trimNumber(p.y ?? 0, 1)} ${unit} · ${formatDay(dayKey(p.x))}`}
          />
        </Stack>
      )}

      {d.prs.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Records on these exercises</Text>
          <Group>
            {d.prs.map((p) => (
              <ListRow key={p.id} icon="trophy-outline" iconColor={c.gold} title={`${PR_LABELS[p.kind]} · ${prValueText(p, unit)}`} subtitle={`${p.exercise_name} · ${formatDay(dayKey(p.achieved_at))}`} />
            ))}
          </Group>
        </Stack>
      )}
      <Button
        variant="tonal"
        icon="search"
        title={`Find exercises for ${name.toLowerCase()}`}
        onPress={() => router.push({ pathname: '/exercises', params: { muscle: d.muscle } })}
        style={{ alignSelf: 'flex-start' }}
      />
    </Card>
  );
}

const signed = (n: number) => `${n >= 0 ? '+' : '−'}${trimNumber(Math.abs(n), 1)}`;
