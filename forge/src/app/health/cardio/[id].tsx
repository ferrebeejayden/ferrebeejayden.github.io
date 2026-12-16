import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { formatMinutes, today, type DayKey } from '@/core/dates';
import { CARDIO_ACTIVITIES, CARDIO_LABELS, DISTANCE_ACTIVITIES, INCLINE_ACTIVITIES, PACE_ACTIVITIES, speedKmh } from '@/core/health/cardio';
import { isDeviceSource } from '@/core/health/source';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { fromM, toM, trimNumber } from '@/core/units';
import { deleteCardio, estimateKcalFor, getCardio, saveCardio, validateCardio, type CardioInput, type CardioSession } from '@/db/repos/health';
import { paceOrSpeed } from '@/features/health/format';
import { ClockField, DayStepper, Note, SourceBadge } from '@/features/health/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { exportWorkout } from '@/services/health';
import { confirm, NumberField, Stepper, TextField, toast } from '@/ui/inputs';
import { EmptyState, Screen } from '@/ui/layout';
import { Button, Card, Chip, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

export default function CardioEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const existing = useMemo(() => (isNew ? null : getCardio(id)), [id, isNew]);
  if (!isNew && !existing)
    return (
      <Screen title="Cardio" back>
        <EmptyState icon="bicycle-outline" title="Session not found" message="It may have been deleted." action="Back" onAction={() => router.back()} />
      </Screen>
    );
  return <CardioForm existing={existing} />;
}

