import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatMinutes, today, type DayKey } from '@/core/dates';
import { GAP_TEXT, type ReadinessComponentKey } from '@/core/health/readiness';
import { sourcesSummary } from '@/core/health/source';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { deleteCheckin, getCheckin, listCheckins, saveCheckin, setReadinessHoldsProgression, type RecoveryCheckin } from '@/db/repos/health';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { useMetricColors } from '@/features/health/dashboard';
import { longDate } from '@/features/health/format';
import { ReadinessCard, readinessBand, useReadiness } from '@/features/health/ReadinessCard';
import { HeartSheet } from '@/features/health/HeartSheet';
import { useHealthPrefs } from '@/features/health/healthPrefs';
import { DayStepper, Note, RatingRow, SourceBadge } from '@/features/health/ui';
import { DetailSplit, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { HBars } from '@/ui/charts';
import { confirm, SwitchRow, TextField, toast } from '@/ui/inputs';
import { IconTile } from '@/ui/components';
import { Group, ListRow, Screen } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Button, Card, Chip, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

export default function RecoveryScreen() {
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const checkin = useLive(() => getCheckin(date), [date], ['recovery_checkins']);
  const history = useLive(() => listCheckins(addDays(t, -29), t), [t], ['recovery_checkins']);
  const [editing, setEditing] = useState(false);
  const showForm = !checkin || editing;

  return (
    <Screen title="Recovery" subtitle="Daily check-in and readiness" back width="default">
      <DayStepper
        date={date}
        onChange={(d) => {
          setDate(d);
          setEditing(false);
        }}
      />
      <DetailSplit
        main={
          <>
            {showForm ? (
              <CheckinForm key={`${date}:${checkin?.id ?? 'new'}`} date={date} checkin={checkin} onDone={() => setEditing(false)} />
            ) : (
              <>
                <ReadinessCard hero date={date} showCta={false} maxReasons={8} />
                <Row gap={space.sm}>
                  <Button title="Edit check-in" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setEditing(true)} />
                  <Button
                    title="Delete"
                    icon="trash-outline"
                    variant="ghost"
                    onPress={async () => {
                      if (await confirm({ title: 'Delete this check-in?', confirm: 'Delete', destructive: true })) deleteCheckin(date);
                    }}
                  />
                </Row>
              </>
            )}
            <Breakdown date={date} />
          </>
        }
        side={
          <>
            <InfoSection title="Recent check-ins">
              <Group>
                {history.length ? (
                  history.map((h) => (
                    <HistoryRow
                      key={h.id}
                      h={h}
                      onPress={() => {
                        setDate(h.date);
                        setEditing(false);
                      }}
                    />
                  ))
                ) : (
                  <ListRow title="No check-ins yet" subtitle="A daily check-in takes about 20 seconds" icon="calendar-outline" />
                )}
              </Group>
            </InfoSection>
            <ReadinessSetting />
            <Note icon="medkit-outline">
              Readiness is an estimate to help plan training, not a medical assessment. If you feel unwell, have chest pain, or symptoms that persist, rest and talk to a health professional.
            </Note>
          </>
        }
      />
    </Screen>
  );
}

/** The opt-in that lets a low readiness hold progression (off by default: a suggestion only). */
function ReadinessSetting() {
  const holds = useHealthPrefs().display.readinessHoldsProgression;
  return (
    <InfoSection title="Workouts">
      <Card padded={false}>
        <SwitchRow
          icon="barbell-outline"
          label="Let readiness hold progression"
          hint={
            holds
              ? 'On: when readiness is under 40, suggested weights and reps stay at last time’s instead of going up. You can still change any set.'
              : 'Off: readiness is only a suggestion. Your workout numbers never change because of it.'
          }
          value={holds}
          onChange={(v) => {
            setReadinessHoldsProgression(v);
            toast(v ? 'Low readiness will hold progression' : 'Readiness is a suggestion only');
          }}
        />
      </Card>
    </InfoSection>
  );
}

