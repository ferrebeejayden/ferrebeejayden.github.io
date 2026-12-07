/** Quick actions on the Training tab: build a workout, freestyle, explore plans, history. */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { startEmptyFlow } from '@/features/workout/start';
import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Columns } from '@/ui/layout';
import { Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { iconInk } from './ink';

interface Action {
  title: string;
  sub: string;
  icon: IconName;
  color: string;
  onPress: () => void;
}

/** `compact`: icon beside a one-line title (phones and the desktop side column). */
export function QuickActions({ cols, compact }: { cols: number; compact?: boolean }) {
  const { c } = useTheme();
  const actions: Action[] = [
    { title: 'Build a workout', sub: 'Pick exercises, sets and rest', icon: 'construct-outline', color: c.accent, onPress: () => router.push({ pathname: '/templates/[id]', params: { id: 'new' } }) },
    { title: 'Freestyle workout', sub: 'Start now, add as you go', icon: 'flash-outline', color: c.category.cardio, onPress: startEmptyFlow },
    { title: 'Explore training plans', sub: 'Ready-made weekly plans', icon: 'compass-outline', color: c.category.strength, onPress: () => router.push('/plans') },
    { title: 'Workout history', sub: 'Every session you logged', icon: 'time-outline', color: c.category.mobility, onPress: () => router.push('/history') },
  ];
  return (
    <Columns cols={cols} gap={space.sm}>
      {actions.map((a) => (
        <ActionTile key={a.title} a={a} compact={compact} />
      ))}
    </Columns>
  );
}

function ActionTile({ a, compact }: { a: Action; compact?: boolean }) {
  const { c } = useTheme();
  if (compact)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a.title}
        accessibilityHint={a.sub}
        onPress={() => {
          haptic('selection');
          a.onPress();
        }}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 64,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          backgroundColor: pressed ? c.surface2 : c.surface,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: c.border,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
        })}
        {...insetFocus}
      >
        <IconTile icon={a.icon} color={iconInk(c, a.color)} size={36} />
        <Text variant="smallStrong" numberOfLines={2} style={{ flex: 1 }}>
          {a.title}
        </Text>
      </Pressable>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a.title}
      accessibilityHint={a.sub}
      onPress={() => {
        haptic('selection');
        a.onPress();
      }}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 112,
        backgroundColor: pressed ? c.surface2 : c.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: c.border,
        padding: space.md,
        gap: space.sm,
      })}
      {...insetFocus}
    >
      <IconTile icon={a.icon} color={iconInk(c, a.color)} size={40} />
      <View style={{ gap: 2 }}>
        <Text variant="smallStrong" numberOfLines={2}>
          {a.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {a.sub}
        </Text>
      </View>
    </Pressable>
  );
}
