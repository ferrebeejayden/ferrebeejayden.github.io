import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatMinutes, today, type DayKey } from '@/core/dates';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';
import { deleteCheckin, getCheckin, listCheckins, saveCheckin, type RecoveryCheckin } from '@/db/repos/health';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { longDate } from '@/features/health/format';
import { ReadinessCard, readinessBand, useReadiness } from '@/features/health/ReadinessCard';
import { DayStepper, Note, RatingRow } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { HBars } from '@/ui/charts';
import { confirm, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Button, Card, Chip, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

const COMPONENT_LABELS: Record<string, string> = {
  sleep: 'Sleep duration',
  sleep_quality: 'Sleep quality',
  soreness: 'Soreness',
  stress: 'Stress',
  energy: 'Energy',
  motivation: 'Motivation',
  hrv: 'HRV vs baseline',
  rhr: 'Resting HR vs baseline',
  load: 'Training load',
};

export default function RecoveryScreen() {
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const checkin = useLive(() => getCheckin(date), [date], ['recovery_checkins']);
  const history = useLive(() => listCheckins(addDays(t, -29), t), [t], ['recovery_checkins']);
  const [editing, setEditing] = useState(false);
  const showForm = !checkin || editing;

  return (
    <Screen title="Recovery" back>
      <DayStepper
        date={date}
        onChange={(d) => {
          setDate(d);
          setEditing(false);
        }}
      />
      {showForm ? (
        <CheckinForm key={`${date}:${checkin?.id ?? 'new'}`} date={date} checkin={checkin} onDone={() => setEditing(false)} />
      ) : (
        <>
          <ReadinessCard date={date} showCta={false} maxReasons={8} />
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
      <Section title="Recent check-ins">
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
            <ListRow title="No check-ins yet" subtitle="A daily check-in takes about 20 seconds" />
          )}
        </Group>
      </Section>
      <Note icon="medkit-outline">Readiness is an estimate to help plan training — not a medical assessment. If you feel unwell, have chest pain, or symptoms that persist, rest and talk to a health professional.</Note>
    </Screen>
  );
}

function CheckinForm({ date, checkin, onDone }: { date: DayKey; checkin: RecoveryCheckin | null; onDone: () => void }) {
  const { c } = useTheme();
  const colors = useMuscleColors();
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
      <View style={{ gap: 2 }}>
        <Text variant="h3">{date === today() ? 'How are you today?' : `Check-in for ${longDate(date)}`}</Text>
        <Text variant="small" tone="muted">
          Answer what you like — skipped questions are left out of the score.
        </Text>
      </View>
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

function Breakdown({ date }: { date: DayKey }) {
  const r = useReadiness(date);
  const s = r.signals;
  const rows: { title: string; value: string; sub?: string }[] = [];
  rows.push({ title: 'Last night’s sleep', value: s.sleepMin == null ? 'Not logged' : formatMinutes(s.sleepMin) });
  if (s.restingHr != null)
    rows.push({ title: 'Resting heart rate', value: `${Math.round(s.restingHr)} bpm`, sub: s.restingHrBaseline ? `Your 30-day baseline: ${Math.round(s.restingHrBaseline)} bpm` : 'Baseline needs about 5 days of data' });
  if (s.hrvMs != null) rows.push({ title: 'HRV', value: `${Math.round(s.hrvMs)} ms`, sub: s.hrvBaseline ? `Your 30-day baseline: ${Math.round(s.hrvBaseline)} ms` : 'Baseline needs about 5 days of data' });
  rows.push({ title: 'Training load', value: `${s.recentHardSets} hard sets`, sub: s.loadRatio != null ? `Last 3 days vs your usual: ×${s.loadRatio.toFixed(2)}` : 'Not enough training history for a comparison yet' });
  return (
    <Section title="What went into it" hint="Each signal is compared with your own recent data.">
      <Group>
        {rows.map((x) => (
          <ListRow key={x.title} title={x.title} subtitle={x.sub} value={x.value} />
        ))}
      </Group>
      {r.components.length > 0 && (
        <Card style={{ gap: space.sm }}>
          <Text variant="overline" tone="muted">
            Component scores (0–100)
          </Text>
          <HBars rows={r.components.map((c) => ({ label: COMPONENT_LABELS[c.key] ?? c.key, value: Math.round(c.score * 100) }))} max={100} />
          <Text variant="caption" tone="faint">
            Higher is better for every component. Sleep duration carries the most weight.
          </Text>
        </Card>
      )}
    </Section>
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