function CheckinForm({ date, checkin, onDone }: { date: DayKey; checkin: RecoveryCheckin | null; onDone: () => void }) {
  const { c } = useTheme();
  const colors = useMuscleColors();
  const recoveryColor = useMetricColors().recovery;
  const [sleepQuality, setSleepQuality] = useState<number | null>(checkin?.sleep_quality ?? null);
  const [soreness, setSoreness] = useState<number | null>(checkin?.soreness ?? null);
  const [stress, setStress] = useState<number | null>(checkin?.stress ?? null);
  const [energy, setEnergy] = useState<number | null>(checkin?.energy ?? null);
  const [motivation, setMotivation] = useState<number | null>(checkin?.motivation ?? null);
  const [sore, setSore] = useState<MuscleId[]>(checkin?.sore_muscles ?? []);
  const [list, setList] = useState(false);
  const [notes, setNotes] = useState(checkin?.notes ?? '');
  const toggle = (m: MuscleId) => setSore((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]));
  const any = [sleepQuality, soreness, stress, energy, motivation].some((v) => v != null) || sore.length > 0;

  const save = () => {
    const r = saveCheckin(date, { sleepQuality, soreness, stress, energy, motivation, soreMuscles: sore, notes });
    haptic('success');
    toast(r.score != null ? `Readiness ${r.score}` : 'Check-in saved');
    onDone();
  };

  return (
    <Card style={{ gap: space.lg }}>
      <Row gap={space.md} align="flex-start">
        <IconTile icon="clipboard-outline" color={recoveryColor} size={40} iconSize={20} />
        <View style={{ gap: 2, flex: 1 }}>
          <Text variant="h3">{date === today() ? 'How are you today?' : `Check-in for ${longDate(date)}`}</Text>
          <Text variant="small" tone="muted">
            Answer what you like. Skipped questions are left out of the score.
          </Text>
        </View>
      </Row>
      <RatingRow label="Sleep quality" value={sleepQuality} onChange={setSleepQuality} low="Poor" high="Great" icon="moon-outline" />
      <RatingRow label="Muscle soreness" value={soreness} onChange={setSoreness} low="None" high="Very sore" icon="body-outline" />
      <RatingRow label="Stress" value={stress} onChange={setStress} low="Low" high="High" icon="cloud-outline" />
      <RatingRow label="Energy" value={energy} onChange={setEnergy} low="Drained" high="Great" icon="flash-outline" />
      <RatingRow label="Motivation to train" value={motivation} onChange={setMotivation} low="Low" high="High" icon="flame-outline" />

      <View style={{ gap: space.sm }}>
        <Row justify="space-between">
          <Text variant="smallStrong">Where are you sore?</Text>
          <Button title={list ? 'Show body map' : 'Show as list'} variant="ghost" onPress={() => setList(!list)} />
        </Row>
        {list ? (
          <Row gap={6} wrap>
            {MUSCLES.map((m) => (
              <Chip key={m} label={MUSCLE_LABELS[m]} selected={sore.includes(m)} onPress={() => toggle(m)} style={{ minHeight: touch.min }} />
            ))}
          </Row>
        ) : (
          <>
            <View style={{ alignItems: 'center' }}>
              <MuscleMap
                primary={sore}
                width={300}
                colors={{ ...colors, accent: c.danger }}
                onPressMuscle={toggle}
                accessibilityLabel={`Body map. Sore: ${sore.map((m) => MUSCLE_LABELS[m]).join(', ') || 'none'}. Use the list view to select muscles with a screen reader.`}
              />
            </View>
            <Text variant="caption" tone="faint" center>
              Tap a muscle to mark it sore; tap again to clear.
            </Text>
          </>
        )}
        {sore.length > 0 && (
          <Row gap={6} wrap>
            {sore.map((m) => (
              <Chip key={m} label={`${MUSCLE_LABELS[m]}  ✕`} accessibilityLabel={`Remove ${MUSCLE_LABELS[m]}`} selected onPress={() => toggle(m)} style={{ minHeight: touch.min }} />
            ))}
          </Row>
        )}
      </View>
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Anything worth remembering" multiline />
      <Row gap={space.sm}>
        {checkin && <Button title="Cancel" variant="secondary" onPress={onDone} />}
        <Button title="Save check-in" icon="checkmark" style={{ flex: 1 }} disabled={!any} onPress={save} />
      </Row>
    </Card>
  );
}

/** Fits the bar chart's label column; the full names are in the rows above. */
const SHORT_LABELS: Record<ReadinessComponentKey, string> = {
  sleep: 'Sleep',
  sleep_quality: 'Sleep quality',
  soreness: 'Soreness',
  stress: 'Stress',
  energy: 'Energy',
  motivation: 'Motivation',
  hrv: 'HRV',
  rhr: 'Resting HR',
  load: 'Training load',
};

