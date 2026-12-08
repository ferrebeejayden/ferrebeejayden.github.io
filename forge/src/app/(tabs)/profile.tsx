import { router, type Href } from 'expo-router';
import { Platform, Pressable, useColorScheme, View } from 'react-native';

import { ageFromBirthDate, MONTHS_SHORT } from '@/core/dates';
import { FITNESS_GOAL_LABELS } from '@/core/types';
import { fromKg, trimNumber } from '@/core/units';
import { latestWeightKg } from '@/db/repos/body';
import { sessionTotals } from '@/db/repos/sessions';
import { getActiveGoal } from '@/db/repos/settings';
import { profileGroups, toneColor, type SettingsGroupDef } from '@/features/profile/settingsGroups';
import { themeSummary } from '@/features/settings/themeSummary';
import { TileRow } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { FadeIn, HeroCard } from '@/ui/components';
import { Group, Masonry, Screen } from '@/ui/layout';
import { Button, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

export default function Profile() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const system = useColorScheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const goal = useLive(getActiveGoal, [], ['goals']);
  const weight = useLive(() => latestWeightKg(), [], ['body_measurements']);
  const totals = useLive(() => sessionTotals(), [], ['workout_sessions']);
  const u = prefs.unit_weight;
  const theme = themeSummary(prefs.theme, prefs.accent, prefs.custom_accent, system === 'light' ? 'light' : 'dark', prefs.appearance);
  const groups = profileGroups({
    goalLabel: goal ? FITNESS_GOAL_LABELS[goal.type] : null,
    workoutCount: totals.count,
    unitWeight: u,
    unitDistance: prefs.unit_distance,
    themeLabel: theme.label,
    aiOn: prefs.ai_enabled,
    syncOn: prefs.sync_enabled,
    web: Platform.OS === 'web',
    version: APP_VERSION,
  });
  const initials = (profile.display_name ?? '')
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const facts = [
    goal ? FITNESS_GOAL_LABELS[goal.type] : null,
    profile.birth_date ? `${ageFromBirthDate(profile.birth_date)} years old` : null,
    profile.onboarded_at ? `Member since ${MONTHS_SHORT[new Date(profile.onboarded_at).getMonth()]} ${new Date(profile.onboarded_at).getFullYear()}` : null,
  ].filter(Boolean);

  const card = (
    <HeroCard>
      <Row gap={space.lg}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.accentDim, borderWidth: 1, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
          {initials ? (
            <Text variant="h1" tone="accent">
              {initials}
            </Text>
          ) : (
            <Icon name="person" size={30} color={c.accent} />
          )}
        </View>
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="h1" numberOfLines={2}>
            {profile.display_name || 'Athlete'}
          </Text>
          {facts.length > 0 && (
            <Text variant="small" tone="muted">
              {facts.join(' · ')}
            </Text>
          )}
        </Stack>
      </Row>
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md }}>
        <ProfileStat label="Workouts" value={totals.count.toLocaleString()} onPress={() => router.push('/history')} first />
        <ProfileStat label="Weight" value={weight == null ? null : trimNumber(fromKg(weight, u), 1)} unit={u} onPress={() => router.push('/body')} />
        <ProfileStat label="Goal weight" value={goal?.target_weight_kg ? trimNumber(fromKg(goal.target_weight_kg, u), 1) : null} unit={u} onPress={() => router.push('/settings/goals')} />
      </View>
      <Button title="Edit profile & goals" icon="create-outline" variant="secondary" size="sm" onPress={() => router.push('/settings/goals')} style={{ alignSelf: 'flex-start' }} />
    </HeroCard>
  );

  const footer = (
    <Stack gap={space.xs} style={{ paddingTop: space.sm }}>
      <Row gap={6} justify="center">
        <Icon name="lock-closed-outline" size={14} color={c.textFaint} />
        <Text variant="caption" tone="faint" center>
          Your data is stored on this device. It is never sold or used for advertising.
        </Text>
      </Row>
      <Text variant="caption" tone="faint" center selectable accessibilityLabel={`Forge version ${APP_VERSION}, build ${BUILD_ID}`}>
        Forge {APP_VERSION} · build {BUILD_ID}
      </Text>
    </Stack>
  );

  const groupViews = groups.map((g) => <SettingsGroup key={g.key} group={g} swatch={theme.swatch} />);

  return (
    <Screen tabBar title="Profile" subtitle="Your details, settings and data" width={bp === 'phone' ? 'narrow' : 'wide'}>
      {bp === 'desktop' ? (
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
          <View style={{ width: 320, gap: space.md }}>
            <FadeIn>{card}</FadeIn>
            {footer}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Masonry cols={2}>{groupViews}</Masonry>
          </View>
        </View>
      ) : (
        <>
          <FadeIn>{card}</FadeIn>
          {bp === 'tablet' ? <Masonry cols={2}>{groupViews}</Masonry> : groupViews}
          {footer}
        </>
      )}
    </Screen>
  );
}

function ProfileStat({ label, value, unit, onPress, first }: { label: string; value: string | null; unit?: string; onPress: () => void; first?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value == null ? 'not set' : `${value}${unit ? ` ${unit}` : ''}`}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 52,
        paddingLeft: first ? 0 : space.md,
        borderLeftWidth: first ? 0 : 1,
        borderLeftColor: c.border,
        justifyContent: 'flex-start',
        opacity: pressed ? 0.7 : 1,
        borderRadius: radius.sm,
      })}
      {...insetFocus}
    >
      <Row gap={3} align="flex-end">
        <Text variant="h2" tabular numberOfLines={1} tone={value == null ? 'faint' : 'default'} style={{ flexShrink: 1 }}>
          {value ?? '—'}
        </Text>
        {unit && value != null && (
          <Text variant="caption" tone="muted" style={{ marginBottom: 3 }}>
            {unit}
          </Text>
        )}
      </Row>
      <Text variant="caption" tone="muted" numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Background, card and accent of the current theme as three overlapping dots. */
function ThemeSwatch({ colors }: { colors: [string, string, string] }) {
  const { c } = useTheme();
  return (
    <Row gap={0} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {colors.map((col, i) => (
        <View key={i} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: col, borderWidth: 1.5, borderColor: c.borderStrong, marginLeft: i ? -6 : 0 }} />
      ))}
    </Row>
  );
}

function SettingsGroup({ group, swatch }: { group: SettingsGroupDef; swatch: [string, string, string] }) {
  const { c } = useTheme();
  return (
    <Stack gap={space.xs}>
      <Text variant="overline" tone="muted" accessibilityRole="header" style={{ paddingHorizontal: 2, paddingTop: space.sm }}>
        {group.title}
      </Text>
      <Group>
        {group.rows.map((r) => (
          <TileRow
            key={r.key}
            icon={r.icon}
            color={toneColor(c, r.tone)}
            title={r.title}
            subtitle={r.subtitle}
            value={r.value}
            right={r.key === 'appearance' ? <ThemeSwatch colors={swatch} /> : undefined}
            onPress={() => router.push(r.href as Href)}
          />
        ))}
      </Group>
    </Stack>
  );
}
