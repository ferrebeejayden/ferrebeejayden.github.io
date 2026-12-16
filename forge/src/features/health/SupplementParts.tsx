import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { dayKey, hmToMinutes, type DayKey } from '@/core/dates';
import { formatClockMin, toHm } from '@/core/health/time';
import { parseDecimal, trimNumber } from '@/core/units';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { deleteSupplement, deleteSupplementLog, logSupplement, saveSupplement, updateSupplementLog, type Supplement, type SupplementDay, type SupplementLog } from '@/db/repos/health';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Button, Chip, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

import { cancelSupplementReminders, REMINDER_MESSAGES, REMINDERS_SUPPORTED, syncSupplementReminders } from './reminders';
import { ClockField, DayStepper, Note, WeekdayField } from './ui';

export const doseText = (s: Pick<Supplement, 'dose' | 'unit'>) => (s.dose != null ? `${trimNumber(s.dose, 2)}${s.unit ? ` ${s.unit}` : ''}` : (s.unit ?? ''));

/** Today's row: taken / due with take and undo buttons. */
/** `dense`: one-line subtitle without the streak (the Health tab's checklist). */
export function SupplementRow({ item, date, onEdit, dense }: { item: SupplementDay; date: DayKey; onEdit?: () => void; dense?: boolean }) {
  const { c } = useTheme();
  const { supplement: s, taken, due, scheduled, logs, streak } = item;
  const done = taken >= due;
  const last = logs[logs.length - 1];
  // One dose a day reads as its time, then "Taken 08:12"; several read "1 of 2 taken".
  const single = scheduled && due === 1;
  const sub = [
    doseText(s),
    single ? (taken && last ? `Taken ${formatClockMin(minutesOfDay(last.taken_at))}` : null) : scheduled ? `${taken} of ${due} taken` : taken ? `${taken} taken` : 'Not scheduled today',
    s.times.length && !(single && taken) ? s.times.map((t) => formatClockMin(hmToMinutes(t))).join(', ') : null,
    // Non-breaking hyphen and space keep "5-day streak" on one line when the subtitle wraps.
    streak.current > 1 && !dense ? `${streak.current}\u2011day\u00a0streak` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const take = () => {
    logSupplement(s.id, date);
    haptic('success');
  };
  const undo = () => {
    const last = logs[logs.length - 1];
    if (last) deleteSupplementLog(last.id);
  };
  return (
    <Row gap={space.sm} style={{ minHeight: dense ? 52 : 60, paddingHorizontal: space.lg, paddingVertical: dense ? 4 : space.sm, opacity: scheduled || taken ? 1 : 0.6 }}>
      <Pressable
        onPress={onEdit}
        disabled={!onEdit}
        accessibilityRole="button"
        accessibilityLabel={`${s.name}, ${sub}`}
        accessibilityHint={onEdit ? 'Edit supplement' : undefined}
        style={{ flex: 1, minHeight: touch.min, justifyContent: 'center' }}
      >
        <Text variant="bodyStrong" numberOfLines={1}>
          {s.name}
        </Text>
        <Text variant="small" tone="muted" tabular numberOfLines={dense ? 1 : 2}>
          {sub}
        </Text>
      </Pressable>
      {taken > 0 && <IconButton name="arrow-undo-outline" label={`Undo last ${s.name} dose`} bg={c.surface2} onPress={undo} />}
      <IconButton name={done ? 'checkmark' : 'add'} label={done ? `${s.name}: all doses taken, log another` : `Log a ${s.name} dose`} bg={done ? c.accent : c.surface2} color={done ? c.onAccent : c.text} onPress={take} />
    </Row>
  );
}

export function SupplementSheet({ visible, onClose, supplement }: { visible: boolean; onClose: () => void; supplement?: Supplement | null }) {
  return visible ? <SupplementForm onClose={onClose} s={supplement ?? null} /> : null;
}

function SupplementForm({ onClose, s }: { onClose: () => void; s: Supplement | null }) {
  const [name, setName] = useState(s?.name ?? '');
  const [dose, setDose] = useState(s?.dose != null ? trimNumber(s.dose, 3) : '');
  const [unit, setUnit] = useState(s?.unit ?? '');
  const [days, setDays] = useState<number[]>(s?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [times, setTimes] = useState<string[]>(s?.times ?? []);
  const [newTime, setNewTime] = useState(8 * 60);
  const [reminders, setReminders] = useState(s?.reminders ?? false);
  const [active, setActive] = useState(s?.active ?? true);
  const [notes, setNotes] = useState(s?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const doseNum = dose.trim() ? parseDecimal(dose) : null;
  const save = async () => {
    if (dose.trim() && doseNum == null) return setError('Dose must be a number (or leave it empty).');
    try {
      const input = { name, dose: doseNum, unit: unit.trim() || null, days, times, reminders: reminders && times.length > 0, active, notes };
      const id = saveSupplement(input, s?.id);
      onClose();
      const out = await syncSupplementReminders({ ...(s ?? { position: 0, created_at: Date.now() }), ...input, id, name: name.trim(), notes: notes.trim() || null });
      const msg = REMINDER_MESSAGES[out];
      if (msg && out !== 'scheduled') toast(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async () => {
    if (!s) return;
    if (!(await confirm({ title: `Delete “${s.name}”?`, message: 'Its log history will be removed.', confirm: 'Delete', destructive: true }))) return;
    deleteSupplement(s.id);
    void cancelSupplementReminders(s.id);
    onClose();
  };
  const addTime = () => {
    const hm = toHm(newTime);
    if (!times.includes(hm)) setTimes([...times, hm].sort());
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={s ? 'Edit supplement' : 'Add supplement'}
      footer={
        <Row gap={space.sm}>
          {s && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <TextField label="Name" value={name} onChangeText={setName} placeholder="As written on the label" autoFocus={!s} error={error} />
      <Row gap={space.sm} align="flex-start">
        <TextField containerStyle={{ flex: 1 }} label="Dose (optional)" value={dose} onChangeText={setDose} keyboardType="decimal-pad" placeholder="Amount" />
        <TextField containerStyle={{ flex: 1 }} label="Unit" value={unit} onChangeText={setUnit} placeholder="mg, g, IU, capsule…" autoCapitalize="none" />
      </Row>
      <Note>Forge only records what you enter — it doesn’t suggest supplements or doses. Check doses with a pharmacist or doctor.</Note>
      <WeekdayField value={days} onChange={setDays} />
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Times (one dose each) · {times.length ? `${times.length} per day` : 'once a day, any time'}
        </Text>
        {times.length > 0 && (
          <Row gap={6} wrap>
            {times.map((t) => (
              <Chip
                key={t}
                label={`${formatClockMin(hmToMinutes(t))}  ✕`}
                accessibilityLabel={`Remove ${formatClockMin(hmToMinutes(t))}`}
                onPress={() => setTimes(times.filter((x) => x !== t))}
                style={{ minHeight: touch.min }}
              />
            ))}
          </Row>
        )}
        <ClockField label="Add a time" minutes={newTime} onChange={setNewTime} />
        <Button title="Add time" icon="time-outline" variant="secondary" onPress={addTime} />
      </View>
      <View style={{ marginHorizontal: -space.lg }}>
        <SwitchRow
          label="Reminders"
          hint={!REMINDERS_SUPPORTED ? 'Saved. Only the iPhone and Android apps can send them.' : times.length ? 'A notification at each time' : 'Add a time to get reminders'}
          value={reminders && times.length > 0}
          onChange={setReminders}
          icon="notifications-outline"
        />
        {s && <SwitchRow label="Active" hint="Paused supplements are hidden from today" value={active} onChange={setActive} />}
      </View>
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="With food, brand, …" multiline />
    </Sheet>
  );
}

/** Edit or delete one logged dose (time taken and amount). */
export function SupplementLogSheet({ log, supplement, onClose }: { log: SupplementLog | null; supplement: Supplement | null; onClose: () => void }) {
  return log ? <SupplementLogForm key={log.id} log={log} s={supplement} onClose={onClose} /> : null;
}

function SupplementLogForm({ log, s, onClose }: { log: SupplementLog; s: Supplement | null; onClose: () => void }) {
  const [date, setDate] = useState<DayKey>(log.date);
  const [time, setTime] = useState(minutesOfDay(log.taken_at));
  const [dose, setDose] = useState(log.dose != null ? trimNumber(log.dose, 3) : '');
  const [error, setError] = useState<string | null>(null);
  const name = s?.name ?? 'Deleted supplement';
  const save = () => {
    const doseNum = dose.trim() ? parseDecimal(dose) : null;
    if (dose.trim() && doseNum == null) return setError('Dose must be a number (or leave it empty).');
    const at = date === log.date && time === minutesOfDay(log.taken_at) && dayKey(log.taken_at) === log.date ? log.taken_at : atMinutes(date, time);
    try {
      updateSupplementLog(log.id, { at, dose: doseNum });
      haptic('success');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete this ${name} entry?`, confirm: 'Delete', destructive: true }))) return;
    deleteSupplementLog(log.id);
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={`Edit ${name}`}
      footer={
        <Row gap={space.sm}>
          <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Date
        </Text>
        <DayStepper date={date} onChange={setDate} />
      </View>
      <ClockField label="Time taken" minutes={time} onChange={setTime} />
      <TextField
        label="Dose"
        value={dose}
        onChangeText={(t) => {
          setDose(t);
          setError(null);
        }}
        keyboardType="decimal-pad"
        inputMode="decimal"
        suffix={s?.unit ?? undefined}
        placeholder="As taken"
        error={error}
      />
    </Sheet>
  );
}
