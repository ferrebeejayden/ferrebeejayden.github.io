import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { EQUIPMENT_LABELS, type EquipmentType } from '@/core/types';
import { fromKg, toKg, trimNumber } from '@/core/units';
import { deleteEquipment, deleteGym, getGym, listEquipment, listSettingsForGym, saveEquipment, saveGym, settingLabel, type Equipment } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { confirm, NumberField, Sheet, TextField } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KINDS: EquipmentType[] = ['machine_plate', 'machine_selectorized', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'barbell', 'dumbbell', 'other'];

export default function GymDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const tone = toneColor(c, 'mobility');
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const gym = useLive(() => getGym(id), [id], ['gyms']);
  const equipment = useLive(() => listEquipment(id), [id], ['equipment']);
  const settings = useLive(() => listSettingsForGym(id), [id], ['equipment_settings']);
  const [edit, setEdit] = useState<Partial<Equipment> | null>(null);
  const [name, setName] = useState(gym?.name ?? '');
  if (!gym)
    return (
      <Screen back title="Gym">
        {<EmptyState title="Gym not found" />}
      </Screen>
    );

  return (
    <Screen back title={gym.name} subtitle={prefs.active_gym_id === id ? 'Active gym · used for new workouts' : 'Gym'}>
      <TextField label="Name" value={name} onChangeText={setName} onBlur={() => name.trim() && name !== gym.name && saveGym({ id, name, notes: gym.notes, is_default: !!gym.is_default })} />
      {prefs.active_gym_id !== id && <Button title="Make active gym" variant="tonal" onPress={() => updatePreferences({ active_gym_id: id })} />}

      <InfoSection title="Equipment" icon="construct-outline" iconColor={tone} action="Add" onAction={() => setEdit({ gym_id: id, name: '', kind: 'machine_plate' })}>
        {equipment.length ? (
          <Group>
            {equipment.map((e) => (
              <ListRow
                key={e.id}
                title={e.name}
                subtitle={[
                  EQUIPMENT_LABELS[e.kind as EquipmentType] ?? e.kind,
                  e.brand,
                  e.increment_kg ? `+${trimNumber(fromKg(e.increment_kg, u), 2)} ${u} steps` : null,
                  e.base_weight_kg ? `${trimNumber(fromKg(e.base_weight_kg, u), 1)} ${u} sled/arm` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => setEdit(e)}
              />
            ))}
          </Group>
        ) : (
          <Text variant="small" tone="muted">
            Optional: add machines with their weight increments and starting resistance, so progression suggestions use steps that actually exist on that machine.
          </Text>
        )}
      </InfoSection>

      <InfoSection title="Saved exercise settings" icon="options-outline" iconColor={tone}>
        {settings.length ? (
          <Group>
            {settings.map((s) => (
              <ListRow
                key={s.id}
                title={s.exercise_name}
                subtitle={
                  Object.entries(s.values)
                    .map(([k, v]) => `${settingLabel(k)}: ${v}`)
                    .join(' · ') || 'No values'
                }
                onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: s.exercise_id } })}
              />
            ))}
          </Group>
        ) : (
          <Text variant="small" tone="muted">
            Settings you enter during workouts here (seat, pads, cable height…) appear in this list.
          </Text>
        )}
      </InfoSection>

      {/* Same destructive row as Delete workout / exercise (it was an accent-coloured link). */}
      <Group>
        <ListRow
          icon="trash-outline"
          title="Delete gym"
          subtitle="Workout history is kept."
          destructive
          onPress={async () => {
            if (!(await confirm({ title: 'Delete gym?', message: 'Workout history is kept. Saved settings for this gym will no longer be suggested.', confirm: 'Delete', destructive: true }))) return;
            deleteGym(id);
            if (prefs.active_gym_id === id) updatePreferences({ active_gym_id: null });
            router.back();
          }}
        />
      </Group>

      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit equipment' : 'Add equipment'}>
        {edit && (
          <Stack gap={space.md}>
            <TextField label="Name" value={edit.name ?? ''} onChangeText={(v) => setEdit({ ...edit, name: v })} placeholder="e.g. Hammer Strength Iso Row" />
            <Row gap={space.xs} wrap>
              {KINDS.map((k) => (
                <Chip key={k} label={EQUIPMENT_LABELS[k]} selected={edit.kind === k} onPress={() => setEdit({ ...edit, kind: k })} />
              ))}
            </Row>
            <Row gap={space.sm}>
              <TextField containerStyle={{ flex: 1 }} label="Brand" value={edit.brand ?? ''} onChangeText={(v) => setEdit({ ...edit, brand: v || null })} />
              <TextField containerStyle={{ flex: 1 }} label="Model" value={edit.model ?? ''} onChangeText={(v) => setEdit({ ...edit, model: v || null })} />
            </Row>
            <Row gap={space.sm}>
              <NumberField
                containerStyle={{ flex: 1 }}
                label={`Weight steps (${u})`}
                value={edit.increment_kg ? Number(trimNumber(fromKg(edit.increment_kg, u), 2)) : null}
                onChangeValue={(v) => setEdit({ ...edit, increment_kg: v == null ? null : toKg(v, u) })}
              />
              <NumberField
                containerStyle={{ flex: 1 }}
                label={`Starting resistance (${u})`}
                value={edit.base_weight_kg ? Number(trimNumber(fromKg(edit.base_weight_kg, u), 1)) : null}
                onChangeValue={(v) => setEdit({ ...edit, base_weight_kg: v == null ? null : toKg(v, u) })}
              />
            </Row>
            <TextField label="Notes" value={edit.notes ?? ''} onChangeText={(v) => setEdit({ ...edit, notes: v || null })} multiline />
            <Row gap={space.sm}>
              {edit.id && <Button title="Delete" variant="danger" onPress={() => (deleteEquipment(edit.id!), setEdit(null))} />}
              <Button title="Save" disabled={!edit.name?.trim()} onPress={() => (saveEquipment({ ...edit, name: edit.name ?? '' }), setEdit(null))} style={{ flex: 1 }} />
            </Row>
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
