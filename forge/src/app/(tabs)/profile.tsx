/**
 * Profile hub: the person (avatar, name, goal, age, member since) as the header, their logged
 * progress (workouts, hours trained, exercises with a record), then the settings and data
 * groups. Training destinations live on the Training tab. Tablet and desktop show the groups
 * in two columns that run the full height of the page, so neither side leaves a gap.
 */
import { getOwner } from '@/features/account/ownership';
import { router, type Href } from 'expo-router';
import { Platform, Pressable, useColorScheme, View } from 'react-native';

import { ageFromBirthDate, MONTHS_SHORT } from '@/core/dates';
import { FITNESS_GOAL_LABELS } from '@/core/types';
import { sessionTotals } from '@/db/repos/sessions';
import { getActiveGoal } from '@/db/repos/settings';
import { AchievementsShelf, AttributesPanel, CharacterHero } from '@/features/profile/CharacterSheet';
import { useProgression } from '@/features/progression/useProgression';
import { PROFILE_STAT_TABLES, recordExerciseCount } from '@/features/profile/data';
import { profileGroups, toneColor, type SettingsGroupDef, type SettingsRowDef } from '@/features/profile/settingsGroups';
import { themeSummary } from '@/features/settings/themeSummary';
import { TileRow } from '@/features/settings/ui';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { replayTutorial } from '@/features/tutorial/state';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { aiAvailable } from '@/services/ai/client';
import { backendConfigured, friendsConfigured } from '@/services/supabase';
import { Group, Screen } from '@/ui/layout';
import { Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

export default function Profile() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const system = useColorScheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const goal = useLive(getActiveGoal, [], ['goals']);
  const totals = useLive(() => sessionTotals(), [], PROFILE_STAT_TABLES);
  const records = useLive(recordExerciseCount, [], PROFILE_STAT_TABLES);
  const owner = useLive(getOwner, [], ['kv:account.owner']);
  const theme = themeSummary(prefs.theme, prefs.accent, prefs.custom_accent, system === 'light' ? 'light' : 'dark', prefs.appearance);
  // The goal is already in the header facts, so the Goals row carries no value.
  const groups = profileGroups({
    workoutCount: totals.count,
    unitWeight: prefs.unit_weight,
    unitDistance: prefs.unit_distance,
    themeLabel: theme.label,
    aiOn: prefs.ai_enabled,
    syncOn: prefs.sync_enabled,
    friendsServer: friendsConfigured(),
    aiServer: aiAvailable(),
    syncServer: backendConfigured(),
    accountEmail: owner?.email ?? null,
    web: Platform.OS === 'web',
    version: APP_VERSION,
  });
  const name = profile.display_name || 'Athlete';
  const facts = [
    goal ? FITNESS_GOAL_LABELS[goal.type] : null,
    profile.birth_date ? `${ageFromBirthDate(profile.birth_date)} years old` : null,
    profile.onboarded_at ? `Since ${MONTHS_SHORT[new Date(profile.onboarded_at).getMonth()]} ${new Date(profile.onboarded_at).getFullYear()}` : null,
  ].filter(Boolean);
  const hours = totals.seconds / 3600;
  const state = useProgression();

  // Logged progress only: zero shows as 0, and nothing is estimated.
  const stats = (
    <Card padded={false} style={{ flexDirection: 'row', overflow: 'hidden' }}>
      <Stat value={totals.count.toLocaleString()} label={totals.count === 1 ? 'workout' : 'workouts'} a11y={`${totals.count} workouts logged. Open workout history`} onPress={() => router.push('/history')} first />
      <Stat
        value={hours >= 10 ? Math.round(hours).toLocaleString() : hours.toFixed(1).replace(/\.0$/, '')}
        label="hours trained"
        a11y={`${hours.toFixed(1)} hours trained. Open progress`}
        onPress={() => router.push('/progress')}
      />
      <Stat value={records.toLocaleString()} label={records === 1 ? 'record' : 'records'} a11y={`Personal records in ${records} exercises. Open personal records`} onPress={() => router.push('/progress/records')} />
    </Card>
  );

  const footer = (
    <Stack gap={space.xs} style={{ paddingTop: space.xs }}>
      <Row gap={6} justify="center">
        <Icon name="lock-closed-outline" size={14} color={c.textFaint} />
        <Text variant="caption" tone="faint" center>
          Stored on this device. Never sold or used for ads.
        </Text>
      </Row>
      <Text variant="caption" tone="faint" center selectable accessibilityLabel={`Forge version ${APP_VERSION}, build ${BUILD_ID}`}>
        Forge {APP_VERSION} · build {BUILD_ID}
      </Text>
    </Stack>
  );

  const groupViews = withTourRow(groups).map((g) => <SettingsGroup key={g.key} group={g} swatch={theme.swatch} />);

  const hero = <CharacterHero state={state} facts={facts as string[]} />;
  const character = (
    <>
      <AttributesPanel state={state} />
      <AchievementsShelf state={state} />
    </>
  );

  return (
    <Screen tabBar width={bp === 'phone' ? 'narrow' : 'wide'}>
      {bp === 'phone' ? (
        <>
          <TutorialAnchor id="profile.main" style={{ marginTop: space.sm }}>
            {hero}
          </TutorialAnchor>
          {stats}
          {character}
          {groupViews}
        </>
      ) : (
        <>
          {/* Two independent columns all the way down, so neither side leaves a gap under the
              shorter top block: the person and their groups on the left, the character on the right. */}
          <Row gap={space.lg} align="flex-start" style={{ marginTop: space.sm }}>
            <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
              <TutorialAnchor id="profile.main">{hero}</TutorialAnchor>
              {stats}
              {groupViews.filter((_, i) => i % 2 === 0)}
            </Stack>
            <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
              {character}
              {groupViews.filter((_, i) => i % 2 === 1)}
            </Stack>
          </Row>
        </>
      )}
      {footer}
    </Screen>
  );
}

