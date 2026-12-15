import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { EQUIPMENT_ITEMS, SPECIFIC_EQUIPMENT_LABELS } from '@/core/training/equipmentItems';
import { validateVideoUrl } from '@/core/videoLinks';

import { EQUIPMENT, EQUIPMENT_LABELS, type EquipmentType } from '@/core/types';
import { fromKg, toKg, trimNumber } from '@/core/units';
import {
  deleteEquipment,
  deleteGym,
  getGym,
  gymMissingItems,
  gymUnavailableEquipment,
  listEquipment,
  listSettingsForGym,
  saveEquipment,
  saveGym,
  setEquipmentUnavailable,
  setEquipmentVideoUrl,
  setGymKeyMissing,
  settingLabel,
  type Equipment,
} from '@/db/repos/gyms';
import { VideoLinkCard } from '@/features/exercises/ExerciseVideos';
import { updatePreferences } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { confirm, NumberField, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

const KINDS: EquipmentType[] = ['machine_plate', 'machine_selectorized', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'barbell', 'dumbbell', 'other'];
/** Kinds that can be marked as not at a gym (bodyweight is always available). */
const MARKABLE: EquipmentType[] = EQUIPMENT.filter((k) => k !== 'bodyweight' && k !== 'other');

export default function GymDetail() {
  const { id, machine } = useLocalSearchParams<{ id: string; machine?: string }>();
  const { c } = useTheme();
  const tone = toneColor(c, 'mobility');
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const gym = useLive(() => getGym(id), [id], ['gyms']);
  const equipment = useLive(() => listEquipment(id), [id], ['equipment']);
  const settings = useLive(() => listSettingsForGym(id), [id], ['equipment_settings']);
  const unavailable = useLive(() => gymUnavailableEquipment(id), [id], ['gyms']);
  const missingItems = useLive(() => gymMissingItems(id), [id], ['gyms']);
  const [edit, setEdit] = useState<Partial<Equipment> | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [name, setName] = useState(gym?.name ?? '');
  // Opened from an exercise's machine video ("Edit"): open that machine's sheet once.
  const [opened, setOpened] = useState<string | null>(null);
  if (machine && opened !== machine) {
    const m = equipment.find((e) => e.id === machine);
    if (m) {
      setOpened(machine);
      setEdit(m);
    }
  }
  const openEdit = (e: Partial<Equipment> | null) => {
    setVideoError(null);
    setEdit(e);
  };
  const save = () => {
    if (!edit) return;
    const url = edit.video_url?.trim() ? validateVideoUrl(edit.video_url) : null;
    if (url && !url.ok) return setVideoError(url.error);
    try {
      saveEquipment({ ...edit, name: edit.name ?? '', video_url: url ? url.url : null });
      setEdit(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Couldn’t save the machine.');
    }
  };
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

      <InfoSection title="Equipment" icon="construct-outline" iconColor={tone} action="Add" onAction={() => openEdit({ gym_id: id, name: '', kind: 'machine_plate' })}>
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
                  e.video_url ? 'Video link' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => openEdit(e)}
              />
            ))}
          </Group>
        ) : (
          <Text variant="small" tone="muted">
            Optional: add machines with their weight increments and starting resistance, so progression suggestions use steps that actually exist on that machine.
          </Text>
        )}
      </InfoSection>

      <InfoSection title="Not available here" icon="close-circle-outline" iconColor={tone} topic="gym_unavailable_equipment">
        <Text variant="small" tone="muted">
          {unavailable.length
            ? `Exercises that need ${unavailable.length === 1 ? 'this' : 'these'} aren’t suggested at ${gym.name}. Tap again to bring them back.`
            : `Tap equipment ${gym.name} doesn’t have, so substitutes and suggestions leave it out here.`}
        </Text>
        <Row gap={space.xs} wrap accessibilityLabel={`Equipment not available at ${gym.name}`}>
          {MARKABLE.map((k) => {
            const off = unavailable.includes(k);
            return (
              <Chip
                key={k}
                label={EQUIPMENT_LABELS[k]}
                icon={off ? 'close' : undefined}
                selected={off}
                accessibilityLabel={`${EQUIPMENT_LABELS[k]}: ${off ? 'not available here' : 'available'}`}
                onPress={() => setEquipmentUnavailable(id, k, !off)}
                style={{ minHeight: touch.min }}
              />
            );
          })}
        </Row>
        <Text variant="smallStrong" style={{ marginTop: space.sm }}>
          Specific machines and benches
        </Text>
        <Text variant="caption" tone="muted">
          Tap the ones {gym.name} doesn’t have, e.g. no leg press, so plans and swaps use something else.
        </Text>
        <Row gap={space.xs} wrap accessibilityLabel={`Specific equipment not available at ${gym.name}`}>
          {EQUIPMENT_ITEMS.map((k) => {
            const off = missingItems.includes(k);
            const label = SPECIFIC_EQUIPMENT_LABELS[k] ?? k;
            return (
              <Chip
                key={k}
                label={label}
                icon={off ? 'close' : undefined}
                selected={off}
                accessibilityLabel={`${label}: ${off ? 'not available here' : 'available'}`}
                onPress={() => setGymKeyMissing(id, k, !off)}
                style={{ minHeight: touch.min }}
              />
            );
          })}
        </Row>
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
            <TextField
              label="Video link"
              value={edit.video_url ?? ''}
              onChangeText={(v) => {
                setEdit({ ...edit, video_url: v || null });
                if (videoError) setVideoError(null);
              }}
              placeholder="https://www.youtube.com/watch?v=…"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              inputMode="url"
              error={videoError}
              hint="Optional: a video of this machine (how to set it up, for example). https links only."
            />
            {(() => {
              const saved = equipment.find((e) => e.id === edit.id)?.video_url;
              return saved && saved === edit.video_url ? (
                <VideoLinkCard
                  url={saved}
                  title={`${edit.name ?? 'Machine'} (machine video)`}
                  heading={`Video for ${edit.name || 'this machine'}`}
                  onRemove={() => {
                    setEquipmentVideoUrl(edit.id!, null);
                    setEdit({ ...edit, video_url: null });
                    toast('Video link removed');
                  }}
                />
              ) : null;
            })()}
            <Row gap={space.sm}>
              {edit.id && <Button title="Delete" variant="danger" onPress={() => (deleteEquipment(edit.id!), setEdit(null))} />}
              <Button title="Save" disabled={!edit.name?.trim()} onPress={save} style={{ flex: 1 }} />
            </Row>
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
