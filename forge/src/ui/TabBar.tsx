import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActiveWorkoutBar } from '@/features/workout/ActiveWorkoutBar';
import { haptic } from '@/services/haptics';

import { contentColumn, TAB_BAR_HEIGHT } from './layout';
import { Icon, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { radius } from './tokens';
import { insetFocus } from './web';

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
      <View pointerEvents="box-none" style={contentColumn}>
        <ActiveWorkoutBar />
      </View>
      {/* The bar's background spans the window; its tabs stay in the centred content column on wide screens. */}
      <View style={{ height: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom, backgroundColor: c.tabBar, borderTopWidth: 1, borderTopColor: c.border }}>
        <View accessibilityRole="tablist" style={[{ flex: 1, flexDirection: 'row' }, contentColumn]}>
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
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: radius.lg }}
                {...insetFocus}
              >
                <Icon name={focused ? on : off} size={24} color={focused ? c.accent : c.textMuted} />
                <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 11, lineHeight: 14, color: focused ? c.text : c.textMuted, fontWeight: focused ? '600' : '500' }}>
                  {label}
                </Text>
                <View style={{ width: 4, height: 4, borderRadius: radius.pill, backgroundColor: focused ? c.accent : 'transparent', marginTop: -1 }} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
