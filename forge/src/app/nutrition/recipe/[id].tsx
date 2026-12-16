import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { checkableAllergies, checkableDiets, dishFindings, GROUP_LABELS, groupsFromTags, TAGGABLE_GROUPS, tagsWithGroups, type IngredientGroup } from '@/core/nutrition/diet';
import { recipeNutrition } from '@/core/nutrition/recipe';
import { formatGrams, formatKcal, isLiquidFood, quantityLabel, scaleNutrients, type Serving } from '@/core/nutrition/servings';
import type { Nutrients } from '@/core/types';
import { deleteRecipe, duplicateRecipe, getFood, getRecipe, RECIPE_CATEGORIES, recipeFoodId, restoreRecipe, saveRecipe } from '@/db/repos/nutrition';
import { recipeIcon } from '@/features/nutrition/RecipeList';
import { AmountSheet } from '@/features/nutrition/AmountSheet';
import { DietFindings, KeyValue, macroLine, Notice, NutrientPanel } from '@/features/nutrition/components';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { beginPick, cancelPick } from '@/features/nutrition/picker';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, NumberField, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

interface Ingredient {
  key: string;
  foodId: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  per100: Nutrients;
  servings: Serving[];
  liquid: boolean;
}

let keySeq = 0;
const nextKey = () => `i${++keySeq}`;

