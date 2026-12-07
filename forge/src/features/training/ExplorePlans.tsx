/**
 * "Explore training plans" teaser: a few training-split categories linking into the plan
 * library (which owns the plans themselves).
 */
import { router, type Href } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { haptic } from '@/services/haptics';
import { IconTile } from '@/ui/components';
import { Columns } from '@/ui/layout';
import { Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, type Palette } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { iconInk } from './ink';

/** Category keys passed to the library as `/plans?category=…`. */
export const PLAN_TEASERS: { category: string; title: string; sub: string; icon: IconName; color: (c: Palette) => string }[] = [
  { category: 'push-pull-legs', title: 'Push / Pull / Legs', sub: '3–6 days · gym', icon: 'barbell-outline', color: (c) => c.category.hypertrophy },
  { category: 'upper-lower', title: 'Upper / Lower', sub: '4 days · gym', icon: 'swap-vertical-outline', color: (c) => c.category.strength },
  { category: 'full-body', title: 'Full body', sub: '2–3 days · any setup', icon: 'body-outline', color: (c) => c.category.cardio },
  { category: 'home-dumbbell', title: 'Home dumbbell', sub: 'Dumbbells and a bench', icon: 'home-outline', color: (c) => c.category.mobility },
];

export const planCategoryHref = (category: string): Href => ({ pathname: '/plans', params: { category } });

/** `scroll`: a horizontal row (phones); otherwise a grid of `cols` columns. */
export function ExplorePlans({ scroll, cols = 4 }: { scroll?: boolean; cols?: number }) {
  const cards = PLAN_TEASERS.map((p) => <TeaserCard key={p.category} p={p} width={scroll ? 168 : undefined} />);
  if (scroll)
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm }}>
        {cards}
      </ScrollView>
    );
  return (
    <Columns cols={cols} gap={space.sm}>
      {cards}
    </Columns>
  );
}

function TeaserCard({ p, width }: { p: (typeof PLAN_TEASERS)[number]; width?: number }) {
  const { c } = useTheme();
  const color = p.color(c);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${p.title} training plans`}
      accessibilityHint={p.sub}
      onPress={() => {
        haptic('selection');
        router.push(planCategoryHref(p.category));
      }}
      style={({ pressed }) => ({
        width,
        flex: width ? undefined : 1,
        minHeight: 120,
        backgroundColor: pressed ? c.surface2 : c.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: c.border,
        padding: space.md,
        gap: space.sm,
        overflow: 'hidden',
      })}
      {...insetFocus}
    >
      {/* A thin band in the category colour (identified by the title, never by colour alone). */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 3, backgroundColor: color }} />
      <Row justify="space-between" align="flex-start">
        <IconTile icon={p.icon} color={iconInk(c, color)} size={36} />
        <Icon name="arrow-forward" size={16} color={c.textFaint} />
      </Row>
      <View style={{ gap: 2 }}>
        <Text variant="smallStrong" numberOfLines={2}>
          {p.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {p.sub}
        </Text>
      </View>
    </Pressable>
  );
}
