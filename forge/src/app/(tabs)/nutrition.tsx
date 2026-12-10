/**
 * Nutrition hub: the day (date, calories and macros vs target), the logging actions (search,
 * scan, quick add, saved meals), the food diary with every meal in one card, and one list for
 * recipes, meal plans, groceries, targets and the weekly check-in. Insights and settings sit
 * in the header. Desktop puts the diary beside the summary.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, relativeDay, today, type DayKey } from '@/core/dates';
import { dayTypeLabel } from '@/core/nutrition/dayType';
import { formatKcal } from '@/core/nutrition/servings';
import { copyDay, copyEntries, copyMeal, dayTotals, deleteEntries, deleteEntry, entriesFor, mealName, restoreEntries, saveMealFromLog, setDayComplete, updateEntry, type FoodEntry } from '@/db/repos/nutrition';
import { checkinStatus } from '@/features/nutrition/checkin';
import { DateSwitcher, DaySummary, entryAmount, MealCard, MealChips, Notice } from '@/features/nutrition/components';
import { useDayComplete, useDayTargets, useEntries, useMealSlots, useMealTotals } from '@/features/nutrition/hooks';
import { nutritionNav } from '@/features/nutrition/nav';
import { ActionBar, HubHeader, InfoSection, TileRow, type BarAction } from '@/features/settings/ui';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Split, TextAction } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Button, Card, IconButton, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function NutritionScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [date, setDate] = useState<DayKey>(today());
  const totals = useLive(() => dayTotals(date), [date], ['food_entries']);
  const entries = useEntries(date);
  const slots = useMealSlots();
  const meals = useMealTotals(date);
  const { target, dayType, dayTypeInfo, split } = useDayTargets(date);
  const complete = useDayComplete(date);
  const checkin = useLive(checkinStatus, [], ['nutrition_checkins', 'nutrition_targets', 'food_entries']);

  const [mealSheet, setMealSheet] = useState<string | null>(null);
  const [entrySheet, setEntrySheet] = useState<FoodEntry | null>(null);
  const [saveMeal, setSaveMeal] = useState<{ meal: string; name: string } | null>(null);

  const prev = addDays(date, -1);
  const isToday = date === today();
  // Two columns only when both fit comfortably (a tablet in portrait keeps one column).
  const twoColumns = useBreakpoint().contentWidth >= 960;

  const undoable = (ids: string[], what: string) => {
    if (!ids.length) return;
    haptic('success');
    toast(what, { label: 'Undo', onPress: () => deleteEntries(ids) });
  };

  const copyPrevDay = async () => {
    const n = entriesFor(prev).length;
    if (!n) return toast(`Nothing logged ${relativeDay(prev).toLowerCase()}.`);
    if (
      entries.length &&
      !(await confirm({
        title: `Copy ${plural(n, 'item')}?`,
        message: `Adds everything from ${relativeDay(prev).toLowerCase()} to ${relativeDay(date).toLowerCase()}. Nothing already logged is replaced.`,
        confirm: 'Copy',
      }))
    )
      return;
    undoable(copyDay(prev, date), `Copied ${plural(n, 'item')} from ${relativeDay(prev).toLowerCase()}`);
  };

  const openEntry = (e: FoodEntry) => (e.foodId ? nutritionNav.food(e.foodId, { entryId: e.id, date: e.date, meal: e.meal }) : nutritionNav.quickAdd({ entryId: e.id, date: e.date, meal: e.meal }));

  const removeEntry = (e: FoodEntry) => {
    deleteEntry(e.id);
    haptic('light');
    toast(`Removed ${e.name}`, { label: 'Undo', onPress: () => restoreEntries([e.id]) });
  };

  const sheetMeal = mealSheet ? meals.find((m) => m.meal === mealSheet) : null;
  const sheetMealName = mealSheet ? mealName(mealSheet, slots) : '';

  const summary = (
    <>
      <DaySummary totals={totals} target={target} dayType={split ? dayType : null} dayTypeNote={split ? dayTypeLabel(dayTypeInfo) : undefined} onPressTarget={nutritionNav.targets} />

      {!target && (
        <Card>
          <Stack gap={space.sm}>
            <Notice>Set calorie and macro targets to see what’s left. Forge suggests a start from your profile.</Notice>
            <Button title="Set targets" icon="flag-outline" size="sm" onPress={nutritionNav.targets} style={{ alignSelf: 'flex-start' }} />
          </Stack>
        </Card>
      )}

      {(checkin.pending || checkin.due) && (
        <Group style={{ borderColor: c.accent }}>
          <TileRow
            dense
            icon="pulse-outline"
            title="Weekly check-in ready"
            subtitle={checkin.pending?.recommendedKcal != null ? `Suggested target: ${formatKcal(checkin.pending.recommendedKcal)} kcal` : 'Intake vs your weight trend'}
            accessibilityLabel="Open weekly check-in"
            onPress={nutritionNav.checkin}
          />
        </Group>
      )}
    </>
  );

  const barActions: BarAction[] = [
    { key: 'search', label: 'Search food', icon: 'search-outline', color: c.accent, onPress: () => nutritionNav.search({ date }) },
    { key: 'scan', label: 'Scan', icon: 'barcode-outline', color: c.info, onPress: () => nutritionNav.scan({ date }), accessibilityHint: 'Scan a barcode' },
    { key: 'quick', label: 'Quick add', icon: 'flash-outline', color: c.warning, onPress: () => nutritionNav.quickAdd({ date }), accessibilityHint: 'Log calories and macros without a food' },
    { key: 'saved', label: 'Saved meals', icon: 'bookmark-outline', color: c.success, onPress: () => nutritionNav.savedMeals({ date }) },
  ];
  if (isToday && prefs.ai_enabled && aiAvailable())
    barActions.push({
      key: 'photo',
      label: 'Photo estimate',
      icon: 'camera-outline',
      color: c.category.mobility,
      accessibilityLabel: 'Estimate a meal from a photo',
      accessibilityHint: 'Opens the assistant, which prepares estimated entries for you to check',
      onPress: () => router.push({ pathname: '/assistant', params: { task: 'log', photo: '1' } }),
    });
  const actions = <ActionBar actions={barActions} />;

  const copyLabel = isToday ? 'Copy yesterday' : 'Copy prev. day';
  const mealsBlock = (
    <InfoSection title="Food diary" right={<TextAction label={copyLabel} onPress={copyPrevDay} />}>
      <Card padded={false} style={{ overflow: 'hidden' }}>
        {meals.map((m, i) => (
          <View key={m.meal} style={i ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
            <MealCard
              flat
              name={m.label}
              entries={entries.filter((e) => e.meal === m.meal)}
              totals={m}
              onAdd={() => nutritionNav.search({ date, meal: m.meal })}
              onMore={() => setMealSheet(m.meal)}
              onEntryPress={openEntry}
              onEntryLongPress={setEntrySheet}
            />
          </View>
        ))}
        <View style={{ borderTopWidth: 1, borderTopColor: c.border }}>
          <SwitchRow icon="checkmark-done-outline" label="Day fully logged" hint="Improves your weekly check-in" value={complete} onChange={(v) => setDayComplete(date, v)} />
        </View>
      </Card>
    </InfoSection>
  );

  const planCook = (
    <>
      <InfoSection title="Plan & cook">
        <Group>
          <TileRow dense icon="restaurant-outline" color={c.category.cardio} title="Recipes" subtitle="Batch cooking, per serving" onPress={nutritionNav.recipes} />
          <TileRow dense icon="calendar-outline" color={c.category.mobility} title="Meal plans" subtitle="Plan days, log in one tap" onPress={nutritionNav.plans} />
          <TileRow dense icon="cart-outline" color={c.success} title="Grocery list" subtitle="Built from your meal plans" onPress={() => nutritionNav.grocery()} />
          <TileRow dense icon="flag-outline" color={c.accent} title="Targets" subtitle={target ? `${formatKcal(target.kcal)} kcal · ${target.protein} g protein` : 'Not set'} onPress={nutritionNav.targets} />
          <TileRow dense icon="pulse-outline" color={c.category.hypertrophy} title="Weekly check-in" subtitle="Adjusts targets to your weight trend" onPress={nutritionNav.checkin} />
        </Group>
      </InfoSection>
      <Text variant="caption" tone="faint" center>
        Calories and nutrients are estimates.
      </Text>
    </>
  );

  return (
    <Screen tabBar width="wide">
      <TutorialAnchor id="nutrition.main">
        <HubHeader
          title="Nutrition"
          actions={
            <>
              <IconButton name="stats-chart-outline" label="Nutrition insights" onPress={nutritionNav.insights} />
              <IconButton name="options-outline" label="Nutrition settings" onPress={nutritionNav.settings} />
            </>
          }
        />
      </TutorialAnchor>
      {twoColumns ? (
        // Desktop: the day's log on the left, the summary and tools beside it.
        <Split
          sideWidth={380}
          main={
            <>
              <DateSwitcher date={date} onChange={setDate} />
              {mealsBlock}
            </>
          }
          side={
            <>
              {summary}
              {actions}
              {planCook}
            </>
          }
        />
      ) : (
        <>
          <DateSwitcher date={date} onChange={setDate} />
          {summary}
          {actions}
          {mealsBlock}
          {planCook}
        </>
      )}
      {/* Meal options */}
      <Sheet visible={!!mealSheet} onClose={() => setMealSheet(null)} title={sheetMealName}>
        {mealSheet && (
          <Group>
            <ListRow
              icon="add-circle-outline"
              title="Add food"
              onPress={() => {
                setMealSheet(null);
                nutritionNav.search({ date, meal: mealSheet });
              }}
            />
            <ListRow
              icon="flash-outline"
              title="Quick add calories"
              onPress={() => {
                setMealSheet(null);
                nutritionNav.quickAdd({ date, meal: mealSheet });
              }}
            />
            <ListRow
              icon="bookmark-outline"
              title="Log a saved meal"
              onPress={() => {
                setMealSheet(null);
                nutritionNav.savedMeals({ date, meal: mealSheet });
              }}
            />
            <ListRow
              icon="arrow-down-circle-outline"
              title={`Copy from ${relativeDay(prev).toLowerCase()}`}
              onPress={() => {
                const m = mealSheet;
                setMealSheet(null);
                const ids = copyMeal(prev, m, date);
                if (!ids.length) toast(`No ${sheetMealName.toLowerCase()} logged ${relativeDay(prev).toLowerCase()}.`);
                else undoable(ids, `Copied ${plural(ids.length, 'item')}`);
              }}
            />
            {!!sheetMeal?.entries && (
              <ListRow
                icon="arrow-forward-circle-outline"
                title={isToday ? 'Copy to tomorrow' : 'Copy to today'}
                onPress={() => {
                  const m = mealSheet;
                  setMealSheet(null);
                  const to = isToday ? addDays(date, 1) : today();
                  undoable(copyMeal(date, m, to), `Copied to ${relativeDay(to).toLowerCase()}`);
                }}
              />
            )}
            {!!sheetMeal?.entries && (
              <ListRow
                icon="bookmark"
                title="Save as a meal"
                subtitle="Log these foods again in one tap"
                onPress={() => {
                  setMealSheet(null);
                  setSaveMeal({ meal: mealSheet, name: `${sheetMealName} · ${formatDay(date)}` });
                }}
              />
            )}
            {!!sheetMeal?.entries && (
              <ListRow
                icon="trash-outline"
                title={`Clear ${sheetMealName.toLowerCase()}`}
                destructive
                onPress={async () => {
                  const m = mealSheet;
                  setMealSheet(null);
                  const ids = entries.filter((e) => e.meal === m).map((e) => e.id);
                  if (!(await confirm({ title: `Clear ${plural(ids.length, 'item')}?`, confirm: 'Clear', destructive: true }))) return;
                  deleteEntries(ids);
                  toast('Meal cleared', { label: 'Undo', onPress: () => restoreEntries(ids) });
                }}
              />
            )}
          </Group>
        )}
      </Sheet>

      {/* Entry options */}
      <Sheet visible={!!entrySheet} onClose={() => setEntrySheet(null)} title={entrySheet?.name}>
        {entrySheet && (
          <Stack gap={space.md}>
            <Text variant="small" tone="muted" tabular>
              {entryAmount(entrySheet)} · {formatKcal(entrySheet.nutrients.kcal)} kcal{entrySheet.isEstimate ? ' · estimate' : ''}
            </Text>
            <Text variant="smallStrong" tone="muted">
              Move to
            </Text>
            <MealChips
              slots={slots}
              value={entrySheet.meal}
              onChange={(meal) => {
                updateEntry(entrySheet.id, { meal });
                setEntrySheet(null);
                haptic('selection');
              }}
            />
            <Group>
              <ListRow
                icon="create-outline"
                title="Edit"
                onPress={() => {
                  setEntrySheet(null);
                  openEntry(entrySheet);
                }}
              />
              <ListRow
                icon="copy-outline"
                title={isToday ? 'Copy to tomorrow' : 'Copy to today'}
                onPress={() => {
                  const to = isToday ? addDays(date, 1) : today();
                  setEntrySheet(null);
                  undoable(copyEntries([entrySheet.id], to), `Copied to ${relativeDay(to).toLowerCase()}`);
                }}
              />
              <ListRow
                icon="trash-outline"
                title="Delete"
                destructive
                onPress={() => {
                  setEntrySheet(null);
                  removeEntry(entrySheet);
                }}
              />
            </Group>
          </Stack>
        )}
      </Sheet>

      {/* Save meal */}
      <Sheet
        visible={!!saveMeal}
        onClose={() => setSaveMeal(null)}
        title="Save as a meal"
        footer={
          <Button
            title="Save meal"
            full
            disabled={!saveMeal?.name.trim()}
            onPress={() => {
              if (!saveMeal) return;
              const r = saveMealFromLog(date, saveMeal.meal, saveMeal.name);
              setSaveMeal(null);
              haptic('success');
              toast(r.skipped ? `Saved. ${r.skipped} quick-add ${r.skipped === 1 ? 'entry' : 'entries'} skipped.` : 'Meal saved', { label: 'View', onPress: () => nutritionNav.savedMeals({ date }) });
            }}
          />
        }
      >
        {saveMeal && <TextField label="Name" value={saveMeal.name} onChangeText={(name) => setSaveMeal({ ...saveMeal, name })} autoFocus maxLength={80} returnKeyType="done" />}
        <Text variant="caption" tone="faint">
          Quick-add entries aren’t included because they have no food to re-log.
        </Text>
      </Sheet>
    </Screen>
  );
}