/** Help & about opens with the app tour: an action (it shows the tour again from Home), not a page. */
const TOUR_ROW: SettingsRowDef = { key: 'tour', title: 'Show the app tour', subtitle: 'A short walk through each tab', icon: 'compass-outline', tone: 'accent', href: '/' };

function withTourRow(groups: SettingsGroupDef[]): SettingsGroupDef[] {
  return groups.map((g) => (g.key === 'help' ? { ...g, rows: [TOUR_ROW, ...g.rows] } : g));
}

function Stat({ value, label, a11y, onPress, first }: { value: string; label: string; a11y: string; onPress: () => void; first?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: 60,
        paddingVertical: space.sm,
        paddingHorizontal: space.xs,
        alignItems: 'center',
        justifyContent: 'center',
        borderLeftWidth: first ? 0 : 1,
        borderLeftColor: c.border,
        backgroundColor: pressed ? c.surface2 : 'transparent',
      })}
      {...insetFocus}
    >
      <Text variant="h2" tabular numberOfLines={1}>
        {value}
      </Text>
      <Text variant="caption" tone="muted" center numberOfLines={2}>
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
      <Text variant="overline" tone="muted" accessibilityRole="header" style={{ paddingHorizontal: 2, paddingTop: space.xs }}>
        {group.title}
      </Text>
      <Group>
        {group.rows.map((r) => (
          <TileRow
            key={r.key}
            dense
            icon={r.icon}
            color={toneColor(c, r.tone)}
            title={r.title}
            subtitle={r.subtitle}
            value={r.value}
            right={r.key === 'appearance' ? <ThemeSwatch colors={swatch} /> : undefined}
            onPress={() => (r.key === TOUR_ROW.key ? replayTutorial() : router.push(r.href as Href))}
          />
        ))}
      </Group>
    </Stack>
  );
}
