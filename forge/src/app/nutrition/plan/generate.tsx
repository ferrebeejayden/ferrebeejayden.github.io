/**
 * "Plan my week": a generated day or week from the person's own recipes, saved meals and
 * usual meals (plus basic foods when turned on), sized to each day's targets. Swap any meal,
 * change servings, then save it as a normal meal plan or go straight to the shopping list.
 * Nothing here logs food.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { addDays, formatDay, MONTHS_SHORT, parseDay, today, weekday, WEEKDAY_LONG, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { alternatives, chooseMeal, generateMealPlan, replaceMeal, setMealServings, type GeneratedPlan, type MealKind, type PlannedMeal, type PlannerOption } from '@/core/nutrition/mealPlanner';
import { dailyBudget, formatMoney } from '@/core/nutrition/plannerPrefs';
import { formatKcal } from '@/core/nutrition/servings';
import { clearOtherGeneratedGrocery, generateGroceryList, otherGroceryPlans } from '@/db/repos/nutrition/plans';
import { hasPlannerPrefs, saveGeneratedPlan, updatePlannerPrefs } from '@/db/repos/nutrition/planner';
import { useMealSlots } from '@/features/nutrition/hooks';
import { plannerSession, seedFor } from '@/features/nutrition/mealPlanning';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { FadeIn, HeroCard, IconTile } from '@/ui/components';
import { confirm, Segmented, Sheet, Stepper, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Masonry, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['preferences', 'profile', 'recipes', 'recipe_ingredients', 'saved_meals', 'saved_meal_items', 'food_entries', 'foods', 'food_prices', 'nutrition_targets', 'workout_sessions', 'scheduled_workouts'];

const SOURCE_LABEL: Record<PlannerOption['source'], string> = {
  recipe: 'Your recipe',
  saved_meal: 'Saved meal',
  usual: 'You often eat this',
  basic: 'Basic meal from Forge’s food data (USDA)',
};
const SOURCE_SHORT: Record<PlannerOption['source'], string> = { recipe: 'Recipe', saved_meal: 'Saved meal', usual: 'Usual', basic: 'Basic meal' };

const servingsText = (s: number) => `${Number(s.toFixed(2))} serving${s === 1 ? '' : 's'}`;
const shortDate = (d: DayKey) => `${MONTHS_SHORT[parseDay(d).getMonth()]} ${parseDay(d).getDate()}`;

/** Monday after `from` (or the Monday a week on, when `from` is a Monday). */
const nextMonday = (from: DayKey) => addDays(from, 7 - weekday(from));

function rangeLabel(start: DayKey, days: number): string {
  if (days === 1) return formatDay(start, 'long');
  const end = addDays(start, days - 1);
  return `${WEEKDAY_SHORT[weekday(start)]} ${shortDate(start)} – ${WEEKDAY_SHORT[weekday(end)]} ${shortDate(end)}`;
}

function useSlotColors() {
  const { c } = useTheme();
  return (kind: MealKind) => (kind === 'breakfast' ? c.carbs : kind === 'lunch' ? c.info : kind === 'dinner' ? c.accent : c.fiber);
}

// ───────────────────────── Pieces ─────────────────────────

function Fact({ value, label, tone }: { value: string; label: string; tone?: 'success' | 'warning' }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 120, gap: 2 }}>
      <Text variant="h2" tabular numberOfLines={1} tone={tone}>
        {value}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