export default function RecipeEditorScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ id: string }>();
  const routeId = param(p.id) ?? 'new';
  const [original] = useState(() => (routeId === 'new' ? null : getRecipe(routeId)));
  const isNew = !original;

  const [name, setName] = useState(original?.name ?? '');
  const [category, setCategory] = useState<string | null>(original?.category ?? null);
  const [favorite, setFavorite] = useState(original?.favorite ?? false);
  const [servings, setServings] = useState<number | null>(original?.servings ?? 4);
  const [cooked, setCooked] = useState<number | null>(original?.cookedWeightG ?? null);
  const [prepMin, setPrepMin] = useState<number | null>(original?.prepMin ?? null);
  const [cookMin, setCookMin] = useState<number | null>(original?.cookMin ?? null);
  const [instructions, setInstructions] = useState(original?.instructions ?? '');
  const [notes, setNotes] = useState(original?.notes ?? '');
  const [ings, setIngs] = useState<Ingredient[]>(() =>
    (original?.ingredients ?? []).map((i) => {
      const f = getFood(i.foodId, { includeDeleted: true });
      return { key: nextKey(), foodId: i.foodId, name: i.name, quantity: i.quantity, unit: i.unit, grams: i.grams, per100: f?.per100 ?? i.per100, servings: f?.servings ?? [], liquid: f ? isLiquidFood(f) : false };
    }),
  );
  // The user's own "contains" tags for the dish (null = not tagged).
  const [contains, setContains] = useState<IngredientGroup[] | null>(() => groupsFromTags(original?.tags ?? []));
  const profile = useProfile();
  const diets = checkableDiets(profile.diet_prefs);
  const allergies = checkableAllergies(profile.allergies);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [tried, setTried] = useState(false);
  const [dirty, setDirty] = useState(false);

  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    void confirm({ title: 'Discard changes?', message: 'Your edits to this recipe haven’t been saved.', confirm: 'Discard', destructive: true }).then((ok) => {
      if (!ok) return;
      setDirty(false);
      cancelPick();
      repeat();
    });
  });

  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setDirty(true);
    };

  const n = recipeNutrition(
    ings.map((i) => ({ grams: i.grams, per100: i.per100 })),
    servings ?? 1,
    cooked,
  );
  const selfFoodId = original?.foodId ?? null;
  const editingIng = ings.find((i) => i.key === editing) ?? null;
  const errors: string[] = [];
  if (!name.trim()) errors.push('Give the recipe a name.');
  if (!ings.length) errors.push('Add at least one ingredient.');
  if (!(servings != null && servings > 0)) errors.push('Enter how many servings the recipe makes.');
  const cookedWarn =
    cooked != null && cooked > 0 && n.rawGrams > 0 && (cooked < n.rawGrams * 0.25 || cooked > n.rawGrams * 3)
      ? 'The cooked weight is very different from the ingredient weight — double-check it’s the whole batch in grams.'
      : null;

  const addIngredient = () => {
    beginPick((picked) => {
      if (selfFoodId && picked.foodId === selfFoodId) {
        toast('A recipe can’t include itself.');
        return;
      }
      const f = getFood(picked.foodId, { includeDeleted: true });
      if (!f) return;
      setIngs((x) => [...x, { key: nextKey(), foodId: f.id, name: f.name, quantity: picked.quantity, unit: picked.unit, grams: picked.grams, per100: f.per100, servings: f.servings, liquid: isLiquidFood(f) }]);
      setDirty(true);
    });
    nutritionNav.search({ mode: 'pick', pickLabel: 'Add to recipe' });
  };

  const save = () => {
    setTried(true);
    if (errors.length) return;
    try {
      const id = saveRecipe({
        id: original?.id,
        name,
        category,
        favorite,
        servings: servings ?? 1,
        cookedWeightG: cooked,
        prepMin,
        cookMin,
        instructions,
        notes,
        tags: tagsWithGroups(original?.tags ?? [], contains),
        ingredients: ings.map((i) => ({ foodId: i.foodId, quantity: i.quantity, unit: i.unit, grams: i.grams })),
      });
      haptic('success');
      setDirty(false);
      disablePrevention();
      toast(isNew ? 'Recipe saved' : 'Recipe updated', {
        label: 'Log it',
        onPress: () => {
          const fid = recipeFoodId(id);
          if (fid) nutritionNav.food(fid);
        },
      });
      router.back();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the recipe.');
    }
  };

  const remove = async () => {
    if (!original) return;
    setMenu(false);
    if (!(await confirm({ title: `Delete ${original.name}?`, message: 'It disappears from search. Days you already logged keep their values.', confirm: 'Delete', destructive: true }))) return;
    const d = deleteRecipe(original.id);
    setDirty(false);
    disablePrevention();
    toast(`${original.name} deleted`, { label: 'Undo', onPress: () => restoreRecipe(d) });
    router.back();
  };

  const duplicate = () => {
    if (!original) return;
    setMenu(false);
    const id = duplicateRecipe(original.id);
    if (!id) return;
    toast('Recipe duplicated');
    setDirty(false);
    disablePrevention();
    router.replace({ pathname: '/nutrition/recipe/[id]', params: { id } });
  };

  return (
    <Screen
      back
      title={isNew ? 'New recipe' : 'Edit recipe'}
      largeTitle={false}
      right={!isNew ? <IconButton name="ellipsis-horizontal" label="Recipe options" onPress={() => setMenu(true)} /> : undefined}
      footer={<Button title={isNew ? 'Save recipe' : 'Save changes'} full onPress={save} />}
    >
      <TextField label="Name" placeholder="e.g. Chicken chili" value={name} onChangeText={touch(setName)} maxLength={120} autoFocus={isNew} error={tried && !name.trim() ? 'Required' : null} />
      <Row gap={space.sm} align="flex-start">
        <NumberField label="Servings" value={servings} onChangeValue={touch(setServings)} decimals={1} containerStyle={{ flex: 1 }} error={tried && !(servings != null && servings > 0) ? 'Required' : null} />
        <NumberField label="Prep" value={prepMin} onChangeValue={touch(setPrepMin)} decimals={0} suffix="min" containerStyle={{ flex: 1 }} />
        <NumberField label="Cook" value={cookMin} onChangeValue={touch(setCookMin)} decimals={0} suffix="min" containerStyle={{ flex: 1 }} />
      </Row>

      <Stack gap={space.xs}>
        <Text variant="smallStrong" tone="muted">
          Category
        </Text>
        <Row gap={space.sm} wrap>
          {RECIPE_CATEGORIES.map((x) => (
            <Chip key={x.value} icon={recipeIcon(x.value)} label={x.label} selected={category === x.value} onPress={() => touch(setCategory)(category === x.value ? null : x.value)} />
          ))}
          <Chip icon={favorite ? 'star' : 'star-outline'} label="Favorite" selected={favorite} onPress={() => touch(setFavorite)(!favorite)} />
        </Row>
      </Stack>

      <Section title="Ingredients" action={ings.length ? 'Add' : undefined} onAction={addIngredient} hint={ings.length ? 'Tap an ingredient to change the amount.' : undefined}>
        {ings.length === 0 ? (
          <Card>
            <EmptyState icon="nutrition-outline" title="No ingredients yet" message="Weigh ingredients raw (as you add them) for the most accurate numbers." action="Add ingredient" onAction={addIngredient} />
          </Card>
        ) : (
          <Group>
            {ings.map((i) => (
              <ListRow
                key={i.key}
                title={i.name}
                subtitle={`${quantityLabel(i.quantity, i.unit)}${i.unit === 'g' ? '' : ` (${formatGrams(i.grams)})`} · ${formatKcal(scaleNutrients(i.per100, i.grams).kcal)} kcal`}
                onPress={() => setEditing(i.key)}
                accessibilityLabel={`${i.name}, ${quantityLabel(i.quantity, i.unit)}. Edit amount`}
              />
            ))}
            <ListRow icon="add" title="Add ingredient" onPress={addIngredient} chevron={false} />
          </Group>
        )}
      </Section>

      <Section title="Cooked weight" hint="Optional. Weigh the whole batch after cooking so you can log the finished dish by weight.">
        <NumberField label="Total cooked weight" value={cooked} onChangeValue={touch(setCooked)} decimals={0} suffix="g" hint={n.rawGrams > 0 ? `Ingredients weigh ${formatGrams(n.rawGrams)} raw.` : undefined} />
        {cookedWarn && <Notice tone="warning">{cookedWarn}</Notice>}
      </Section>

      {ings.length > 0 && (
        <Section title="Nutrition">
          <NutrientPanel n={n.perServing} caption={`Per serving · ${formatGrams(n.servingGrams)}`} />
          <Card>
            <KeyValue label="Whole recipe" value={`${formatKcal(n.total.kcal)} kcal`} />
            <KeyValue label="Batch weight" value={formatGrams(n.yieldGrams)} hint={cooked ? 'Cooked weight' : 'Sum of ingredients (no cooked weight)'} />
            <KeyValue label="Per 100 g" value={`${formatKcal(n.per100g.kcal)} kcal · ${macroLine(n.per100g)}`} />
          </Card>
        </Section>
      )}

      <Section title="What’s in it (optional)" hint="Tag what the dish contains so Forge can warn you about your diets and allergies. Forge also checks each ingredient’s data and name.">
        <Row gap={space.sm} wrap>
          {TAGGABLE_GROUPS.map((g) => {
            const on = !!contains?.includes(g);
            return (
              <Chip
                key={g}
                label={GROUP_LABELS[g]}
                selected={on}
                accessibilityLabel={`Contains ${GROUP_LABELS[g]}`}
                onPress={() => {
                  const next = on ? (contains ?? []).filter((x) => x !== g) : [...(contains ?? []), g];
                  setContains(next.length ? next : null);
                  setDirty(true);
                }}
              />
            );
          })}
          <Chip
            label="None of these"
            selected={!!contains && contains.length === 0}
            onPress={() => {
              setContains(contains && contains.length === 0 ? null : []);
              setDirty(true);
            }}
          />
        </Row>
        <DietFindings
          findings={dishFindings(
            ings.map((i) => {
              const f = getFood(i.foodId, { includeDeleted: true });
              const nm = f?.name ?? i.name;
              return { name: nm, label: nm.length <= 40 ? nm : nm.split(',').slice(0, 2).join(','), category: f?.category ?? null, facts: f?.facts ?? null };
            }),
            { diets, allergies },
            { name, tags: contains, carbsPer100: ings.length ? n.per100g.carbs : null },
          )}
          diets={diets}
          allergies={allergies}
          subject="recipe"
        />
      </Section>

      <Section title="Method">
        <TextField placeholder="Steps, one per line" value={instructions} onChangeText={touch(setInstructions)} multiline accessibilityLabel="Instructions" maxLength={8000} />
        <TextField label="Notes" placeholder="Optional" value={notes} onChangeText={touch(setNotes)} multiline maxLength={2000} />
      </Section>

      {tried &&
        errors.map((e) => (
          <Notice key={e} tone="danger">
            {e}
          </Notice>
        ))}
      <Text variant="caption" tone="faint">
        Nutrition is calculated from the ingredients you enter and is an estimate. Changing an ingredient food later updates this recipe for future logs only.
      </Text>
      <View style={{ height: space.md }} />

      <AmountSheet
        visible={!!editingIng}
        title={editingIng?.name ?? ''}
        servings={editingIng?.servings ?? []}
        per100={editingIng?.per100 ?? n.per100g}
        initial={{ quantity: editingIng?.quantity ?? 100, unit: editingIng?.unit ?? 'g' }}
        liquid={editingIng?.liquid}
        onClose={() => setEditing(null)}
        onSave={(v) => {
          setIngs((x) => x.map((i) => (i.key === editing ? { ...i, ...v } : i)));
          setDirty(true);
          setEditing(null);
        }}
        onRemove={() => {
          setIngs((x) => x.filter((i) => i.key !== editing));
          setDirty(true);
          setEditing(null);
        }}
      />

      <Sheet visible={menu} onClose={() => setMenu(false)} title={original?.name}>
        <Stack gap={space.sm}>
          <Group>
            <ListRow
              icon="add-circle-outline"
              title="Log a serving"
              subtitle={dirty ? 'Save your changes first' : undefined}
              onPress={() => {
                if (!original) return;
                setMenu(false);
                if (dirty) {
                  toast('Save your changes first.');
                  return;
                }
                const fid = recipeFoodId(original.id);
                if (fid) nutritionNav.food(fid);
              }}
            />
            <ListRow icon="copy-outline" title="Duplicate" onPress={duplicate} />
            <ListRow icon="trash-outline" iconColor={c.danger} title="Delete recipe" destructive onPress={() => void remove()} />
          </Group>
        </Stack>
      </Sheet>
    </Screen>
  );
}
