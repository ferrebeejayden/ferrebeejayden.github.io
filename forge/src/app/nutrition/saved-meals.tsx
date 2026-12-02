import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { relativeDay, today } from '@/core/dates';
import { formatKcal, quantityLabel } from '@/core/nutrition/servings';
import { deleteEntries, deleteSavedMeal, getSavedMeal, listSavedMeals, logSavedMeal, mealName, removeSavedMealItem, renameSavedMeal, suggestedMeal, type SavedMeal } from '@/db/repos/nutrition';
import { ActionRow, macroLine, MealChips } from '@/features/nutrition/components';
import { useMealSlots } from '@/features/nutrition/hooks';
import { param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function SavedMealsScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ date?: string; meal?: string }>();
  const date = param(p.date) ?? today();
  const slots = useMealSlots();
  const [meal, setMeal] = useState(param(p.meal) ?? suggestedMeal());
  const meals = useLive(listSavedMeals, [], ['saved_meals', 'saved_meal_items', 'foods']);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = useLive(() => (openId ? getSavedMeal(openId) : null), [openId], ['saved_meals', 'saved_meal_items', 'foods']);
  const [rename, setRename] = useState<string | null>(null);

  const log = (m: SavedMeal) => {
    if (!m.items.length) {
      toast('This saved meal has no foods.');
      return;
    }
    const ids = logSavedMeal(m.id, date, meal);
    haptic('success');
    toast(`Logged ${m.name} to ${mealName(meal, slots)}`, { label: 'Undo', onPress: () => deleteEntries(ids) });
    setOpenId(null);
    router.back();
  };

  const remove = async (m: SavedMeal) => {
    if (!(await confirm({ title: `Delete ${m.name}?`, message: 'Days you already logged aren’t affected.', confirm: 'Delete', destructive: true }))) return;
    deleteSavedMeal(m.id);
    setOpenId(null);
    toast('Saved meal deleted');
  };

  return (
    <Screen close title="Saved meals" subtitle={`Log to ${mealName(meal, slots)} · ${relativeDay(date)}`} largeTitle={false}>
      <MealChips slots={slots} value={meal} onChange={setMeal} />
      {meals.length === 0 ? (
        <EmptyState icon="bookmark-outline" title="No saved meals yet" message="On the Nutrition tab, open a meal’s ••• menu and choose “Save as a meal” to log it again in one tap." />
      ) : (
        <Group>
          {meals.map((m) => (
            <ActionRow
              key={m.id}
              title={m.name}
              subtitle={`${m.items.length} item${m.items.length === 1 ? '' : 's'} · ${formatKcal(m.totals.kcal)} kcal · ${macroLine(m.totals)}`}
              onPress={() => setOpenId(m.id)}
              accessibilityLabel={`${m.name}. Show details`}
              actions={<IconButton name="add-circle" size={28} color={c.accent} label={`Log ${m.name} to ${mealName(meal, slots)}`} onPress={() => log(m)} />}
            />
          ))}
        </Group>
      )}
      <Text variant="caption" tone="faint">
        Saved meals use each food’s current values when you log them.
      </Text>

      <Sheet
        visible={!!open}
        onClose={() => {
          setOpenId(null);
          setRename(null);
        }}
        title={open?.name}
        footer={open ? <Button title={`Log to ${mealName(meal, slots)}`} full onPress={() => log(open)} disabled={!open.items.length} /> : undefined}
      >
        {open && (
          <Stack gap={space.md}>
            <Text variant="small" tone="muted" tabular>
              {`${formatKcal(open.totals.kcal)} kcal · ${macroLine(open.totals)}`}
            </Text>
            {rename != null ? (
              <Row gap={space.sm} align="flex-start">
                <TextField value={rename} onChangeText={setRename} autoFocus maxLength={80} containerStyle={{ flex: 1 }} accessibilityLabel="Saved meal name" returnKeyType="done" />
                <Button
                  title="Save"
                  disabled={!rename.trim()}
                  onPress={() => {
                    renameSavedMeal(open.id, rename);
                    setRename(null);
                  }}
                />
              </Row>
            ) : null}
            <Group>
              {open.items.map((it) => (
                <ListRow
                  key={it.id}
                  title={it.name}
                  subtitle={`${quantityLabel(it.quantity, it.unit)} · ${formatKcal(it.nutrients.kcal)} kcal`}
                  right={<IconButton name="close-circle-outline" color={c.textMuted} label={`Remove ${it.name} from ${open.name}`} onPress={() => removeSavedMealItem(it.id)} />}
                />
              ))}
            </Group>
            <Group>
              <ListRow icon="pencil-outline" title="Rename" onPress={() => setRename(open.name)} />
              <ListRow icon="trash-outline" iconColor={c.danger} title="Delete saved meal" destructive onPress={() => void remove(open)} />
            </Group>
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
