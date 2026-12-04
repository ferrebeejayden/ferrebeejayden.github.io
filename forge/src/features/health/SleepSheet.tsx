import { useState } from 'react';
import { View } from 'react-native';

import { formatMinutes, today, type DayKey } from '@/core/dates';
import { atMinutes, minutesOfDay, nightFromClock, sleepDateFor, sleepDurationMin } from '@/core/health/sleep';
import { isDeviceSource } from '@/core/health/source';
import { deleteSleep, logSleep, updateSleep, validateSleep, type SleepRecord } from '@/db/repos/health';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { ClockField, DayStepper, Note, RatingRow, SourceBadge } from './ui';

/**
 * Log or edit a night or a nap. A night is filed under the wake-up date (bedtime after wake time
 * means the previous evening); a nap is a same-day block under 4 hours and is kept out of the
 * night's total.
 */
export function SleepSheet({ visible, onClose, record, date, nap }: { visible: boolean; onClose: () => void; record?: SleepRecord | null; date?: DayKey; nap?: boolean }) {
  return visible ? <SleepForm onClose={onClose} record={record ?? null} initialDate={date ?? today()} initialNap={record ? record.is_nap === 1 : !!nap} /> : null;
}

/** Bed/wake for a nap: both on `date`; end before start is an error, not the previous evening. */
function napFromClock(date: DayKey, startMin: number, endMin: number) {
  const bedAt = atMinutes(date, startMin);
  const wakeAt = atMinutes(date, endMin);
  return { bedAt, wakeAt, durationMin: wakeAt > bedAt ? sleepDurationMin(bedAt, wakeAt) : 0 };
}

function SleepForm({ onClose, record, initialDate, initialNap }: { onClose: () => void; record: SleepRecord | null; initialDate: DayKey; initialNap: boolean }) {
  const imported = !!record && isDeviceSource(record.source);
  const [isNap, setIsNap] = useState(initialNap);
  const [date, setDate] = useState<DayKey>(record?.wake_at ? sleepDateFor(record.wake_at) : (record?.date ?? initialDate));
  const [bed, setBed] = useState(record?.bed_at != null ? minutesOfDay(record.bed_at) : initialNap ? 13 * 60 + 30 : 23 * 60);
  const [wake, setWake] = useState(record?.wake_at != null ? minutesOfDay(record.wake_at) : initialNap ? 14 * 60 : 7 * 60);
  const [quality, setQuality] = useState<number | null>(record?.quality ?? null);
  const [awakenings, setAwakenings] = useState(record?.awakenings ?? 0);
  const [notes, setNotes] = useState(record?.notes ?? '');
  const night = isNap ? napFromClock(date, bed, wake) : nightFromClock(date, bed, wake);
  const err = imported ? null : isNap && !(night.wakeAt > night.bedAt) ? 'End time must be after start time.' : validateSleep({ ...night, isNap });
  const switchKind = (nap: boolean) => {
    setIsNap(nap);
    if (!record) {
      setBed(nap ? 13 * 60 + 30 : 23 * 60);
      setWake(nap ? 14 * 60 : 7 * 60);
    }
  };

  const save = () => {
    try {
      if (record) updateSleep(record.id, imported ? { quality, notes, isNap } : { ...night, quality, awakenings, notes, isNap });
      else logSleep({ ...night, quality, awakenings, notes, isNap });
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
      title={record ? (isNap ? 'Edit nap' : 'Edit sleep') : isNap ? 'Log nap' : 'Log sleep'}
      footer={
        <Row gap={space.sm}>
          {record && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      <Segmented
        options={[
          { value: 'night', label: 'Night sleep' },
          { value: 'nap', label: 'Nap' },
        ]}
        value={isNap ? 'nap' : 'night'}
        onChange={(v) => switchKind(v === 'nap')}
      />
      {record && (
        <Row gap={space.sm}>
          <SourceBadge source={record.source} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {imported ? 'Times come from your device. You can add a rating and notes, or mark it as a nap.' : 'You can change anything here.'}
          </Text>
        </Row>
      )}
      {!imported && (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              {isNap ? 'Date' : 'Woke up on'}
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <ClockField label={isNap ? 'Fell asleep' : 'Bedtime'} minutes={bed} onChange={setBed} hint={isNap ? undefined : bed >= wake ? 'The evening before' : 'Same day'} />
          <ClockField label={isNap ? 'Woke up' : 'Wake time'} minutes={wake} onChange={setWake} />
          <Row justify="space-between" accessibilityLiveRegion="polite">
            <Text variant="bodyStrong">{isNap ? 'Nap length' : 'Time asleep'}</Text>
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
      {!imported && !isNap && (
        <Row justify="space-between">
          <Text variant="bodyStrong">Times woken up</Text>
          <Stepper value={awakenings} onChange={setAwakenings} min={0} max={30} label="Times woken up" />
        </Row>
      )}
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Caffeine late, noisy room, …" multiline />
      <Note>{isNap ? 'Naps are shown separately and are not added to the night’s total.' : 'Duration is the time between bedtime and wake time (clock changes are handled), so it includes time spent awake in bed.'}</Note>
    </Sheet>
  );
}
