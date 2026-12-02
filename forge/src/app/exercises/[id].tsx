import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { PR_LABELS, type PrKind } from '@/core/training/prs';
import { EQUIPMENT_LABELS, LOAD_TYPE_LABELS, MUSCLE_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { alternativesFor, archiveExercise, getEffectiveExercise, isFavorite, toggleFavorite } from '@/db/repos/exercises';
import { listSettingsForExercise, settingLabel } from '@/db/repos/gyms';
import { bestRecords, exerciseHistory, exerciseProgress, previousPerformance } from '@/db/repos/sessions';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { confirm, Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Tab = 'about' | 'history' | 'charts' | 'records';
type Metric = 'e1rm' | 'top' | 'volume' | 'reps';

export default function ExerciseDetail() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: Tab }>();
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [tab, setTab] = useState<Tab>(initialTab ?? 'about');
  const [metric, setMetric] = useState<Metric>('e1rm');
  const ex = useLive(() => getEffectiveExercise(id), [id], ['exercises', 'exercise_prefs']);
  const fav = useLive(() => isFavorite(id), [id], ['exercise_favorites']);
  const points = useLive(() => exerciseProgress(id), [id], ['sets', 'exercise_logs']);
  const history = useLive(() => exerciseHistory(id, 30), [id], ['sets', 'exercise_logs']);
  const records = useLive(() => bestRecords(id), [id], ['personal_records']);
  const settings = useLive(() => listSettingsForExercise(id), [id], ['equipment_settings']);
  const last = useLive(() => previousPerformance(id), [id], ['sets']);
  const alts = useMemo(() => (ex ? alternativesFor(id, 6) : []), [ex, id]);
  const colors = useMuscleColors();

  if (!ex) return <Screen back title="Exercise">{<EmptyState title="Exercise not found" />}</Screen>;
  const w = (kg: number | null | undefined) => (kg == null ? '—' : `${trimNumber(fromKg(kg, u), 1)} ${u}`);

  const series = points.map((p) => ({ x: p.at, y: metric === 'e1rm' ? fromKg(p.bestE1rm, u) : metric === 'top' ? (p.topWeightKg == null ? null : fromKg(p.topWeightKg, u)) : metric === 'volume' ? fromKg(p.volumeKg, u) : p.reps }));

  return (
    <Screen
      back
      title={ex.name}
      subtitle={`${EQUIPMENT_LABELS[ex.equipment]} · ${LOAD_TYPE_LABELS[ex.loadType]}${ex.isBuiltin ? '' : ' · Custom'}`}
      right={
        <>
          <IconButton name={fav ? 'star' : 'star-outline'} color={fav ? c.accent : undefined} label={fav ? 'Unfavourite' : 'Favourite'} onPress={() => toggleFavorite(id)} />
          <IconButton name="create-outline" label="Edit exercise" onPress={() => router.push({ pathname: '/exercises/edit', params: { id } })} />
        </>
      }
    >
      <Segmented options={[{ value: 'about', label: 'About' }, { value: 'history', label: 'History' }, { value: 'charts', label: 'Charts' }, { value: 'records', label: 'Records' }]} value={tab} onChange={setTab} size="sm" />

      {tab === 'about' && (
        <>
          <Card>
            <Row gap={space.lg} align="flex-start">
              <MuscleMap primary={ex.primary} secondary={ex.secondary} width={150} colors={colors} />
              <Stack gap={space.sm} style={{ flex: 1 }}>
                <Text variant="overline" tone="muted">
                  Primary
                </Text>
                <Text variant="smallStrong">{ex.primary.map((m) => MUSCLE_LABELS[m]).join(', ') || '—'}</Text>
                <Text variant="overline" tone="muted">
                  Secondary
                </Text>
                <Text variant="small">{ex.secondary.map((m) => MUSCLE_LABELS[m]).join(', ') || '—'}</Text>
                <Row gap={space.xs} wrap>
                  <Badge label={ex.mechanic} tone="muted" />
                  <Badge label={ex.level} tone="muted" />
                  <Badge label={`${ex.prefs?.rep_min ?? ex.repMin}–${ex.prefs?.rep_max ?? ex.repMax} reps`} tone="muted" />
                </Row>
              </Stack>
            </Row>
          </Card>
          {last && (
            <Card level={2}>
              <Text variant="overline" tone="muted">
                Last time · {formatDay(dayKey(last.performedAt), 'short')}
              </Text>
              <Text variant="bodyStrong" tabular style={{ marginTop: 4 }}>
                {last.sets.map((s) => (s.weight_kg != null ? `${trimNumber(fromKg(s.weight_kg, u), 1)}×${s.reps ?? '—'}` : `${s.reps ?? '—'}`)).join('  ·  ')}
              </Text>
            </Card>
          )}
          {ex.instructions.length > 0 && (
            <Section title="How to">
              <Stack gap={space.sm}>
                {ex.instructions.map((s, i) => (
                  <Row key={i} gap={space.sm} align="flex-start">
                    <Text variant="smallStrong" tone="accent" style={{ width: 18 }}>
                      {i + 1}
                    </Text>
                    <Text variant="small" style={{ flex: 1 }}>
                      {s}
                    </Text>
                  </Row>
                ))}
              </Stack>
            </Section>
          )}
          {ex.cues.length > 0 && <Bullets title="Coaching cues" items={ex.cues} icon="•" />}
          {ex.mistakes.length > 0 && <Bullets title="Common mistakes" items={ex.mistakes} icon="×" />}
          {settings.length > 0 && (
            <Section title="Saved equipment settings">
              <Group>
                {settings.map((s) => (
                  <ListRow key={s.id} title={s.gym_name ?? 'Any gym'} subtitle={Object.entries(s.values).map(([k, v]) => `${settingLabel(k)}: ${v}`).join(' · ') || 'No values'} />
                ))}
              </Group>
            </Section>
          )}
          {alts.length > 0 && (
            <Section title="Alternatives">
              <Group>
                {alts.map((a) => (
                  <ListRow key={a.id} title={a.name} subtitle={EQUIPMENT_LABELS[a.equipment]} onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: a.id } })} />
                ))}
              </Group>
            </Section>
          )}
          {!ex.isBuiltin && (
            <ListRow
              icon="archive-outline"
              title={ex.archived ? 'Restore exercise' : 'Archive exercise'}
              subtitle="Archived exercises are hidden from search; history is kept."
              onPress={async () => {
                if (!ex.archived && !(await confirm({ title: 'Archive exercise?', message: 'It will be hidden from search. Your history stays intact.', confirm: 'Archive' }))) return;
                archiveExercise(id, !ex.archived);
              }}
            />
          )}
        </>
      )}

      {tab === 'history' &&
        (history.length ? (
          <Stack gap={space.sm}>
            {history.map((h) => (
              <Card key={h.at} level={2}>
                <Text variant="smallStrong">{formatDay(dayKey(h.at), 'short')}</Text>
                <Text variant="small" tone="muted" tabular style={{ marginTop: 4 }}>
                  {h.sets
                    .filter((s) => s.completed)
                    .map((s) => `${s.setType === 'warmup' ? 'W ' : ''}${s.weightKg != null ? `${trimNumber(fromKg(s.weightKg, u), 1)}×` : ''}${s.reps ?? ''}${s.rir != null ? ` @${s.rir}` : ''}`)
                    .join('   ')}
                </Text>
              </Card>
            ))}
          </Stack>
        ) : (
          <EmptyState icon="time-outline" title="No history yet" message="Sets you log for this exercise will appear here." />
        ))}

      {tab === 'charts' && (
        <>
          <Segmented size="sm" options={[{ value: 'e1rm', label: 'Est. 1RM' }, { value: 'top', label: 'Top set' }, { value: 'volume', label: 'Volume' }, { value: 'reps', label: 'Reps' }]} value={metric} onChange={setMetric} />
          <Card>
            <LineChart
              series={[{ points: series, color: c.accent, name: metric }]}
              height={200}
              formatX={(x) => new Date(x).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              formatTooltip={(p) => `${trimNumber(p.y ?? 0, 1)} ${metric === 'reps' ? 'reps' : u} · ${new Date(p.x).toLocaleDateString()}`}
              emptyText="Log this exercise twice to see a trend"
            />
            <Text variant="caption" tone="faint" style={{ marginTop: space.sm }}>
              {metric === 'e1rm' ? 'Estimated 1RM (Epley, adjusted for reps in reserve) — an estimate, not a tested max.' : metric === 'volume' ? 'Working-set volume (load × reps) per session.' : metric === 'top' ? 'Heaviest working set per session.' : 'Total working reps per session.'}
            </Text>
          </Card>
          <Row gap={space.sm}>
            <StatTile label="Sessions" value={String(points.length)} style={{ flex: 1 }} />
            <StatTile label="Best e1RM" value={points.length ? w(Math.max(...points.map((p) => p.bestE1rm))) : '—'} style={{ flex: 1 }} />
          </Row>
        </>
      )}

      {tab === 'records' &&
        (Object.keys(records).length ? (
          <Group>
            {(Object.entries(records) as [PrKind, NonNullable<(typeof records)[PrKind]>][]).map(([k, r]) => (
              <ListRow
                key={k}
                icon="trophy-outline"
                iconColor={c.accent}
                title={PR_LABELS[k]}
                subtitle={formatDay(dayKey(r.achieved_at), 'short')}
                value={k === 'reps' || k === 'reps_at_weight' ? `${r.reps ?? r.value} reps${r.weight_kg ? ` @ ${w(r.weight_kg)}` : ''}` : k === 'duration' ? `${Math.round(r.value)} s` : k === 'distance' ? `${Math.round(r.value)} m` : w(r.value)}
              />
            ))}
          </Group>
        ) : (
          <EmptyState icon="trophy-outline" title="No records yet" message="Personal records are detected automatically from your second session onward." />
        ))}
      <View style={{ height: space.xl }} />
    </Screen>
  );
}

function Bullets({ title, items, icon }: { title: string; items: string[]; icon: string }) {
  return (
    <Section title={title}>
      <Stack gap={6}>
        {items.map((s, i) => (
          <Row key={i} gap={space.sm} align="flex-start">
            <Text variant="small" tone="muted">
              {icon}
            </Text>
            <Text variant="small" style={{ flex: 1 }}>
              {s}
            </Text>
          </Row>
        ))}
      </Stack>
    </Section>
  );
}
