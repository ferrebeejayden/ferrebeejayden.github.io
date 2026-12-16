import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { isDeviceSource } from '@/core/health/source';
import { fromCm, parseDecimal, toCm, trimNumber, type LengthUnit } from '@/core/units';
import { plausibilityNote } from '@/core/validation';
import { CIRCUMFERENCE_KINDS, deleteMeasurement, latestByKind, logMeasurement, MEASUREMENT_LABELS, SIDED_KINDS, updateMeasurement, validateMeasurement, type Measurement, type MeasurementKind } from '@/db/repos/body';
import { DayStepper, Note, SourceBadge } from '@/features/health/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type Side = Measurement['side'];
const fieldKey = (k: MeasurementKind, side: Side) => `${k}:${side}`;
export const sideLabel = (s: Side) => (s === 'left' ? 'Left' : s === 'right' ? 'Right' : '');
export const lengthText = (cm: number, u: LengthUnit) => `${trimNumber(fromCm(cm, u), 1)} ${u}`;

/** Tape-measure entry: a whole session (all sites) or a single reading when `entry` is passed. */
/** A gentle note under a tape measurement that looks unusual (typed in the user's unit). */
function circNote(text: string | undefined, u: LengthUnit): string | null {
  const n = parseDecimal(text ?? '');
  return n == null ? null : plausibilityNote('circumferenceCm', toCm(n, u));
}

export function MeasurementSheet({ visible, onClose, entry, date, only }: { visible: boolean; onClose: () => void; entry?: Measurement | null; date?: DayKey; only?: MeasurementKind }) {
  if (!visible) return null;
  return entry ? <EditOne entry={entry} onClose={onClose} /> : <Session onClose={onClose} initialDate={date ?? today()} only={only} />;
}

function Session({ onClose, initialDate, only }: { onClose: () => void; initialDate: DayKey; only?: MeasurementKind }) {
  const u = usePrefs().unit_length;
  const [date, setDate] = useState(initialDate);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const latest = useMemo(() => new Map(latestByKind().map((l) => [fieldKey(l.kind, l.side), l.latest.value])), []);
  const kinds = only ? [only] : CIRCUMFERENCE_KINDS;
  const fields = kinds.flatMap((k) => (SIDED_KINDS.has(k) ? (['left', 'right'] as Side[]) : (['both'] as Side[])).map((side) => ({ k, side })));

  const save = () => {
    const errs: Record<string, string> = {};
    const rows: { kind: MeasurementKind; side: Side; value: number }[] = [];
    for (const { k, side } of fields) {
      const t = values[fieldKey(k, side)]?.trim();
      if (!t) continue;
      const n = parseDecimal(t);
      const cm = n == null ? null : toCm(n, u);
      const err = validateMeasurement(k, cm);
      if (err) errs[fieldKey(k, side)] = err;
      else rows.push({ kind: k, side, value: cm! });
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (!rows.length) return toast('Enter at least one measurement');
    const at = date === today() ? Date.now() : atMinutes(date, 8 * 60);
    for (const r of rows) logMeasurement({ ...r, at });
    haptic('success');
    toast(`Saved ${rows.length} measurement${rows.length === 1 ? '' : 's'}`);
    onClose();
  };

  return (
    <Sheet visible onClose={onClose} title={only ? MEASUREMENT_LABELS[only] : 'Measurements'} footer={<Button title="Save" full onPress={save} />}>
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Date
        </Text>
        <DayStepper date={date} onChange={setDate} />
      </View>
      <Note>Fill in any you measured. Use the same spot and tension each time — placeholders show your last reading.</Note>
      {kinds.map((k) => (
        <View key={k} style={{ gap: 4 }}>
          {SIDED_KINDS.has(k) ? (
            <Row gap={space.sm} align="flex-start">
              {(['left', 'right'] as Side[]).map((side) => {
                const key = fieldKey(k, side);
                const last = latest.get(key);
                return (
                  <TextField
                    key={side}
                    containerStyle={{ flex: 1 }}
                    label={`${MEASUREMENT_LABELS[k]} · ${sideLabel(side)}`}
                    value={values[key] ?? ''}
                    onChangeText={(t) => setValues({ ...values, [key]: t })}
                    keyboardType="decimal-pad"
                    suffix={u}
                    placeholder={last != null ? trimNumber(fromCm(last, u), 1) : ''}
                    error={errors[key]}
                    warning={circNote(values[key], u)}
                  />
                );
              })}
            </Row>
          ) : (
            <TextField
              label={MEASUREMENT_LABELS[k]}
              value={values[fieldKey(k, 'both')] ?? ''}
              onChangeText={(t) => setValues({ ...values, [fieldKey(k, 'both')]: t })}
              keyboardType="decimal-pad"
              suffix={u}
              placeholder={latest.get(fieldKey(k, 'both')) != null ? trimNumber(fromCm(latest.get(fieldKey(k, 'both'))!, u), 1) : ''}
              error={errors[fieldKey(k, 'both')]}
              warning={circNote(values[fieldKey(k, 'both')], u)}
            />
          )}
        </View>
      ))}
    </Sheet>
  );
}

function EditOne({ entry, onClose }: { entry: Measurement; onClose: () => void }) {
  const u = usePrefs().unit_length;
  const imported = isDeviceSource(entry.source);
  const initial = trimNumber(fromCm(entry.value, u), 2);
  const [text, setText] = useState(initial);
  const [side, setSide] = useState<Side>(entry.side);
  const [date, setDate] = useState(entry.date);
  const [notes, setNotes] = useState(entry.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const sided = SIDED_KINDS.has(entry.kind);

  const save = () => {
    const n = text === initial ? null : parseDecimal(text);
    const cm = text === initial ? entry.value : n == null ? null : toCm(n, u);
    const err = validateMeasurement(entry.kind, cm);
    if (err) return setError(err);
    const at = date === entry.date ? entry.measured_at : atMinutes(date, minutesOfDay(entry.measured_at));
    updateMeasurement(entry.id, imported ? { notes: notes.trim() || null } : { value: cm!, side, measured_at: at, notes: notes.trim() || null });
    onClose();
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this measurement?', confirm: 'Delete', destructive: true }))) return;
    deleteMeasurement(entry.id);
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={`Edit ${MEASUREMENT_LABELS[entry.kind].toLowerCase()}`}
      footer={
        <Row gap={space.sm}>
          <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />
          <Button title="Save" style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <SourceBadge source={entry.source} />
      {!imported && (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong" tone="muted">
              Date
            </Text>
            <DayStepper date={date} onChange={setDate} />
          </View>
          <TextField label={MEASUREMENT_LABELS[entry.kind]} value={text} onChangeText={setText} keyboardType="decimal-pad" suffix={u} error={error} warning={circNote(text, u)} />
          {sided && (
            <Segmented
              options={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
                { value: 'both', label: 'Unspecified' },
              ]}
              value={side}
              onChange={setSide}
            />
          )}
        </>
      )}
      <TextField label="Notes" value={notes} onChangeText={setNotes} />
    </Sheet>
  );
}
