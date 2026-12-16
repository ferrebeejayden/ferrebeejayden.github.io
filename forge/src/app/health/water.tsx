import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatClock, range, today, weekday, WEEKDAY_LETTER, type DayKey } from '@/core/dates';
import { BEVERAGE_LABELS, BEVERAGES, type Beverage } from '@/core/health/hydration';
import { formatFluid, fromMl, toMl } from '@/core/units';
import { sourceDescription } from '@/core/health/source';
import { electrolyteTotals, waterSources, waterTotals, type HydrationLog } from '@/db/repos/health';
import type { WaterContainer } from '@/core/health/prefs';
import { useMetricColors } from '@/features/health/dashboard';
import { addWater, useWater, WaterQuickAdd } from '@/features/health/WaterQuickAdd';
import { DayStepper, Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { WaterSheet } from '@/features/health/WaterSheet';
import { ContainerSheet, WaterGoalSheet, WaterSettingsList } from '@/features/health/WaterSettings';
import { DetailSplit, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart } from '@/ui/charts';
import { NumberField, SwitchRow } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, Chip, Row, Text } from '@/ui/primitives';
import { space, touch } from '@/ui/tokens';

export default function WaterScreen() {
  const color = useMetricColors().water;
  const prefs = usePrefs();
  const u = prefs.unit_fluid;
  const t = today();
  const [date, setDate] = useState<DayKey>(t);
  const [amount, setAmount] = useState<number | null>(null);
  const [beverage, setBeverage] = useState<Beverage>('water');
  const [electro, setElectro] = useState(false);
  const [na, setNa] = useState<number | null>(null);
  const [k, setK] = useState<number | null>(null);
  const [mg, setMg] = useState<number | null>(null);
  // The custom form stays folded away until asked for: quick-add covers most drinks.
  const [custom, setCustom] = useState(false);
  const { logs } = useWater(date);
  const [editing, setEditing] = useState<HydrationLog | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const [container, setContainer] = useState<{ c: WaterContainer | null } | null>(null);
  const weekSources = useLive(() => waterSources(addDays(date, -6), date), [date], ['hydration_logs']);
  const lytes = useLive(() => electrolyteTotals(date), [date], ['hydration_logs']);
  const week = useLive(
    () => {
      const tot = waterTotals(addDays(date, -6), date);
      return range(addDays(date, -6), date).map((d) => ({ label: WEEKDAY_LETTER[weekday(d)], value: fromMl(tot.get(d) ?? 0, u) }));
    },
    [date, u],
    ['hydration_logs'],
  );

  const add = () => {
    if (amount == null) return;
    const id = addWater({ amountMl: toMl(amount, u), beverage, date, sodiumMg: electro ? na : null, potassiumMg: electro ? k : null, magnesiumMg: electro ? mg : null }, u);
    if (id) {
      setAmount(null);
      setCustom(false);
    }
  };
  const anyLytes = lytes.sodium + lytes.potassium + lytes.magnesium > 0;

  return (
    <Screen title="Water" subtitle="Drinks, your goal and containers" back width="default">
      <DayStepper date={date} onChange={setDate} />
      <DetailSplit
        main={
          <>
            <WaterQuickAdd date={date} max={8} />

            {!custom ? (
              <Group>
                <ListRow title="Other amount or drink" subtitle="Any amount, coffee, tea, electrolytes…" icon="create-outline" iconColor={color} onPress={() => setCustom(true)} />
              </Group>
            ) : (
              <PanelCard title="Other amount or drink" icon="create-outline" iconColor={color} action="Close" onAction={() => setCustom(false)}>
                <View style={{ gap: space.md }}>
                  <NumberField
                    label="Amount"
                    plausible="waterMl"
                    toBase={(v) => toMl(v, u)}
                    value={amount}
                    onChangeValue={setAmount}
                    decimals={u === 'ml' ? 0 : 1}
                    suffix={u}
                    keyboardType={u === 'ml' ? 'number-pad' : 'decimal-pad'}
                    inputMode={u === 'ml' ? 'numeric' : 'decimal'}
                    placeholder={u === 'ml' ? '330' : '12'}
                  />
                  <View style={{ gap: 6 }}>
                    <Text variant="smallStrong" tone="muted">
                      Drink
                    </Text>
                    <Row gap={6} wrap>
                      {BEVERAGES.map((b) => (
                        <Chip key={b} label={BEVERAGE_LABELS[b]} selected={beverage === b} onPress={() => setBeverage(b)} style={{ minHeight: touch.min }} />
                      ))}
                    </Row>
                  </View>
                  <View style={{ marginHorizontal: -space.lg }}>
                    <SwitchRow label="Add electrolytes" hint="From the label, in mg" value={electro} onChange={setElectro} icon="flash-outline" />
                  </View>
                  {electro && (
                    <Row gap={space.sm} align="flex-start">
                      <NumberField containerStyle={{ flex: 1 }} label="Sodium" value={na} onChangeValue={setNa} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" />
                      <NumberField containerStyle={{ flex: 1 }} label="Potassium" value={k} onChangeValue={setK} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" />
                      <NumberField containerStyle={{ flex: 1 }} label="Magnesium" value={mg} onChangeValue={setMg} decimals={0} suffix="mg" keyboardType="number-pad" inputMode="numeric" />
                    </Row>
                  )}
                  <Button title={amount ? `Add ${formatFluid(toMl(amount, u), u)}` : 'Add'} icon="add" disabled={!amount} onPress={add} />
                </View>
              </PanelCard>
            )}

            <PanelCard title="Last 7 days" topic="health_water" icon="bar-chart-outline" iconColor={color} hint={`Line = your goal (${formatFluid(prefs.water_goal_ml, u)})`}>
              <BarChart bars={week.map((b) => ({ ...b, color }))} goal={fromMl(prefs.water_goal_ml, u)} formatValue={(v) => (u === 'ml' ? `${(v / 1000).toFixed(1)}L` : `${Math.round(v)}`)} />
              <SourceNote hideManual sources={weekSources} />
            </PanelCard>
          </>
        }
        side={
          <>
            <InfoSection title="Logged" hint={anyLytes ? `Electrolytes: ${lytes.sodium} mg sodium · ${lytes.potassium} mg potassium · ${lytes.magnesium} mg magnesium` : undefined}>
              {logs.length ? (
                <Group>
                  {logs.map((l) => {
                    const label = `${formatFluid(l.amount_ml, u)} ${BEVERAGE_LABELS[l.beverage as Beverage]?.toLowerCase() ?? l.beverage}`;
                    return (
                      <ListRow
                        key={l.id}
                        title={formatFluid(l.amount_ml, u)}
                        subtitle={[BEVERAGE_LABELS[l.beverage as Beverage] ?? l.beverage, l.sodium_mg || l.potassium_mg || l.magnesium_mg ? 'electrolytes' : null].filter(Boolean).join(' · ')}
                        value={formatClock(l.logged_at)}
                        right={<SourceBadge hideManual source={l.source} />}
                        accessibilityLabel={`${label} at ${formatClock(l.logged_at)}, ${sourceDescription(l.source)}. Edit or delete`}
                        onPress={() => setEditing(l)}
                      />
                    );
                  })}
                </Group>
              ) : (
                <Card padded={false}>
                  <EmptyState compact icon="water-outline" title="Nothing logged" message="Use the buttons above. Any drink can be edited or deleted after logging." />
                </Card>
              )}
            </InfoSection>
            <InfoSection title="Goal and containers">
              <WaterSettingsList onGoal={() => setGoalOpen(true)} onContainer={(c) => setContainer({ c })} />
            </InfoSection>
            <Note>Every drink you log counts toward your total. Needs vary with body size, activity and heat, so the goal is yours to set; going past it earns nothing extra. Tap an entry to edit or delete it.</Note>
          </>
        }
      />
      <WaterSheet entry={editing} onClose={() => setEditing(null)} />
      <WaterGoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} />
      <ContainerSheet visible={!!container} container={container?.c ?? null} onClose={() => setContainer(null)} />
    </Screen>
  );
}
