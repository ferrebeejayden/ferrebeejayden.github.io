import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { relativeDay, today } from '@/core/dates';
import { formatKcal, kcalFromMacros } from '@/core/nutrition/servings';
import { deleteEntry, getEntry, mealName, quickAdd, restoreEntries, suggestedMeal, updateQuickAdd } from '@/db/repos/nutrition';
import { MealChips } from '@/features/nutrition/components';
import { useMealSlots } from '@/features/nutrition/hooks';
import { param } from '@/features/nutrition/nav';
import { haptic } from '@/services/haptics';
import { NumberField, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const pos = (v: number | null) => (v != null && v > 0 ? v : 0);

export default function QuickAddScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ date?: string; meal?: string; entryId?: string }>();
  const entryId = param(p.entryId);
  const entry = entryId ? getEntry(entryId) : null;
  const editing = !!entry && entry.foodId == null;
  const slots = useMealSlots();
  const date = entry?.date ?? param(p.date) ?? today();

  const [name, setName] = useState(editing && entry.name !== 'Quick add' ? entry.name : '');
  const [kcal, setKcal] = useState<number | null>(editing ? Math.round(entry.nutrients.kcal) : null);
  const [protein, setProtein] = useState<number | null>(editing && entry.nutrients.protein ? entry.nutrients.protein : null);
  const [carbs, setCarbs] = useState<number | null>(editing && entry.nutrients.carbs ? entry.nutrients.carbs : null);
  const [fat, setFat] = useState<number | null>(editing && entry.nutrients.fat ? entry.nutrients.fat : null);
  const [fiber, setFiber] = useState<number | null>(editing && entry.nutrients.fiber ? entry.nutrients.fiber : null);
  const [estimate, setEstimate] = useState(editing ? entry.isEstimate : true);
  const [meal, setMeal] = useState(entry?.meal ?? param(p.meal) ?? suggestedMeal());

  const fromMacros = kcalFromMacros(pos(protein), pos(carbs), pos(fat));
  const effectiveKcal = pos(kcal) || fromMacros;
  const mismatch = pos(kcal) > 0 && fromMacros > 0 && Math.abs(fromMacros - pos(kcal)) > Math.max(25, pos(kcal) * 0.25);
  const valid = effectiveKcal > 0;

  const save = () => {
    if (!valid) return;
    const values = { name: name.trim() || null, kcal: pos(kcal) || null, protein: pos(protein), carbs: pos(carbs), fat: pos(fat), fiber: pos(fiber), isEstimate: estimate };
    try {
      if (editing) {
        const n = entry.nutrients;
        const before = { name: entry.name, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber, isEstimate: entry.isEstimate, meal: entry.meal };
        updateQuickAdd(entry.id, { ...values, meal });
        haptic('success');
        toast('Quick add updated', { label: 'Undo', onPress: () => updateQuickAdd(entry.id, before) });
        router.back();
        return;
      }
      const id = quickAdd({ ...values, date, meal });
      haptic('success');
      toast(`Added ${formatKcal(effectiveKcal)} kcal to ${mealName(meal, slots)}`, { label: 'Undo', onPress: () => deleteEntry(id) });
      router.back();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save.');
    }
  };

  const remove = () => {
    if (!editing) return;
    deleteEntry(entry.id);
    haptic('light');
    toast('Quick add removed', { label: 'Undo', onPress: () => restoreEntries([entry.id]) });
    router.back();
  };

  return (
    <Screen
      close
      title={editing ? 'Edit quick add' : 'Quick add'}
      subtitle={relativeDay(date)}
      largeTitle={false}
      footer={
        <Row gap={space.sm}>
          {editing && <IconButton name="trash-outline" label="Delete quick add" color={c.danger} bg={c.surface2} onPress={remove} />}
          <Button title={editing ? 'Save changes' : `Add to ${mealName(meal, slots)}`} full style={{ flex: 1 }} disabled={!valid} onPress={save} />
        </Row>
      }
    >
      <Text variant="small" tone="muted">
        Log calories and macros without picking a food — handy for restaurant meals or when you only know the numbers.
      </Text>
      <MealChips slots={slots} value={meal} onChange={setMeal} />
      <Section title="What was it?">
        <TextField placeholder="e.g. Burrito bowl at lunch" value={name} onChangeText={setName} maxLength={80} accessibilityLabel="Description (optional)" hint="Optional" />
      </Section>
      <Section title="Numbers">
        <NumberField label="Calories" value={kcal} onChangeValue={setKcal} suffix="kcal" decimals={0} autoFocus={!editing} hint={!pos(kcal) && fromMacros > 0 ? `Calculated from macros: ≈ ${formatKcal(fromMacros)} kcal` : undefined} />
        <Row gap={space.sm} align="flex-start">
          <NumberField label="Protein" value={protein} onChangeValue={setProtein} suffix="g" decimals={1} containerStyle={{ flex: 1 }} />
          <NumberField label="Carbs" value={carbs} onChangeValue={setCarbs} suffix="g" decimals={1} containerStyle={{ flex: 1 }} />
        </Row>
        <Row gap={space.sm} align="flex-start">
          <NumberField label="Fat" value={fat} onChangeValue={setFat} suffix="g" decimals={1} containerStyle={{ flex: 1 }} />
          <NumberField label="Fiber" value={fiber} onChangeValue={setFiber} suffix="g" decimals={1} containerStyle={{ flex: 1 }} />
        </Row>
        {mismatch && (
          <Text variant="caption" tone="warning">
            {`Macros add up to ≈ ${formatKcal(fromMacros)} kcal, which differs from the calories you entered. That’s fine for rough estimates — the calories you entered are what counts.`}
          </Text>
        )}
      </Section>
      <SwitchRow label="This is an estimate" hint="Estimates are marked “Est.” in your log so you know which numbers are guesses." value={estimate} onChange={setEstimate} icon="help-circle-outline" />
      <Stack gap={space.xs}>
        <Text variant="caption" tone="faint">
          Quick adds count toward your daily totals but aren’t saved as foods and can’t be added to saved meals or recipes.
        </Text>
      </Stack>
    </Screen>
  );
}
