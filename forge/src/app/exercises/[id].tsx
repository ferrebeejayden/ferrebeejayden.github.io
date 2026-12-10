import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Share, View } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { PR_LABELS, type PrKind } from '@/core/training/prs';
import { EQUIPMENT_LABELS, LOAD_TYPE_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import {
  archiveExercise,
  deleteCustomExercise,
  duplicateExercise,
  exerciseUsage,
  getEffectiveExercise,
  getExercises,
  isFavorite,
  setExerciseHidden,
  setExerciseNotes,
  setExerciseVideoUrl,
  substitutesFor,
  toggleFavorite,
} from '@/db/repos/exercises';
import { listGyms, listSettingsForExercise, machineVideosForExercise } from '@/db/repos/gyms';
import { bestRecords, exerciseHistory, exerciseProgress, previousPerformance } from '@/db/repos/sessions';
import { AboutTab, ExerciseHero, type AltRow } from '@/features/exercises/ExerciseAbout';
import { exerciseShareText } from '@/features/exercises/share';
import { MasteryCard } from '@/features/progression/MasteryCard';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { confirm, Segmented, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Tab = 'about' | 'history' | 'charts' | 'records';
type Metric = 'e1rm' | 'top' | 'volume' | 'reps';

/** Opens the share sheet; on browsers without one, copies the text instead. */
async function shareExercise(id: string, title: string) {
  const message = exerciseShareText(id);
  if (!message) return;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.share !== 'function') {
      await navigator.clipboard.writeText(message);
      toast('Copied. Paste it into Exercises → Import on the other device.');
      return;
    }
    await Share.share({ message, title });
  } catch (e) {
    // Closing the browser share sheet is not an error.
    if ((e as { name?: string })?.name !== 'AbortError') toast('Could not open the share sheet');
  }
}

