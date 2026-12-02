import { useDeferredValue, useState } from 'react';

import { formatGrams, formatKcal } from '@/core/nutrition/servings';
import { listRecipes, recipeFoodId } from '@/db/repos/nutrition';
import { ActionRow, macroLine } from '@/features/nutrition/components';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, Screen } from '@/ui/layout';
import { IconButton, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

export default function RecipesScreen() {
  const { c } = useTheme();
  const recipes = useLive(listRecipes, [], ['recipes', 'recipe_ingredients', 'foods']);
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const shown = q ? recipes.filter((r) => r.name.toLowerCase().includes(q)) : recipes;

  const log = (id: string) => {
    const fid = recipeFoodId(id);
    if (fid) nutritionNav.food(fid);
    else toast('Add ingredients before logging this recipe.');
  };

  return (
    <Screen back title="Recipes" right={<IconButton name="add" label="New recipe" onPress={() => nutritionNav.recipe('new')} />}>
      {recipes.length > 5 && <TextField icon="search" placeholder="Search recipes" value={query} onChangeText={setQuery} accessibilityLabel="Search recipes" clearButtonMode="while-editing" />}
      {recipes.length === 0 ? (
        <EmptyState icon="restaurant-outline" title="No recipes yet" message="Add ingredients once, and Forge works out calories and macros per serving. Recipes show up in food search." action="Create a recipe" onAction={() => nutritionNav.recipe('new')} />
      ) : shown.length === 0 ? (
        <EmptyState icon="search-outline" title={`No recipes match “${query.trim()}”`} />
      ) : (
        <Group>
          {shown.map((r) => (
            <ActionRow
              key={r.id}
              icon="restaurant-outline"
              title={r.name}
              subtitle={
                r.ingredientCount
                  ? `Per serving (${formatGrams(r.servingGrams)}): ${formatKcal(r.perServing.kcal)} kcal · ${macroLine(r.perServing)} · ${r.servings} serving${r.servings === 1 ? '' : 's'}`
                  : 'No ingredients yet'
              }
              onPress={() => nutritionNav.recipe(r.id)}
              accessibilityLabel={`${r.name}. Edit recipe`}
              actions={<IconButton name="add-circle" size={28} color={c.accent} label={`Log ${r.name}`} disabled={!r.ingredientCount} onPress={() => log(r.id)} />}
            />
          ))}
        </Group>
      )}
      <Text variant="caption" tone="faint">
        Recipe nutrition is calculated from the ingredients you enter and is an estimate.
      </Text>
    </Screen>
  );
}