function Breakdown({ date }: { date: DayKey }) {
  const r = useReadiness(date);
  const color = useMetricColors().recovery;
  const [heart, setHeart] = useState(false);
  const s = r.signals;
  const needed = r.gaps.filter((g) => g === 'checkin' || g === 'sleep' || g === 'sleep_history').map((g) => GAP_TEXT[g].title.charAt(0).toLowerCase() + GAP_TEXT[g].title.slice(1));
  const sleepSrc = s.sleepSources.length ? s.sleepSources : [];
  const baselineSub = (v: number | null, days: number, unit: string, from: DayKey | null) =>
    [
      from && from !== date ? `${from === addDays(date, -1) ? 'Previous day’s reading' : `Reading from ${longDate(from)}`}` : null,
      v ? `30-day baseline ${Math.round(v)} ${unit}` : `Baseline needs readings on 5 of the last 30 days (${days} so far)`,
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <InfoSection title="What went into it" topic="recovery" hint="Each signal is compared with your own recent data. Tap a row to add or change it.">
      <Group>
        <ListRow
          title="Last night’s sleep"
          subtitle={s.sleepMin == null ? 'Not logged' : `${s.sleepNights7} of the last 7 nights logged`}
          value={s.sleepMin == null ? undefined : formatMinutes(s.sleepMin)}
          right={sleepSrc.length ? <SourceBadge hideManual source={sleepSrc[0]} /> : undefined}
          onPress={() => router.push('/health/sleep')}
          accessibilityLabel={`Last night’s sleep, ${s.sleepMin == null ? 'not logged' : `${formatMinutes(s.sleepMin)}, source ${sourcesSummary(sleepSrc).join(' and ')}`}`}
        />
        <ListRow
          title="Resting HR"
          subtitle={s.restingHr == null ? 'Not logged — optional' : baselineSub(s.restingHrBaseline, s.restingHrDays, 'bpm', s.restingHrDate)}
          value={s.restingHr == null ? 'Add' : `${Math.round(s.restingHr)} bpm`}
          right={s.restingHrSource ? <SourceBadge hideManual source={s.restingHrSource} /> : undefined}
          onPress={() => setHeart(true)}
          accessibilityLabel={`Resting heart rate, ${s.restingHr == null ? 'not logged, add' : `${Math.round(s.restingHr)} bpm, source ${sourcesSummary([s.restingHrSource]).join('')}`}`}
        />
        <ListRow
          title="HRV"
          subtitle={s.hrvMs == null ? 'Not logged — optional' : baselineSub(s.hrvBaseline, s.hrvDays, 'ms', s.hrvDate)}
          value={s.hrvMs == null ? 'Add' : `${Math.round(s.hrvMs)} ms`}
          right={s.hrvSource ? <SourceBadge hideManual source={s.hrvSource} /> : undefined}
          onPress={() => setHeart(true)}
          accessibilityLabel={`HRV, ${s.hrvMs == null ? 'not logged, add' : `${Math.round(s.hrvMs)} milliseconds, source ${sourcesSummary([s.hrvSource]).join('')}`}`}
        />
        <ListRow
          title="Training load"
          subtitle={s.loadRatio != null ? `Last 3 days vs your usual: ×${s.loadRatio.toFixed(2)}` : 'Not enough training history for a comparison yet'}
          value={`${s.recentHardSets} hard sets`}
        />
      </Group>
      {r.components.length > 0 && (
        <PanelCard title="Component scores" topic="health_heart" icon="pulse-outline" iconColor={color} hint="0–100 for each signal">
          <HBars color={color} rows={r.components.map((c) => ({ label: SHORT_LABELS[c.key] ?? c.key, value: Math.round(c.score * 100) }))} max={100} />
          <Text variant="caption" tone="faint">
            Higher is better for every component. HRV and resting HR are compared with your own baseline; sleep duration carries the most weight.
            {r.score == null ? ` No overall score yet${needed.length ? `: add ${needed.join(' or ')}` : ''}.` : ''}
          </Text>
        </PanelCard>
      )}
      <HeartSheet visible={heart} onClose={() => setHeart(false)} date={date} />
    </InfoSection>
  );
}

function HistoryRow({ h, onPress }: { h: RecoveryCheckin; onPress: () => void }) {
  const { c } = useTheme();
  const band = h.score != null ? readinessBand(h.score, c) : null;
  return (
    <ListRow
      title={longDate(h.date)}
      subtitle={[band?.label, h.sore_muscles.length ? `sore: ${h.sore_muscles.map((m) => MUSCLE_LABELS[m].toLowerCase()).join(', ')}` : null].filter(Boolean).join(' · ') || undefined}
      right={h.score != null ? <Badge label={String(h.score)} tone={h.score >= 60 ? 'accent' : h.score >= 45 ? 'warning' : 'danger'} /> : undefined}
      onPress={onPress}
    />
  );
}
