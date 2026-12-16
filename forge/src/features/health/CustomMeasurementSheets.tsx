/**
 * Sheets for custom measurements (HH-11): add or edit a kind (name, unit type, left/right), and
 * log or edit a reading. Removing a kind archives it; its readings are kept.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { customFromStored, customToStored, customUnitSuffix } from '@/core/health/customMeasurements';
import { CUSTOM_UNIT_LABELS, CUSTOM_UNIT_TYPES, type CustomMeasurementKind, type CustomUnitType } from '@/core/health/prefs';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { parseDecimal, trimNumber } from '@/core/units';
import { addMeasurementKind, archiveMeasurementKind, deleteCustomReading, logCustomReading, readingCount, restoreMeasurementKind, updateCustomReading, updateMeasurementKind, type CustomReading } from '@/db/repos/health';
import { DayStepper, Note } from '@/features/health/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** Add a measurement (no `kind`) or edit one. */
export function CustomKindSheet({ visible, kind, onClose, onSaved }: { visible: boolean; kind?: CustomMeasurementKind | null; onClose: () => void; onSaved?: (k: CustomMeasurementKind) => void }) {
  if (!visible) return null;
  return <KindForm kind={kind ?? null} onClose={onClose} onSaved={onSaved} />;
}

function KindForm({ kind, onClose, onSaved }: { kind: CustomMeasurementKind | null; onClose: () => void; onSaved?: (k: CustomMeasurementKind) => void }) {
  const [name, setName] = useState(kind?.name ?? '');
  const [unit, setUnit] = useState<CustomUnitType>(kind?.unit ?? 'length');
  const [unitLabel, setUnitLabel] = useState(kind?.unitLabel ?? '');
  const [sided, setSided] = useState(kind?.sided ?? false);
  const [error, setError] = useState<string | null>(null);
  const locked = kind ? readingCount(kind.id) > 0 : false;

  const save = () => {
    try {
      if (kind) {
        updateMeasurementKind(kind.id, { name, unit, unitLabel, sided });
        onSaved?.({ ...kind, name: name.trim(), unit: locked ? kind.unit : unit, unitLabel: unit === 'number' ? unitLabel.trim() || null : null, sided });
        toast('Saved');
      } else {
        const k = addMeasurementKind({ name, unit, unitLabel, sided });
        haptic('success');
        toast(`Added ${k.name}`);
        onSaved?.(k);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };

  const archive = async () => {
    if (!kind) return;
    if (!(await confirm({ title: `Remove ${kind.name}?`, message: 'It leaves the list. Its readings are kept, and you can bring it back under Removed.', confirm: 'Remove' }))) return;
    archiveMeasurementKind(kind.id);
    toast(`Removed ${kind.name}`, { label: 'Undo', onPress: () => restoreMeasurementKind(kind.id) });
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={kind ? `Edit ${kind.name}` : 'Add a measurement'}
      footer={
        <Row gap={space.sm}>
          {kind && <Button title="Remove" variant="secondary" icon="archive-outline" onPress={archive} />}
          <Button title={kind ? 'Save' : 'Add'} style={{ flex: 1 }} onPress={save} />
        </Row>
      }
    >
      <TextField
        label="Name"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setError(null);
        }}
        placeholder="e.g. Upper arm (flexed), Wrist, Grip"
        maxLength={40}
        error={error ?? undefined}
      />
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Unit
        </Text>
        {locked ? (
          <Text variant="small" tone="muted">
            {CUSTOM_UNIT_LABELS[kind!.unit]} · can’t change once it has readings, so they keep their meaning.
          </Text>
        ) : (
          <Segmented options={CUSTOM_UNIT_TYPES.map((u) => ({ value: u, label: u === 'length' ? 'Length' : u === 'percent' ? 'Percent' : 'Number' }))} value={unit} onChange={setUnit} />
        )}
      </View>
      {unit === 'number' && <TextField label="Unit label (optional)" value={unitLabel} onChangeText={setUnitLabel} placeholder="e.g. mm, kg, points" maxLength={12} />}
      <View style={{ marginHorizontal: -space.lg }}>
        <SwitchRow label="Measure left and right" hint="Log each side separately" value={sided} onChange={setSided} />
      </View>
      <Note>{unit === 'length' ? 'Stored in centimetres and shown in your unit (Settings, Units).' : unit === 'percent' ? 'A value from 0 to 100.' : 'Any number, shown as you enter it.'}</Note>
    </Sheet>
  );
}

