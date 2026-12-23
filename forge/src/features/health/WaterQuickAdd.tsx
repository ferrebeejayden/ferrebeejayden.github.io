import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { goalPercent, hasGoal } from '@/core/health/goals';
import { atMinutes } from '@/core/health/sleep';
import { containerSize } from '@/core/health/prefs';
import { formatFluid, type FluidUnit } from '@/core/units';
import { deleteWater, listWater, logWater, undoLastWater, waterTotal, type WaterInput } from '@/db/repos/health';
import { usePrefs } from '@/hooks/usePrefs';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { exportWater } from '@/services/health';
import { Ring } from '@/ui/charts';
import { toast } from '@/ui/inputs';
import { Button, Card, Icon, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { useMetricColors } from './dashboard';
import { dayPhrase } from './format';
import { useWaterContainers } from './healthPrefs';

export function useWater(date: DayKey) {
  return useLive(() => ({ total: waterTotal(date), logs: listWater(date) }), [date], ['hydration_logs']);
}

/** Logs water for a day (now for today, midday for past days) with an Undo toast. */
export function addWater(i: Omit<WaterInput, 'at'> & { date?: DayKey }, u: FluidUnit): string | null {
  const at = !i.date || i.date === today() ? Date.now() : atMinutes(i.date, 12 * 60);
  try {
    const id = logWater({ ...i, at });
    haptic('light');
    void exportWater(i.amountMl, at, id);
    // Say which day when it isn't today (Quick log can log for yesterday or an earlier day).
    const day = i.date && i.date !== today() ? ` for ${dayPhrase(i.date)}` : '';
    toast(`Added ${formatFluid(i.amountMl, u)}${day}`, { label: 'Undo', onPress: () => deleteWater(id) });
    return id;
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not add water');
    return null;
  }
}

export function undoLast(date: DayKey, u: FluidUnit) {
  const last = undoLastWater(date);
  if (last) toast(`Removed ${formatFluid(last.amount_ml, u)}`);
}

/**
 * Progress ring vs the user's goal, a quick-add button per container (`max` of them; the Water
 * screen shows all) and undo. Reaching the goal is noted, nothing more: going past it earns nothing.
 * The goal is optional: without one the ring shows the drop and the amount, with a gentle
 * "Set a goal" when `onGoal` is given.
 */
export function WaterQuickAdd({ date = today(), onCustom, onGoal, max = 2 }: { date?: DayKey; onCustom?: () => void; onGoal?: () => void; max?: number }) {
  const prefs = usePrefs();
  const u = prefs.unit_fluid;
  const { total, logs } = useWater(date);
  const goal = hasGoal(prefs.water_goal_ml) ? prefs.water_goal_ml : null;
  const pct = goal != null ? total / goal : 0;
  const color = useMetricColors().water;
  const containers = useWaterContainers().slice(0, max);
  // Two or three to a row; tighter side padding so "+ 750 ml" fits three across a 360 pt phone.
  const n = containers.length + (onCustom ? 1 : 0);
  const perRow = n <= 3 ? n : n === 4 ? 2 : 3;
  const basis = `${Math.floor(100 / Math.max(1, perRow)) - 3}%` as const;
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.lg}>
        <Ring value={goal != null ? Math.min(1, pct) : 0} size={76} stroke={8} color={color} accessibilityLabel={goal != null ? `Water ${goalPercent(total, goal)} percent of goal` : `Water ${formatFluid(total, u)}, no daily goal`}>
          {goal != null ? (
            <Text variant="smallStrong" tabular>
              {goalPercent(total, goal)}%
            </Text>
          ) : (
            <Icon name="water" size={22} color={color} />
          )}
        </Ring>
        <View style={{ flex: 1, gap: 2 }}>
          <Row gap={6}>
            <Icon name="water" size={14} color={color} />
            <Text variant="overline" tone="muted">
              Water
            </Text>
          </Row>
          <Text variant="h2" tabular>
            {formatFluid(total, u)}
          </Text>
          {goal != null ? (
            <Text variant="small" tone="muted" tabular>
              of {formatFluid(goal, u)} goal{total >= goal ? ' · reached' : ''}
            </Text>
          ) : (
            <Text variant="small" tone="muted">
              {date === today() ? 'Today' : 'This day'} · no daily goal
            </Text>
          )}
        </View>
        {goal == null && onGoal && <Button title="Set a goal" size="sm" variant="ghost" onPress={onGoal} accessibilityLabel="Set a daily water goal" />}
      </Row>
      {containers.length > 0 && (
        <Row gap={space.sm} wrap>
          {containers.map((c) => (
            <Button
              key={c.id}
              title={`+ ${containerSize(c.ml, u)}`}
              variant="tonal"
              style={{ flexGrow: 1, flexBasis: basis, paddingHorizontal: space.sm }}
              accessibilityLabel={`Add ${c.name.toLowerCase()}, ${containerSize(c.ml, u)} of water`}
              onPress={() => addWater({ amountMl: c.ml, date }, u)}
            />
          ))}
          {onCustom && <Button title="Custom" variant="secondary" style={{ flexGrow: 1, flexBasis: basis, paddingHorizontal: space.sm }} onPress={onCustom} />}
        </Row>
      )}
      {logs.length > 0 && <Button title="Undo last" icon="arrow-undo-outline" variant="ghost" onPress={() => undoLast(date, u)} />}
    </Card>
  );
}