function CardioForm({ existing }: { existing: CardioSession | null }) {
  const prefs = usePrefs();
  const u = prefs.unit_distance;
  const imported = !!existing && isDeviceSource(existing.source);
  const now = new Date();
  const [activity, setActivity] = useState(existing?.activity ?? 'walking');
  const [date, setDate] = useState<DayKey>(existing ? existing.date : today());
  const [start, setStart] = useState(existing ? minutesOfDay(existing.started_at) : Math.max(0, now.getHours() * 60 + now.getMinutes() - 30));
  const [minutes, setMinutes] = useState<number | null>(existing ? Math.round((existing.duration_sec / 60) * 10) / 10 : 30);
  const [dist, setDist] = useState<number | null>(existing?.distance_m ? Number(fromM(existing.distance_m, u).toFixed(2)) : null);
  const [incline, setIncline] = useState<number | null>(existing?.incline_pct ?? null);
  const [avgHr, setAvgHr] = useState<number | null>(existing?.avg_hr ?? null);
  const [maxHr, setMaxHr] = useState<number | null>(existing?.max_hr ?? null);
  const [rpe, setRpe] = useState(existing?.rpe ?? 0);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [kcal, setKcal] = useState<number | null>(existing && existing.kcal_estimated === 0 ? existing.kcal : null);

  const showDist = DISTANCE_ACTIVITIES.has(activity);
  const showIncline = INCLINE_ACTIVITIES.has(activity);
  const startedAt = existing && (imported || (date === existing.date && start === minutesOfDay(existing.started_at))) ? existing.started_at : atMinutes(date, start);
  const input: CardioInput = {
    activity,
    startedAt,
    durationSec: Math.round((minutes ?? 0) * 60),
    distanceM: showDist && dist ? toM(dist, u) : null,
    inclinePct: showIncline ? incline : null,
    avgHr,
    maxHr,
    rpe: rpe || null,
    notes,
    kcal,
  };
  const err = imported ? null : validateCardio(input);
  const est = !err && input.durationSec > 0 ? estimateKcalFor(input) : null;
  const ps = input.distanceM ? paceOrSpeed(activity, input.distanceM, input.durationSec, speedKmh(input.distanceM, input.durationSec), u) : null;

  const save = () => {
    try {
      const sid = saveCardio(imported ? { ...input, activity: existing!.activity } : input, existing?.id);
      if (!existing) void exportWorkout({ activity, start: startedAt, end: startedAt + input.durationSec * 1000, distanceM: input.distanceM, kcal: kcal ?? est?.kcal ?? null, avgHr, maxHr }, sid);
      haptic('success');
      router.back();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const remove = async () => {
    if (!existing) return;
    if (!(await confirm({ title: 'Delete this session?', message: imported ? 'It will not be imported again on the next sync.' : undefined, confirm: 'Delete', destructive: true }))) return;
    deleteCardio(existing.id);
    router.back();
  };

  return (
    <Screen
      title={existing ? (CARDIO_LABELS[existing.activity] ?? 'Cardio') : 'Log cardio'}
      back
      footer={
        <Row gap={space.sm}>
          {existing && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      {imported ? (
        <Card style={{ gap: space.sm }}>
          <SourceBadge source={existing!.source} />
          <Text variant="small" tone="muted" tabular>
            {formatMinutes(existing!.duration_sec / 60)}
            {existing!.distance_m ? ` · ${trimNumber(fromM(existing!.distance_m, u), 2)} ${u}` : ''}
            {existing!.avg_hr ? ` · ${Math.round(existing!.avg_hr)} bpm avg` : ''}
            {existing!.kcal != null ? ` · ${existing!.kcal} kcal${existing!.kcal_estimated ? ' (est.)' : ''}` : ''}
          </Text>
          <Text variant="caption" tone="faint">
            Imported from your device. You can add effort and notes; delete it here to hide it from Forge.
          </Text>
        </Card>
      ) : (
        <>
          {existing && <SourceBadge source={existing.source} />}
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Activity
            </Text>
            <Row gap={6} wrap>
              {CARDIO_ACTIVITIES.map((a) => (
                <Chip key={a} label={CARDIO_LABELS[a] ?? a} selected={activity === a} onPress={() => setActivity(a)} style={{ minHeight: touch.min }} />
              ))}
            </Row>
          </View>
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Date
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <ClockField label="Start time" minutes={start} onChange={setStart} />
          <Row gap={space.sm} align="flex-start">
            <NumberField containerStyle={{ flex: 1 }} label="Duration" value={minutes} onChangeValue={setMinutes} decimals={1} plausible="workoutDurationSec" toBase={(v) => v * 60} suffix="min" keyboardType="decimal-pad" />
            {showDist && <NumberField containerStyle={{ flex: 1 }} label="Distance" value={dist} onChangeValue={setDist} decimals={2} suffix={u} keyboardType="decimal-pad" placeholder="Optional" />}
          </Row>
          {showIncline && (
            <NumberField label="Incline" value={incline} onChangeValue={setIncline} decimals={1} suffix="%" keyboardType="decimal-pad" placeholder="Optional" hint="Treadmill grade; improves the calorie estimate" />
          )}
          {ps && (
            <Text variant="small" tone="muted" tabular>
              {PACE_ACTIVITIES.has(activity) ? 'Pace' : 'Speed'} {ps}
            </Text>
          )}
          <Row gap={space.sm} align="flex-start">
            <NumberField containerStyle={{ flex: 1 }} label="Avg heart rate" plausible="heartRateBpm" value={avgHr} onChangeValue={setAvgHr} decimals={0} suffix="bpm" keyboardType="number-pad" inputMode="numeric" placeholder="Optional" />
            <NumberField containerStyle={{ flex: 1 }} label="Max heart rate" plausible="heartRateBpm" value={maxHr} onChangeValue={setMaxHr} decimals={0} suffix="bpm" keyboardType="number-pad" inputMode="numeric" placeholder="Optional" />
          </Row>
        </>
      )}
      <Row justify="space-between">
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Effort (RPE)</Text>
          <Text variant="small" tone="muted">
            1 = very easy, 10 = maximal
          </Text>
        </View>
        <Stepper value={rpe} onChange={setRpe} min={0} max={10} format={(v) => (v ? String(v) : '—')} label="Effort, rate of perceived exertion" />
      </Row>
      {!imported && (
        <Card style={{ gap: space.sm }}>
          <NumberField
            label="Calories (optional)"
            plausible="activityKcal"
            value={kcal}
            onChangeValue={setKcal}
            decimals={0}
            suffix="kcal"
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder={est ? String(est.kcal) : ''}
            hint="From your watch or machine. Leave empty to use Forge’s estimate."
          />
          {kcal == null && est && (
            <Text variant="small" tone="muted" tabular accessibilityLiveRegion="polite">
              Estimate: about {est.kcal} kcal above resting (est.){est.assumedWeight ? ' — assumes 70 kg; log your weight for a better estimate' : ''}.
            </Text>
          )}
        </Card>
      )}
      <TextField label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Route, intervals, how it felt…" />
      {err && (
        <Text variant="small" tone="danger">
          {err}
        </Text>
      )}
      <Note>Calorie estimates use standard MET and ACSM walking/running equations. They are approximate.</Note>
    </Screen>
  );
}
