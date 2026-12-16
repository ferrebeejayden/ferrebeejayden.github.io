import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { formatDay, relativeDay, today } from '@/core/dates';
import { checkableAllergies, checkableDiets } from '@/core/nutrition/diet';
import { cookStateHint, defaultPortion, formatGrams, formatKcal, gramsFor, isBasicUnit, isLiquidFood, multiplyNutrients, quantityLabel, scaleNutrients, unitOptions, type UnitOption } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS } from '@/core/types';
import { lastAmount } from '@/core/nutrition/portion';
import { trimNumber } from '@/core/units';
import { deleteEntry, ensureFood, foodFindings, getEntry, getFood, lastPortions, logFood, mealName, restoreEntries, suggestedMeal, toggleFavorite, updateEntry } from '@/db/repos/nutrition';
import { DietFindings, MealChips, macroLine, Notice, NutrientPanel, sourceLabel } from '@/features/nutrition/components';
import { useMealSlots } from '@/features/nutrition/hooks';
import { dismissPick, nutritionNav, param } from '@/features/nutrition/nav';
import { completePick } from '@/features/nutrition/picker';
import { useLive } from '@/hooks/useLive';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { NumberField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const SOURCE_NOTE: Record<string, string> = {
  usda: 'USDA SR Legacy reference values (via TempoLife, CC-BY-4.0).',
  off: 'From Open Food Facts (crowd-sourced, ODbL). Check it against the label.',
  fdc: 'From USDA FoodData Central.',
  custom: 'A food you created.',
  recipe: 'Your recipe.',
};

/** Step size per unit for the −/+ buttons. */
const stepFor = (unit: string) => (unit === 'g' || unit === 'ml' ? 10 : unit === 'fl oz' ? 1 : 0.5);

/** Converts the amount when switching unit so the weight stays the same. */
function convertQuantity(grams: number, to: UnitOption): number {
  const q = grams / to.grams;
  if (to.unit === 'g' || to.unit === 'ml') return Math.max(1, Math.round(q));
  if (to.unit === 'oz' || to.unit === 'fl oz') return Math.max(0.1, Math.round(q * 10) / 10);
  return Math.max(0.25, Math.round(q * 4) / 4);
}

export default function FoodDetailScreen() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ id: string; date?: string; meal?: string; entryId?: string; mode?: string; pickLabel?: string; quantity?: string; unit?: string }>();
  const id = param(params.id) ?? '';
  const entryId = param(params.entryId);
  const pick = param(params.mode) === 'pick';
  const food = useLive(() => getFood(id, { includeDeleted: true }), [id], ['foods']);
  const entry = useLive(() => (entryId ? getEntry(entryId) : null), [entryId], ['food_entries']);
  const slots = useMealSlots();

  // Start from: the entry being edited, else the amount the search row showed (typed or last
  // time), else the amount last logged of this food (NU-3), else its default serving.
  const passed = Number(param(params.quantity));
  const passedUnit = param(params.unit);
  const [initial] = useState(() => {
    if (entry) return { quantity: entry.quantity, unit: entry.unit };
    const servings = food?.servings ?? [];
    if (passed > 0 && passedUnit && gramsFor(passed, passedUnit, servings) != null) return { quantity: passed, unit: passedUnit };
    const last = food && !pick ? lastPortions([food.id]).get(food.id) : null;
    const l = last && food ? lastAmount({ name: food.name, category: food.category, servings, per100: food.per100 }, last) : null;
    return l ?? defaultPortion(servings);
  });
  const [quantity, setQuantity] = useState<number | null>(initial.quantity);
  const [unit, setUnit] = useState(initial.unit);
  const [meal, setMeal] = useState(entry?.meal ?? param(params.meal) ?? suggestedMeal());
  const date = entry?.date ?? param(params.date) ?? today();
  const profile = useProfile();
  const diets = checkableDiets(profile.diet_prefs);
  const allergies = checkableAllergies(profile.allergies);
  const findings = useLive(() => (food && (diets.length || allergies.length) ? foodFindings(food, { diets, allergies }) : []), [food, diets.join('|'), allergies.join('|')], ['foods', 'recipes', 'recipe_ingredients']);

  if (!food && !entry) {
    return (
      <Screen back title="Food">
        <EmptyState icon="help-circle-outline" title="Food not found" message="It may have been deleted." action="Go back" onAction={() => router.back()} />
      </Screen>
    );
  }

  const options: UnitOption[] = food ? unitOptions(food.servings, { liquid: isLiquidFood(food) }) : [];
  if (!options.some((o) => o.unit === unit) && entry && entry.grams && entry.quantity > 0) options.push({ unit: entry.unit, label: entry.unit, grams: entry.grams / entry.quantity });
  if (!options.length) options.push({ unit: 'g', label: 'g', grams: 1 });
  const unitOpt = options.find((o) => o.unit === unit) ?? options[0];
  const q = quantity ?? 0;
  // Editing an entry rescales what was logged (same as updateEntry); new logs use the food.
  const grams = entry && entry.grams && unit === entry.unit && entry.quantity > 0 ? (entry.grams / entry.quantity) * q : ((food ? gramsFor(q, unitOpt.unit, food.servings) : null) ?? q * unitOpt.grams);
  const n = entry ? (entry.grams ? multiplyNutrients(entry.nutrients, grams / entry.grams) : entry.nutrients) : food ? scaleNutrients(food.per100, grams) : { ...EMPTY_NUTRIENTS };
  const valid = q > 0 && grams > 0;
  const name = food?.name ?? entry!.name;
  const brand = food?.brand ?? entry?.brand ?? null;
  const cookHint = food ? cookStateHint(food) : null;

  const changeUnit = (o: UnitOption) => {
    if (o.unit === unit) return;
    if (grams > 0) setQuantity(convertQuantity(grams, o));
    setUnit(o.unit);
  };

  const submit = () => {
    if (!valid) return;
    try {
      if (pick && food) {
        const stored = ensureFood(food.id);
        const ok = completePick({ foodId: stored?.id ?? food.id, name: food.name, quantity: q, unit: unitOpt.unit, grams });
        haptic('success');
        if (ok) dismissPick();
        else {
          toast('The editor was closed — open it again to add this food.');
          router.back();
        }
        return;
      }
      if (entry) {
        const before = { quantity: entry.quantity, unit: entry.unit, meal: entry.meal };
        updateEntry(entry.id, { quantity: q, unit: unitOpt.unit, meal });
        haptic('success');
        toast('Entry updated', { label: 'Undo', onPress: () => updateEntry(entry.id, before) });
        router.back();
        return;
      }
      if (!food) return;
      const eid = logFood({ foodId: food.id, date, meal, quantity: q, unit: unitOpt.unit });
      haptic('success');
      toast(`Added ${quantityLabel(q, unitOpt.unit)} to ${mealName(meal, slots)}${date === today() ? '' : ` · ${relativeDay(date).toLowerCase()}`}`, { label: 'Undo', onPress: () => deleteEntry(eid) });
      router.back();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Something went wrong.');
    }
  };

  const remove = () => {
    if (!entry) return;
    deleteEntry(entry.id);
    haptic('light');
    toast(`Removed ${entry.name}`, { label: 'Undo', onPress: () => restoreEntries([entry.id]) });
    router.back();
  };

  const editable = food && !food.isReference && (food.source === 'custom' || food.source === 'off' || food.source === 'fdc') && !food.deleted;
  const actionTitle = pick ? (param(params.pickLabel) ?? 'Add') : entry ? 'Save changes' : `Add to ${mealName(meal, slots)}`;

  return (
    <Screen
      back
      title={name}
      subtitle={brand ?? undefined}
      largeTitle={false}
      right={
        food && !food.deleted ? (
          <IconButton
            name={food.favorite ? 'star' : 'star-outline'}
            color={food.favorite ? c.warning : c.text}
            label={food.favorite ? 'Remove from favorites' : 'Add to favorites'}
            onPress={() => {
              const fav = toggleFavorite(food.id);
              toast(fav ? 'Added to favorites' : 'Removed from favorites');
            }}
          />
        ) : undefined
      }
      footer={
        <Row gap={space.sm}>
          {entry && <IconButton name="trash-outline" label="Delete entry" color={c.danger} bg={c.surface2} onPress={remove} />}
          <Button title={actionTitle} full style={{ flex: 1 }} disabled={!valid} onPress={submit} />
        </Row>
      }
    >
      {food && (
        // Where the numbers come from (NU-5), and raw or cooked when known.
        <Row gap={space.sm} wrap>
          <Badge label={sourceLabel(food)} tone={food.source === 'off' || food.source === 'fdc' ? 'info' : food.source === 'usda' ? 'muted' : 'accent'} />
          {food.state && <Badge label={food.state === 'raw' ? 'Raw' : 'Cooked'} tone="muted" />}
        </Row>
      )}

      <Stack gap={space.sm}>
        <Text variant="smallStrong" tone="muted">
          Amount
        </Text>
        <Row gap={space.sm}>
          <IconButton name="remove" label="Decrease amount" bg={c.surface2} onPress={() => setQuantity(Math.max(stepFor(unit), Number((q - stepFor(unit)).toFixed(2))))} />
          <NumberField
            value={quantity}
            onChangeValue={setQuantity}
            decimals={2}
            containerStyle={{ flex: 1 }}
            style={{ textAlign: 'center', fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }}
            accessibilityLabel="Amount"
            selectTextOnFocus
            suffix={isBasicUnit(unitOpt.unit) ? unitOpt.unit : undefined}
          />
          <IconButton name="add" label="Increase amount" bg={c.surface2} onPress={() => setQuantity(Number((q + stepFor(unit)).toFixed(2)))} />
        </Row>
        {/* Wraps instead of scrolling sideways, so a long serving name ("1 breast, bone and skin removed") is never cut off. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {options.map((o) => (
            <Chip
              key={o.unit}
              label={isBasicUnit(o.unit) ? o.label : `${o.label} · ${trimNumber(o.grams, o.grams < 10 ? 1 : 0)} g`}
              selected={o.unit === unitOpt.unit}
              onPress={() => changeUnit(o)}
              accessibilityLabel={`Unit ${o.label}`}
            />
          ))}
        </View>
        {/* "40 g = 40 g" says nothing (NU-20): the weight line only shows for other units. */}
        {!valid ? (
          <Text variant="caption" tone="muted">
            Enter an amount
          </Text>
        ) : unitOpt.unit !== 'g' ? (
          <Text variant="caption" tone="muted" tabular>
            {`${quantityLabel(q, unitOpt.unit)} = ${formatGrams(grams)}${unitOpt.approx ? ' (assumes 1 g per ml — weigh it for accuracy)' : unitOpt.derived ? ' (worked out from the food’s other volume serving)' : ''}`}
          </Text>
        ) : null}
        {cookHint && <Notice icon="flame-outline">{cookHint}</Notice>}
      </Stack>

      {!pick && (
        <Stack gap={space.sm}>
          <Text variant="smallStrong" tone="muted">
            Meal{entry ? ` · ${formatDay(entry.date)}` : ''}
          </Text>
          <MealChips slots={slots} value={meal} onChange={setMeal} />
        </Stack>
      )}

      <NutrientPanel n={n} caption={valid ? `For ${quantityLabel(q, unitOpt.unit)}` : 'Calories'} />

      {food && (
        <Text variant="caption" tone="muted" tabular>
          Per 100 g: {formatKcal(food.per100.kcal)} kcal · {macroLine(food.per100)}
        </Text>
      )}
      {food && <DietFindings findings={findings} diets={diets} allergies={allergies} subject={food.recipeId ? 'recipe' : 'food'} />}
      {entry && <Notice>Editing keeps the values this entry was logged with — later changes to the food don’t rewrite your history.</Notice>}
      {food?.deleted && <Notice tone="warning">This food was deleted. You can still edit this entry.</Notice>}

      {food && !pick && (
        <Group>
          {editable && <ListRow icon="create-outline" title="Edit food" onPress={() => nutritionNav.custom({ id: food.id })} />}
          {food.recipeId && <ListRow icon="restaurant-outline" title="Open recipe" onPress={() => nutritionNav.recipe(food.recipeId!)} />}
          {!editable && !food.recipeId && <ListRow icon="copy-outline" title="Copy as my own food" subtitle="Duplicate it to adjust values or servings" onPress={() => nutritionNav.custom({ copyFrom: food.id })} />}
        </Group>
      )}
      {food && (
        <Text variant="caption" tone="faint">
          {SOURCE_NOTE[food.source] ?? ''} Values are estimates.
        </Text>
      )}
      <View style={{ height: space.md }} />
    </Screen>
  );
}
