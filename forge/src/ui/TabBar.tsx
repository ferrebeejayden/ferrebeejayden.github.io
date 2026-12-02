import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActiveWorkoutBar } from '@/features/workout/ActiveWorkoutBar';
import { haptic } from '@/services/haptics';

import { TAB_BAR_HEIGHT } from './layout';
import { Icon, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { radius, space } from './tokens';

const ICONS: Record<string, [IconName, IconName]> = {
  index: ['home-outline', 'home'],
  training: ['barbell-outline', 'barbell'],
  nutrition: ['nutrition-outline', 'nutrition'],
  health: ['heart-outline', 'heart'],
  profile: ['person-circle-outline', 'person-circle'],
};

export function TabBar({ state, descriptors, navigateToTab, emitter }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      <ActiveWorkoutBar />
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingBottom: insets.bottom,
          backgroundColor: c.tabBar,
          borderTopWidth: 1,
          borderTopColor: c.border,
        }}
      >
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const opts = descriptors[route.key]?.options;
          const label = (opts?.title as string) ?? route.name;
          const [off, on] = ICONS[route.name] ?? ['ellipse-outline', 'ellipse'];
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              onPress={() => {
                const ev = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !ev.defaultPrevented) {
                  haptic('selection');
                  navigateToTab(route.key);
                }
              }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }}
            >
              <Icon name={focused ? on : off} size={24} color={focused ? c.accent : c.textMuted} />
              <Text variant="caption" style={{ fontSize: 10.5, color: focused ? c.text : c.textMuted }}>
                {label}
              </Text>
              <View style={{ width: 4, height: 4, borderRadius: radius.pill, backgroundColor: focused ? c.accent : 'transparent', marginTop: -1 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: 0, marginBottom: space.xs }} />
    </View>
  );
}
