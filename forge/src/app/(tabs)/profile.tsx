import { router, type Href } from 'expo-router';
import { Platform, View } from 'react-native';

import { ageFromBirthDate, dayKey, formatDay } from '@/core/dates';
import { FITNESS_GOAL_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { latestWeightKg } from '@/db/repos/body';
import { sessionTotals } from '@/db/repos/sessions';
import { getActiveGoal } from '@/db/repos/settings';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { Group, ListRow, Screen, StatTile } from '@/ui/layout';
import { Card, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

interface Item {
  icon: IconName;
  title: string;
  href: Href;
  value?: string;
}

export default function Profile() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const goal = useLive(getActiveGoal, [], ['goals']);
  const weight = useLive(() => latestWeightKg(), [], ['body_measurements']);
  const totals = useLive(() => sessionTotals(), [], ['workout_sessions']);
  const u = prefs.unit_weight;
  const initials = (profile.display_name ?? '')
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const sections: { title: string; items: Item[] }[] = [
    {
      title: 'You',
      items: [
        { icon: 'person-circle-outline', title: 'Profile & goal', href: '/settings/goals', value: goal ? FITNESS_GOAL_LABELS[goal.type] : undefined },
        { icon: 'business-outline', title: 'Gyms & equipment', href: '/gyms' },
        { icon: 'people-outline', title: 'Friends', href: '/social' },
      ],
    },
    {
      title: 'Training',
      items: [
        { icon: 'time-outline', title: 'Workout history', href: '/history', value: totals.count ? `${totals.count.toLocaleString()}` : undefined },
        { icon: 'calendar-outline', title: 'My workouts & training plans', href: '/training' },
        { icon: 'document-text-outline', title: 'Reports', href: '/progress/report' },
      ],
    },
    {
      title: 'Preferences',
      items: [
        { icon: 'speedometer-outline', title: 'Units', href: '/settings/units', value: `${u} · ${prefs.unit_distance}` },
        { icon: 'color-palette-outline', title: 'Appearance', href: '/settings/appearance' },
        { icon: 'barbell-outline', title: 'Training', href: '/settings/training' },
        { icon: 'notifications-outline', title: 'Notifications', href: '/settings/notifications' },
        { icon: 'grid-outline', title: 'Home dashboard', href: '/settings/dashboard' },
      ],
    },
    {
      title: 'Data & privacy',
      items: [
        { icon: 'heart-outline', title: 'Health connections', href: '/health/connections' },
        { icon: 'sparkles-outline', title: 'AI assistant', href: '/settings/ai', value: prefs.ai_enabled ? 'On' : 'Off' },
        { icon: 'cloud-outline', title: 'Backup & sync', href: '/settings/sync', value: prefs.sync_enabled ? 'On' : 'Off' },
        { icon: 'download-outline', title: 'Export & import', href: '/settings/data' },
        { icon: 'phone-portrait-outline', title: Platform.OS === 'web' ? 'Install & offline' : 'App & storage', href: '/settings/app' },
      ],
    },
    {
      title: 'Testing & feedback',
      items: [
        { icon: 'checkbox-outline', title: 'Test Forge on this phone', href: '/settings/device-test' },
        { icon: 'bug-outline', title: 'Report a problem', href: '/settings/report' },
        { icon: 'document-text-outline', title: 'Release notes', href: '/settings/releases', value: APP_VERSION },
      ],
    },
    {
      title: 'About',
      items: [{ icon: 'information-circle-outline', title: 'About, privacy & data sources', href: '/settings/about' }],
    },
  ];

  return (
    <Screen tabBar title="Profile">
      <Card>
        <Row gap={space.lg}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="h2" tone="accent">
              {initials || '🙂'}
            </Text>
          </View>
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="h2">{profile.display_name || 'Athlete'}</Text>
            <Text variant="small" tone="muted">
              {[
                goal ? FITNESS_GOAL_LABELS[goal.type] : null,
                profile.birth_date ? `${ageFromBirthDate(profile.birth_date)} y` : null,
                profile.onboarded_at ? `since ${formatDay(dayKey(profile.onboarded_at), 'short')}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </Stack>
        </Row>
      </Card>
      <Row gap={space.sm}>
        <StatTile style={{ flex: 1 }} label="Workouts" value={totals.count.toLocaleString()} onPress={() => router.push('/history')} />
        <StatTile style={{ flex: 1 }} label="Weight" value={weight == null ? '—' : `${trimNumber(fromKg(weight, u), 1)}`} sub={weight == null ? undefined : u} onPress={() => router.push('/body')} />
        <StatTile
          style={{ flex: 1 }}
          label="Target"
          value={goal?.target_weight_kg ? trimNumber(fromKg(goal.target_weight_kg, u), 1) : '—'}
          sub={goal?.target_weight_kg ? u : undefined}
          onPress={() => router.push('/settings/goals')}
        />
      </Row>
      {sections.map((s) => (
        <Stack key={s.title} gap={space.xs}>
          <Text variant="overline" tone="muted">
            {s.title}
          </Text>
          <Group>
            {s.items.map((i) => (
              <ListRow key={i.title} icon={i.icon} title={i.title} value={i.value} onPress={() => router.push(i.href)} />
            ))}
          </Group>
        </Stack>
      ))}
      <Text variant="caption" tone="faint" center>
        Forge stores your data on this device. It is never sold or used for advertising.
      </Text>
      <Text variant="caption" tone="faint" center selectable accessibilityLabel={`Forge version ${APP_VERSION}, build ${BUILD_ID}`}>
        Forge {APP_VERSION} · build {BUILD_ID}
      </Text>
    </Screen>
  );
}
