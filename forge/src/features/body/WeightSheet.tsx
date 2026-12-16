import { useState } from 'react';
import { View } from 'react-native';

import { dayKey, formatClock, relativeDay, today, type DayKey } from '@/core/dates';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { isDeviceSource } from '@/core/health/source';
import { displayWeight, parseDecimal, parseWeightInput, trimNumber } from '@/core/units';
import { plausibilityNote } from '@/core/validation';
import { BODY_FAT_METHOD_LABELS, BODY_FAT_METHODS, deleteMeasurement, latestMeasurement, logMeasurement, updateMeasurement, validateMeasurement, type Measurement } from '@/db/repos/body';
import { DayStepper, Note, SourceBadge } from '@/features/health/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { exportWeight } from '@/services/health';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Button, Chip, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

type Kind = 'weight' | 'body_fat';

/** Quick weigh-in / body-fat entry, or edit of an existing reading. */
export function WeightSheet({ visible, onClose, entry, kind = 'weight', date }: { visible: boolean; onClose: () => void; entry?: Measurement | null; kind?: Kind; date?: DayKey }) {
  return visible ? <WeightForm onClose={onClose} entry={entry ?? null} initialKind={(entry?.kind as Kind) ?? kind} initialDate={date ?? today()} /> : null;
}

const atFor = (d: DayKey) => (d === today() ? Date.now() : atMinutes(d, 8 * 60));

function WeightForm({ onClose, entry, initialKind, initialDate }: { onClose: () => void; entry: Measurement | null; initialKind: Kind; initialDate: DayKey }) {
  const u = usePrefs().unit_weight;
  const imported = !!entry && isDeviceSource(entry.source);
  const [kind, setKind] = useState<Kind>(initialKind);
  const [date, setDate] = useState<DayKey>(entry?.date ?? initialDate);
  const initialText = entry ? (entry.kind === 'weight' ? displayWeight(entry.value, u, 2) : trimNumber(entry.value, 1)) : '';
  const [text, setText] = useState(initialText);
  const [method, setMethod] = useState<string | null>(entry?.method ?? null);
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const unit = kind === 'weight' ? u : '%';
  // The last reading is the placeholder (not a made-up number), with its date as a hint.
  const [latest] = useState(() => (entry ? null : { weight: latestMeasurement('weight'), body_fat: latestMeasurement('body_fat') }));
  const last = latest?.[kind] ?? null;
  const lastText = last ? (kind === 'weight' ? displayWeight(last.value, u, 1) : trimNumber(last.value, 1)) : null;

  const parse = () => (kind === 'weight' ? parseWeightInput(text, u) : parseDecimal(text));
  const save = () => {
    const changed = text !== initialText;
    const value = changed || !entry ? parse() : entry.value;
    const err = validateMeasurement(kind, value);
    if (err) return setError(err);
    try {
      if (entry) {
        const at = entry.date === date ? entry.measured_at : atMinutes(date, minutesOfDay(entry.measured_at));
        updateMeasurement(entry.id, imported ? { notes: notes.trim() || null } : { value: value!, measured_at: at, method: kind === 'body_fat' ? method : null, notes: notes.trim() || null });
      } else {
        const at = atFor(date);
        const id = logMeasurement({ kind, value: value!, at, method: kind === 'body_fat' ? method : null, notes: notes.trim() || null });
        if (kind === 'weight') void exportWeight(value!, at, id);
        haptic('success');
        toast(`Logged ${kind === 'weight' ? displayWeight(value!, u, 2) : trimNumber(value!, 1)} ${unit}`, { label: 'Undo', onPress: () => deleteMeasurement(id) });
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = async () => {
    if (!entry) return;
    if (!(await confirm({ title: 'Delete this reading?', message: imported ? 'It will not be imported again on the next sync.' : undefined, confirm: 'Delete', destructive: true }))) return;
    deleteMeasurement(entry.id);
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={entry ? (kind === 'weight' ? 'Edit weigh-in' : 'Edit body fat') : 'Log body'}
      footer={
        <Row gap={space.sm}>
          {entry && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />}
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      {!entry && (
        <Segmented
          options={[
            { value: 'weight', label: 'Weight' },
            { value: 'body_fat', label: 'Body fat' },
          ]}
          value={kind}
          onChange={(k) => {
            setKind(k);
            setText('');
            setError(null);
          }}
        />
      )}
      {imported ? (
        <Row gap={space.sm}>
          <SourceBadge source={entry!.source} />
          <Text variant="small" tone="muted" style={{ flex: 1 }} tabular>
            {kind === 'weight' ? `${displayWeight(entry!.value, u, 2)} ${u}` : `${trimNumber(entry!.value, 1)}%`} at {formatClock(entry!.measured_at)} · from your device, so only notes can be edited.
          </Text>
        </Row>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Date
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <TextField
            label={kind === 'weight' ? 'Weight' : 'Body fat'}
            value={text}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            keyboardType="decimal-pad"
            suffix={unit}
            autoFocus={!entry}
            placeholder={lastText ?? '0.0'}
            hint={last && lastText ? `Last: ${lastText} ${unit} · ${relativeDay(last.date)}` : undefined}
            error={error}
            warning={kind === 'weight' ? plausibilityNote('bodyWeightKg', parseWeightInput(text, u)) : plausibilityNote('bodyFatPct', parseDecimal(text))}
            style={{ fontSize: 22, fontVariant: ['tabular-nums'] }}
            returnKeyType="done"
            onSubmitEditing={save}
          />
          {kind === 'body_fat' && (
            <View style={{ gap: 6 }}>
              <Text variant="smallStrong" tone="muted">
                Method
              </Text>
              <Row gap={6} wrap>
                {BODY_FAT_METHODS.map((m) => (
                  <Chip key={m} label={BODY_FAT_METHOD_LABELS[m]} selected={method === m} onPress={() => setMethod(method === m ? null : m)} style={{ minHeight: touch.min }} />
                ))}
              </Row>
              <Note>Body-fat readings vary a lot between methods — compare readings taken the same way.</Note>
            </View>
          )}
        </>
      )}
      <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="After breakfast, new scale, …" />
      {!entry && kind === 'weight' && <Note>Weigh at a similar time each day (e.g. after waking). Daily ups and downs are normal; the trend matters.</Note>}
      {entry && (
        <Row gap={space.sm}>
          {!imported && <SourceBadge source={entry.source} />}
          <Text variant="caption" tone="faint" style={{ flex: 1 }}>
            Logged {dayKey(entry.measured_at) === today() ? 'today' : entry.date} at {formatClock(entry.measured_at)}
          </Text>
        </Row>
      )}
    </Sheet>
  );
}
