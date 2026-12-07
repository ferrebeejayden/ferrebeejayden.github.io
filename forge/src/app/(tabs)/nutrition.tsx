import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, relativeDay, today, type DayKey } from '@/core/dates';
import { dayTypeLabel } from '@/core/nutrition/dayType';
import { formatKcal } from '@/core/nutrition/servings';
import { copyDay, copyEntries, copyMeal, dayTotals, deleteEntries, deleteEntry, entriesFor, mealName, restoreEntries, saveMealFromLog, setDayComplete, updateEntry, type FoodEntry } from '@/db/repos/nutrition';
import { checkinStatus } from '@/features/nutrition/checkin';
import { DateSwitcher, DaySummary, entryAmount, MealCard, MealChips, Notice, QuickAction } from '@/features/nutrition/components';
import { useDayComplete, useDayTargets, useEntries, useMealSlots, useMealTotals } from '@/features/nutrition/hooks';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section, Split } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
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
          <Stack gap={space.md}>
            <Notice>Set calorie and macro targets to see what’s left for the day. Forge estimates a starting point from your profile.</Notice>
            <Button title="Set targets" icon="flag-outline" onPress={nutritionNav.targets} />
          </Stack>
        </Card>
      )}

      {(checkin.pending || checkin.due) && (
        <Card onPress={nutritionNav.checkin} accessibilityLabel="Open weekly check-in" style={{ borderWidth: 1, borderColor: c.accent }}>
          <Row gap={space.md}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="pulse-outline" size={20} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">Weekly check-in ready</Text>
              <Text variant="small" tone="muted">
                {checkin.pending?.recommendedKcal != null ? `Suggested target: ${formatKcal(checkin.pending.recommendedKcal)} kcal` : 'See how your intake and weight trend line up.'}
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color={c.textFaint} />
          </Row>
        </Card>
      )}
    </>
  );

  const actions = (
    <>
      <Row gap={space.sm} align="stretch">
        <QuickAction icon="barcode-outline" label="Scan" color={c.info} onPress={() => nutritionNav.scan({ date })} />
        <QuickAction icon="flash-outline" label="Quick add" color={c.accent} onPress={() => nutritionNav.quickAdd({ date })} />
        <QuickAction icon="copy-outline" label={isToday ? 'Copy yesterday' : 'Copy prev. day'} color={c.success} onPress={copyPrevDay} />
        <QuickAction icon="bookmark-outline" label="Saved meals" color={c.warning} onPress={() => nutritionNav.savedMeals({ date })} />
      </Row>
      {isToday && prefs.ai_enabled && aiAvailable() && (
        <Button
          title="Estimate a meal from a photo"
          icon="camera-outline"
          variant="ghost"
          size="sm"
          accessibilityHint="Opens the assistant, which prepares estimated entries for you to check"
          onPress={() => router.push({ pathname: '/assistant', params: { task: 'log', photo: '1' } })}
          style={{ alignSelf: 'flex-start' }}
        />
      )}
    </>
  );

  const mealsBlock = (
    <>
      {meals.map((m) => (
        <MealCard
          key={m.meal}
          name={m.label}
          entries={entries.filter((e) => e.meal === m.meal)}
          totals={m}
          onAdd={() => nutritionNav.search({ date, meal: m.meal })}
          onMore={() => setMealSheet(m.meal)}
          onEntryPress={openEntry}
          onEntryLongPress={setEntrySheet}
        />
      ))}

      <Group>
        <SwitchRow icon="checkmark-done-outline" label="Day fully logged" hint="Complete days make your weekly check-in more accurate." value={complete} onChange={(v) => setDayComplete(date, v)} />
      </Group>
    </>
  );

  const planCook = (
    <>
      <Section title="Plan & cook">
        <Group>
          <ListRow icon="restaurant-outline" title="Recipes" subtitle="Batch cooking, per-serving nutrition" onPress={nutritionNav.recipes} />
          <ListRow icon="calendar-outline" title="Meal plans" subtitle="Plan days ahead and log them in one tap" onPress={nutritionNav.plans} />
          <ListRow icon="cart-outline" title="Grocery list" onPress={() => nutritionNav.grocery()} />
          <ListRow icon="flag-outline" title="Targets" subtitle={target ? `${formatKcal(target.kcal)} kcal · ${target.protein} g protein` : 'Not set'} onPress={nutritionNav.targets} />
          <ListRow icon="pulse-outline" title="Weekly check-in" onPress={nutritionNav.checkin} />
        </Group>
      </Section>
      <Text variant="caption" tone="faint" center style={{ marginTop: space.sm }}>
        Calories and nutrients are estimates from food databases and labels.
      </Text>
    </>
  );

  return (
    <Screen
      title="Nutrition"
      tabBar
      width="wide"
      right={
        <>
          <IconButton name="stats-chart-outline" label="Nutrition insights" onPress={nutritionNav.insights} />
          <IconButton name="options-outline" label="Nutrition settings" onPress={nutritionNav.settings} />
        </>
      }
    >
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
