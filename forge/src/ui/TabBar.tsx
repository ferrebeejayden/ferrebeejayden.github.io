import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tutorialAnchor } from '@/features/tutorial/anchors';
import { TAB_ANCHOR } from '@/features/tutorial/ids';
import { ActiveWorkoutBar } from '@/features/workout/ActiveWorkoutBar';
import { haptic } from '@/services/haptics';

import { contentColumn, TAB_BAR_HEIGHT } from './layout';
import { NAV_SECTIONS, type SectionKey } from './nav';
import { Gradient } from './PanelSheen';
import { glow, sheenColors } from './panels';
import { Icon, Text, type IconName } from './primitives';
import { useBreakpoint } from './responsive';
import { useTheme } from './theme';
import { radius } from './tokens';
import { insetFocus } from './web';

/**
 * Appearance → Navigation: a solid bar (default; content never shows through it) or a
 * translucent one. Translucent bars blur what scrolls under them on the web (as iOS does) so
 * text behind doesn't ghost through; native keeps the plain translucent fill.
 */
const webBlur = Platform.OS === 'web' ? ({ backdropFilter: 'saturate(180%) blur(20px)' } as unknown as ViewStyle) : null;

const ICONS: Record<string, [IconName, IconName]> = Object.fromEntries(NAV_SECTIONS.map((s) => [s.key, s.icon]));

/** Bottom tab bar on phones. Tablets and desktop windows use the side navigation (Sidebar.tsx). */
export function TabBar({ state, descriptors, navigateToTab, emitter }: BottomTabBarProps) {
  const { c, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { wide } = useBreakpoint();
  if (wide) return null;
  const translucent = ui.navStyle === 'translucent';
  // Glass panels: a luminous hairline along the top of the bar; Glow: a soft halo on the selected tab.
  const glass = ui.panels === 'glass';
  const tabGlow = glow(c.accent, ui.glow, 'tab', c.mode);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      <View pointerEvents="box-none" style={contentColumn}>
        <ActiveWorkoutBar />
      </View>
      {/* The bar's background spans the window; its tabs stay in the centred content column on wide screens. */}
      <View style={[{ height: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom, backgroundColor: c.tabBar, borderTopWidth: 1, borderTopColor: c.border }, translucent && webBlur]}>
        {glass && <Gradient colors={sheenColors(c).edge} direction="right" style={{ position: 'absolute', left: 0, right: 0, top: -1, height: 1 }} />}
        <View accessibilityRole="tablist" style={[{ flex: 1, flexDirection: 'row' }, contentColumn]}>
          {state.routes.map((route, i) => {
            const focused = state.index === i;
            const opts = descriptors[route.key]?.options;
            const label = (opts?.title as string) ?? route.name;
            const [off, on] = ICONS[route.name] ?? ['ellipse-outline', 'ellipse'];
            const showLabel = ui.navLabels === 'always' || (ui.navLabels === 'selected' && focused);
            return (
              <Pressable
                key={route.key}
                {...(TAB_ANCHOR[route.name as SectionKey] ? tutorialAnchor(TAB_ANCHOR[route.name as SectionKey]) : null)}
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
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.lg }}
                {...insetFocus}
              >
                {/* The selected tab is marked by a filled icon on a soft accent pill, not colour alone. */}
                <View
                  style={[
                    { width: 52, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? c.accentSoft : 'transparent' },
                    focused && tabGlow ? { boxShadow: tabGlow } : null,
                  ]}
                >
                  <Icon name={focused ? on : off} size={22} color={focused ? c.accent : c.textMuted} />
                </View>
                {showLabel && (
                  <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, lineHeight: 13, color: focused ? c.text : c.textMuted, fontWeight: focused ? '600' : '500' }}>
                    {label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
