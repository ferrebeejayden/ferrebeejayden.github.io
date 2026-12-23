/**
 * Side navigation for tablets (an icon rail) and desktop windows (a labelled sidebar with
 * training shortcuts). Phones use the bottom tab bar instead (TabBar.tsx).
 */
import { router, usePathname, type Href } from 'expo-router';
import { Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatDuration } from '@/core/dates';
import { activeMs, isPaused } from '@/core/training/workoutTime';
import { draftStats } from '@/core/workout';
import { tutorialAnchor } from '@/features/tutorial/anchors';
import { TAB_ANCHOR } from '@/features/tutorial/ids';
import { useNow } from '@/hooks/useNow';
import { haptic } from '@/services/haptics';
import { useWorkout } from '@/state/workout';

import { Logo } from './Logo';
import { NAV_SECTIONS, NAV_SHORTCUTS, sectionForPath, type NavSection } from './nav';
import { Icon, Text, type IconName } from './primitives';
import { RAIL_WIDTH, SIDEBAR_WIDTH } from './responsive';
import { useTheme } from './theme';
import { radius, space, touch } from './tokens';
import { insetFocus } from './web';

const go = (href: Href) => {
  haptic('selection');
  router.navigate(href);
};

export function Sidebar({ compact }: { compact: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const active = sectionForPath(path);
  const width = compact ? RAIL_WIDTH : SIDEBAR_WIDTH;
  return (
    <View
      accessibilityRole={Platform.OS === 'web' ? ('navigation' as never) : undefined}
      accessibilityLabel="Main navigation"
      style={{ width, backgroundColor: c.surface, borderRightWidth: 1, borderRightColor: c.border, paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: compact ? space.sm : space.md, gap: compact ? space.xs : 2 }} showsVerticalScrollIndicator={false}>
        <Brand compact={compact} />
        {NAV_SECTIONS.map((s) => (compact ? <RailItem key={s.key} s={s} active={active === s.key} /> : <SideItem key={s.key} s={s} active={active === s.key} />))}
        {!compact && (
          <>
            <Text variant="overline" tone="faint" style={{ marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.md }}>
              Training
            </Text>
            {NAV_SHORTCUTS.filter((x) => x.section === 'training').map((x) => (
              <Shortcut key={x.label} label={x.label} icon={x.icon} href={x.href} current={path === x.href || (x.href !== '/training' && path.startsWith(String(x.href)))} />
            ))}
          </>
        )}
        <View style={{ flex: 1, minHeight: space.lg }} />
        <WorkoutInProgress compact={compact} />
      </ScrollView>
    </View>
  );
}

function Brand({ compact }: { compact: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: compact ? 0 : space.md, justifyContent: compact ? 'center' : 'flex-start', marginBottom: space.lg, minHeight: 36 }}>
      {/* The app icon itself; next to the word "Forge" it is decoration only. */}
      <View aria-hidden={!compact}>
        <Logo size={32} />
      </View>
      {!compact && (
        <Text variant="h2" style={{ letterSpacing: -0.4 }}>
          Forge
        </Text>
      )}
    </View>
  );
}

function SideItem({ s, active }: { s: NavSection; active: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      {...tutorialAnchor(TAB_ANCHOR[s.key])}
      accessibilityRole="link"
      accessibilityLabel={s.label}
      aria-current={active ? 'page' : undefined}
      onPress={() => go(s.href)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: touch.min,
        paddingHorizontal: space.md,
        borderRadius: radius.lg,
        backgroundColor: active ? c.accentSoft : pressed ? c.surface3 : hovered ? c.surface2 : 'transparent',
      })}
      {...insetFocus}
    >
      <Icon name={active ? s.icon[1] : s.icon[0]} size={22} color={active ? c.accent : c.textMuted} />
      <Text variant={active ? 'bodyStrong' : 'body'} color={active ? c.text : c.textMuted}>
        {s.label}
      </Text>
    </Pressable>
  );
}

function RailItem({ s, active }: { s: NavSection; active: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      {...tutorialAnchor(TAB_ANCHOR[s.key])}
      accessibilityRole="link"
      accessibilityLabel={s.label}
      aria-current={active ? 'page' : undefined}
      onPress={() => go(s.href)}
      style={({ pressed }) => ({ alignItems: 'center', gap: 4, paddingVertical: space.xs, opacity: pressed ? 0.7 : 1, borderRadius: radius.lg })}
      {...insetFocus}
    >
      <View style={{ width: 56, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? c.accentSoft : 'transparent' }}>
        <Icon name={active ? s.icon[1] : s.icon[0]} size={22} color={active ? c.accent : c.textMuted} />
      </View>
      <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} color={active ? c.text : c.textMuted} weight={active ? '700' : '500'}>
        {s.label}
      </Text>
    </Pressable>
  );
}

function Shortcut({ label, icon, href, current }: { label: string; icon: IconName; href: Href; current: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      aria-current={current ? 'page' : undefined}
      onPress={() => go(href)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: touch.min,
        paddingHorizontal: space.md,
        borderRadius: radius.md,
        backgroundColor: pressed ? c.surface3 : hovered || current ? c.surface2 : 'transparent',
      })}
      {...insetFocus}
    >
      <Icon name={icon} size={18} color={current ? c.accent : c.textFaint} />
      {/* The current page is bold as well as tinted, so it isn't told apart by colour alone. */}
      <Text variant={current ? 'smallStrong' : 'small'} color={current ? c.text : c.textMuted}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The "workout in progress" card, in the sidebar instead of above the tab bar. */
function WorkoutInProgress({ compact }: { compact: boolean }) {
  const draft = useWorkout((s) => s.draft);
  const paused = isPaused(draft);
  const now = useNow(1000, !!draft && !paused);
  const { c } = useTheme();
  if (!draft) return null;
  const st = draftStats(draft);
  // Paused time is left out; while paused the clock stops.
  const elapsed = formatDuration(Math.floor(activeMs(draft, paused ? Date.now() : now) / 1000));
  const box: ViewStyle = compact
    ? { alignItems: 'center', gap: 4, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: c.accentSoft }
    : { gap: 2, padding: space.md, borderRadius: radius.lg, backgroundColor: c.accentSoft, borderWidth: 1, borderColor: c.borderStrong };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Resume ${draft.name}, ${elapsed}`} onPress={() => router.push('/workout')} style={({ pressed }) => [box, pressed && { opacity: 0.8 }]} {...insetFocus}>
      {compact ? (
        <>
          <Icon name={paused ? 'pause-circle' : 'play-circle'} size={24} color={paused ? c.warning : c.accent} />
          <Text variant="caption" tabular weight="700">
            {elapsed}
          </Text>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
            <Text variant="overline" tone={paused ? 'warning' : 'accent'}>
              {paused ? 'Paused' : 'In progress'}
            </Text>
          </View>
          <Text variant="smallStrong" numberOfLines={1}>
            {draft.name}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {elapsed} · {st.done}/{st.sets} sets
          </Text>
        </>
      )}
    </Pressable>
  );
}
