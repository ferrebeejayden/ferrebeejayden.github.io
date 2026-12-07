import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActiveWorkoutBar } from '@/features/workout/ActiveWorkoutBar';
import { haptic } from '@/services/haptics';

import { contentColumn, TAB_BAR_HEIGHT } from './layout';
import { NAV_SECTIONS } from './nav';
import { Icon, Text, type IconName } from './primitives';
import { useBreakpoint } from './responsive';
import { useTheme } from './theme';
import { radius } from './tokens';
import { insetFocus } from './web';

/**
 * The bar is slightly see-through; on the web, blur what scrolls under it (as iOS does) so text
 * behind it doesn't ghost through. Native keeps the plain translucent fill.
 */
const webBlur = Platform.OS === 'web' ? ({ backdropFilter: 'saturate(180%) blur(20px)' } as unknown as ViewStyle) : null;

const ICONS: Record<string, [IconName, IconName]> = Object.fromEntries(NAV_SECTIONS.map((s) => [s.key, s.icon]));

/** Bottom tab bar on phones. Tablets and desktop windows use the side navigation (Sidebar.tsx). */
export function TabBar({ state, descriptors, navigateToTab, emitter }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { wide } = useBreakpoint();
  if (wide) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      <View pointerEvents="box-none" style={contentColumn}>
        <ActiveWorkoutBar />
      </View>
      {/* The bar's background spans the window; its tabs stay in the centred content column on wide screens. */}
      <View style={[{ height: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom, backgroundColor: c.tabBar, borderTopWidth: 1, borderTopColor: c.border }, webBlur]}>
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
                aria-selected={focused}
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
