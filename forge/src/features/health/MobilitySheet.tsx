/** Log or edit a mobility, stretching or yoga session (HH-17). */
import { useState } from 'react';
import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { MOBILITY_ACTIVITIES, MOBILITY_LABELS, type MobilityActivity } from '@/core/health/mobility';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { isDeviceSource } from '@/core/health/source';
import { deleteCardio, saveMobility, type CardioSession } from '@/db/repos/health';
import { DayStepper, Note, SourceBadge } from '@/features/health/ui';
import { haptic } from '@/services/haptics';
import { confirm, NumberField, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Button, Chip, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const PRESETS = [10, 15, 20, 30, 45];

export function MobilitySheet({ visible, entry, onClose }: { visible: boolean; entry?: CardioSession | null; onClose: () => void }) {
  if (!visible) return null;
  return <Form entry={entry ?? null} onClose={onClose} />;
}

function Form({ entry, onClose }: { entry: CardioSession | null; onClose: () => void }) {
  const imported = !!entry && isDeviceSource(entry.source);
  const [activity, setActivity] = useState<MobilityActivity>((entry?.activity as MobilityActivity) ?? 'stretching');
  const [minutes, setMinutes] = useState<number | null>(entry ? Math.round(entry.duration_sec / 60) : 15);
  const [date, setDate] = useState<DayKey>(entry?.date ?? today());
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    // Keep an edited session's time of day; a new one today ends now (never before midnight);
    // a new one on another day is placed at 6 PM.
    const startedAt =
      entry && date === entry.date
        ? entry.started_at
        : entry
          ? atMinutes(date, minutesOfDay(entry.started_at))
          : date === today()
            ? Math.max(atMinutes(date, 0), Date.now() - (minutes ?? 0) * 60000)
            : atMinutes(date, 18 * 60);
    try {
      saveMobility({ activity, durationMin: minutes ?? 0, startedAt, notes }, entry?.id);
      haptic('success');
      toast(entry ? 'Saved' : `${MOBILITY_LABELS[activity]} logged`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const remove = async () => {
    if (!entry || !(await confirm({ title: 'Delete this session?', confirm: 'Delete', destructive: true }))) return;
    deleteCardio(entry.id);
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={entry ? `Edit ${MOBILITY_LABELS[activity].toLowerCase()}` : 'Log mobility'}
      footer={
        <Row gap={space.sm}>
          {entry && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      {entry && <SourceBadge source={entry.source} />}
      {!imported && (
        <>
          <Segmented options={MOBILITY_ACTIVITIES.map((a) => ({ value: a, label: MOBILITY_LABELS[a] }))} value={activity} onChange={setActivity} />
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Date
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <NumberField
            label="Minutes"
            value={minutes}
            onChangeValue={(v) => {
              setMinutes(v);
              setError(null);
            }}
            decimals={0}
            keyboardType="number-pad"
            inputMode="numeric"
            suffix="min"
            error={error ?? undefined}
          />
          <Row gap={space.xs} wrap>
            {PRESETS.map((m) => (
              <Chip key={m} label={`${m} min`} selected={minutes === m} onPress={() => setMinutes(m)} />
            ))}
          </Row>
        </>
      )}
      <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Hips and hamstrings, a 20-minute flow…" multiline />
      <Note>Not counted as cardio, calories or a workout day.</Note>
    </Sheet>
  );
}
