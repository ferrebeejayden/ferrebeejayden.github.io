/**
 * Compact meal-distribution view (NU-15): kcal and protein by meal slot, per day on average.
 * Takes the output of `mealDistribution` (core/nutrition/mealDistribution), so the same card
 * works for a meal plan and for logged days (e.g. on Insights).
 */
import { View } from 'react-native';

import { proteinSkew, type MealDistribution } from '@/core/nutrition/mealDistribution';
import { formatKcal } from '@/core/nutrition/servings';
import { Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function MealDistributionView({ dist, empty = 'Nothing planned yet.' }: { dist: MealDistribution; empty?: string }) {
  const { c } = useTheme();
  const colors = [c.accent, c.accent2, c.protein, c.carbs, c.fat, c.info, c.fiber];
  const rows = dist.slots.filter((s) => s.kcal > 0 || s.protein > 0);
  if (!rows.length) {
    return (
      <Text variant="small" tone="muted">
        {empty}
      </Text>
    );
  }
  const colorOf = (id: string) => colors[dist.slots.findIndex((s) => s.id === id) % colors.length];
  const skew = proteinSkew(dist);
  return (
    <Stack gap={space.sm}>
      <View
        accessibilityRole="image"
        accessibilityLabel={`Calories by meal: ${rows.map((r) => `${r.name} ${pct(r.kcalShare)}`).join(', ')}`}
        style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2, backgroundColor: c.surface2 }}
      >
        {rows.map((r) => (
          <View key={r.id} style={{ flex: Math.max(0.0001, r.kcalShare), backgroundColor: colorOf(r.id) }} />
        ))}
      </View>
      {rows.map((r) => (
        <Row key={r.id} gap={space.sm} align="center" accessible accessibilityLabel={`${r.name}: ${formatKcal(r.kcal)} kcal, ${pct(r.kcalShare)} of calories, ${Math.round(r.protein)} grams protein`}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: colorOf(r.id) }} />
          <Text variant="small" style={{ flex: 1 }} numberOfLines={1}>
            {r.name}
          </Text>
          <Text variant="small" tone="muted" tabular style={{ minWidth: 92, textAlign: 'right' }}>
            {`${formatKcal(r.kcal)} kcal · ${pct(r.kcalShare)}`}
          </Text>
          <Text variant="small" tone="muted" tabular style={{ minWidth: 58, textAlign: 'right' }}>
            {`${Math.round(r.protein)} g P`}
          </Text>
        </Row>
      ))}
      <Text variant="caption" tone="faint">
        {`Per day, averaged over ${dist.days} day${dist.days === 1 ? '' : 's'}.${skew ? ` ${pct(skew.share)} of protein comes at ${dist.slots.find((s) => s.id === skew.id)?.name.toLowerCase() ?? 'one meal'}.` : ''}`}
      </Text>
    </Stack>
  );
}