async function removeExercise(id: string, name: string) {
  const u = exerciseUsage(id);
  if (u.inUse) {
    const where = [
      u.logs ? `${u.logs} logged ${u.logs === 1 ? 'session' : 'sessions'}` : '',
      u.templates ? `${u.templates} saved ${u.templates === 1 ? 'workout' : 'workouts'}` : '',
      u.inActiveWorkout ? 'your current workout' : '',
    ]
      .filter(Boolean)
      .join(', ');
    if (
      !(await confirm({
        title: `Archive ${name}?`,
        message: `It is used in ${where || 'your records'}, so it will be archived instead of deleted: hidden from search and pickers, with all history kept.`,
        confirm: 'Archive',
      }))
    )
      return;
  } else if (!(await confirm({ title: `Delete ${name}?`, message: 'It has never been logged or added to a saved workout.', confirm: 'Delete', destructive: true }))) return;
  const result = deleteCustomExercise(id);
  if (result === 'deleted') {
    router.back();
    toast(`${name} deleted`);
  } else toast(`${name} archived`, { label: 'Undo', onPress: () => archiveExercise(id, false) });
}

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
  const machineVideos = useLive(() => machineVideosForExercise(id), [id], ['equipment', 'equipment_settings', 'exercise_logs']);
  // Substitutes at the active gym: unavailable ones are kept, flagged, so the reason is visible.
  const gymId = useLive(
    () => {
      const gyms = listGyms();
      return (gyms.find((g) => g.id === prefs.active_gym_id) ?? gyms[0])?.id ?? null;
    },
    [prefs.active_gym_id],
    ['gyms'],
  );
  const subs = useLive(() => (ex ? substitutesFor(id, { gymId, includeUnavailable: true, limit: 8, limitPerTier: 5 }) : []), [id, gymId, !!ex], ['exercises', 'exercise_favorites', 'exercise_logs', 'exercise_prefs', 'gyms']);
  const alts = useMemo<AltRow[]>(() => {
    const map = getExercises(subs.map((s) => s.id));
    return subs.flatMap((sub) => {
      const a = map.get(sub.id);
      return a ? [{ ex: a, sub }] : [];
    });
  }, [subs]);
  const hidden = !!ex?.prefs?.hidden;

  if (!ex)
    return (
      <Screen back title="Exercise">
        {<EmptyState title="Exercise not found" />}
      </Screen>
    );
  const w = (kg: number | null | undefined) => (kg == null ? '—' : `${trimNumber(fromKg(kg, u), 1)} ${u}`);

  const series = points.map((p) => ({
    x: p.at,
    y: metric === 'e1rm' ? fromKg(p.bestE1rm, u) : metric === 'top' ? (p.topWeightKg == null ? null : fromKg(p.topWeightKg, u)) : metric === 'volume' ? fromKg(p.volumeKg, u) : p.reps,
  }));

  return (
    <Screen
      back
      width="wide"
      title={ex.name}
      subtitle={`${EQUIPMENT_LABELS[ex.equipment]} · ${LOAD_TYPE_LABELS[ex.loadType]}${ex.isBuiltin ? '' : ' · Custom'}${ex.archived ? ' · Archived' : ''}${hidden ? ' · Hidden' : ''}`}
      right={
        <>
          <IconButton name={fav ? 'star' : 'star-outline'} color={fav ? c.accent : undefined} label={fav ? 'Unfavourite' : 'Favourite'} onPress={() => toggleFavorite(id)} />
          <IconButton name="create-outline" label="Edit exercise" onPress={() => router.push({ pathname: '/exercises/edit', params: { id } })} />
        </>
      }
    >
      {ex.archived && (
        <Card level={2}>
          <Row gap={space.md}>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              Archived: hidden from search and pickers. History, charts and records are kept.
            </Text>
            <Button title="Restore" size="sm" variant="tonal" style={{ height: 44 }} onPress={() => (archiveExercise(id, false), toast(`${ex.name} restored`))} />
          </Row>
        </Card>
      )}
      {hidden && (
        <Card level={2}>
          <Row gap={space.md}>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              Hidden: left out of search, pickers and suggestions. History, charts and records are kept.
            </Text>
            <Button title="Unhide" size="sm" variant="tonal" style={{ height: 44 }} accessibilityLabel={`Unhide ${ex.name}`} onPress={() => (setExerciseHidden(id, false), toast(`${ex.name} unhidden`))} />
          </Row>
        </Card>
      )}
      <ExerciseHero ex={ex} />
      <MasteryCard exerciseId={id} name={ex.name} />
      <Segmented
        options={[
          { value: 'about', label: 'About' },
          { value: 'history', label: 'History' },
          { value: 'charts', label: 'Charts' },
          { value: 'records', label: 'Records' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'about' && (
        <AboutTab
          ex={ex}
          last={last}
          settings={settings}
          alts={alts}
          unit={u}
          machineVideos={machineVideos}
          onSaveVideo={(url) => {
            try {
              setExerciseVideoUrl(id, url);
              toast(url ? 'Video link saved' : 'Video link removed');
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Couldn’t save that link.');
            }
          }}
          onSaveNotes={(notes) => {
            setExerciseNotes(id, notes);
            toast(notes ? 'Notes saved' : 'Notes removed');
          }}
          manage={
            <Section title="Manage">
              <Group>
                <ListRow
                  icon={hidden ? 'eye-outline' : 'eye-off-outline'}
                  title={hidden ? 'Unhide exercise' : 'Hide exercise'}
                  subtitle={hidden ? 'Show it in search, pickers and suggestions again.' : 'Leave it out of search, pickers and suggestions. History and records are kept.'}
                  subtitleLines={3}
                  onPress={() => {
                    setExerciseHidden(id, !hidden);
                    toast(hidden ? `${ex.name} unhidden` : `${ex.name} hidden`, { label: 'Undo', onPress: () => setExerciseHidden(id, hidden) });
                  }}
                />
                <ListRow icon="share-outline" title="Share exercise" subtitle="Send it to a friend or another device. They can import it in Exercises." subtitleLines={3} onPress={() => void shareExercise(id, ex.name)} />
                <ListRow
                  icon="copy-outline"
                  title="Duplicate"
                  subtitle={ex.isBuiltin ? 'Make your own editable copy of this exercise.' : 'Start a new exercise from this one.'}
                  onPress={() => {
                    const copy = duplicateExercise(id);
                    toast('Copy created');
                    router.push({ pathname: '/exercises/edit', params: { id: copy } });
                  }}
                />
                {!ex.isBuiltin && (
                  <ListRow
                    icon="archive-outline"
                    title={ex.archived ? 'Restore exercise' : 'Archive exercise'}
                    subtitle="Archived exercises are hidden from search and pickers; history is kept."
                    onPress={async () => {
                      if (!ex.archived && !(await confirm({ title: 'Archive exercise?', message: 'It will be hidden from search and pickers. Your history stays intact.', confirm: 'Archive' }))) return;
                      archiveExercise(id, !ex.archived);
                    }}
                  />
                )}
                {!ex.isBuiltin && (
                  <ListRow
                    icon="trash-outline"
                    iconColor={c.danger}
                    destructive
                    title="Delete exercise"
                    subtitle="Only deletes it if it was never used; otherwise it is archived."
                    onPress={() => void removeExercise(id, ex.name)}
                  />
                )}
              </Group>
            </Section>
          }
        />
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
          <Segmented
            options={[
              { value: 'e1rm', label: 'Est. 1RM' },
              { value: 'top', label: 'Top set' },
              { value: 'volume', label: 'Volume' },
              { value: 'reps', label: 'Reps' },
            ]}
            value={metric}
            onChange={setMetric}
          />
          <Card>
            <LineChart
              series={[{ points: series, color: c.accent, name: metric }]}
              height={200}
              formatX={(x) => new Date(x).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              formatTooltip={(p) => `${trimNumber(p.y ?? 0, 1)} ${metric === 'reps' ? 'reps' : u} · ${new Date(p.x).toLocaleDateString()}`}
              emptyText="Log this exercise twice to see a trend"
            />
            <Text variant="caption" tone="faint" style={{ marginTop: space.sm }}>
              {metric === 'e1rm'
                ? 'Estimated 1RM (Epley, adjusted for reps in reserve) — an estimate, not a tested max.'
                : metric === 'volume'
                  ? 'Working-set volume (load × reps) per session.'
                  : metric === 'top'
                    ? 'Heaviest working set per session.'
                    : 'Total working reps per session.'}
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
              <ListRow key={k} icon="trophy-outline" iconColor={c.gold} title={PR_LABELS[k]} subtitle={formatDay(dayKey(r.achieved_at), 'short')} value={prValueText(r, prefs.unit_weight, prefs.unit_distance)} />
            ))}
          </Group>
        ) : (
          <EmptyState icon="trophy-outline" title="No records yet" message="Personal records are detected automatically from your second session onward." />
        ))}
      <View style={{ height: space.xl }} />
    </Screen>
  );
}
