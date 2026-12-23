/**
 * Nutrition hub in three views (audit NU-6):
 *  - Diary: the date (arrows or a calendar), the day so far with today's one suggestion, the
 *    log bar and the food diary, all reachable on a phone without scrolling past other cards.
 *  - Recipes: favourites and categories, log in one tap.
 *  - Plan: meal plans, groceries, saved meals, targets, the weekly check-in and insights.
 * Insights and settings stay in the header. Desktop puts the diary beside the summary.
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDay, relativeDay, today, type DayKey } from '@/core/dates';
import { dayTypeLabel } from '@/core/nutrition/dayType';
import { formatKcal } from '@/core/nutrition/servings';
import {
  copyDay,
  copyEntries,
  copyMeal,
  deleteEntries,
  deleteEntry,
  entriesFor,
  listSavedMeals,
  mealName,
  myFoods,
  restoreEntries,
  saveMealFromLog,
  setDayComplete,
  updateEntry,
  type FoodEntry,
} from '@/db/repos/nutrition';
import { checkinStatus } from '@/features/nutrition/checkin';
import { entryAmount, MealCard, MealChips } from '@/features/nutrition/components';
import { suggestionLine } from '@/features/nutrition/daySummary';
import { useDayComplete, useDaySummary, useDueAutoAdjust, useEntries, useLastMeals, useMealSlots, useMealTotals } from '@/features/nutrition/hooks';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { RecipeList } from '@/features/nutrition/RecipeList';
import { dayWords, repeatMealText } from '@/features/nutrition/repeatMeal';
import { useNutritionSuggestion } from '@/features/nutrition/targetsUi';
import { CalendarSheet, DayBar, LogBar, SummaryCard } from '@/features/nutrition/today';
import { HubHeader, InfoSection, TileRow } from '@/features/settings/ui';
import { TutorialAnchor } from '@/features/tutorial/anchors';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Split, TextAction } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Button, Card, IconButton, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type HubView = 'diary' | 'recipes' | 'plan';
const VIEWS: { value: HubView; label: string }[] = [
  { value: 'diary', label: 'Diary' },
  { value: 'recipes', label: 'Recipes' },
  { value: 'plan', label: 'Plan' },
];
const isView = (v: string | undefined): v is HubView => v === 'diary' || v === 'recipes' || v === 'plan';

export default function NutritionScreen() {
  const params = useLocalSearchParams<{ view?: string }>();
  const initial = param(params.view);
  const [view, setView] = useState<HubView>(isView(initial) ? initial : 'diary');
  const [date, setDate] = useState<DayKey>(today());
  const { wide } = useBreakpoint();
  useDueAutoAdjust();

  // Back on the tab after midnight: a diary left on "today" moves to the new today.
  const lastToday = useRef(today());
  useFocusEffect(
    useCallback(() => {
      const t = today();
      if (t === lastToday.current) return;
      const prev = lastToday.current;
      lastToday.current = t;
      setDate((d) => (d === prev ? t : d));
    }, []),
  );

  const choose = (v: HubView) => {
    setView(v);
    router.setParams({ view: v === 'diary' ? undefined : v });
  };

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
      <Segmented options={VIEWS} value={view} onChange={choose} accessibilityLabel="Nutrition view" style={wide ? { maxWidth: 480 } : undefined} />
      {view === 'diary' ? <DiaryView date={date} setDate={setDate} /> : view === 'recipes' ? <RecipeList log={{ date }} /> : <PlanView date={date} />}
    </Screen>
  );
}

// ───────────────────────── Diary ─────────────────────────

function DiaryView({ date, setDate }: { date: DayKey; setDate: (d: DayKey) => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const entries = useEntries(date);
  const slots = useMealSlots();
  const meals = useMealTotals(date);
  const { model, dayType, dayTypeInfo, split } = useDaySummary(date);
  const complete = useDayComplete(date);
  const suggestion = suggestionLine(useNutritionSuggestion());

  const lastMeals = useLastMeals(date);
  const [mealSheet, setMealSheet] = useState<string | null>(null);
  const [entrySheet, setEntrySheet] = useState<FoodEntry | null>(null);
  const [moveDay, setMoveDay] = useState<FoodEntry | null>(null);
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
    toast(`Removed ${shortName(e.name)}`, { label: 'Undo', onPress: () => restoreEntries([e.id]) });
  };

  const moveEntry = (e: FoodEntry, meal: string) => {
    if (meal === e.meal) return;
    updateEntry(e.id, { meal });
    haptic('selection');
    toast(`Moved to ${mealName(meal, slots)}`, { label: 'Undo', onPress: () => updateEntry(e.id, { meal: e.meal }) });
  };

  const moveEntryToDay = (e: FoodEntry, day: DayKey) => {
    if (day === e.date) return;
    updateEntry(e.id, { date: day });
    haptic('selection');
    toast(`Moved ${shortName(e.name)} to ${dayWords(day)}`, { label: 'Undo', onPress: () => updateEntry(e.id, { date: e.date }) });
  };

  // An empty meal offers what it held last time, count and calories first (one tap, with undo).
  const repeatFor = (meal: string, empty: boolean) => {
    const r = empty ? lastMeals.get(meal) : undefined;
    if (!r) return undefined;
    const t = repeatMealText(r);
    return { title: t.title, detail: t.detail, onPress: () => undoable(copyMeal(r.fromDate, meal, date), `Added ${t.summary} to ${mealName(meal, slots)}`) };
  };

  const sheetMeal = mealSheet ? meals.find((m) => m.meal === mealSheet) : null;
  const sheetMealName = mealSheet ? mealName(mealSheet, slots) : '';

  const summary = <SummaryCard model={model} dayTypeLabel={split ? (dayType === 'training' ? 'Training day' : 'Rest day') : null} suggestion={suggestion} onPressTarget={nutritionNav.targets} />;
  const logBar = (
    <LogBar
      onSearch={() => nutritionNav.search({ date })}
      onScan={() => nutritionNav.scan({ date })}
      onQuickAdd={() => nutritionNav.quickAdd({ date })}
      onPhoto={isToday && prefs.ai_enabled && aiAvailable() ? () => router.push({ pathname: '/assistant', params: { task: 'log', photo: '1' } }) : undefined}
    />
  );
  const dayNote = split ? dayTypeLabel(dayTypeInfo) : null;

  const copyLabel = isToday ? 'Copy yesterday' : 'Copy prev. day';
  const diary = (
    <InfoSection title="Food diary" right={<TextAction label={copyLabel} onPress={copyPrevDay} />}>
      <Card padded={false} style={{ overflow: 'hidden' }}>
        {meals.map((m, i) => (
          <View key={m.meal} style={i ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
            <MealCard
              flat
              name={m.label}
              entries={entries.filter((e) => e.meal === m.meal)}
              totals={m}
              repeat={repeatFor(m.meal, !m.entries)}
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
      {dayNote ? (
        <Text variant="caption" tone="muted">
          {dayNote}
        </Text>
      ) : null}
      <Text variant="caption" tone="faint" center>
        Calories and nutrients are estimates.
      </Text>
    </InfoSection>
  );

  return (
    <>
      {twoColumns ? (
        // Desktop: the day's log on the left, the summary and log bar beside it.
        <Split
          sideWidth={400}
          main={
            <>
              <DayBar date={date} onChange={setDate} />
              {diary}
            </>
          }
          side={
            <>
              {summary}
              {logBar}
            </>
          }
        />
      ) : (
        <>
          <DayBar date={date} onChange={setDate} />
          {summary}
          {logBar}
          {diary}
        </>
      )}

      {/* Meal options */}
      <Sheet visible={!!mealSheet} onClose={() => setMealSheet(null)} title={sheetMealName || undefined}>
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
                  toast(`${sheetMealName} cleared`, { label: 'Undo', onPress: () => restoreEntries(ids) });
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
                const e = entrySheet;
                setEntrySheet(null);
                moveEntry(e, meal);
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
                icon="calendar-outline"
                title="Move to another day"
                onPress={() => {
                  const e = entrySheet;
                  setEntrySheet(null);
                  setMoveDay(e);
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

      {/* Move an entry to another day */}
      <CalendarSheet
        title={moveDay ? `Move ${shortName(moveDay.name)} to` : undefined}
        visible={!!moveDay}
        date={moveDay?.date ?? date}
        onClose={() => setMoveDay(null)}
        onPick={(d) => {
          const e = moveDay;
          setMoveDay(null);
          if (e) moveEntryToDay(e, d);
        }}
      />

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
    </>
  );
}

