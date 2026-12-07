import { router } from 'expo-router';
import { useState } from 'react';

import { listEquipment, listGyms, saveGym } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection, TileRow } from '@/features/settings/ui';
import { Sheet, TextField } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, Stack } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function Gyms() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const gyms = useLive(listGyms, [], ['gyms']);
  const counts = useLive(
    () => {
      const m = new Map<string, number>();
      for (const e of listEquipment()) if (e.gym_id) m.set(e.gym_id, (m.get(e.gym_id) ?? 0) + 1);
      return m;
    },
    [],
    ['equipment'],
  );
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const tone = toneColor(c, 'mobility');
  return (
    <Screen back title="Gyms & equipment" subtitle="Machine settings are remembered for each gym" right={<Button title="Add" icon="add" size="sm" variant="tonal" onPress={() => setAdding(true)} />}>
      {gyms.length ? (
        <InfoSection title="Your gyms" icon="business-outline" iconColor={tone} hint="Seat positions, pads and previous numbers are kept separately for each gym. The active gym is used for new workouts.">
          <Group>
            {gyms.map((g) => {
              const active = prefs.active_gym_id === g.id;
              return (
                <TileRow
                  key={g.id}
                  icon={active ? 'business' : 'business-outline'}
                  color={active ? c.accent : tone}
                  title={g.name}
                  subtitle={[active ? 'Active gym' : null, `${counts.get(g.id) ?? 0} equipment`].filter(Boolean).join(' · ')}
                  onPress={() => router.push({ pathname: '/gyms/[id]', params: { id: g.id } })}
                />
              );
            })}
          </Group>
        </InfoSection>
      ) : (
        <Card padded={false}>
          <EmptyState icon="business-outline" title="No gyms yet" message="Machines differ between gyms. Add the places you train to keep machine settings separate." action="Add gym" onAction={() => setAdding(true)} />
        </Card>
      )}
      {gyms.length > 1 && (
        <InfoSection title="Active gym" icon="location-outline" iconColor={tone} hint="Tap a gym to use it for new workouts.">
          <Group>
            {gyms.map((g) => (
              <ListRow key={g.id} title={g.name} right={prefs.active_gym_id === g.id ? <Badge label="Active" tone="accent" /> : undefined} onPress={() => updatePreferences({ active_gym_id: g.id })} chevron={false} />
            ))}
          </Group>
        </InfoSection>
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
