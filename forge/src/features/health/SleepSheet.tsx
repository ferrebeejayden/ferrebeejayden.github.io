import { useState } from 'react';
import { View } from 'react-native';

import { formatMinutes, today, type DayKey } from '@/core/dates';
import { minutesOfDay, nightFromClock, sleepDateFor } from '@/core/health/sleep';
import { deleteSleep, logSleep, updateSleep, validateSleep, type SleepRecord } from '@/db/repos/health';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { ClockField, DayStepper, Note, RatingRow, SourceBadge } from './ui';

/** Log or edit a night. The night is filed under the wake-up date; bedtime after wake time means the previous evening. */
export function SleepSheet({ visible, onClose, record, date }: { visible: boolean; onClose: () => void; record?: SleepRecord | null; date?: DayKey }) {
  return visible ? <SleepForm onClose={onClose} record={record ?? null} initialDate={date ?? today()} /> : null;
}

function SleepForm({ onClose, record, initialDate }: { onClose: () => void; record: SleepRecord | null; initialDate: DayKey }) {
  const imported = !!record && record.source !== 'manual';
  const [date, setDate] = useState<DayKey>(record?.wake_at ? sleepDateFor(record.wake_at) : (record?.date ?? initialDate));
  const [bed, setBed] = useState(record?.bed_at != null ? minutesOfDay(record.bed_at) : 23 * 60);
  const [wake, setWake] = useState(record?.wake_at != null ? minutesOfDay(record.wake_at) : 7 * 60);
  const [quality, setQuality] = useState<number | null>(record?.quality ?? null);
  const [awakenings, setAwakenings] = useState(record?.awakenings ?? 0);
  const [notes, setNotes] = useState(record?.notes ?? '');
  const night = nightFromClock(date, bed, wake);
  const err = imported ? null : validateSleep(night);

  const save = () => {
    try {
      if (record) updateSleep(record.id, imported ? { quality, notes } : { ...night, quality, awakenings, notes });
      else logSleep({ ...night, quality, awakenings, notes });
      haptic('success');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const remove = async () => {
    if (!record) return;
    const ok = await confirm({ title: 'Delete this night?', message: imported ? 'It will not be imported again on the next sync.' : undefined, confirm: 'Delete', destructive: true });
    if (!ok) return;
    deleteSleep(record.id);
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={record ? 'Edit sleep' : 'Log sleep'}
      footer={
        <Row gap={space.sm}>
          {record && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      {imported ? (
        <Row gap={space.sm}>
          <SourceBadge source={record!.source} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            Times come from your device. You can add a rating and notes.
          </Text>
        </Row>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Woke up on
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <ClockField label="Bedtime" minutes={bed} onChange={setBed} hint={bed >= wake ? 'The evening before' : 'Same day'} />
          <ClockField label="Wake time" minutes={wake} onChange={setWake} />
          <Row justify="space-between" accessibilityLiveRegion="polite">
            <Text variant="bodyStrong">Time asleep</Text>
            <Text variant="h3" tabular tone={err ? 'danger' : 'default'}>
              {formatMinutes(night.durationMin)}
            </Text>
          </Row>
          {err && (
            <Text variant="small" tone="danger">
              {err}
            </Text>
          )}
        </>
      )}
      <RatingRow label="How well did you sleep?" value={quality} onChange={setQuality} low="Poorly" high="Great" icon="moon-outline" />
      {!imported && (
        <Row justify="space-between">
          <Text variant="bodyStrong">Times woken up</Text>
          <Stepper value={awakenings} onChange={setAwakenings} min={0} max={30} label="Times woken up" />
        </Row>
      )}
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Caffeine late, noisy room, …" multiline />
      <Note>Duration is the time between bedtime and wake time, so it includes time spent awake in bed.</Note>
    </Sheet>
  );
}