/** Log a reading (both sides at once for a sided measurement) or edit one. */
export function CustomReadingSheet({ kind, entry, onClose, date }: { kind: CustomMeasurementKind | null; entry?: CustomReading | null; onClose: () => void; date?: DayKey }) {
  if (!kind) return null;
  return entry ? <EditReading kind={kind} entry={entry} onClose={onClose} /> : <NewReading kind={kind} onClose={onClose} initialDate={date ?? today()} />;
}

function NewReading({ kind, onClose, initialDate }: { kind: CustomMeasurementKind; onClose: () => void; initialDate: DayKey }) {
  const lu = usePrefs().unit_length;
  const [date, setDate] = useState(initialDate);
  const sides = kind.sided ? (['left', 'right'] as const) : (['both'] as const);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const suffix = customUnitSuffix(kind, lu);

  const save = () => {
    const errs: Record<string, string> = {};
    const rows: { side: 'both' | 'left' | 'right'; value: number }[] = [];
    for (const s of sides) {
      const t = values[s]?.trim();
      if (!t) continue;
      const n = parseDecimal(t);
      if (n == null) {
        errs[s] = 'Enter a number.';
        continue;
      }
      rows.push({ side: s, value: customToStored(kind, n, lu) });
    }
    if (!rows.length && !Object.keys(errs).length) return toast('Enter a value');
    const at = date === today() ? Date.now() : atMinutes(date, 8 * 60);
    const saved: string[] = [];
    for (const r of rows) {
      try {
        saved.push(logCustomReading(kind, { value: r.value, side: r.side, at, notes }));
      } catch (e) {
        errs[r.side] = e instanceof Error ? e.message : 'Could not save';
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      // Keep what saved; only the fields with a problem stay open.
      if (saved.length) toast(`Saved ${saved.length}. Check the other value.`);
      return;
    }
    haptic('success');
    toast(`Saved ${kind.name.toLowerCase()}`);
    onClose();
  };

  return (
    <Sheet visible onClose={onClose} title={kind.name} footer={<Button title="Save" full onPress={save} />}>
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Date
        </Text>
        <DayStepper date={date} onChange={setDate} />
      </View>
      {sides.map((s) => (
        <TextField
          key={s}
          label={s === 'both' ? kind.name : `${s === 'left' ? 'Left' : 'Right'}`}
          value={values[s] ?? ''}
          onChangeText={(t) => setValues((v) => ({ ...v, [s]: t }))}
          keyboardType={kind.unit === 'number' ? 'numbers-and-punctuation' : 'decimal-pad'}
          suffix={suffix}
          error={errors[s]}
        />
      ))}
      <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} />
    </Sheet>
  );
}

function EditReading({ kind, entry, onClose }: { kind: CustomMeasurementKind; entry: CustomReading; onClose: () => void }) {
  const lu = usePrefs().unit_length;
  const [date, setDate] = useState<DayKey>(entry.date);
  const [text, setText] = useState(trimNumber(customFromStored(kind, entry.value, lu), 2));
  const [side, setSide] = useState(entry.side);
  const [notes, setNotes] = useState(entry.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const n = parseDecimal(text);
    if (n == null) return setError('Enter a number.');
    const at = date === entry.date ? entry.measured_at : atMinutes(date, minutesOfDay(entry.measured_at));
    try {
      updateCustomReading(kind, entry.id, { value: customToStored(kind, n, lu), at, side, notes });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this reading?', confirm: 'Delete', destructive: true }))) return;
    deleteCustomReading(entry.id);
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={`Edit ${kind.name.toLowerCase()}`}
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
      <TextField label={kind.name} value={text} onChangeText={setText} keyboardType={kind.unit === 'number' ? 'numbers-and-punctuation' : 'decimal-pad'} suffix={customUnitSuffix(kind, lu)} error={error ?? undefined} />
      {kind.sided && (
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
      <TextField label="Notes" value={notes} onChangeText={setNotes} />
    </Sheet>
  );
}
