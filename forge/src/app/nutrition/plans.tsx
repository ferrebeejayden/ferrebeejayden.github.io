import { useState } from 'react';

import { formatKcal } from '@/core/nutrition/servings';
import { createPlan, listPlans, MAX_PLAN_DAYS } from '@/db/repos/nutrition';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { Segmented, Sheet, Stepper, SwitchRow, TextField } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, IconButton, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const PRESETS = [
  { value: '1', label: '1 day' },
  { value: '7', label: '1 week' },
  { value: '14', label: '2 weeks' },
] as const;

export default function PlansScreen() {
  const plans = useLive(listPlans, [], ['meal_plans', 'meal_plan_items', 'recipes', 'foods']);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [days, setDays] = useState(7);
  const [template, setTemplate] = useState(false);
  const templates = plans.filter((p) => p.isTemplate);
  const others = plans.filter((p) => !p.isTemplate);

  const create = () => {
    const id = createPlan({ name: name.trim() || (template ? 'Template' : 'Meal plan'), days, isTemplate: template });
    setCreating(false);
    setName('');
    nutritionNav.plan(id);
  };

  const row = (p: (typeof plans)[number]) => (
    <ListRow
      key={p.id}
      icon={p.isTemplate ? 'albums-outline' : 'calendar-outline'}
      title={p.name}
      subtitle={`${p.days} day${p.days === 1 ? '' : 's'} · ${p.itemCount ? `${p.itemCount} item${p.itemCount === 1 ? '' : 's'} · avg ${formatKcal(p.avgKcal)} kcal/day` : 'Empty'}`}
      onPress={() => nutritionNav.plan(p.id)}
    />
  );

  return (
    <Screen
      back
      title="Meal plans"
      right={
        <>
          <IconButton name="cart-outline" label="Grocery list" onPress={() => nutritionNav.grocery()} />
          <IconButton name="add" label="New meal plan" onPress={() => setCreating(true)} />
        </>
      }
    >
      {plans.length === 0 ? (
        <EmptyState icon="calendar-outline" title="Plan your meals ahead" message="Lay out foods and recipes for each day, log a planned day in one tap, and build a grocery list from it." action="Create a plan" onAction={() => setCreating(true)} />
      ) : (
        <>
          {templates.length > 0 && (
            <Section title="Templates">
              <Group>{templates.map(row)}</Group>
            </Section>
          )}
          {others.length > 0 && (
            <Section title={templates.length ? 'Plans' : undefined}>
              <Group>{others.map(row)}</Group>
            </Section>
          )}
        </>
      )}
      <Group>
        <ListRow icon="restaurant-outline" title="Recipes" onPress={nutritionNav.recipes} />
        <ListRow icon="cart-outline" title="Grocery list" onPress={() => nutritionNav.grocery()} />
      </Group>

      <Sheet visible={creating} onClose={() => setCreating(false)} title="New meal plan" footer={<Button title="Create plan" full onPress={create} />}>
        <Stack gap={space.md}>
          <TextField label="Name" placeholder="e.g. Cut week 1" value={name} onChangeText={setName} maxLength={80} autoFocus />
          <Text variant="smallStrong" tone="muted">
            Length
          </Text>
          <Segmented options={PRESETS.map((p) => ({ value: p.value, label: p.label }))} value={(PRESETS.find((p) => Number(p.value) === days)?.value ?? '') as string} onChange={(v) => setDays(Number(v))} />
          <Stepper value={days} onChange={setDays} min={1} max={MAX_PLAN_DAYS} label="Days" format={(v) => `${v} day${v === 1 ? '' : 's'}`} />
          <SwitchRow label="Save as a template" hint="Templates are reusable plans you duplicate or apply again later." value={template} onChange={setTemplate} />
        </Stack>
      </Sheet>
    </Screen>
  );
}
