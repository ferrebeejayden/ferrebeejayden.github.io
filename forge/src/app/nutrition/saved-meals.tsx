/**
 * Saved meals: log one in a tap (favourites first), or open it to log it scaled as a whole
 * (½ … 2×, audit NU-9), change an item's amount, remove an item or the meal (each with undo, NU-16).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { relativeDay, today } from '@/core/dates';
import { formatKcal, isLiquidFood, multiplyNutrients, quantityLabel } from '@/core/nutrition/servings';
import {
  deleteEntries,
  deleteSavedMeal,
  getFood,
  getSavedMeal,
  listSavedMeals,
  logSavedMeal,
  mealName,
  removeSavedMealItem,
  renameSavedMeal,
  restoreSavedMeal,
  restoreSavedMealItem,
  SAVED_MEAL_SCALES,
  setSavedMealFavorite,
  suggestedMeal,
  updateSavedMealItem,
  type SavedMeal,
  type SavedMealItem,
} from '@/db/repos/nutrition';
import { AmountEditor } from '@/features/nutrition/AmountSheet';
import { ActionRow, macroLine, MealChips } from '@/features/nutrition/components';
import { useMealSlots } from '@/features/nutrition/hooks';
import { param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const SCALE_LABEL: Record<number, string> = { 0.5: '½×', 0.75: '¾×', 1: '1×', 1.5: '1½×', 2: '2×' };
const scaleWords = (f: number) => (f === 1 ? '' : ` (${SCALE_LABEL[f] ?? `${f}×`})`);

export default function SavedMealsScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ date?: string; meal?: string; open?: string }>();
  const date = param(p.date) ?? today();
  const slots = useMealSlots();
  const [meal, setMeal] = useState(param(p.meal) ?? suggestedMeal());
  const meals = useLive(listSavedMeals, [], ['saved_meals', 'saved_meal_items', 'foods']);
  const [openId, setOpenId] = useState<string | null>(param(p.open) ?? null);
  const open = useLive(() => (openId ? getSavedMeal(openId) : null), [openId], ['saved_meals', 'saved_meal_items', 'foods']);
  const [rename, setRename] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [editItem, setEditItem] = useState<SavedMealItem | null>(null);
  const where = `${mealName(meal, slots)}${date === today() ? '' : ` · ${relativeDay(date).toLowerCase()}`}`;

  const close = () => {
    setOpenId(null);
    setRename(null);
    setEditItem(null);
    setScale(1);
  };

  const log = (m: SavedMeal, f = 1) => {
    if (!m.items.length) {
      toast('This saved meal has no foods.');
      return;
    }
    const ids = logSavedMeal(m.id, date, meal, f);
    haptic('success');
    toast(`Logged ${m.name}${scaleWords(f)} to ${where}`, { label: 'Undo', onPress: () => deleteEntries(ids) });
    close();
    router.back();
  };

  const remove = async (m: SavedMeal) => {
    if (!(await confirm({ title: `Delete ${m.name}?`, message: 'Days you already logged aren’t affected.', confirm: 'Delete', destructive: true }))) return;
    const d = deleteSavedMeal(m.id);
    close();
    toast('Saved meal deleted', { label: 'Undo', onPress: () => restoreSavedMeal(d) });
  };

  const removeItem = (m: SavedMeal, it: SavedMealItem) => {
    removeSavedMealItem(it.id);
    setEditItem(null);
    haptic('light');
    toast(`Removed ${it.name.split(',')[0]} from ${m.name}`, { label: 'Undo', onPress: () => restoreSavedMealItem(it.id) });
  };

  const star = (m: SavedMeal) => {
    setSavedMealFavorite(m.id, !m.favorite);
    haptic('selection');
  };

  const editFood = editItem ? getFood(editItem.foodId, { includeDeleted: true }) : null;
  const shownTotals = open ? multiplyNutrients(open.totals, scale) : null;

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
              icon={m.favorite ? 'star' : 'bookmark-outline'}
              iconColor={m.favorite ? c.warning : c.accent}
              title={m.name}
              subtitle={`${m.items.length} item${m.items.length === 1 ? '' : 's'} · ${formatKcal(m.totals.kcal)} kcal · ${macroLine(m.totals)}`}
              onPress={() => setOpenId(m.id)}
              accessibilityLabel={`${m.name}${m.favorite ? ', favorite' : ''}. Show details, scale or edit`}
              actions={
                <>
                  <IconButton
                    name={m.favorite ? 'star' : 'star-outline'}
                    size={20}
                    color={m.favorite ? c.warning : c.textMuted}
                    label={m.favorite ? `Remove ${m.name} from favorites` : `Add ${m.name} to favorites`}
                    onPress={() => star(m)}
                  />
                  <IconButton name="add-circle" size={28} color={c.accent} label={`Log ${m.name} to ${mealName(meal, slots)}`} onPress={() => log(m)} />
                </>
              }
            />
          ))}
        </Group>
      )}
      <Text variant="caption" tone="faint">
        Saved meals use each food’s current values when you log them.
      </Text>

      <Sheet
        visible={!!open}
        onClose={close}
        title={editItem ? editItem.name : open?.name}
        footer={open && !editItem ? <Button title={`Log ${scale === 1 ? '' : `${SCALE_LABEL[scale]} `}to ${mealName(meal, slots)}`} full onPress={() => log(open, scale)} disabled={!open.items.length} /> : undefined}
      >
        {open && editItem ? (
          <Stack gap={space.md}>
            {editFood ? (
              <AmountEditor
                servings={editFood.servings}
                per100={editFood.per100}
                liquid={isLiquidFood(editFood)}
                initial={{ quantity: editItem.quantity, unit: editItem.unit }}
                onSave={(v) => {
                  try {
                    const before = { quantity: editItem.quantity, unit: editItem.unit };
                    updateSavedMealItem(editItem.id, v.quantity, v.unit);
                    toast(`${editItem.name.split(',')[0]} changed to ${quantityLabel(v.quantity, v.unit)}`, { label: 'Undo', onPress: () => updateSavedMealItem(editItem.id, before.quantity, before.unit) });
                    setEditItem(null);
                  } catch (e) {
                    toast(e instanceof Error ? e.message : 'Could not change that amount.');
                  }
                }}
                onRemove={() => removeItem(open, editItem)}
              />
            ) : (
              <Text variant="small" tone="muted">
                This food was deleted; its amount can’t be changed.
              </Text>
            )}
            <Button title="Back to the meal" variant="ghost" icon="chevron-back" onPress={() => setEditItem(null)} />
          </Stack>
        ) : open ? (
          <Stack gap={space.md}>
            <Stack gap={space.xs}>
              <Text variant="smallStrong" tone="muted">
                Portion
              </Text>
              <Segmented options={SAVED_MEAL_SCALES.map((f) => ({ value: f, label: SCALE_LABEL[f] }))} value={scale} onChange={setScale} size="sm" accessibilityLabel="Portion of the whole meal" />
              <Text variant="small" tone="muted" tabular>
                {`${formatKcal(shownTotals!.kcal)} kcal · ${macroLine(shownTotals!)}${scale === 1 ? '' : ` · every item ${SCALE_LABEL[scale]}`}`}
              </Text>
            </Stack>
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
                  subtitle={`${quantityLabel(it.quantity * scale, it.unit)} · ${formatKcal(it.nutrients.kcal * scale)} kcal`}
                  onPress={() => setEditItem(it)}
                  accessibilityLabel={`${it.name}, ${quantityLabel(it.quantity, it.unit)}. Change the amount or remove it`}
                />
              ))}
            </Group>
            <Group>
              <ListRow icon={open.favorite ? 'star' : 'star-outline'} iconColor={c.warning} title={open.favorite ? 'Remove from favorites' : 'Add to favorites'} onPress={() => star(open)} />
              <ListRow icon="pencil-outline" title="Rename" onPress={() => setRename(open.name)} />
              <ListRow icon="trash-outline" iconColor={c.danger} title="Delete saved meal" destructive onPress={() => void remove(open)} />
            </Group>
          </Stack>
        ) : null}
      </Sheet>
    </Screen>
  );
}
