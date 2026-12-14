/**
 * Where to go from the Training tab: the main destinations as a grid of tiles (My training plan,
 * My workouts, Explore plans, Exercise library, Workout history, Training analytics), then one
 * compact row for records, the muscle map and gyms, so every Training screen stays one tap away.
 * Each tile's accessible name is its title; its subtitle is the hint. Tiles narrower than
 * `STACK_BELOW` (phones, the tablet column) put the icon above the words so every title stays on
 * one line; desktop's three across keep the icon beside them.
 */
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { activeProgram } from '@/db/repos/programs';
import { sessionTotals } from '@/db/repos/sessions';
import { InfoSection, RowGrid, tileIconColor } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

/** Tile width (pt) below which the icon goes above the title. */
const STACK_BELOW = 200;
const GRID_GAP = space.sm;

interface Link {
  key: string;
  title: string;
  subtitle: string;
  icon: IconName;
  color: string;
  href: Href;
}

export function TrainingLinks({ cols = 2 }: { cols?: number }) {
  const { c } = useTheme();
  const program = useLive(activeProgram, [], ['programs']);
  const count = useLive(() => sessionTotals().count, [], ['workout_sessions']);
  const [width, setWidth] = useState(0);
  // Before the first layout, guess from the column count so the tiles don't jump.
  const stacked = width > 0 ? (width - GRID_GAP * (cols - 1)) / cols < STACK_BELOW : cols < 3;
  const links: Link[] = [
    {
      key: 'plan',
      title: 'My training plan',
      subtitle: program ? program.name : 'Your plans',
      icon: 'calendar-outline',
      color: c.category.mobility,
      href: program ? { pathname: '/programs/[id]', params: { id: program.id } } : '/programs',
    },
    { key: 'workouts', title: 'My workouts', subtitle: 'Saved workouts', icon: 'albums-outline', color: c.category.strength, href: '/templates' },
    { key: 'explore', title: 'Explore plans', subtitle: 'Ready-made plans', icon: 'map-outline', color: c.category.hypertrophy, href: '/plans' },
    { key: 'exercises', title: 'Exercise library', subtitle: 'Form and history', icon: 'library-outline', color: c.accent, href: '/exercises' },
    { key: 'history', title: 'Workout history', subtitle: count ? `${count.toLocaleString()} workout${count === 1 ? '' : 's'}` : 'Every workout you log', icon: 'time-outline', color: c.category.cardio, href: '/history' },
    { key: 'analytics', title: 'Training analytics', subtitle: 'Charts and trends', icon: 'stats-chart-outline', color: c.info, href: '/progress' },
  ];
  return (
    <InfoSection title="Training">
      <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        <RowGrid cols={cols} gap={GRID_GAP}>
          {links.map((l) => (
            <LinkTile key={l.key} link={l} stacked={stacked} />
          ))}
        </RowGrid>
      </View>
      <Row gap={space.sm} wrap>
        <SmallLink icon="trophy-outline" color={c.gold} label="Records" a11y="Personal records" href="/progress/records" />
        <SmallLink icon="body-outline" color={c.category.cardio} label="Muscle map" a11y="Muscle map" href="/progress/muscles" />
        <SmallLink icon="business-outline" color={c.category.strength} label="Gyms" a11y="Gyms & equipment" href="/gyms" />
      </Row>
    </InfoSection>
  );
}

function LinkTile({ link: l, stacked }: { link: Link; stacked: boolean }) {
  const { c, ui } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={l.title}
      accessibilityHint={l.subtitle}
      onPress={() => {
        haptic('selection');
        router.push(l.href);
      }}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 60,
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'flex-start' : 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: space.sm,
        borderRadius: ui.cardRadius,
        borderWidth: ui.borderWidth || 1,
        borderColor: c[ui.borderTone],
        backgroundColor: pressed ? c.surface2 : c.surface,
      })}
      {...insetFocus}
    >
      <IconTile icon={l.icon} color={tileIconColor(c, l.color)} size={28} iconSize={16} />
      <View style={stacked ? { alignSelf: 'stretch', minWidth: 0 } : { flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong" numberOfLines={2}>
          {l.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {l.subtitle}
        </Text>
      </View>
    </Pressable>
  );
}

function SmallLink({ icon, color, label, a11y, href }: { icon: IconName; color: string; label: string; a11y: string; href: Href }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => {
        haptic('selection');
        router.push(href);
      }}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: space.md,
        borderRadius: radius.pill,
        backgroundColor: pressed ? c.surface3 : c.surface2,
      })}
      {...insetFocus}
    >
      <Icon name={icon} size={16} color={tileIconColor(c, color)} />
      <Text variant="small" weight="600">
        {label}
      </Text>
    </Pressable>
  );
}
