import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { atMinutes } from '@/core/health/sleep';
import { quickAddMl } from '@/core/health/hydration';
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
    toast(`Added ${formatFluid(i.amountMl, u)}`, { label: 'Undo', onPress: () => deleteWater(id) });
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

/** Progress ring vs goal, quick-add buttons and undo. */
export function WaterQuickAdd({ date = today(), onCustom }: { date?: DayKey; onCustom?: () => void }) {
  const prefs = usePrefs();
  const u = prefs.unit_fluid;
  const { total, logs } = useWater(date);
  const goal = prefs.water_goal_ml;
  const pct = goal > 0 ? total / goal : 0;
  const color = useMetricColors().water;
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.lg}>
        <Ring value={pct} size={76} stroke={8} color={color} accessibilityLabel={`Water ${Math.round(pct * 100)} percent of goal`}>
          <Text variant="smallStrong" tabular>
            {Math.round(pct * 100)}%
          </Text>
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
          <Text variant="small" tone="muted" tabular>
            of {formatFluid(goal, u)} goal{total >= goal && goal > 0 ? ' · reached' : ''}
          </Text>
        </View>
      </Row>
      <Row gap={space.sm}>
        {quickAddMl(u)
          .slice(0, 2)
          .map((q) => (
            // Tighter side padding so three buttons fit "+ 250 ml" on a 360 pt phone.
            <Button
              key={q.label}
              title={`+ ${q.label}`}
              variant="tonal"
              style={{ flex: 1, paddingHorizontal: space.sm }}
              accessibilityLabel={`Add ${q.label} of water`}
              onPress={() => addWater({ amountMl: q.ml, date }, u)}
            />
          ))}
        {onCustom && <Button title="Custom" variant="secondary" style={{ flex: 1, paddingHorizontal: space.sm }} onPress={onCustom} />}
      </Row>
      {logs.length > 0 && <Button title="Undo last" icon="arrow-undo-outline" variant="ghost" onPress={() => undoLast(date, u)} />}
    </Card>
  );
}