function MealRow({ meal, option, slotName, leftover, people, onOpen, onSwap, canSwap }: { meal: PlannedMeal; option: PlannerOption | undefined; slotName: string; leftover: string | null; people: number; onOpen: () => void; onSwap: () => void; canSwap: boolean }) {
  const { c } = useTheme();
  const color = useSlotColors()(meal.kind);
  const kcal = option ? option.perServing.kcal * meal.servings : 0;
  const protein = option ? option.perServing.protein * meal.servings : 0;
  const name = option?.name ?? 'Meal';
  return (
    <Row gap={0} align="stretch">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${slotName}: ${name}, ${servingsText(meal.servings)}, ${formatKcal(kcal)} kilocalories, ${Math.round(protein)} grams protein${meal.leftoverOf != null ? ', leftovers' : ''}. Edit`}
        onPress={onOpen}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', gap: space.md, paddingVertical: space.sm, paddingRight: space.xs, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 3, borderRadius: 2, backgroundColor: color }} />
        <FadeIn key={meal.key} style={{ flex: 1, gap: 2 }}>
          <Row gap={space.xs} wrap>
            <Text variant="overline" tone="muted">
              {slotName}
            </Text>
            {leftover && <Badge label={leftover} tone="info" />}
          </Row>
          <Text variant="bodyStrong" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="small" tone="muted" tabular numberOfLines={1}>
            {`×${Number(meal.servings.toFixed(2))} · ${formatKcal(kcal)} kcal · ${Math.round(protein)} g protein`}
          </Text>
        </FadeIn>
      </Pressable>
      {canSwap && (
        <View style={{ justifyContent: 'center' }}>
          <IconButton name="swap-horizontal" size={20} color={c.textMuted} label={`Swap ${slotName.toLowerCase()}`} onPress={onSwap} />
        </View>
      )}
    </Row>
  );
}

// ───────────────────────── Screen ─────────────────────────

export default function GeneratePlanScreen() {
  const { c } = useTheme();
  const { bp } = useBreakpoint();
  const p = useLocalSearchParams<{ days?: string; start?: string }>();
  const now = today();
  const [days, setDays] = useState(param(p.days) === '1' ? 1 : 7);
  const [start, setStart] = useState<DayKey>(param(p.start) ?? now);
  const [shuffle, setShuffle] = useState(0);
  const seed = seedFor(start) + shuffle * 7919;
  const session = useLive(() => plannerSession({ start, days, seed }), [start, days, seed], TABLES);
  const base = useMemo(() => generateMealPlan(session.input), [session]);
  const [edit, setEdit] = useState<{ base: GeneratedPlan; plan: GeneratedPlan } | null>(null);
  const plan = edit && edit.base === base ? edit.plan : base;
  const setPlan = (next: GeneratedPlan) => setEdit({ base, plan: next });
  const [open, setOpen] = useState<{ day: number; slot: number } | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const slots = useMealSlots();
  const slotColor = useSlotColors();
  const { prefs, input } = session;
  const byKey = useMemo(() => new Map(session.options.map((o) => [o.key, o])), [session]);
  const people = prefs.people;

  const slotName = (slot: number) => {
    const kind = input.slots[slot];
    const named = slots.find((s) => s.id === kind)?.name;
    const base = kind === 'snack' ? (named && named !== 'Snacks' ? named : 'Snack') : (named ?? kind);
    const nth = input.slots.slice(0, slot + 1).filter((k) => k === kind).length;
    const many = input.slots.filter((k) => k === kind).length > 1;
    return many ? `${base} ${nth}` : base;
  };

  // ── Summary ──
  const withTarget = plan.days.filter((d) => d.target);
  const onTarget = withTarget.filter((d) => d.kcalOk && d.proteinOk).length;
  const avg = (f: (d: GeneratedPlan['days'][number]) => number, list = plan.days) => (list.length ? list.reduce((s, d) => s + f(d), 0) / list.length : 0);
  const avgKcal = avg((d) => d.totals.kcal);
  const avgProtein = avg((d) => d.totals.protein);
  const avgTargetKcal = avg((d) => d.target?.kcal ?? 0, withTarget);
  const avgTargetProtein = avg((d) => d.target?.protein ?? 0, withTarget);
  const cost = plan.days.reduce((s, d) => s + d.cost, 0);
  const pricedAny = plan.days.some((d) => d.cost > 0);
  const usedMeals = new Set(plan.meals.map((m) => m.key)).size;
  const unpricedMeals = new Set(plan.meals.filter((m) => byKey.get(m.key)?.costPerServing == null).map((m) => m.key)).size;
  const budgetDay = dailyBudget(prefs.budget);
  const budget = budgetDay != null ? budgetDay * days : null;

  // ── Actions ──
  const swap = (day: number, slot: number) => {
    haptic('selection');
    setPlan(replaceMeal(plan, input, day, slot));
  };
  const reshuffle = () => {
    haptic('light');
    setShuffle((s) => s + 1);
  };

  const save = async (then: 'plan' | 'grocery') => {
    if (saving) return;
    setSaving(true);
    try {
      const meals = plan.meals
        .map((m) => ({ m, o: byKey.get(m.key) }))
        .filter((x): x is { m: PlannedMeal; o: PlannerOption } => !!x.o)
        .map(({ m, o }) => ({ day: m.day, meal: m.kind, option: o, servings: m.servings, leftoverOf: m.leftoverOf }));
      const name = days === 1 ? `Plan for ${formatDay(start)}` : `Week of ${shortDate(start)}`;
      const id = saveGeneratedPlan({ name, days, startDate: start, people, seed, budget, meals });
      if (then === 'plan') {
        toast('Saved to your meal plans');
        router.replace({ pathname: '/nutrition/plan/[id]', params: { id } });
        return;
      }
      const others = otherGroceryPlans(id);
      if (others.length) {
        const replace = await confirm({
          title: 'Replace the current list?',
          message: `Your grocery list has items from ${others.map((o) => `“${o.name}”`).join(', ')}. Replace them with this plan’s? Items you added yourself stay.`,
          confirm: 'Replace',
          cancel: 'Keep both',
        });
        if (replace) clearOtherGeneratedGrocery(id);
      }
      generateGroceryList(id);
      router.replace({ pathname: '/nutrition/plan/[id]', params: { id } });
      nutritionNav.grocery(id);
    } finally {
      setSaving(false);
    }
  };

  const startChoices: { date: DayKey; label: string }[] = [
    { date: now, label: 'Today' },
    { date: addDays(now, 1), label: 'Tomorrow' },
    ...(weekday(now) !== 6 && weekday(now) !== 0 ? [{ date: nextMonday(now), label: `Mon ${parseDay(nextMonday(now)).getDate()}` }] : []),
  ];

  const tagged = [...(input.diet?.diets ?? []).filter((d) => d && d !== 'No preference'), ...(input.diet?.allergies ?? []), ...prefs.excludeWords, ...prefs.dislikes];
  const anyNotes = tagged.length > 0 || plan.excluded.length > 0 || plan.unchecked.length > 0;

  // ── Too little to plan with ──
  if (plan.status === 'too_little') {
    return (
      <Screen back title={days === 1 ? 'Your day' : 'Your week'} right={<IconButton name="options-outline" label="Planner preferences" onPress={() => router.push('/nutrition/plan/preferences')} />}>
        <EmptyState
          icon="restaurant-outline"
          title="Not enough to plan with yet"
          message={
            prefs.useBasicFoods
              ? 'Your preferences leave out every meal Forge could suggest. Loosen them, or add a recipe that fits.'
              : 'The planner builds from your recipes, saved meals and meals you log often. Add a couple of recipes, or let it use basic meals made from foods in Forge’s food data.'
          }
          action="Add a recipe"
          onAction={() => nutritionNav.recipe('new')}
          secondary={prefs.useBasicFoods ? 'Preferences' : 'Use basic meals'}
          onSecondary={() => (prefs.useBasicFoods ? router.push('/nutrition/plan/preferences') : updatePlannerPrefs({ useBasicFoods: true }))}
        />
        {plan.excluded.length > 0 && (
          <Text variant="small" tone="muted" center>
            {`${plan.excluded.length} meal${plan.excluded.length === 1 ? ' was' : 's were'} left out by your preferences.`}
          </Text>
        )}
      </Screen>
    );
  }

  const openMeal = open ? plan.meals.find((m) => m.day === open.day && m.slot === open.slot) : null;
  const openOption = openMeal ? byKey.get(openMeal.key) : undefined;
  const openAlts = open ? alternatives(plan, input, open.day, open.slot).slice(0, 8) : [];

  const dayCards = plan.days.map((d) => {
    const date = addDays(start, d.day);
    const meals = plan.meals.filter((m) => m.day === d.day);
    const gaps = plan.gaps.filter((g) => g.day === d.day);
    const ok = d.target ? d.kcalOk && d.proteinOk : null;
    return (
      <Card key={d.day}>
        <Stack gap={space.xs}>
          <Row justify="space-between" align="flex-start">
            <Stack gap={0} style={{ flexShrink: 1 }}>
              <Text variant="h3">{days === 1 ? 'Meals' : WEEKDAY_LONG[weekday(date)]}</Text>
              <Text variant="caption" tone="muted">
                {date === now ? `Today · ${shortDate(date)}` : shortDate(date)}
              </Text>
            </Stack>
            <Stack gap={0} style={{ alignItems: 'flex-end' }}>
              <Row gap={4}>
                {ok != null && <Icon name={ok ? 'checkmark-circle' : 'alert-circle'} size={15} color={ok ? c.success : c.warning} />}
                <Text variant="smallStrong" tabular>{`${formatKcal(d.totals.kcal)} kcal`}</Text>
              </Row>
              <Text variant="caption" tone="muted" tabular>
                {d.target ? `of ${formatKcal(d.target.kcal)} · ${Math.round(d.totals.protein)}/${Math.round(d.target.protein)} g P` : `${Math.round(d.totals.protein)} g protein`}
              </Text>
            </Stack>
          </Row>
          {input.slots.map((kind, slot) => {
            const m = meals.find((x) => x.slot === slot);
            if (!m) {
              return gaps.some((g) => g.slot === slot) ? (
                <Row key={slot} gap={space.md} style={{ paddingVertical: space.sm }}>
                  <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: c.border }} />
                  <Stack gap={2} style={{ flex: 1 }}>
                    <Text variant="overline" tone="muted">
                      {slotName(slot)}
                    </Text>
                    <Text variant="small" tone="muted">
                      Nothing to suggest yet
                    </Text>
                  </Stack>
                </Row>
              ) : null;
            }
            return (
              <MealRow
                key={slot}
                meal={m}
                option={byKey.get(m.key)}
                slotName={slotName(slot)}
                leftover={m.leftoverOf != null ? `Leftovers from ${WEEKDAY_SHORT[weekday(addDays(start, m.leftoverOf))]}` : null}
                people={people}
                canSwap={alternatives(plan, input, d.day, slot).length > 1}
                onOpen={() => setOpen({ day: d.day, slot })}
                onSwap={() => swap(d.day, slot)}
              />
            );
          })}
          {d.unpricedMeals === 0 && d.cost > 0 && (
            <Text variant="caption" tone="faint" tabular style={{ textAlign: 'right' }}>
              {`≈ ${formatMoney(d.cost, prefs.currency)}${people > 1 ? ` for ${people}` : ''}`}
            </Text>
          )}
        </Stack>
      </Card>
    );
  });

  return (
    <Screen
      back
      title={days === 1 ? 'Your day' : 'Your week'}
      subtitle={rangeLabel(start, days)}
      width="wide"
      right={
        <>
          <IconButton name="shuffle" label="Shuffle the plan" onPress={reshuffle} />
          <IconButton name="options-outline" label="Planner preferences" onPress={() => router.push('/nutrition/plan/preferences')} />
        </>
      }
      footer={
        <Row gap={space.sm}>
          <Button title="Save plan" variant="secondary" icon="bookmark-outline" style={{ flex: 1 }} disabled={saving || !plan.meals.length} onPress={() => save('plan')} />
          <Button title="Shopping list" icon="cart-outline" style={{ flex: 1 }} disabled={saving || !plan.meals.length} onPress={() => save('grocery')} />
        </Row>
      }
    >
      <Row gap={space.sm} wrap>
        <Segmented
          size="sm"
          accessibilityLabel="Plan length"
          options={[
            { value: 7, label: 'Week' },
            { value: 1, label: 'Day' },
          ]}
          value={days}
          onChange={setDays}
          style={{ width: 150 }}
        />
        <Segmented size="sm" accessibilityLabel="Start on" options={startChoices.map((s) => ({ value: s.date, label: s.label }))} value={start} onChange={setStart} style={{ flexGrow: 1, minWidth: 230, maxWidth: 360 }} />
      </Row>

      <HeroCard>
        <Row justify="space-between">
          <Row gap={space.sm} style={{ flexShrink: 1 }}>
            <IconTile icon="sparkles" size={36} iconSize={18} />
            <Stack gap={0} style={{ flexShrink: 1 }}>
              <Text variant="overline" tone="muted">
                {withTarget.length ? 'On target' : 'Your plan'}
              </Text>
              <Text variant="small" tone="muted" numberOfLines={1}>
                {`${plannerSummary(prefs.mealsPerDay, prefs.snacks)}${people > 1 ? ` · for ${people}` : ''}`}
              </Text>
            </Stack>
          </Row>
          {withTarget.length > 0 && (
            <Text variant="h1" tabular tone={onTarget === withTarget.length ? 'success' : 'default'}>
              {`${onTarget}/${withTarget.length}`}
            </Text>
          )}
        </Row>
        <Row gap={space.lg} wrap align="flex-start">
          <Fact value={formatKcal(avgKcal)} label={withTarget.length ? `kcal a day · target ${formatKcal(avgTargetKcal)}` : 'kcal a day'} />
          <Fact value={`${Math.round(avgProtein)} g`} label={withTarget.length ? `protein a day · target ${Math.round(avgTargetProtein)} g` : 'protein a day'} />
          {pricedAny && unpricedMeals === 0 ? (
            <Fact
              value={formatMoney(cost, prefs.currency)}
              label={`${days === 1 ? 'for the day' : 'for the week'}${people > 1 ? ` for ${people}` : ''}${budget != null ? ` · budget ${formatMoney(budget, prefs.currency)}` : ''}`}
              tone={budget != null && cost > budget ? 'warning' : undefined}
            />
          ) : null}
        </Row>
        {unpricedMeals > 0 && (
          <Text variant="caption" tone="muted">
            {pricedAny
              ? `${usedMeals - unpricedMeals} of ${usedMeals} meals have prices. The shopping list shows what it costs.`
              : 'No prices yet. Add them on the shopping list and meals show what they cost.'}
          </Text>
        )}
        {!withTarget.length && (
          <Row gap={space.sm}>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              Set calorie targets and portions will be sized to them.
            </Text>
            <Button title="Targets" size="sm" variant="secondary" onPress={nutritionNav.targets} />
          </Row>
        )}
      </HeroCard>

      {plan.gaps.length > 0 && (
        <Card>
          <Row gap={space.md} align="flex-start">
            <Icon name="information-circle-outline" size={20} color={c.warning} />
            <Stack gap={space.sm} style={{ flex: 1 }}>
              <Text variant="small">
                {`Nothing in your library suits ${[...new Set(plan.gaps.map((g) => slotName(g.slot).toLowerCase()))].join(' or ')} yet, so ${plan.gaps.length === input.days * input.slots.length ? 'those slots are' : 'some slots are'} empty. Other meals aren’t enlarged to make up for it.`}
              </Text>
              <Row gap={space.sm} wrap>
                <Button title="Add a recipe" size="sm" variant="secondary" onPress={() => nutritionNav.recipe('new')} />
                {!prefs.useBasicFoods && <Button title="Use basic meals" size="sm" variant="ghost" onPress={() => updatePlannerPrefs({ useBasicFoods: true })} />}
              </Row>
            </Stack>
          </Row>
        </Card>
      )}

      {bp === 'phone' ? <Stack gap={space.md}>{dayCards}</Stack> : <Masonry max={days === 1 ? 1 : 3}>{dayCards}</Masonry>}

      {anyNotes && (
        <Card>
          <Pressable accessibilityRole="button" aria-expanded={notesOpen} onPress={() => setNotesOpen((v) => !v)} style={{ minHeight: 40, justifyContent: 'center' }}>
            <Row gap={space.sm}>
              <Icon name="funnel-outline" size={18} color={c.textMuted} />
              <Stack gap={0} style={{ flex: 1 }}>
                <Text variant="bodyStrong">{tagged.length ? 'Excludes ingredients you tagged' : 'Nothing excluded'}</Text>
                <Text variant="caption" tone="muted" numberOfLines={notesOpen ? undefined : 1}>
                  {tagged.length ? tagged.join(', ') : 'Tag allergies or foods to leave out in preferences'}
                  {plan.excluded.length ? ` · ${plan.excluded.length} meal${plan.excluded.length === 1 ? '' : 's'} left out` : ''}
                </Text>
              </Stack>
              <Icon name={notesOpen ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
            </Row>
          </Pressable>
          {notesOpen && (
            <Stack gap={space.sm} style={{ marginTop: space.sm }}>
              {plan.excluded.slice(0, 12).map((e) => (
                <Text key={e.key} variant="small" tone="muted">
                  {`Left out ${e.name}: ${e.reasons.join('; ')}`}
                </Text>
              ))}
              {plan.unchecked.length > 0 && (
                <>
                  <Text variant="smallStrong">Couldn’t check</Text>
                  {plan.unchecked.map((u) => (
                    <Row key={u} gap={space.sm} align="flex-start">
                      <Text variant="small" tone="muted">
                        •
                      </Text>
                      <Text variant="small" tone="muted" style={{ flex: 1 }}>
                        {u}
                      </Text>
                    </Row>
                  ))}
                </>
              )}
              <Text variant="caption" tone="faint">
                This is a filter on names and food data, not an allergen guarantee. Always read labels.
              </Text>
            </Stack>
          )}
        </Card>
      )}

      <Pressable accessibilityRole="button" aria-expanded={howOpen} onPress={() => setHowOpen((v) => !v)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Row gap={space.sm}>
          <Icon name="help-circle-outline" size={18} color={c.textMuted} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            How planning works
          </Text>
          <Icon name={howOpen ? 'chevron-up' : 'chevron-down'} size={16} color={c.textFaint} />
        </Row>
      </Pressable>
      {howOpen && (
        <Text variant="small" tone="muted">
          {`Forge picks meals from your recipes, saved meals and the meals you log often${prefs.useBasicFoods ? ', plus basic meals made from foods in its food data' : ''}. It sizes portions in quarter servings to land near each day’s calorie target and leans towards your protein target. The same week plans the same way until you shuffle. Swap moves to the next best meal for that slot. Nothing is logged: save the plan, then log a day from it when you eat it.`}
        </Text>
      )}

      <Sheet
        visible={!!openMeal}
        onClose={() => setOpen(null)}
        title={open ? `${days === 1 ? '' : `${WEEKDAY_LONG[weekday(addDays(start, open.day))]} · `}${slotName(open.slot)}` : ''}
      >
        {openMeal && open && (
          <Stack gap={space.md}>
            <Stack gap={2}>
              <Text variant="h3">{openOption?.name ?? 'Meal'}</Text>
              <Text variant="small" tone="muted">
                {[openOption ? SOURCE_LABEL[openOption.source] : null, openOption?.minutes ? `${openOption.minutes} min` : null, openMeal.leftoverOf != null ? `Leftovers from ${WEEKDAY_LONG[weekday(addDays(start, openMeal.leftoverOf))]}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {openOption && openOption.source !== 'recipe' && openOption.parts.length > 0 && (
                <Text variant="caption" tone="faint" numberOfLines={3}>
                  {openOption.parts.map((x) => x.name).join(', ')}
                </Text>
              )}
            </Stack>
            <Stepper
              label={people > 1 ? 'Servings each' : 'Servings'}
              showLabel
              value={openMeal.servings}
              step={0.25}
              min={0.25}
              max={10}
              format={(v) => `${Number(v.toFixed(2))}`}
              onChange={(v) => setPlan(setMealServings(plan, input, open.day, open.slot, v))}
              hint={openOption ? `${formatKcal(openOption.perServing.kcal * openMeal.servings)} kcal · ${Math.round(openOption.perServing.protein * openMeal.servings)} g protein${openOption.costPerServing != null ? ` · ${formatMoney(openOption.costPerServing * openMeal.servings * people, prefs.currency)}${people > 1 ? ` for ${people}` : ''}` : ''}` : undefined}
            />
            {openAlts.length > 1 && (
              <Section title="Swap for">
                <Group>
                  {openAlts.map((o) => {
                    const cur = o.key === openMeal.key;
                    return (
                      <ListRow
                        key={o.key}
                        title={o.name}
                        subtitle={`${SOURCE_SHORT[o.source]} · ${formatKcal(o.perServing.kcal)} kcal · ${Math.round(o.perServing.protein)} g protein${o.minutes ? ` · ${o.minutes} min` : ''}`}
                        subtitleLines={1}
                        left={<View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: cur ? slotColor(openMeal.kind) : c.surface3 }} />}
                        right={cur ? <Icon name="checkmark" size={18} color={c.accent} /> : undefined}
                        chevron={false}
                        onPress={
                          cur
                            ? undefined
                            : () => {
                                haptic('selection');
                                setPlan(chooseMeal(plan, input, open.day, open.slot, o.key));
                                setOpen(null);
                              }
                        }
                      />
                    );
                  })}
                </Group>
              </Section>
            )}
          </Stack>
        )}
      </Sheet>
      {!hasPlannerPrefs() && (
        <Text variant="caption" tone="faint" center>
          Planned with defaults. Tap the sliders to tell Forge what you like.
        </Text>
      )}
    </Screen>
  );
}

function plannerSummary(meals: number, snacks: number): string {
  return `${meals} meal${meals === 1 ? '' : 's'}${snacks ? ` + ${snacks} snack${snacks === 1 ? '' : 's'}` : ''} a day`;
}