/** "Chicken, breast, meat only, cooked" → "Chicken, breast" for toasts. */
function shortName(name: string): string {
  const parts = name.split(',').map((s) => s.trim());
  const s = parts.length > 2 ? `${parts[0]}, ${parts[1]}` : name;
  return s.length > 40 ? `${s.slice(0, 38)}…` : s;
}

// ───────────────────────── Plan ─────────────────────────

function PlanView({ date }: { date: DayKey }) {
  const { c } = useTheme();
  const { target } = useDaySummary(date);
  const counts = useLive(() => ({ meals: listSavedMeals().length, foods: myFoods().length }), [], ['saved_meals', 'foods']);
  const checkin = useLive(checkinStatus, [], ['nutrition_checkins', 'nutrition_targets', 'food_entries']);
  const checkinText = checkin.pending ? 'Ready to review' : checkin.due ? 'Due now' : 'Adjusts targets to your weight trend';
  const twoColumns = useBreakpoint().contentWidth >= 960;
  const ahead = (
    <InfoSection title="Plan ahead">
      <Group>
        <TileRow dense icon="calendar-outline" color={c.category.mobility} title="Meal plans" subtitle="Plan days, log them in one tap" onPress={nutritionNav.plans} />
        <TileRow dense icon="cart-outline" color={c.success} title="Grocery list" subtitle="Built from your meal plans" onPress={() => nutritionNav.grocery()} />
        <TileRow
          dense
          icon="bookmark-outline"
          color={c.category.cardio}
          title="Saved meals"
          subtitle={counts.meals ? `${plural(counts.meals, 'meal')} · log in one tap` : 'Save one from a meal’s ••• menu'}
          onPress={() => nutritionNav.savedMeals({ date })}
        />
        <TileRow
          dense
          icon="create-outline"
          color={c.info}
          title="My foods"
          subtitle={counts.foods ? `${plural(counts.foods, 'food')} you created or scanned` : 'Create a food from its label'}
          onPress={() => nutritionNav.search({ date, tab: 'mine' })}
        />
      </Group>
    </InfoSection>
  );
  const goals = (
    <InfoSection title="Targets & progress">
      <Group>
        <TileRow dense icon="flag-outline" color={c.accent} title="Targets" subtitle={target ? `${formatKcal(target.kcal)} kcal · ${Math.round(target.protein)} g protein` : 'Not set'} onPress={nutritionNav.targets} />
        <TileRow dense icon="pulse-outline" color={c.category.hypertrophy} title="Weekly check-in" subtitle={checkinText} onPress={nutritionNav.checkin} />
      </Group>
    </InfoSection>
  );
  if (twoColumns) return <Split sideWidth={460} main={ahead} side={goals} />;
  return (
    <>
      {ahead}
      {goals}
    </>
  );
}
