/**
 * Recipes with favourites and categories (audit NU-18): filter chips, a star on each row and a
 * one-tap log. Used by the Nutrition tab's Recipes view and the Recipes screen.
 */
import { useDeferredValue, useState } from 'react';
import { ScrollView } from 'react-native';

import { formatGrams, formatKcal } from '@/core/nutrition/servings';
import { listRecipes, RECIPE_CATEGORIES, recipeCategoryLabel, recipeFoodId, setRecipeFavorite, type RecipeSummary } from '@/db/repos/nutrition';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, useSidePad } from '@/ui/layout';
import { Button, Chip, IconButton, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { ActionRow, macroLine } from './components';
import { nutritionNav, type LogContext } from './nav';

const CATEGORY_ICON: Record<string, IconName> = {
  breakfast: 'sunny-outline',
  main: 'restaurant-outline',
  'meal prep': 'file-tray-stacked-outline',
  side: 'leaf-outline',
  snack: 'nutrition-outline',
  dessert: 'ice-cream-outline',
  drink: 'cafe-outline',
};

export const recipeIcon = (category: string | null): IconName => (category && CATEGORY_ICON[category]) || 'restaurant-outline';

type Filter = 'all' | 'favorites' | string;

export function recipeSubtitle(r: RecipeSummary): string {
  if (!r.ingredientCount) return 'No ingredients yet';
  const cat = recipeCategoryLabel(r.category);
  return `${cat ? `${cat} · ` : ''}${formatKcal(r.perServing.kcal)} kcal per serving (${formatGrams(r.servingGrams)}) · ${macroLine(r.perServing)}`;
}

export function RecipeList({ log, showNew = true }: { log?: LogContext; showNew?: boolean }) {
  const { c } = useTheme();
  const pad = useSidePad();
  const recipes = useLive(listRecipes, [], ['recipes', 'recipe_ingredients', 'foods']);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = useDeferredValue(query.trim().toLowerCase());

  const used = new Set(recipes.map((r) => r.category).filter((x): x is string => !!x));
  const cats = [
    ...RECIPE_CATEGORIES.filter((x) => used.has(x.value)).map((x) => ({ value: x.value as string, label: x.label as string })),
    ...[...used].filter((u) => !RECIPE_CATEGORIES.some((x) => x.value === u)).map((u) => ({ value: u, label: recipeCategoryLabel(u)! })),
  ];
  const favorites = recipes.some((r) => r.favorite);
  const active = filter === 'favorites' ? (favorites ? filter : 'all') : filter !== 'all' && !used.has(filter) ? 'all' : filter;
  const shown = recipes.filter((r) => (active === 'all' ? true : active === 'favorites' ? r.favorite : r.category === active) && (!q || r.name.toLowerCase().includes(q)));
  // Favourites first, then most recently changed (listRecipes' order).
  const ordered = [...shown.filter((r) => r.favorite), ...shown.filter((r) => !r.favorite)];

  const logRecipe = (r: RecipeSummary) => {
    const fid = recipeFoodId(r.id);
    if (fid) nutritionNav.food(fid, log ?? {});
    else toast('Add ingredients before logging this recipe.');
  };
  const star = (r: RecipeSummary) => {
    setRecipeFavorite(r.id, !r.favorite);
    haptic('selection');
  };

  if (!recipes.length)
    return (
      <EmptyState
        icon="restaurant-outline"
        title="No recipes yet"
        message="Add ingredients once and Forge works out calories and macros per serving. Recipes show up in food search, and the meal planner can use them."
        action="Create a recipe"
        onAction={() => nutritionNav.recipe('new')}
      />
    );

  return (
    <Stack gap={space.md}>
      <Row gap={space.sm}>
        {recipes.length > 5 ? (
          <TextField icon="search" placeholder="Search recipes" value={query} onChangeText={setQuery} accessibilityLabel="Search recipes" clearButtonMode="while-editing" containerStyle={{ flex: 1 }} />
        ) : (
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {`${recipes.length} recipe${recipes.length === 1 ? '' : 's'}`}
          </Text>
        )}
        {showNew && <Button title="New" icon="add" variant="secondary" onPress={() => nutritionNav.recipe('new')} accessibilityLabel="New recipe" />}
      </Row>
      {(favorites || cats.length > 0) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -pad }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: pad }}>
          <Chip label="All" selected={active === 'all'} onPress={() => setFilter('all')} />
          {favorites && <Chip icon="star" label="Favorites" selected={active === 'favorites'} onPress={() => setFilter('favorites')} />}
          {cats.map((x) => (
            <Chip key={x.value} icon={recipeIcon(x.value)} label={x.label} selected={active === x.value} onPress={() => setFilter(x.value)} />
          ))}
        </ScrollView>
      )}
      {ordered.length === 0 ? (
        <EmptyState icon="search-outline" title={q ? `No recipes match “${query.trim()}”` : 'Nothing here yet'} />
      ) : (
        <Group>
          {ordered.map((r) => (
            <ActionRow
              key={r.id}
              icon={recipeIcon(r.category)}
              title={r.name}
              subtitle={recipeSubtitle(r)}
              onPress={() => nutritionNav.recipe(r.id)}
              accessibilityLabel={`${r.name}${r.favorite ? ', favorite' : ''}. Edit recipe`}
              actions={
                <>
                  <IconButton
                    name={r.favorite ? 'star' : 'star-outline'}
                    size={20}
                    color={r.favorite ? c.warning : c.textMuted}
                    label={r.favorite ? `Remove ${r.name} from favorites` : `Add ${r.name} to favorites`}
                    onPress={() => star(r)}
                  />
                  <IconButton name="add-circle" size={28} color={c.accent} label={`Log ${r.name}`} disabled={!r.ingredientCount} onPress={() => logRecipe(r)} />
                </>
              }
            />
          ))}
        </Group>
      )}
      <Text variant="caption" tone="faint">
        Recipe nutrition is calculated from the ingredients you enter and is an estimate.
      </Text>
    </Stack>
  );
}
