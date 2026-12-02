import { router } from 'expo-router';
import { useState } from 'react';

import { listEquipment, listGyms, saveGym } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { Sheet, TextField } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function Gyms() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const gyms = useLive(listGyms, [], ['gyms']);
  const counts = useLive(() => {
    const m = new Map<string, number>();
    for (const e of listEquipment()) if (e.gym_id) m.set(e.gym_id, (m.get(e.gym_id) ?? 0) + 1);
    return m;
  }, [], ['equipment']);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  return (
    <Screen back title="Gyms & equipment" right={<Button title="Add" icon="add" size="sm" variant="tonal" onPress={() => setAdding(true)} />}>
      <Text variant="small" tone="muted">
        Machines differ between gyms. Seat positions, pads and previous numbers are remembered separately for each gym, and the active gym is used for new workouts.
      </Text>
      {gyms.length ? (
        <Group>
          {gyms.map((g) => (
            <ListRow
              key={g.id}
              icon={prefs.active_gym_id === g.id ? 'radio-button-on' : 'radio-button-off'}
              iconColor={prefs.active_gym_id === g.id ? c.accent : undefined}
              title={g.name}
              subtitle={[prefs.active_gym_id === g.id ? 'Active gym' : null, `${counts.get(g.id) ?? 0} equipment`].filter(Boolean).join(' · ')}
              onPress={() => router.push({ pathname: '/gyms/[id]', params: { id: g.id } })}
            />
          ))}
        </Group>
      ) : (
        <EmptyState icon="business-outline" title="No gyms yet" message="Add the places you train to keep machine settings separate." action="Add gym" onAction={() => setAdding(true)} />
      )}
      {gyms.length > 1 && (
        <Stack gap={space.xs}>
          <Text variant="smallStrong">Active gym</Text>
          <Group>
            {gyms.map((g) => (
              <ListRow key={g.id} title={g.name} right={prefs.active_gym_id === g.id ? <Text tone="accent">Active</Text> : undefined} onPress={() => updatePreferences({ active_gym_id: g.id })} chevron={false} />
            ))}
          </Group>
        </Stack>
      )}
      <Sheet visible={adding} onClose={() => setAdding(false)} title="Add gym">
        <Stack gap={space.md}>
          <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Downtown Gold's" autoFocus />
          <Button
            title="Add gym"
            disabled={!name.trim()}
            onPress={() => {
              const id = saveGym({ name });
              if (!prefs.active_gym_id) updatePreferences({ active_gym_id: id });
              setName('');
              setAdding(false);
            }}
          />
        </Stack>
      </Sheet>
    </Screen>
  );
}
