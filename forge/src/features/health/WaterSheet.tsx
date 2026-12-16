import { useState } from 'react';
import { View } from 'react-native';

import { dayKey, type DayKey } from '@/core/dates';
import { BEVERAGE_LABELS, BEVERAGES, type Beverage } from '@/core/health/hydration';
import { atMinutes, minutesOfDay } from '@/core/health/sleep';
import { formatFluid, fromMl, toMl } from '@/core/units';
import { deleteWater, updateWater, validateWater, type HydrationLog } from '@/db/repos/health';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, NumberField, Sheet, toast } from '@/ui/inputs';
import { Button, Chip, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

import { ClockField, DayStepper, SourceBadge } from './ui';

/** Edit or delete a logged drink (amount in the user's fluid unit, drink, time, electrolytes). */
export function WaterSheet({ entry, onClose }: { entry: HydrationLog | null; onClose: () => void }) {
  return entry ? <WaterForm key={entry.id} entry={entry} onClose={onClose} /> : null;
}

function WaterForm({ entry, onClose }: { entry: HydrationLog; onClose: () => void }) {
  const u = usePrefs().unit_fluid;
  const decimals = u === 'ml' ? 0 : 1;
  const [amount, setAmount] = useState<number | null>(Number(fromMl(entry.amount_ml, u).toFixed(decimals)));
  const [beverage, setBeverage] = useState<string>(entry.beverage);
  const [date, setDate] = useState<DayKey>(dayKey(entry.logged_at));
  const [time, setTime] = useState(minutesOfDay(entry.logged_at));
  const [na, setNa] = useState<number | null>(entry.sodium_mg);
  const [k, setK] = useState<number | null>(entry.potassium_mg);
  const [mg, setMg] = useState<number | null>(entry.magnesium_mg);
  const at = date === dayKey(entry.logged_at) && time === minutesOfDay(entry.logged_at) ? entry.logged_at : atMinutes(date, time);
  const amountMl = amount == null ? NaN : Math.round(toMl(amount, u) * 10) / 10;
  const err = validateWater({ amountMl, at, sodiumMg: na, potassiumMg: k, magnesiumMg: mg });

  const save = () => {
    try {
      updateWater(entry.id, { amountMl, beverage, at, sodiumMg: na, potassiumMg: k, magnesiumMg: mg });
      haptic('success');
      toast(`Saved ${formatFluid(amountMl, u)}`);
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${formatFluid(entry.amount_ml, u)}?`, confirm: 'Delete', destructive: true }))) return;
    deleteWater(entry.id);
    toast('Deleted');
    onClose();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Edit drink"
      footer={
        <Row gap={space.sm}>
          <Button title="Delete" variant="secondary" icon="trash-outline" onPress={remove} />
          <Button title="Save" style={{ flex: 1 }} disabled={!!err} onPress={save} />
        </Row>
      }
    >
      <Row gap={space.sm}>
        <SourceBadge source={entry.source} />
      </Row>
      <NumberField
        label="Amount"
        plausible="waterMl"
        toBase={(v) => toMl(v, u)}
        value={amount}
        onChangeValue={setAmount}
        decimals={decimals}
        suffix={u}
        keyboardType={u === 'ml' ? 'number-pad' : 'decimal-pad'}
        inputMode={u === 'ml' ? 'numeric' : 'decimal'}
        error={amount != null && err?.startsWith('Enter an amount') ? err : null}
      />
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Drink
        </Text>
        <Row gap={6} wrap>
          {BEVERAGES.map((b) => (
            <Chip key={b} label={BEVERAGE_LABELS[b]} selected={beverage === b} onPress={() => setBeverage(b)} style={{ minHeight: touch.min }} />
          ))}
          {!(BEVERAGES as readonly string[]).includes(beverage) && <Chip label={BEVERAGE_LABELS[beverage as Beverage] ?? beverage} selected style={{ minHeight: touch.min }} />}
        </Row>
      </View>
      <View style={{ gap: 6 }}>
        <Text variant="smallStrong" tone="muted">
          Date
        </Text>
        <DayStepper date={date} onChange={setDate} />
      </View>
      <ClockField label="Time" minutes={time} onChange={setTime} />
      <Row gap={space.sm} align="flex-start">
        <NumberField containerStyle={{ flex: 1 }} label="Sodium" value={na} onChangeValue={setNa} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" placeholder="—" />
        <NumberField containerStyle={{ flex: 1 }} label="Potassium" value={k} onChangeValue={setK} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" placeholder="—" />
        <NumberField containerStyle={{ flex: 1 }} label="Magnesium" value={mg} onChangeValue={setMg} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" placeholder="—" />
      </Row>
      {err && !err.startsWith('Enter an amount') && (
        <Text variant="small" tone="danger">
          {err}
        </Text>
      )}
    </Sheet>
  );
}
