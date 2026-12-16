/**
 * Shopping list (NU-12). Built from a meal plan as raw purchase amounts (cooked foods mapped
 * to their raw counterparts, approximately), consolidated per food, minus the pantry, in whole
 * packages when a package size is known, and costed only from prices the person entered.
 * "Shop" view: big check boxes by store section. Share as text.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { GROCERY_SECTIONS, groceryText, packsLabel, shoppingName, type TextLine } from '@/core/nutrition/grocery';
import { formatMoney } from '@/core/nutrition/plannerPrefs';
import { formatGrams } from '@/core/nutrition/servings';
import {
  addGroceryItem,
  clearCheckedGrocery,
  clearGrocery,
  generateGroceryList,
  getFood,
  getPlan,
  groceryCost,
  listGrocery,
  listPlans,
  removeGroceryItem,
  restoreGroceryItem,
  setGroceryChecked,
  updatePlan,
  type GroceryItem,
} from '@/db/repos/nutrition';
import { listPantry } from '@/db/repos/nutrition/pantry';
import { clearGroceryPrice, setGroceryPrice } from '@/db/repos/nutrition/plans';
import { getPlannerPrefs } from '@/db/repos/nutrition/planner';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { PriceSheet, type PriceDraft } from '@/features/nutrition/PriceSheet';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { shareMessage, shareText } from '@/services/share';
import { confirm, NumberField, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Icon, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Mode = 'list' | 'shop';

/** "Buy 2 × 500 g" when a package size is known; otherwise the amount itself. */
function buyText(i: GroceryItem): string {
  if (i.covered) return 'In your pantry';
  if (i.pack && i.packs) return `Buy ${packsLabel(i.packs, i.pack)}`;
  return i.label || '';
}

/** "need 720 g, 500 g at home": the list amount is already net of the pantry. */
function pantryNote(i: GroceryItem): string | null {
  if (!i.pantryQty || i.covered) return null;
  if (i.pack && i.packs && i.quantity) return `need ${formatGrams(i.quantity + i.pantryQty)}, ${formatGrams(i.pantryQty)} at home`;
  return `after ${formatGrams(i.pantryQty)} at home`;
}

function notes(i: GroceryItem): string[] {
  const out: string[] = [];
  const pantry = pantryNote(i);
  if (pantry) out.push(pantry);
  else if (i.pack && i.packs && i.quantity) out.push(`need ${formatGrams(i.quantity)}`);
  if (i.covered && i.pantryQty) out.push(`${formatGrams(i.pantryQty)} needed`);
  if (i.cooked.length) out.push(`raw, for ${i.cooked.map((c) => `${formatGrams(c.grams)} cooked`).join(' + ')} (approx.)`);
  if (i.cookedOnly) out.push('cooked weight, no raw food to match');
  if (i.pantryUnconverted.length) out.push(`pantry has ${i.pantryUnconverted.join(', ')} (not converted)`);
  return out;
}

function CheckRow({ item, mode, currency, onPrice, onRemove }: { item: GroceryItem; mode: Mode; currency: string | null; onPrice: (i: GroceryItem) => void; onRemove: (i: GroceryItem) => void }) {
  const { c } = useTheme();
  const n = shoppingName(item.name);
  const amount = buyText(item);
  const extra = mode === 'list' ? notes(item) : [pantryNote(item)].filter((x): x is string => !!x);
  const big = mode === 'shop';
  const done = item.checked;
  const cost = item.estCost != null ? formatMoney(item.estCost, item.currency ?? currency) : null;
  return (
    <Row gap={0} align="stretch">
      <Pressable
        accessibilityRole="checkbox"
        aria-checked={done}
        accessibilityLabel={`${n.title}${amount ? `, ${amount}` : ''}${cost ? `, ${cost}` : ''}`}
        accessibilityHint="Press and hold to remove"
        onPress={() => {
          haptic('selection');
          setGroceryChecked(item.id, !done);
        }}
        onLongPress={() => onRemove(item)}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          paddingVertical: big ? space.md : space.sm,
          paddingLeft: space.lg,
          minHeight: big ? 64 : 56,
          backgroundColor: pressed ? c.surface2 : 'transparent',
        })}
      >
        <Icon name={done ? 'checkmark-circle' : 'ellipse-outline'} size={big ? 30 : 24} color={done ? c.success : item.covered ? c.textFaint : c.textMuted} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text variant={big ? 'h3' : 'bodyStrong'} tone={done || item.covered ? 'faint' : 'default'} style={done ? { textDecorationLine: 'line-through' } : undefined} numberOfLines={2}>
            {n.title}
            {mode === 'list' && n.detail ? (
              <Text variant="small" tone="muted">
                {`  ${n.detail}`}
              </Text>
            ) : null}
          </Text>
          {!!amount && (
            <Text variant={big ? 'bodyStrong' : 'small'} tone={item.covered ? 'faint' : done ? 'faint' : 'accent'} tabular numberOfLines={1}>
              {amount}
            </Text>
          )}
          {extra.length > 0 && (
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {extra.join(' · ')}
            </Text>
          )}
        </View>
      </Pressable>
      {!item.covered && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cost ? `Price ${cost}. Edit` : `Add a price for ${n.title}`}
          onPress={() => onPrice(item)}
          style={({ pressed }) => ({ minWidth: 56, paddingHorizontal: space.md, alignItems: 'flex-end', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
        >
          {cost ? (
            <Text variant={big ? 'bodyStrong' : 'smallStrong'} tabular tone={done ? 'faint' : 'default'}>
              {cost}
            </Text>
          ) : item.costStatus === 'no_conversion' ? (
            <Text variant="caption" tone="warning" style={{ textAlign: 'right' }}>
              {'Check\npack size'}
            </Text>
          ) : (
            <Icon name="pricetag-outline" size={18} color={c.textFaint} />
          )}
        </Pressable>
      )}
    </Row>
  );
}

