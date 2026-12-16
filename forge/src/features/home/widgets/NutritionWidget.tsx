/** Calories and macros for today: a ring and macro bars (Expanded), or calories left (Compact tile). */
import { router } from 'expo-router';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import type { DayKey } from '@/core/dates';
import { dayTotals } from '@/db/repos/nutrition';
import { useDayTargets } from '@/features/nutrition/hooks';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { Ring } from '@/ui/charts';
import { useBreakpoint } from '@/ui/responsive';
import { Button, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { CompactTile, TILE_ACTION_BOX, WidgetCard, WidgetEmpty } from '../WidgetCard';

const fmt = (n: number) => Math.round(n).toLocaleString();

/** Compact: what's left of today's calories, with a one-tap "log food". */
function CaloriesTile({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const totals = useLive(() => dayTotals(date), [date], ['food_entries']);
  const { target } = useDayTargets(date);
  const kcalTarget = target?.kcal ?? 0;
  const left = kcalTarget - totals.kcal;
  const log = <IconButton name="add-circle" color={c.protein} size={26} box={TILE_ACTION_BOX} label="Log food" onPress={() => nutritionNav.search({ date })} />;
  if (!kcalTarget)
    return (
      <CompactTile
        id="nutrition"
        title="Calories"
        style={style}
        value={fmt(totals.kcal)}
        unit="kcal"
        sub="Logged today · no target set"
        action={log}
        onPress={() => router.push('/nutrition')}
        accessibilityLabel={`Calories: ${fmt(totals.kcal)} logged today, no target set. Open nutrition`}
      />
    );
  return (
    <CompactTile
      id="nutrition"
      title="Calories"
      style={style}
      value={fmt(Math.abs(left))}
      unit={left >= 0 ? 'left' : 'over'}
      progress={totals.kcal / kcalTarget}
      progressColor={left < 0 ? c.warning : undefined}
      sub={`${fmt(totals.kcal)} of ${fmt(kcalTarget)} kcal`}
      action={log}
      onPress={() => router.push('/nutrition')}
      accessibilityLabel={`Calories: ${fmt(Math.abs(left))} ${left >= 0 ? 'left' : 'over'} today, ${fmt(totals.kcal)} of ${fmt(kcalTarget)} eaten. Open nutrition`}
    />
  );
}

export function NutritionWidget({ date, compact, style }: { date: DayKey; compact?: boolean; style?: StyleProp<ViewStyle> }) {
  if (compact) return <CaloriesTile date={date} style={style} />;
  return <NutritionCard date={date} style={style} />;
}

function NutritionCard({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const { width } = useBreakpoint();
  const totals = useLive(() => dayTotals(date), [date], ['food_entries']);
  const { target, dayType, split } = useDayTargets(date);
  const narrow = width < 375;
  const kcalTarget = target?.kcal ?? 0;
  const left = kcalTarget - totals.kcal;
  const macros = [
    { key: 'P', label: 'Protein', value: totals.protein, target: target?.protein ?? 0, color: c.protein },
    { key: 'C', label: 'Carbs', value: totals.carbs, target: target?.carbs ?? 0, color: c.carbs },
    { key: 'F', label: 'Fat', value: totals.fat, target: target?.fat ?? 0, color: c.fat },
  ];
  const leftText = kcalTarget ? (left >= 0 ? `${fmt(left)} left` : `${fmt(-left)} over`) : 'No target set';
  const title = split ? `Nutrition · ${dayType === 'training' ? 'Training day' : 'Rest day'}` : 'Nutrition';
  const actions = (
    <Row gap={space.sm}>
      <Button title="Log food" icon="add" size="sm" onPress={() => nutritionNav.search({ date })} style={{ flex: 1 }} />
      <Button title={narrow ? undefined : 'Scan'} accessibilityLabel="Scan a barcode" icon="barcode-outline" size="sm" variant="secondary" onPress={() => nutritionNav.scan({ date })} />
      <Button title="Quick add" size="sm" variant="secondary" onPress={() => nutritionNav.quickAdd({ date })} />
    </Row>
  );
  const badge = (
    <Text variant="caption" tone={left < 0 && kcalTarget ? 'warning' : 'muted'} tabular>
      {leftText}
    </Text>
  );

  // No target yet: show what was logged (real numbers) and the one step that adds a target.
  if (!kcalTarget)
    return (
      <WidgetCard
        id="nutrition"
        style={style}
        title={title}
        onPress={() => router.push('/nutrition')}
        accessibilityLabel={`Nutrition: ${Math.round(totals.kcal)} calories logged, no target set`}
        footer={
          <>
            <WidgetEmpty title="No calorie target yet" message="Set a target and Forge shows what’s left for the day and how your macros add up." action="Set targets" onAction={() => nutritionNav.targets()} />
            {actions}
          </>
        }
      >
        <Text variant="h2" tabular>
          {fmt(totals.kcal)}{' '}
          <Text variant="small" tone="muted">
            kcal logged · P {Math.round(totals.protein)} · C {Math.round(totals.carbs)} · F {Math.round(totals.fat)} g
          </Text>
        </Text>
      </WidgetCard>
    );

  return (
    <WidgetCard
      id="nutrition"
      style={style}
      title={title}
      info="calories"
      right={badge}
      onPress={() => router.push('/nutrition')}
      accessibilityLabel={`Nutrition: ${Math.round(totals.kcal)} of ${kcalTarget} calories`}
      footer={actions}
    >
      <Row gap={space.lg} align="center">
        <Ring value={totals.kcal / kcalTarget} size={118} stroke={11} accessibilityLabel={`${Math.round(totals.kcal)} of ${kcalTarget} kcal`}>
          <Text variant="h1" tabular>
            {fmt(totals.kcal)}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            / {fmt(kcalTarget)} kcal
          </Text>
        </Ring>
        <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
          {macros.map((m) => (
            <View key={m.key} style={{ gap: 4 }}>
              <Row justify="space-between">
                <Text variant="small">{m.label}</Text>
                <Text variant="small" tone="muted" tabular>
                  {Math.round(m.value)}
                  {m.target ? ` / ${Math.round(m.target)}` : ''} g
                </Text>
              </Row>
              <ProgressBar value={m.target ? m.value / m.target : 0} color={m.color} />
            </View>
          ))}
        </Stack>
      </Row>
    </WidgetCard>
  );
}
