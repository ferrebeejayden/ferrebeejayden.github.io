/**
 * Machine setup on the builder's Setup tab: seat, backrest, cable height, grip, attachment…
 * and the person's own setup notes, for one gym. It reads and writes the same per-gym setup the
 * active workout uses (equipment_settings), so a workout at that gym starts with it. Only the
 * fields that fit the equipment are shown (features/workout/setup); the others are one tap away.
 * Each gym keeps its own setup: with more than one gym, pick the gym to edit.
 *
 * Saved as it is typed (a moment later, and when the tab or sheet closes): the setup belongs to
 * the exercise at the gym, not to this saved workout, so it doesn't wait for "Save".
 */
import { useEffect, useRef, useState } from 'react';

import type { EquipmentType, LoadType } from '@/core/types';
import { listGyms, SETTING_FIELDS, settingLabel } from '@/db/repos/gyms';
import { cleanSetup, setupFields } from '@/features/workout/setup';
import { useLive } from '@/hooks/useLive';
import { TextField } from '@/ui/inputs';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { BlockTitle } from './bits';
import { builderSetup, saveBuilderSetup } from './data';

/** How long typing waits before it is written. */
const SAVE_DELAY_MS = 400;

export function MachineSetupEditor({ exerciseId, equipment, loadType, planned, gymId: activeGymId }: { exerciseId: string; equipment: EquipmentType | null; loadType: LoadType; planned: string | null; gymId: string | null }) {
  const gyms = useLive(listGyms, [], ['gyms']);
  // The gym the workout is built for (the active gym); another gym can be picked to set it up there.
  const [gymId, setGymId] = useState<string | null>(activeGymId);
  const gym = gyms.find((g) => g.id === gymId) ?? null;
  const choices = gyms.length > 1 || (gyms.length === 1 && !activeGymId);
  return (
    <Stack gap={space.sm}>
      <BlockTitle title={gym ? `Setup at ${gym.name}` : 'Setup'} icon="options-outline" />
      {choices && (
        <Row gap={space.xs} wrap accessibilityLabel="Gym for this setup">
          {gyms.map((g) => (
            <Chip key={g.id} label={g.name} selected={gymId === g.id} onPress={() => setGymId(g.id)} accessibilityLabel={`Setup at ${g.name}${g.id === activeGymId ? ', your current gym' : ''}`} />
          ))}
          {!activeGymId && <Chip label="No gym" selected={gymId == null} onPress={() => setGymId(null)} />}
        </Row>
      )}
      {/* Remounts for another gym or machine: each has its own setup. */}
      <SetupFields key={`${exerciseId}|${gymId ?? ''}|${planned ?? ''}`} exerciseId={exerciseId} equipment={equipment} loadType={loadType} planned={planned} gymId={gymId} gymName={gym?.name ?? null} />
    </Stack>
  );
}

function SetupFields({ exerciseId, equipment, loadType, planned, gymId, gymName }: { exerciseId: string; equipment: EquipmentType | null; loadType: LoadType; planned: string | null; gymId: string | null; gymName: string | null }) {
  const [initial] = useState(() => builderSetup(exerciseId, gymId, planned));
  const [values, setValues] = useState<Record<string, string>>(initial.values);
  const [notes, setNotes] = useState(initial.notes ?? '');
  // The fields shown stay put while editing (clearing one does not move it back to the chips).
  const [shown, setShown] = useState(() => setupFields({ equipment, loadType, filled: Object.keys(cleanSetup(initial.values)), all: SETTING_FIELDS.map((f) => f.key) }).fields);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const pending = useRef<{ values: Record<string, string>; notes: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) saveBuilderSetup(exerciseId, gymId, planned, { values: p.values, notes: p.notes || null });
  };
  const later = (next: { values: Record<string, string>; notes: string }) => {
    pending.current = next;
    if (!timer.current) timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };
  // Leaving the tab, closing the sheet or switching gym writes what is still waiting.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(), []);

  const change = (k: string, v: string) => {
    const next = { ...values, [k]: v };
    setValues(next);
    later({ values: next, notes });
  };
  const changeNotes = (v: string) => {
    setNotes(v);
    later({ values, notes: v });
  };
  const show = (k: string) => {
    setShown((p) => (p.includes(k) ? p : [...p, k]));
    setFocusKey(k);
  };
  const where = gymName ? `at ${gymName}` : 'for workouts without a gym';
  return (
    <Stack gap={space.sm}>
      <Text variant="small" tone="muted">
        {initial.equipmentName ? `On ${initial.equipmentName}. ` : ''}Saved as you type, {where}. Workouts there start with it, and you can change it during a workout.
      </Text>
      {shown.map((k) => (
        <TextField key={k} label={settingLabel(k)} value={values[k] ?? ''} placeholder={SETTING_FIELDS.find((f) => f.key === k)?.placeholder} onChangeText={(v) => change(k, v)} autoFocus={k === focusKey} maxLength={40} />
      ))}
      <Row gap={space.xs} wrap>
        {SETTING_FIELDS.filter((f) => !shown.includes(f.key)).map((f) => (
          <Chip key={f.key} label={`+ ${f.label}`} onPress={() => show(f.key)} />
        ))}
      </Row>
      <Row gap={space.sm}>
        <TextField containerStyle={{ flex: 1 }} placeholder="Custom setting name" value={custom} onChangeText={setCustom} accessibilityLabel="Custom setting name" />
        <Button
          title="Add"
          variant="secondary"
          disabled={!custom.trim()}
          onPress={() => {
            show(custom.trim().toLowerCase().replace(/\s+/g, '_'));
            setCustom('');
          }}
        />
      </Row>
      <TextField label="Setup notes" value={notes} onChangeText={changeNotes} multiline placeholder="e.g. Left-hand machine, pin behind the seat" hint={`Your own reminder for setting it up ${where}.`} />
    </Stack>
  );
}
