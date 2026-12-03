import { useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { relativeDay, today } from '@/core/dates';
import type { FdcFood } from '@/core/nutrition/foodApis';
import { quantityLabel } from '@/core/nutrition/servings';
import { checkableDiets } from '@/core/nutrition/diet';
import { deleteEntries, FOOD_TABS, foodDietConflicts, logFood, mealName, searchFoodHits, suggestedMeal, type Food, type FoodTab } from '@/db/repos/nutrition';
import { FoodRow, MealChips, Notice, portionOf } from '@/features/nutrition/components';
import { useFdcKey, useMealSlots } from '@/features/nutrition/hooks';
import { saveFdcFood, searchFdc } from '@/features/nutrition/lookup';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Segmented, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, Screen, Section } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const EMPTY: Record<FoodTab, { icon: 'time-outline' | 'star-outline' | 'create-outline' | 'search-outline'; title: string; message: string }> = {
  recent: { icon: 'time-outline', title: 'No recent foods yet', message: 'Foods you log show up here for quick re-logging.' },
  favorites: { icon: 'star-outline', title: 'No favorites yet', message: 'Tap the star on any food to keep it here.' },
  mine: { icon: 'create-outline', title: 'No foods of your own yet', message: 'Create a food from a label, scan a barcode or build a recipe.' },
  all: { icon: 'search-outline', title: 'Search foods', message: 'Search 5,800+ foods offline.' },
};

/** FDC results rendered with the regular row (not stored until picked). */
const fdcAsFood = (f: FdcFood): Food => ({
  id: `fdc:${f.fdcId}`,
  name: f.name,
  brand: f.brand,
  barcode: f.barcode,
  source: 'fdc',
  sourceRef: `fdc:${f.fdcId}`,
  category: null,
  state: null,
  servings: f.serving ? [f.serving] : [],
  per100: f.per100,
  recipeId: null,
  favorite: false,
  useCount: 0,
  lastUsedAt: null,
  deleted: false,
  isReference: false,
  facts: f.facts,
});

