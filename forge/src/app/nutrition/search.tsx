import { useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { relativeDay, today } from '@/core/dates';
import { checkableAllergies, checkableDiets, findingsSummary, type DietFinding } from '@/core/nutrition/diet';
import type { FdcFood } from '@/core/nutrition/foodApis';
import { quantityLabel } from '@/core/nutrition/servings';
import { deleteEntries, FOOD_TABS, foodFindings, logFood, mealName, searchFoodHits, suggestedMeal, type Food, type FoodTab } from '@/db/repos/nutrition';
import { FoodRow, MealChips, Notice, portionOf } from '@/features/nutrition/components';
import { useMealSlots, useOnlineSearch } from '@/features/nutrition/hooks';
import { saveFdcFood, searchOnline } from '@/features/nutrition/lookup';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Segmented, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, Screen, Section } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const EMPTY: Record<FoodTab, { icon: 'time-outline' | 'star-outline' | 'create-outline' | 'search-outline' | 'repeat-outline'; title: string; message: string }> = {
  frequent: { icon: 'repeat-outline', title: 'Nothing frequent yet', message: 'Foods you log on two or more days show up here.' },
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
  const profile = useProfile();
  const diets = checkableDiets(profile.diet_prefs);
  const allergies = checkableAllergies(profile.allergies);
  const checking = diets.length > 0 || allergies.length > 0;
  const [hideConflicts, setHideConflicts] = useState(true);
  const findings = useMemo(() => {
    const m = new Map<string, DietFinding[]>();
    if (checking) for (const f of allHits) m.set(f.id, foodFindings(f, { diets, allergies }));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allHits, checking, diets.join('|'), allergies.join('|')]);
  // Hides foods with a verified or guessed conflict; "may contain traces" only for allergies.
  const conflicts = (f: Food) => (findings.get(f.id) ?? []).some((x) => x.evidence !== 'traces' || x.concerns.some((c) => c.endsWith(' allergy')));
  const hits = checking && hideConflicts ? allHits.filter((f) => !conflicts(f)) : allHits;
  const hidden = allHits.length - hits.length;
  const onlineSearch = useOnlineSearch();
  const [online, setOnline] = useState<{ query: string; loading: boolean; foods: FdcFood[]; error?: string; setup?: boolean } | null>(null);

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
    if (onlineSearch.mode === 'none' || !query.trim()) return;
    const qq = query.trim();
    setOnline({ query: qq, loading: true, foods: [] });
    const r = await searchOnline(qq, onlineSearch.key);
    setOnline(r.status === 'ok' ? { query: qq, loading: false, foods: r.foods } : { query: qq, loading: false, foods: [], error: r.message, setup: r.status === 'unauthorized' || r.status === 'unavailable' });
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
        {checking && (
          <Chip
            icon="eye-off-outline"
            label="Hide likely conflicts"
            selected={hideConflicts}
            onPress={() => setHideConflicts(!hideConflicts)}
            accessibilityLabel={`Hide likely conflicts with ${[...diets, ...allergies.map((a) => `${a} allergy`)].join(', ')}`}
          />
        )}
        <Chip icon="barcode-outline" label="Scan" onPress={() => nutritionNav.scan(ctx)} />
        {!pick && <Chip icon="flash-outline" label="Quick add" onPress={() => nutritionNav.quickAdd({ date, meal })} />}
        <Chip icon="create-outline" label="Create food" onPress={() => nutritionNav.custom({ ...ctx, name: query.trim() || undefined })} />
        {!pick && <Chip icon="bookmark-outline" label="Saved meals" onPress={() => nutritionNav.savedMeals({ date, meal })} />}
        <Chip icon="restaurant-outline" label="Recipes" onPress={nutritionNav.recipes} />
      </ScrollView>

      {checking && hideConflicts && (
        <Text variant="caption" tone="muted">
          {`${hidden > 0 ? `${hidden} likely conflict${hidden === 1 ? '' : 's'} with ${diets.length && allergies.length ? 'your diet and allergies' : allergies.length ? 'your allergies' : 'your diet'} hidden. ` : ''}Foods still shown are not confirmed safe — Forge only knows what product data or your own tags say, and guesses from names. Always check the label.`}
        </Text>
      )}
      {checking && !hideConflicts && allergies.length > 0 && (
        <Text variant="caption" tone="muted">
          Forge can’t confirm a food is free of your allergens. Always check the label.
        </Text>
      )}
      {hits.length > 0 ? (
        <Section title={searching ? undefined : tab === 'all' ? 'Recent & popular' : undefined}>
          <Group>
            {hits.map((f) => {
              const fs = findings.get(f.id) ?? [];
              return <FoodRow key={f.id} food={f} onPress={() => open(f)} onQuickLog={pick ? undefined : () => quickLog(f)} note={fs.length ? findingsSummary(fs) : undefined} />;
            })}
          </Group>
        </Section>
      ) : searching && hidden > 0 ? (
        <EmptyState
          icon="eye-off-outline"
          title="Every match is hidden"
          message={`${hidden} match${hidden === 1 ? '' : 'es'} may conflict with your diet or allergies.`}
          action="Show them"
          onAction={() => setHideConflicts(false)}
        />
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

      {searching && tab === 'all' && !onlineSearch.loading && (
        <Section
          title="Online"
          hint={
            onlineSearch.mode === 'own_key'
              ? 'Optional. Uses your own USDA key from this device; needs an internet connection.'
              : onlineSearch.mode === 'server'
                ? 'Optional. Your search words go to Forge’s search server and USDA; needs an internet connection.'
                : undefined
          }
        >
          {onlineSearch.mode !== 'none' ? (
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
                  {online.setup ? <Button title="Nutrition settings" icon="settings-outline" variant="secondary" onPress={nutritionNav.settings} /> : <Button title="Try again" variant="secondary" onPress={runOnline} />}
                </Stack>
              ) : online.foods.length ? (
                <Group>
                  {online.foods.map((f) => {
                    const food = fdcAsFood(f);
                    const fs = checking ? foodFindings(food, { diets, allergies }) : [];
                    return <FoodRow key={f.fdcId} food={food} onPress={() => openFdc(f)} note={fs.length ? findingsSummary(fs) : undefined} />;
                  })}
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
                Online search of USDA’s branded foods isn’t set up in this version. You can add your own free USDA key in Nutrition settings. The built-in foods above work offline either way.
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
