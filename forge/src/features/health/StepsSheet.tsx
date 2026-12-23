/**
 * Enter or correct a day's steps (Quick log, and anywhere a short form beats the Steps screen).
 * Shows the count the day uses now and where it came from, then the person's own entry. Saving
 * never adds to a device count: the day uses one source (see ./manualSteps). Undo puts the
 * previous entry back.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { relativeDay, type DayKey } from '@/core/dates';
import { normalizePriority } from '@/core/health/source';
import { listActivity } from '@/db/repos/health';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { NumberField, Sheet, toast } from '@/ui/inputs';
import { Button, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { formatSteps } from './format';
import { saveManualSteps, savedStepsMessage, stepsForDay, stepsSourceLine } from './manualSteps';
import { Note } from './ui';

export function StepsSheet({ visible, date, onClose }: { visible: boolean; date: DayKey; onClose: () => void }) {
  return visible ? <StepsForm key={date} date={date} onClose={onClose} /> : null;
}

function StepsForm({ date, onClose }: { date: DayKey; onClose: () => void }) {
  const prefs = usePrefs();
  const pr = normalizePriority(prefs.health_priority);
  const rows = useLive(() => listActivity(date, date), [date], ['activity_days']);
  const day = stepsForDay(rows, date, pr);
  const [entry, setEntry] = useState<number | null>(() => day.manual);
  const line = stepsSourceLine(day);
  const dirty = entry !== day.manual;

  const save = (steps: number | null) => {
    try {
      const { after, undo } = saveManualSteps(date, steps, pr);
      haptic('success');
      toast(savedStepsMessage(date, steps, after), { label: 'Undo', onPress: undo });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={`Steps · ${relativeDay(date)}`}
      footer={
        <Row gap={space.sm}>
          {day.manual != null && <Button title="Clear mine" variant="secondary" onPress={() => save(null)} accessibilityLabel="Clear your step entry for this day" />}
          <Button title="Save" style={{ flex: 1 }} disabled={!dirty || entry == null} onPress={() => save(entry)} />
        </Row>
      }
    >
      <View style={{ gap: 2 }} accessible accessibilityLabel={day.value == null ? 'No steps counted for this day yet' : `Counted now: ${formatSteps(day.value)} steps. ${line ?? ''}`}>
        <Text variant="smallStrong" tone="muted">
          Counted now
        </Text>
        <Text variant="h2" tabular>
          {day.value == null ? 'Nothing yet' : `${formatSteps(day.value)} steps`}
        </Text>
        {line && (
          <Text variant="caption" tone="muted">
            {line}
          </Text>
        )}
      </View>
      <NumberField label="Your count" autoFocus value={entry} onChangeValue={setEntry} decimals={0} plausible="steps" keyboardType="number-pad" inputMode="numeric" placeholder="e.g. 8400" />
      <Note>Forge uses one count per day: yours, or a phone or watch’s, whichever is higher in Source priority (Steps › Source priority). They are never added together.</Note>
    </Sheet>
  );
}