export default function GroceryScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ planId?: string }>();
  const planId = param(p.planId);
  const items = useLive(listGrocery, [], ['grocery_items', 'foods', 'meal_plans', 'food_prices']);
  const plans = useLive(listPlans, [], ['meal_plans', 'meal_plan_items']);
  const prefs = useLive(getPlannerPrefs, [], ['preferences']);
  const pantryCount = useLive(() => listPantry().length, [], ['pantry_items']);
  const [mode, setMode] = useState<Mode>('list');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQty, setNewQty] = useState('');
  const [fromPlan, setFromPlan] = useState(false);
  const [pricing, setPricing] = useState<GroceryItem | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<number | null | undefined>(undefined);

  const sourcePlans = [...new Set(items.map((i) => i.planId).filter((x): x is string => !!x))];
  const regenId = planId && sourcePlans.includes(planId) ? planId : sourcePlans.length === 1 ? sourcePlans[0] : (planId ?? null);
  const regenPlan = regenId ? getPlan(regenId) : null;
  const currency = prefs.currency ?? items.find((i) => i.currency)?.currency ?? null;
  const cost = groceryCost(items, currency);
  const budgetPlan = cost.planId ? getPlan(cost.planId) : regenPlan;
  const money = (n: number) => formatMoney(n, currency);

  const open = items.filter((i) => !i.checked && !i.covered);
  const covered = items.filter((i) => i.covered && !i.checked);
  const done = items.filter((i) => i.checked);
  const sections = [...GROCERY_SECTIONS.map((s) => ({ s: s as string, list: open.filter((i) => i.section === s) })), { s: 'Other', list: open.filter((i) => !(GROCERY_SECTIONS as readonly string[]).includes(i.section)) }].filter((x, i, a) => x.list.length && a.findIndex((y) => y.s === x.s) === i);

  const add = () => {
    try {
      addGroceryItem({ name: newName, unit: newQty.trim() || null });
      setNewName('');
      setNewQty('');
      haptic('light');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not add the item.');
    }
  };

  const regenerate = (id: string) => {
    const n = generateGroceryList(id);
    setFromPlan(false);
    toast(n ? `Shopping list updated: ${n} item${n === 1 ? '' : 's'}` : 'That plan has no foods yet.');
  };

  const remove = (i: GroceryItem) => {
    haptic('light');
    removeGroceryItem(i.id);
    toast(`Removed ${shoppingName(i.name).title}`, { label: 'Undo', onPress: () => restoreGroceryItem(i.id) });
  };

  const savePrice = (d: PriceDraft) => {
    if (!pricing) return;
    try {
      setGroceryPrice(pricing.id, { price: d.price, packQty: d.pack?.qty ?? null, packUnit: d.pack?.unit ?? null, currency: d.currency, store: d.store });
      haptic('success');
      setPricing(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the price.');
    }
  };

  const share = async () => {
    const lines: TextLine[] = items.map((i) => {
      const n = shoppingName(i.name);
      return { name: n.title, section: i.covered ? 'Already at home' : i.section, amount: buyText(i), checked: i.checked, cost: i.covered ? null : i.estCost, currency: i.currency, note: i.pantryQty && !i.covered ? `${formatGrams(i.pantryQty)} from pantry` : undefined };
    });
    const text = groceryText(lines, { title: regenPlan ? `Shopping list · ${regenPlan.name}` : 'Shopping list', currency, totals: cost });
    const msg = shareMessage(await shareText({ title: 'Shopping list', message: text, filename: 'shopping-list.txt' }));
    if (msg) toast(msg);
  };

  const saveBudget = () => {
    if (!budgetPlan || budgetDraft === undefined) return;
    if (budgetDraft != null && (budgetDraft < 0 || budgetDraft > 100000)) return toast('Enter a budget between 0 and 100,000.');
    updatePlan(budgetPlan.id, { budget: budgetDraft && budgetDraft > 0 ? budgetDraft : null });
    setBudgetDraft(undefined);
  };

  const pricingFood = pricing?.foodId ? getFood(pricing.foodId) : null;
  const toBuy = items.filter((i) => !i.covered).length;
  const over = cost.budget != null && cost.total > cost.budget;

  return (
    <Screen
      back
      title="Shopping list"
      subtitle={regenPlan ? `From ${regenPlan.name}${regenPlan.people > 1 ? ` · for ${regenPlan.people}` : ''}` : undefined}
      width="default"
      right={
        <>
          {items.length > 0 && <IconButton name="share-outline" label="Share the list" onPress={share} />}
          <IconButton name="add" label="Add item" onPress={() => setAdding(true)} />
        </>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon="cart-outline"
          title="Your list is empty"
          message="Build it from a meal plan: amounts add up across days and recipes, cooked foods become what to buy raw, and your pantry is taken off."
          action={plans.length ? 'Build from a plan' : 'Plan my week'}
          onAction={() => (plans.length ? setFromPlan(true) : router.push('/nutrition/plan/generate'))}
          secondary="Add an item"
          onSecondary={() => setAdding(true)}
        />
      ) : (
        <>
          <Card>
            <Stack gap={space.sm}>
              <Row justify="space-between" align="flex-end">
                <Stack gap={0} style={{ flexShrink: 1 }}>
                  <Text variant="overline" tone="muted">
                    {!cost.priced ? 'Estimated total' : cost.unpriced ? 'Priced so far' : 'Estimated total'}
                  </Text>
                  <Text variant="display" tabular tone={cost.priced ? (over ? 'warning' : 'default') : 'faint'}>
                    {cost.priced ? money(cost.total) : '—'}
                  </Text>
                </Stack>
                {budgetPlan && (
                  <Button title={cost.budget != null ? `Budget ${money(cost.budget)}` : 'Set budget'} size="sm" variant="ghost" icon="wallet-outline" onPress={() => setBudgetDraft(cost.budget ?? null)} />
                )}
              </Row>
              {cost.budget != null && cost.budget > 0 && cost.priced > 0 && <ProgressBar value={Math.min(1, cost.total / cost.budget)} color={over ? c.warning : cost.unpriced ? c.textFaint : c.success} />}
              <Text variant="small" tone="muted">
                {!cost.priced
                  ? 'No prices yet. Tap the tag on an item to add what you pay; Forge remembers it.'
                  : [
                      cost.unpriced ? `${cost.unpriced} of ${toBuy} items have no price yet, so the real total is higher` : `All ${cost.priced} items priced`,
                      cost.otherCurrency ? `${cost.otherCurrency} in another currency, not added` : null,
                      cost.budget != null && !cost.unpriced ? (over ? `${money(cost.total - cost.budget)} over budget` : `${money(cost.budget - cost.total)} under budget`) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </Text>
              <Row gap={space.xs} wrap style={{ marginLeft: -space.sm }}>
                <Button title={pantryCount ? `Pantry · ${pantryCount}` : 'Pantry'} icon="file-tray-stacked-outline" size="sm" variant="ghost" onPress={() => router.push('/nutrition/pantry')} />
                <Button title="Prices" icon="pricetags-outline" size="sm" variant="ghost" onPress={() => router.push('/nutrition/prices')} />
              </Row>
            </Stack>
          </Card>

          <Segmented
            accessibilityLabel="View"
            options={[
              { value: 'list', label: 'List' },
              { value: 'shop', label: 'Shop' },
            ]}
            value={mode}
            onChange={setMode}
          />

          {regenPlan && mode === 'list' && (
            <Row gap={space.sm}>
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                Plan or pantry changed? Rebuild keeps your check marks.
              </Text>
              <Button title="Rebuild" size="sm" variant="secondary" icon="refresh" onPress={() => regenerate(regenPlan.id)} />
            </Row>
          )}
          {!regenPlan && plans.length > 0 && mode === 'list' && <Button title="Build from a meal plan" icon="calendar-outline" variant="secondary" onPress={() => setFromPlan(true)} />}

          {sections.map(({ s, list }) => (
            <Section key={s} title={s}>
              <Group>
                {list.map((i) => (
                  <CheckRow key={i.id} item={i} mode={mode} currency={currency} onPrice={setPricing} onRemove={remove} />
                ))}
              </Group>
            </Section>
          ))}
          {open.length === 0 && (
            <Card>
              <Row gap={space.sm}>
                <Icon name="checkmark-circle" color={c.success} size={24} />
                <Text variant="bodyStrong">{done.length ? 'All in the cart' : 'Nothing left to buy'}</Text>
              </Row>
            </Card>
          )}
          {covered.length > 0 && mode === 'list' && (
            <Section title="Already at home" hint="Your pantry covers these.">
              <Group>
                {covered.map((i) => (
                  <CheckRow key={i.id} item={i} mode={mode} currency={currency} onPrice={setPricing} onRemove={remove} />
                ))}
              </Group>
            </Section>
          )}
          {done.length > 0 && (
            <Section title={`In the cart (${done.length})`} action="Clear" onAction={() => toast(`Removed ${clearCheckedGrocery()} checked item${done.length === 1 ? '' : 's'}`)}>
              <Group>
                {done.map((i) => (
                  <CheckRow key={i.id} item={i} mode={mode} currency={currency} onPrice={setPricing} onRemove={remove} />
                ))}
              </Group>
            </Section>
          )}
          {mode === 'list' && (
            <Text variant="caption" tone="faint">
              Amounts are raw weights rounded up. Cooked foods in your plan are converted to raw using Forge’s food data, which is an approximation. Press and hold an item to remove it.
            </Text>
          )}
          {mode === 'list' && (
            <Button
              title="Clear the list"
              variant="ghost"
              icon="trash-outline"
              onPress={async () => {
                if (await confirm({ title: 'Clear the shopping list?', message: 'Removes every item, checked or not. Your remembered prices and pantry stay.', confirm: 'Clear', destructive: true })) clearGrocery();
              }}
            />
          )}
        </>
      )}

      <Sheet visible={adding} onClose={() => setAdding(false)} title="Add item" footer={<Button title="Add" full disabled={!newName.trim()} onPress={add} />}>
        <Stack gap={space.md}>
          <TextField label="Item" placeholder="e.g. Paper towels" value={newName} onChangeText={setNewName} autoFocus maxLength={80} returnKeyType="done" onSubmitEditing={add} />
          <TextField label="Amount (optional)" placeholder="e.g. 2 packs" value={newQty} onChangeText={setNewQty} maxLength={40} />
        </Stack>
      </Sheet>

      <PriceSheet
        visible={!!pricing}
        onClose={() => setPricing(null)}
        title={pricing ? shoppingName(pricing.name).title : 'Price'}
        initial={pricing ? { price: pricing.pack ? (pricing.pricePerPack ?? undefined) : (pricing.estCost ?? undefined), pack: pricing.pack, currency: pricing.currency } : null}
        defaultCurrency={currency}
        needGrams={pricing?.unit === 'g' ? pricing.quantity : null}
        servings={pricingFood?.servings ?? []}
        onSave={savePrice}
        onForget={
          pricing && pricing.estCost != null
            ? () => {
                clearGroceryPrice(pricing.id);
                setPricing(null);
              }
            : undefined
        }
      />

      <Sheet visible={budgetDraft !== undefined} onClose={() => setBudgetDraft(undefined)} title={`Budget · ${budgetPlan?.name ?? 'plan'}`} footer={<Button title="Save" full onPress={saveBudget} />}>
        <Stack gap={space.md}>
          <NumberField label="Food budget for this plan" placeholder="No budget" value={budgetDraft ?? null} onChangeValue={setBudgetDraft} autoFocus returnKeyType="done" onSubmitEditing={saveBudget} />
          <Text variant="caption" tone="faint">
            Leave empty to remove the budget.
          </Text>
        </Stack>
      </Sheet>

      <Sheet visible={fromPlan} onClose={() => setFromPlan(false)} title="Build from a plan">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Adds every food across the plan’s days (recipe ingredients included), minus your pantry. Items you added yourself stay.
          </Text>
          <Group>
            {plans.map((pl) => (
              <ListRow
                key={pl.id}
                icon={pl.generated ? 'sparkles-outline' : 'calendar-outline'}
                title={pl.name}
                subtitle={`${pl.days} day${pl.days === 1 ? '' : 's'}${pl.people > 1 ? ` · for ${pl.people}` : ''} · ${pl.itemCount} item${pl.itemCount === 1 ? '' : 's'}`}
                onPress={() => regenerate(pl.id)}
              />
            ))}
          </Group>
          <Row gap={space.sm} wrap>
            <Chip
              icon="sparkles"
              label="Plan my week"
              onPress={() => {
                setFromPlan(false);
                router.push('/nutrition/plan/generate');
              }}
            />
            <Chip
              icon="calendar-outline"
              label="All plans"
              onPress={() => {
                setFromPlan(false);
                nutritionNav.plans();
              }}
            />
          </Row>
        </Stack>
      </Sheet>
    </Screen>
  );
}
