import { useState } from 'react';

import { formatDay, type DayKey } from '@/core/dates';
import { manualActivity, setManualActivity, validateManualActivity } from '@/db/repos/health';
import { haptic } from '@/services/haptics';
import { confirm, NumberField, Sheet, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { Note } from './ui';

/** Manual morning resting heart rate and HRV for a day (stored as a 'manual' activity row). */
export function HeartSheet({ visible, onClose, date }: { visible: boolean; onClose: () => void; date: DayKey }) {
  return visible ? <HeartForm onClose={onClose} date={date} /> : null;
}

function HeartForm({ onClose, date }: { onClose: () => void; date: DayKey }) {
  const row = manualActivity(date);
  const [rhr, setRhr] = useState<number | null>(row?.resting_hr ?? null);
  const [hrv, setHrv] = useState<number | null>(row?.hrv_ms ?? null);
  const [error, setError] = useState<string | null>(null);
  const had = row?.resting_hr != null || row?.hrv_ms != null;

  const save = () => {
    const patch = { resting_hr: rhr, hrv_ms: hrv };
    const err = validateManualActivity(patch);
    if (err) return setError(err);
    setManualActivity(date, patch);
    haptic('success');
    toast(rhr == null && hrv == null ? 'Heart readings cleared' : 'Heart readings saved');
    onClose();
  };
  const clear = async () => {
    if (!(await confirm({ title: 'Delete these readings?', confirm: 'Delete', destructive: true }))) return;
    setManualActivity(date, { resting_hr: null, hrv_ms: null });
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Heart rate & HRV"
      footer={
        <Row gap={space.sm}>
          {had && <Button title="Delete" variant="secondary" icon="trash-outline" onPress={clear} />}
          <Button title="Save" style={{ flex: 1 }} disabled={rhr == null && hrv == null && !had} onPress={save} />
        </Row>
      }
    >
      <Text variant="small" tone="muted">
        Morning readings for {formatDay(date, 'long')}, e.g. from a watch, chest strap or a camera-based app. Leave a field empty to skip it.
      </Text>
      <NumberField
        label="Resting heart rate"
        plausible="heartRateBpm"
        value={rhr}
        onChangeValue={(v) => {
          setRhr(v);
          setError(null);
        }}
        decimals={0}
        suffix="bpm"
        keyboardType="number-pad"
        inputMode="numeric"
        placeholder="e.g. 58"
        hint="25–200 bpm"
      />
      <NumberField
        label="HRV"
        value={hrv}
        onChangeValue={(v) => {
          setHrv(v);
          setError(null);
        }}
        decimals={0}
        suffix="ms"
        keyboardType="number-pad"
        inputMode="numeric"
        placeholder="e.g. 62"
        hint="5–300 ms (RMSSD or SDNN as your device reports it)"
        error={error}
      />
      <Note>Readings are compared with your own baseline (needs about 5 days in the last 30), never with population norms. Not medical advice.</Note>
    </Sheet>
  );
}
