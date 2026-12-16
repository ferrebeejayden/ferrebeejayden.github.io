import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { addDays, formatDay, relativeDay, startOfWeek, today, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { checkableAllergies, checkableDiets, findingsSummary, hasAllergyFinding, type DietPrefs } from '@/core/nutrition/diet';
import { mealDistribution } from '@/core/nutrition/mealDistribution';
import { describeGrams, formatGrams, formatKcal, isLiquidFood } from '@/core/nutrition/servings';
import { EMPTY_NUTRIENTS } from '@/core/types';
import {
  addPlanFood,
  applyPlanDay,
  copyPlanDay,
  deleteEntries,
  deletePlan,
  duplicatePlan,
  generateGroceryList,
  getFood,
  getPlan,
  getRecipe,
  MAX_PLAN_DAYS,
  planDate,
  planDayTotals,
  planItemFindings,
  recipeFoodId,
  removePlanItem,
  updatePlan,
  updatePlanItem,
  type PlanItem,
} from '@/db/repos/nutrition';
import { applyPantryUse, planPantryUse, undoPantryUse } from '@/db/repos/nutrition/pantry';
import { loggedMealAmounts } from '@/db/repos/nutrition/planner';
import { MAX_PLAN_PEOPLE, planDayIngredients } from '@/db/repos/nutrition/plans';
import { AmountSheet } from '@/features/nutrition/AmountSheet';
import { macroLine, MacroBars } from '@/features/nutrition/components';
import { MealDistributionView } from '@/features/nutrition/MealDistribution';
import { useMealSlots } from '@/features/nutrition/hooks';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { targetsForDay } from '@/features/nutrition/plan';
import { beginPick } from '@/features/nutrition/picker';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { confirm, Segmented, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type SheetKind = null | 'day' | 'plan' | 'copy' | 'log';

/** What the amount sheet needs for an item (food grams or recipe servings). */
function itemAmount(it: PlanItem) {
  if (it.recipeId) {
    const rec = getRecipe(it.recipeId);
    const fid = recipeFoodId(it.recipeId);
    const f = fid ? getFood(fid) : null;
    return { servings: f?.servings ?? [], per100: rec?.nutrition.per100g ?? { ...EMPTY_NUTRIENTS }, initial: { quantity: it.servings, unit: '1 serving' }, servingGrams: rec?.nutrition.servingGrams ?? 0, liquid: false };
  }
  const f = it.foodId ? getFood(it.foodId, { includeDeleted: true }) : null;
  const d = describeGrams(it.grams ?? 100, f?.servings ?? []);
  return { servings: f?.servings ?? [], per100: f?.per100 ?? { ...EMPTY_NUTRIENTS }, initial: { quantity: d.quantity, unit: d.unit }, servingGrams: 0, liquid: f ? isLiquidFood(f) : false };
}

export default function PlanEditorScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const dietPrefs: DietPrefs = { diets: checkableDiets(profile.diet_prefs), allergies: checkableAllergies(profile.allergies) };
  const id = param(useLocalSearchParams<{ id: string }>().id) ?? '';
  const plan = useLive(() => getPlan(id), [id], ['meal_plans', 'meal_plan_items', 'recipes', 'foods']);
  const slots = useMealSlots();
  const [day, setDay] = useState(0);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [distFrom, setDistFrom] = useState<'plan' | 'logged'>('plan');
  const logged = useLive(() => (distFrom === 'logged' ? loggedMealAmounts(addDays(today(), -14), addDays(today(), -1)) : null), [distFrom], ['food_entries']);

  if (!plan) {
    return (
      <Screen back title="Meal plan">
        <EmptyState icon="calendar-outline" title="Plan not found" message="It may have been deleted." action="Go back" onAction={() => router.back()} />
      </Screen>
    );
  }

  const d = Math.min(day, plan.days - 1);
  const totals = planDayTotals(plan);
  const dayItems = plan.items.filter((i) => i.dayIndex === d);
  const date = planDate(plan, d);
  const target = targetsForDay(date ?? today());
  const dayLabel = (i: number) => {
    const dd = planDate(plan, i);
    if (dd) return formatDay(dd);
    return plan.days === 7 ? WEEKDAY_SHORT[(i + prefs.week_start) % 7] : `Day ${i + 1}`;
  };
  const fullDayLabel = (i: number) => {
    const dd = planDate(plan, i);
    return dd ? formatDay(dd) : plan.days === 7 ? `${WEEKDAY_SHORT[(i + prefs.week_start) % 7]} (day ${i + 1})` : `Day ${i + 1}`;
  };
  const meals = [...slots.map((s) => ({ id: s.id, name: s.name })), ...[...new Set(dayItems.map((i) => i.meal))].filter((m) => !slots.some((s) => s.id === m)).map((m) => ({ id: m, name: m }))];
  const editAmount = editing ? itemAmount(editing) : null;

  const add = (meal: string) => {
    const dayIndex = d;
    beginPick((p) => {
      try {
        addPlanFood({ planId: plan.id, dayIndex, meal, foodId: p.foodId, grams: p.grams });
        haptic('success');
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Could not add that food.');
      }
    });
    nutritionNav.search({ mode: 'pick', pickLabel: 'Add to plan' });
  };

  const logDay = (to: DayKey) => {
    setSheet(null);
    const ids = applyPlanDay(plan.id, d, to);
    if (!ids.length) {
      toast('Nothing to log for this day.');
      return;
    }
    haptic('success');
    toast(`Logged ${ids.length} item${ids.length === 1 ? '' : 's'} to ${relativeDay(to)}`, { label: 'Undo', onPress: () => deleteEntries(ids) });
    void offerPantryUse(d);
  };

  /** After logging a cooked day: optionally take what it used out of the pantry (asks first). */
  const offerPantryUse = async (dayIndex: number) => {
    const uses = planPantryUse(planDayIngredients(plan.id, dayIndex));
    if (!uses.length) return;
    const list = uses.map((u) => `${u.name.split(',')[0]} ${formatGrams(u.grams)}`).join(', ');
    const ok = await confirm({ title: 'Use up pantry items?', message: `Cooking this day uses ${list} from your pantry. Take them off?`, confirm: 'Take off', cancel: 'Not now' });
    if (!ok) return;
    applyPantryUse(uses);
    toast(`Updated ${uses.length} pantry item${uses.length === 1 ? '' : 's'}`, { label: 'Undo', onPress: () => undoPantryUse(uses) });
  };

  const copyTo = async (to: number) => {
    const targetHas = plan.items.some((i) => i.dayIndex === to);
    if (targetHas && !(await confirm({ title: `Replace ${fullDayLabel(to)}?`, message: 'Its planned items are replaced with a copy of this day.', confirm: 'Replace', destructive: true }))) return;
    setSheet(null);
    const n = copyPlanDay(plan.id, d, to);
    toast(`Copied ${n} item${n === 1 ? '' : 's'} to ${fullDayLabel(to)}`);
  };

  const clearDay = async () => {
    setSheet(null);
    if (!dayItems.length) return;
    if (!(await confirm({ title: `Clear ${fullDayLabel(d)}?`, message: `Removes ${dayItems.length} planned item${dayItems.length === 1 ? '' : 's'}.`, confirm: 'Clear', destructive: true }))) return;
    for (const it of dayItems) removePlanItem(it.id);
  };

  const grocery = () => {
    setSheet(null);
    const n = generateGroceryList(plan.id);
    if (!n) {
      toast('Add foods to the plan first.');
      return;
    }
    nutritionNav.grocery(plan.id);
  };

  const remove = async () => {
    setSheet(null);
    if (!(await confirm({ title: `Delete ${plan.name}?`, message: 'Days you already logged from it aren’t affected.', confirm: 'Delete', destructive: true }))) return;
    deletePlan(plan.id);
    router.back();
  };

  const weekStart = startOfWeek(today(), prefs.week_start);
  const startOptions: { label: string; value: DayKey | null }[] = [
    { label: 'No dates', value: null },
    { label: 'Today', value: today() },
    { label: 'This week', value: weekStart },
    { label: 'Next week', value: addDays(weekStart, 7) },
  ];
  const logOptions: DayKey[] = [...new Set([...(date ? [date] : []), today(), addDays(today(), 1)])];

  return (
    <Screen
      back
      title={plan.name}
      subtitle={`${plan.isTemplate ? 'Template · ' : ''}${plan.days} day${plan.days === 1 ? '' : 's'}${plan.startDate ? ` · from ${formatDay(plan.startDate)}` : ''}`}
      largeTitle={false}
      right={
        <>
          <IconButton name="cart-outline" label="Build grocery list" onPress={grocery} />
          <IconButton name="ellipsis-horizontal" label="Plan options" onPress={() => setSheet('plan')} />
        </>
      }
    >
      {plan.days > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {Array.from({ length: plan.days }, (_, i) => (
            <Chip
              key={i}
              label={`${dayLabel(i)}${totals[i].kcal > 0 ? ` · ${formatKcal(totals[i].kcal)}` : ''}`}
              selected={i === d}
              onPress={() => setDay(i)}
              accessibilityLabel={`${fullDayLabel(i)}, ${formatKcal(totals[i].kcal)} kcal planned`}
            />
          ))}
        </ScrollView>
      )}

      <Card>
        <Stack gap={space.sm}>
          <Row justify="space-between">
            <Text variant="h3">{fullDayLabel(d)}</Text>
            <IconButton name="ellipsis-horizontal" label={`Options for ${fullDayLabel(d)}`} onPress={() => setSheet('day')} />
          </Row>
          <Text variant="metric" tabular>
            {formatKcal(totals[d].kcal)}
            <Text variant="small" tone="muted">
              {target ? ` / ${formatKcal(target.kcal)} kcal target` : ' kcal planned'}
            </Text>
          </Text>
          <MacroBars totals={totals[d]} target={target} />
        </Stack>
      </Card>

      {meals.map((m) => {
        const items = dayItems.filter((i) => i.meal === m.id);
        const kcal = items.reduce((s, i) => s + i.nutrients.kcal, 0);
        return (
          <Section key={m.id} title={m.name} action="Add" onAction={() => add(m.id)}>
            {items.length ? (
              <Group>
                {items.map((it) => (
                  <PlanItemRow key={it.id} it={it} prefs={dietPrefs} leftoverFrom={it.prepDayIndex != null && it.prepDayIndex !== it.dayIndex ? dayLabel(it.prepDayIndex) : null} onPress={() => setEditing(it)} />
                ))}
              </Group>
            ) : (
              <Text variant="small" tone="faint" style={{ paddingHorizontal: 2 }}>
                Nothing planned
              </Text>
            )}
            {items.length > 1 && (
              <Text variant="caption" tone="muted" tabular style={{ paddingHorizontal: 2 }}>
                {`${m.name}: ${formatKcal(kcal)} kcal`}
              </Text>
            )}
          </Section>
        );
      })}

      {plan.items.length > 0 && (
        <Card>
          <Stack gap={space.sm}>
            <Row justify="space-between" wrap>
              <Text variant="h3">By meal</Text>
              <Segmented
                size="sm"
                accessibilityLabel="Show meal distribution for"
                options={[
                  { value: 'plan', label: 'This plan' },
                  { value: 'logged', label: 'Logged, 14 days' },
                ]}
                value={distFrom}
                onChange={setDistFrom}
                style={{ minWidth: 220 }}
              />
            </Row>
            <MealDistributionView
              dist={
                distFrom === 'logged' && logged
                  ? mealDistribution(logged.items, slots, logged.days)
                  : mealDistribution(
                      plan.items.filter((i) => i.dayIndex < plan.days).map((i) => ({ meal: i.meal, kcal: i.nutrients.kcal, protein: i.nutrients.protein })),
                      slots,
                      new Set(plan.items.filter((i) => i.dayIndex < plan.days).map((i) => i.dayIndex)).size,
                    )
              }
              empty={distFrom === 'logged' ? 'Nothing logged in the last 14 days.' : 'Nothing planned yet.'}
            />
          </Stack>
        </Card>
      )}

      <Button title={`Log ${fullDayLabel(d)} to my diary`} icon="checkmark-done-outline" variant="secondary" full disabled={!dayItems.length} onPress={() => setSheet('log')} />
      <Text variant="caption" tone="faint">
        Planned values use each food’s current nutrition and are estimates.
      </Text>
      <View style={{ height: space.md }} />

      {editing && editAmount && (
        <AmountSheet
          visible
          title={editing.name}
          servings={editAmount.servings}
          per100={editAmount.per100}
          initial={editAmount.initial}
          liquid={editAmount.liquid}
          onClose={() => setEditing(null)}
          onRemove={() => {
            removePlanItem(editing.id);
            setEditing(null);
          }}
          onSave={(v) => {
            if (editing.recipeId) {
              const servings = editAmount.servingGrams > 0 ? Math.round((v.grams / editAmount.servingGrams) * 100) / 100 : v.quantity;
              updatePlanItem(editing.id, { servings, grams: v.grams });
            } else updatePlanItem(editing.id, { grams: v.grams });
            setEditing(null);
          }}
        />
      )}

      <Sheet visible={sheet === 'day'} onClose={() => setSheet(null)} title={fullDayLabel(d)}>
        <Group>
          <ListRow icon="checkmark-done-outline" title="Log to my diary" onPress={() => setSheet('log')} />
          {plan.days > 1 && <ListRow icon="copy-outline" title="Copy this day to…" onPress={() => setSheet('copy')} />}
          <ListRow icon="trash-outline" iconColor={c.danger} title="Clear this day" destructive onPress={() => void clearDay()} />
        </Group>
      </Sheet>

      <Sheet visible={sheet === 'log'} onClose={() => setSheet(null)} title="Log planned day to…">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Every planned item is added to your diary. You can undo right after.
          </Text>
          <Group>
            {logOptions.map((o) => (
              <ListRow key={o} icon="calendar-outline" title={relativeDay(o)} subtitle={formatDay(o, 'long')} onPress={() => logDay(o)} />
            ))}
          </Group>
        </Stack>
      </Sheet>

      <Sheet visible={sheet === 'copy'} onClose={() => setSheet(null)} title={`Copy ${fullDayLabel(d)} to…`}>
        <Row gap={space.sm} wrap>
          {Array.from({ length: plan.days }, (_, i) => i)
            .filter((i) => i !== d)
            .map((i) => (
              <Chip key={i} label={dayLabel(i)} onPress={() => void copyTo(i)} accessibilityLabel={`Copy to ${fullDayLabel(i)}`} />
            ))}
        </Row>
      </Sheet>

      <Sheet
        visible={sheet === 'plan'}
        onClose={() => {
          setSheet(null);
          setName(null);
        }}
        title="Plan options"
      >
        <Stack gap={space.md}>
          <Row gap={space.sm} align="flex-end">
            <TextField label="Name" value={name ?? plan.name} onChangeText={setName} maxLength={80} containerStyle={{ flex: 1 }} />
            <Button
              title="Save"
              variant="secondary"
              disabled={name == null || !name.trim() || name === plan.name}
              onPress={() => {
                if (name) updatePlan(plan.id, { name });
                setName(null);
              }}
            />
          </Row>
          <Row justify="space-between">
            <Text variant="bodyStrong">Length</Text>
            <Stepper
              value={plan.days}
              min={1}
              max={MAX_PLAN_DAYS}
              label="Plan length in days"
              format={(v) => `${v} day${v === 1 ? '' : 's'}`}
              onChange={(v) => {
                updatePlan(plan.id, { days: v });
                if (d >= v) setDay(v - 1);
              }}
            />
          </Row>
          <Row justify="space-between">
            <Stack gap={0} style={{ flex: 1 }}>
              <Text variant="bodyStrong">People</Text>
              <Text variant="caption" tone="muted">
                Multiplies the shopping list
              </Text>
            </Stack>
            <Stepper value={plan.people} min={1} max={MAX_PLAN_PEOPLE} label="People the plan feeds" onChange={(v) => updatePlan(plan.id, { people: v })} />
          </Row>
          {plan.items.some((i) => i.dayIndex >= plan.days) && (
            <Text variant="caption" tone="muted">
              Items on removed days are kept and come back if you lengthen the plan.
            </Text>
          )}
          <Text variant="smallStrong" tone="muted">
            Start date
          </Text>
          <Row gap={space.sm} wrap>
            {startOptions.map((o) => (
              <Chip key={o.label} label={o.value ? `${o.label} · ${formatDay(o.value)}` : o.label} selected={plan.startDate === o.value} onPress={() => updatePlan(plan.id, { startDate: o.value })} />
            ))}
          </Row>
          <SwitchRow label="Template" hint="Keep it as a reusable starting point." value={plan.isTemplate} onChange={(v) => updatePlan(plan.id, { isTemplate: v })} />
          <Group>
            <ListRow icon="cart-outline" title="Build grocery list" onPress={grocery} />
            <ListRow
              icon="copy-outline"
              title="Duplicate plan"
              onPress={() => {
                setSheet(null);
                const nid = duplicatePlan(plan.id);
                if (nid) router.replace({ pathname: '/nutrition/plan/[id]', params: { id: nid } });
              }}
            />
            <ListRow icon="trash-outline" iconColor={c.danger} title="Delete plan" destructive onPress={() => void remove()} />
          </Group>
        </Stack>
      </Sheet>
    </Screen>
  );
}

function PlanItemRow({ it, prefs, leftoverFrom, onPress }: { it: PlanItem; prefs: DietPrefs; leftoverFrom: string | null; onPress: () => void }) {
  const { c } = useTheme();
  const findings = prefs.diets?.length || prefs.allergies?.length ? planItemFindings(it, prefs) : [];
  const warn = findingsSummary(findings);
  return (
    <ListRow
      icon={it.recipeId ? 'restaurant-outline' : findings.length ? 'alert-circle-outline' : undefined}
      iconColor={findings.length && hasAllergyFinding(findings) ? c.danger : undefined}
      title={it.name}
      subtitle={`${leftoverFrom ? `Leftovers, cooked ${leftoverFrom} · ` : ''}${it.amountLabel} · ${formatKcal(it.nutrients.kcal)} kcal · ${macroLine(it.nutrients)}${warn ? `\n${warn} (check the label)` : ''}`}
      onPress={onPress}
      accessibilityLabel={`${it.name}, ${it.amountLabel}.${warn ? ` ${warn}.` : ''} Edit`}
    />
  );
}