export default function FoodSearchScreen() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ date?: string; meal?: string; mode?: string; pickLabel?: string }>();
  const date = param(params.date) ?? today();
  const pick = param(params.mode) === 'pick';
  const pickLabel = param(params.pickLabel);
  const slots = useMealSlots();
  const [meal, setMeal] = useState(param(params.meal) ?? suggestedMeal());
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FoodTab>('all');
  const q = useDeferredValue(query);
  const allHits = useLive(() => searchFoodHits(q, tab, 50), [q, tab], ['foods']);
  const diets = checkableDiets(useProfile().diet_prefs);
  const [fitDiet, setFitDiet] = useState(true);
  const hits = diets.length && fitDiet ? allHits.filter((f) => !foodDietConflicts(f, diets).length) : allHits;
  const hidden = allHits.length - hits.length;
  const fdc = useFdcKey();
  const [online, setOnline] = useState<{ query: string; loading: boolean; foods: FdcFood[]; error?: string } | null>(null);

  const ctx = { date, meal, mode: pick ? ('pick' as const) : undefined, pickLabel };
  const open = (f: Food) => nutritionNav.food(f.id, ctx);

  const quickLog = (f: Food) => {
    const p = portionOf(f);
    try {
      const id = logFood({ foodId: f.id, date, meal, quantity: p.quantity, unit: p.unit });
      haptic('success');
      toast(`Added ${quantityLabel(p.quantity, p.unit)} ${f.name.split(',')[0]} to ${mealName(meal, slots)}`, { label: 'Undo', onPress: () => deleteEntries([id]) });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not log that food.');
    }
  };

  const runOnline = async () => {
    if (!fdc.key || !query.trim()) return;
    const qq = query.trim();
    setOnline({ query: qq, loading: true, foods: [] });
    const r = await searchFdc(qq, fdc.key);
    setOnline(r.status === 'ok' ? { query: qq, loading: false, foods: r.foods } : { query: qq, loading: false, foods: [], error: r.message });
  };

  const openFdc = (f: FdcFood) => {
    try {
      const id = saveFdcFood(f);
      nutritionNav.food(id, ctx);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that food.');
    }
  };

  const empty = EMPTY[tab];
  const searching = !!q.trim();

  return (
    <Screen close title={pick ? (pickLabel ?? 'Choose a food') : `Add to ${mealName(meal, slots)}`} subtitle={pick ? undefined : relativeDay(date)} largeTitle={false}>
      {!pick && <MealChips slots={slots} value={meal} onChange={setMeal} />}
      <TextField
        icon="search"
        placeholder="Search foods, brands, recipes"
        value={query}
        onChangeText={setQuery}
        autoFocus
        autoCorrect={false}
        returnKeyType="search"
        clearButtonMode="while-editing"
        accessibilityLabel="Search foods"
      />
      <Segmented options={FOOD_TABS} value={tab} onChange={setTab} size="sm" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} keyboardShouldPersistTaps="handled">
        {diets.length > 0 && <Chip icon="leaf-outline" label={`Fits ${diets.join(', ')}`} selected={fitDiet} onPress={() => setFitDiet(!fitDiet)} />}
        <Chip icon="barcode-outline" label="Scan" onPress={() => nutritionNav.scan(ctx)} />
        {!pick && <Chip icon="flash-outline" label="Quick add" onPress={() => nutritionNav.quickAdd({ date, meal })} />}
        <Chip icon="create-outline" label="Create food" onPress={() => nutritionNav.custom({ ...ctx, name: query.trim() || undefined })} />
        {!pick && <Chip icon="bookmark-outline" label="Saved meals" onPress={() => nutritionNav.savedMeals({ date, meal })} />}
        <Chip icon="restaurant-outline" label="Recipes" onPress={nutritionNav.recipes} />
      </ScrollView>

      {diets.length > 0 && fitDiet && hidden > 0 && (
        <Text variant="caption" tone="faint">
          {`${hidden} result${hidden === 1 ? '' : 's'} hidden that may not fit your diet. Based on names and categories, so check labels.`}
        </Text>
      )}
      {hits.length > 0 ? (
        <Section title={searching ? undefined : tab === 'all' ? 'Recent & popular' : undefined}>
          <Group>
            {hits.map((f) => (
              <FoodRow key={f.id} food={f} onPress={() => open(f)} onQuickLog={pick ? undefined : () => quickLog(f)} />
            ))}
          </Group>
        </Section>
      ) : searching ? (
        <EmptyState
          icon="search-outline"
          title={`No matches for “${q.trim()}”`}
          message={tab === 'all' ? 'Try fewer words, or create the food from its label.' : 'Try the All tab, or create the food from its label.'}
          action="Create this food"
          onAction={() => nutritionNav.custom({ ...ctx, name: q.trim() })}
        />
      ) : (
        <EmptyState icon={empty.icon} title={empty.title} message={empty.message} action={tab === 'mine' ? 'Create a food' : undefined} onAction={() => nutritionNav.custom(ctx)} />
      )}

      {searching && tab === 'all' && fdc.available && (
        <Section title="Online" hint="Optional. Needs an internet connection.">
          {fdc.key ? (
            online && online.query === query.trim() ? (
              online.loading ? (
                <Row gap={space.sm} style={{ padding: space.md }}>
                  <ActivityIndicator color={c.accent} />
                  <Text variant="small" tone="muted">
                    Searching USDA FoodData Central…
                  </Text>
                </Row>
              ) : online.error ? (
                <Stack gap={space.sm}>
                  <Notice tone="warning">{online.error}</Notice>
                  <Button title="Try again" variant="secondary" onPress={runOnline} />
                </Stack>
              ) : online.foods.length ? (
                <Group>
                  {online.foods.map((f) => (
                    <FoodRow key={f.fdcId} food={fdcAsFood(f)} onPress={() => openFdc(f)} />
                  ))}
                </Group>
              ) : (
                <Text variant="small" tone="muted">
                  No USDA results for “{online.query}”.
                </Text>
              )
            ) : (
              <Button title="Search USDA FoodData Central" icon="cloud-outline" variant="secondary" onPress={runOnline} />
            )
          ) : (
            <Row gap={space.sm}>
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                Add your own free USDA FoodData Central API key in Nutrition settings to search branded foods online.
              </Text>
              <IconButton name="settings-outline" label="Open nutrition settings" onPress={nutritionNav.settings} />
            </Row>
          )}
        </Section>
      )}
      <View style={{ height: space.lg }} />
    </Screen>
  );
}
