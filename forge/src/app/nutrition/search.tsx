import { useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { relativeDay, today } from '@/core/dates';
import { checkableAllergies, checkableDiets, findingsSummary, type DietFinding } from '@/core/nutrition/diet';
import type { FdcFood } from '@/core/nutrition/foodApis';
import { portionFor, type FoodPortion } from '@/core/nutrition/portion';
import { formatKcal, quantityLabel } from '@/core/nutrition/servings';
import {
  deleteEntries,
  FOOD_TABS,
  foodFindings,
  frequentFoods,
  lastPortions,
  listSavedMeals,
  logFood,
  logSavedMeal,
  mealName,
  recentFoods,
  searchFoodResults,
  suggestedMeal,
  type Food,
  type FoodTab,
  type SavedMeal,
} from '@/db/repos/nutrition';
import { ActionRow, FoodRow, macroLine, MealChips, Notice } from '@/features/nutrition/components';
import { useMealSlots, useOnlineSearch } from '@/features/nutrition/hooks';
import { saveFdcFood, searchOnline } from '@/features/nutrition/lookup';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { Segmented, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, Screen, Section, useSidePad } from '@/ui/layout';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** "Chicken, breast, meat only, cooked" → "Chicken, breast" for toasts. */
function shortFoodName(name: string): string {
  const parts = name.split(',').map((x) => x.trim());
  const s = parts.length > 2 ? `${parts[0]}, ${parts[1]}` : name;
  return (s.length > 36 ? `${s.slice(0, 34)}…` : s).toLowerCase();
}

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
  const { c, ui } = useTheme();
  const pad = useSidePad();
  const params = useLocalSearchParams<{ date?: string; meal?: string; mode?: string; pickLabel?: string; tab?: string }>();
  const date = param(params.date) ?? today();
  const pick = param(params.mode) === 'pick';
  const pickLabel = param(params.pickLabel);
  const slots = useMealSlots();
  const [meal, setMeal] = useState(param(params.meal) ?? suggestedMeal());
  const [query, setQuery] = useState('');
  const initialTab = param(params.tab);
  const [tab, setTab] = useState<FoodTab>(FOOD_TABS.some((t) => t.value === initialTab) ? (initialTab as FoodTab) : 'all');
  const q = useDeferredValue(query);
  const searching = !!q.trim();
  const result = useLive(() => searchFoodResults(q, tab, 50), [q, tab], ['foods']);
  // The All tab without a query: frequent at this meal, then recent, each with its last amount.
  const home = !searching && tab === 'all';
  const frequent = useLive(() => (home ? frequentFoods({ meal, limit: 5 }).map((f) => f.food) : []), [home, meal], ['foods', 'food_entries']);
  const saved = useLive(() => (home && !pick ? listSavedMeals().slice(0, 3) : []), [home, pick], ['saved_meals', 'saved_meal_items', 'foods']);
  const recent = useLive(() => (home ? recentFoods(20) : []), [home], ['foods']);
  const { allHits, popular } = useMemo(() => {
    if (!home) return { allHits: result.foods, popular: [] as Food[] };
    const seen = new Set(frequent.map((f) => f.id));
    const rest = recent.filter((f) => !seen.has(f.id));
    // Little history yet: popular foods below, so there is always something to pick.
    if (rest.length + frequent.length >= 8) return { allHits: rest, popular: [] as Food[] };
    for (const f of rest) seen.add(f.id);
    return { allHits: rest, popular: result.foods.filter((f) => !seen.has(f.id)).slice(0, 20) };
  }, [home, result.foods, frequent, recent]);
  const profile = useProfile();
  const diets = checkableDiets(profile.diet_prefs);
  const allergies = checkableAllergies(profile.allergies);
  const checking = diets.length > 0 || allergies.length > 0;
  const [hideConflicts, setHideConflicts] = useState(true);
  const findings = useMemo(() => {
    const m = new Map<string, DietFinding[]>();
    if (checking) for (const f of [...frequent, ...allHits, ...popular]) m.set(f.id, foodFindings(f, { diets, allergies }));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allHits, frequent, popular, checking, diets.join('|'), allergies.join('|')]);
  // Hides foods with a verified or guessed conflict; "may contain traces" only for allergies.
  const conflicts = (f: Food) => (findings.get(f.id) ?? []).some((x) => x.evidence !== 'traces' || x.concerns.some((c) => c.endsWith(' allergy')));
  const filter = (xs: Food[]) => (checking && hideConflicts ? xs.filter((f) => !conflicts(f)) : xs);
  const hits = filter(allHits);
  const frequentShown = filter(frequent);
  const popularShown = filter(popular);
  const hidden = allHits.length - hits.length + (frequent.length - frequentShown.length);
  // What each row logs in one tap: the typed amount, else the last amount, else the default serving (NU-2, NU-3).
  const ids = [...frequentShown, ...hits].map((f) => f.id).join('|');
  const last = useLive(() => lastPortions(ids ? ids.split('|') : []), [ids], ['food_entries']);
  const amount = searching ? result.amount : null;
  const portion = (f: Food): FoodPortion => portionFor(f, { amount, last: last.get(f.id) ?? null });
  const onlineSearch = useOnlineSearch();
  const [online, setOnline] = useState<{ query: string; loading: boolean; foods: FdcFood[]; error?: string; setup?: boolean } | null>(null);

  const ctx = { date, meal, mode: pick ? ('pick' as const) : undefined, pickLabel };
  const open = (f: Food, p?: FoodPortion) => nutritionNav.food(f.id, { ...ctx, ...(p && p.kind !== 'default' ? { quantity: p.quantity, unit: p.unit } : null) });
  const where = `${mealName(meal, slots)}${date === today() ? '' : ` · ${relativeDay(date).toLowerCase()}`}`;

  const quickLog = (f: Food) => {
    const p = portion(f);
    try {
      const id = logFood({ foodId: f.id, date, meal, quantity: p.quantity, unit: p.unit });
      haptic('success');
      toast(`Added ${quantityLabel(p.quantity, p.unit)} ${shortFoodName(f.name)} to ${where}`, { label: 'Undo', onPress: () => deleteEntries([id]) });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not log that food.');
    }
  };

  const logSaved = (m: SavedMeal) => {
    if (!m.items.length) return toast('This saved meal has no foods.');
    const logged = logSavedMeal(m.id, date, meal);
    haptic('success');
    toast(`Logged ${m.name} to ${where}`, { label: 'Undo', onPress: () => deleteEntries(logged) });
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
  const row = (f: Food) => {
    const fs = findings.get(f.id) ?? [];
    const p = portion(f);
    return <FoodRow key={f.id} food={f} portion={p} onPress={() => open(f, p)} onQuickLog={pick ? undefined : () => quickLog(f)} note={fs.length ? findingsSummary(fs) : undefined} />;
  };
  const listTitle = searching ? undefined : home ? 'Recent' : undefined;

  return (
    <Screen close title={pick ? (pickLabel ?? 'Choose a food') : `Add to ${mealName(meal, slots)}`} subtitle={pick ? undefined : relativeDay(date)} largeTitle={false}>
      {!pick && <MealChips slots={slots} value={meal} onChange={setMeal} />}
      <Row gap={space.sm}>
        <TextField
          icon="search"
          placeholder="Try “2 eggs” or “150 g chicken”"
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search foods"
          containerStyle={{ flex: 1 }}
        />
        <IconButton
          name="barcode-outline"
          label="Scan a barcode"
          color={c.text}
          onPress={() => nutritionNav.scan(ctx)}
          style={{ width: 48, height: 48, borderRadius: ui.controlRadius, backgroundColor: c.surface, borderWidth: Math.max(1, ui.borderWidth), borderColor: c.border }}
        />
      </Row>
      <Segmented options={FOOD_TABS} value={tab} onChange={setTab} size="sm" accessibilityLabel="Which foods" />
      {(!searching || checking) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -pad }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: pad }} keyboardShouldPersistTaps="handled">
          {checking && (
            <Chip
              icon="eye-off-outline"
              label="Hide likely conflicts"
              selected={hideConflicts}
              onPress={() => setHideConflicts(!hideConflicts)}
              accessibilityLabel={`Hide likely conflicts with ${[...diets, ...allergies.map((a) => `${a} allergy`)].join(', ')}`}
            />
          )}
          {!searching && !pick && <Chip icon="flash-outline" label="Quick add" onPress={() => nutritionNav.quickAdd({ date, meal })} />}
          {!searching && <Chip icon="create-outline" label="Create food" onPress={() => nutritionNav.custom(ctx)} />}
          {!searching && !pick && <Chip icon="bookmark-outline" label="Saved meals" onPress={() => nutritionNav.savedMeals({ date, meal })} />}
          {!searching && <Chip icon="restaurant-outline" label="Recipes" onPress={nutritionNav.recipes} />}
        </ScrollView>
      )}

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
      {searching && (result.corrected || amount) && (
        <View style={{ gap: 2, paddingHorizontal: 2 }}>
          {result.corrected ? (
            <Row gap={6}>
              <Icon name="sparkles-outline" size={14} color={c.accent} />
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                {'Showing results for '}
                <Text variant="smallStrong">{`“${result.corrected}”`}</Text>
              </Text>
            </Row>
          ) : null}
          {amount ? (
            <Row gap={6}>
              <Icon name="scale-outline" size={14} color={c.accent} />
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                {`Your amount: ${amount.unit ? amount.label : `${amount.label} (pieces)`}. Foods that come in it show it highlighted.`}
              </Text>
            </Row>
          ) : null}
        </View>
      )}

      {home && saved.length > 0 && (
        <Section title="Saved meals" action="All" onAction={() => nutritionNav.savedMeals({ date, meal })}>
          <Group>
            {saved.map((m) => (
              <ActionRow
                key={m.id}
                icon={m.favorite ? 'star' : 'bookmark-outline'}
                iconColor={m.favorite ? c.warning : c.accent}
                title={m.name}
                subtitle={`${m.items.length} item${m.items.length === 1 ? '' : 's'} · ${formatKcal(m.totals.kcal)} kcal · ${macroLine(m.totals)}`}
                onPress={() => nutritionNav.savedMeals({ date, meal })}
                accessibilityLabel={`${m.name}. Open saved meals`}
                actions={<IconButton name="add-circle" size={28} color={c.accent} label={`Log ${m.name} to ${mealName(meal, slots)}`} onPress={() => logSaved(m)} />}
              />
            ))}
          </Group>
        </Section>
      )}
      {home && frequentShown.length > 0 && (
        <Section title={`Often at ${mealName(meal, slots).toLowerCase()}`}>
          <Group>{frequentShown.map(row)}</Group>
        </Section>
      )}

      {hits.length > 0 ? (
        <Section title={listTitle}>
          <Group>{hits.map(row)}</Group>
        </Section>
      ) : home && (frequentShown.length > 0 || popularShown.length > 0) ? null : searching && hidden > 0 ? (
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

      {home && popularShown.length > 0 && (
        <Section title="Popular foods">
          <Group>{popularShown.map(row)}</Group>
        </Section>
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
