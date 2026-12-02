import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { GROCERY_SECTIONS } from '@/core/nutrition/grocery';
import { addGroceryItem, clearCheckedGrocery, clearGrocery, generateGroceryList, getPlan, listGrocery, listPlans, removeGroceryItem, setGroceryChecked, type GroceryItem } from '@/db/repos/nutrition';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

function GroceryRow({ item }: { item: GroceryItem }) {
  const { c } = useTheme();
  return (
    <Row gap={0} style={{ minHeight: 52 }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked }}
        accessibilityLabel={`${item.name}${item.label ? `, ${item.label}` : ''}`}
        onPress={() => {
          haptic('selection');
          setGroceryChecked(item.id, !item.checked);
        }}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingLeft: space.lg, minHeight: 52, backgroundColor: pressed ? c.surface2 : 'transparent' })}
      >
        <Icon name={item.checked ? 'checkbox' : 'square-outline'} size={24} color={item.checked ? c.success : c.textMuted} />
        <View style={{ flex: 1 }}>
          <Text variant="body" tone={item.checked ? 'faint' : 'default'} style={item.checked ? { textDecorationLine: 'line-through' } : undefined} numberOfLines={2}>
            {item.name}
          </Text>
          {!!item.label && (
            <Text variant="caption" tone="muted" tabular>
              {item.label}
            </Text>
          )}
        </View>
      </Pressable>
      <IconButton name="close" size={18} color={c.textFaint} label={`Remove ${item.name}`} onPress={() => removeGroceryItem(item.id)} />
    </Row>
  );
}

export default function GroceryScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ planId?: string }>();
  const planId = param(p.planId);
  const items = useLive(listGrocery, [], ['grocery_items', 'foods']);
  const plans = useLive(listPlans, [], ['meal_plans', 'meal_plan_items']);
  const sourcePlans = [...new Set(items.map((i) => i.planId).filter((x): x is string => !!x))];
  const regenId = planId ?? (sourcePlans.length === 1 ? sourcePlans[0] : null);
  const regenPlan = regenId ? getPlan(regenId) : null;
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQty, setNewQty] = useState('');
  const [fromPlan, setFromPlan] = useState(false);

  const open = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);
  const sections = GROCERY_SECTIONS.map((s) => ({ s, list: open.filter((i) => i.section === s) })).filter((x) => x.list.length);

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
    toast(n ? `Grocery list updated: ${n} item${n === 1 ? '' : 's'}` : 'That plan has no foods yet.');
  };

  return (
    <Screen
      back
      title="Grocery list"
      right={
        <>
          {items.length > 0 && (
            <IconButton
              name="trash-outline"
              label="Clear list"
              onPress={async () => {
                if (await confirm({ title: 'Clear the grocery list?', message: 'Removes every item, checked or not.', confirm: 'Clear', destructive: true })) clearGrocery();
              }}
            />
          )}
          <IconButton name="add" label="Add item" onPress={() => setAdding(true)} />
        </>
      }
    >
      {regenPlan ? (
        <Row gap={space.sm}>
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {`From ${regenPlan.name}. Plan changed? Rebuild keeps your check marks.`}
          </Text>
          <Button title="Rebuild" size="sm" variant="secondary" icon="refresh" onPress={() => regenerate(regenPlan.id)} />
        </Row>
      ) : plans.length > 0 ? (
        <Button title="Build from a meal plan" icon="calendar-outline" variant="secondary" onPress={() => setFromPlan(true)} />
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon="cart-outline" title="Your list is empty" message="Build it from a meal plan — quantities add up across days and recipes — or add items yourself." action={plans.length ? undefined : 'Create a meal plan'} onAction={nutritionNav.plans} />
      ) : (
        <>
          {sections.map(({ s, list }) => (
            <Section key={s} title={s}>
              <Group>
                {list.map((i) => (
                  <GroceryRow key={i.id} item={i} />
                ))}
              </Group>
            </Section>
          ))}
          {open.length === 0 && (
            <Row gap={space.sm} style={{ paddingVertical: space.md }}>
              <Icon name="checkmark-circle" color={c.success} />
              <Text variant="bodyStrong">All done</Text>
            </Row>
          )}
          {done.length > 0 && (
            <Section title={`In the cart (${done.length})`} action="Clear" onAction={() => toast(`Removed ${clearCheckedGrocery()} checked item${done.length === 1 ? '' : 's'}`)}>
              <Group>
                {done.map((i) => (
                  <GroceryRow key={i.id} item={i} />
                ))}
              </Group>
            </Section>
          )}
        </>
      )}
      <Text variant="caption" tone="faint">
        Amounts are rounded up and based on your plan’s weights. Household counts (e.g. “≈ 3 medium”) are approximate.
      </Text>

      <Sheet visible={adding} onClose={() => setAdding(false)} title="Add item" footer={<Button title="Add" full disabled={!newName.trim()} onPress={add} />}>
        <Stack gap={space.md}>
          <TextField label="Item" placeholder="e.g. Paper towels" value={newName} onChangeText={setNewName} autoFocus maxLength={80} returnKeyType="done" onSubmitEditing={add} />
          <TextField label="Amount (optional)" placeholder="e.g. 2 packs" value={newQty} onChangeText={setNewQty} maxLength={40} />
        </Stack>
      </Sheet>

      <Sheet visible={fromPlan} onClose={() => setFromPlan(false)} title="Build from a plan">
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Adds every food across the plan’s days (recipe ingredients included). Items you added yourself stay.
          </Text>
          <Group>
            {plans.map((pl) => (
              <ListRow key={pl.id} icon="calendar-outline" title={pl.name} subtitle={`${pl.days} day${pl.days === 1 ? '' : 's'} · ${pl.itemCount} item${pl.itemCount === 1 ? '' : 's'}`} onPress={() => regenerate(pl.id)} />
            ))}
          </Group>
          <Row gap={space.sm} wrap>
            <Chip
              icon="add"
              label="New plan"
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
