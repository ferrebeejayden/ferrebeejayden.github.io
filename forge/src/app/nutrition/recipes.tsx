/** Recipes (also the Nutrition tab's Recipes view): favourites, categories, log in one tap. */
import { RecipeList } from '@/features/nutrition/RecipeList';
import { nutritionNav } from '@/features/nutrition/nav';
import { Screen } from '@/ui/layout';
import { IconButton } from '@/ui/primitives';

export default function RecipesScreen() {
  return (
    <Screen back title="Recipes" right={<IconButton name="add" label="New recipe" onPress={() => nutritionNav.recipe('new')} />}>
      <RecipeList showNew={false} />
    </Screen>
  );
}
