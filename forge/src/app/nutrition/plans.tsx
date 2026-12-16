import { router } from 'expo-router';
import { useState } from 'react';

import { formatMoney, PROTEIN_LABELS } from '@/core/nutrition/plannerPrefs';
import { formatKcal } from '@/core/nutrition/servings';
import { createPlan, listPlans, MAX_PLAN_DAYS } from '@/db/repos/nutrition';
import { listPantry } from '@/db/repos/nutrition/pantry';
import { getPlannerPrefs, hasPlannerPrefs } from '@/db/repos/nutrition/planner';
import { listLatestPrices } from '@/db/repos/nutrition/prices';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { HeroCard, IconTile } from '@/ui/components';
import { Segmented, Sheet, Stepper, SwitchRow, TextField } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const PRESETS = [
  { value: '1', label: '1 day' },
  { value: '7', label: '1 week' },
  { value: '14', label: '2 weeks' },
] as const;

/** "3 meals + 1 snack · for 2 · €80 a week · chicken, fish". */
function prefsSummary(): string {
  const p = getPlannerPrefs();
  const bits = [`${p.mealsPerDay} meal${p.mealsPerDay === 1 ? '' : 's'}${p.snacks ? ` + ${p.snacks} snack${p.snacks === 1 ? '' : 's'}` : ''} a day`];
  if (p.people > 1) bits.push(`for ${p.people}`);
  if (p.budget) bits.push(`${formatMoney(p.budget.amount, p.currency)} a ${p.budget.per}`);
  if (p.maxMinutes) bits.push(`≤ ${p.maxMinutes} min`);
  if (p.leftovers) bits.push('leftovers');
  if (p.proteins.length) bits.push(p.proteins.map((x) => PROTEIN_LABELS[x].toLowerCase()).join(', '));
  return bits.join(' · ');
}

export default function PlansScreen() {
  const plans = useLive(listPlans, [], ['meal_plans', 'meal_plan_items', 'recipes', 'foods']);
  const summary = useLive(() => (hasPlannerPrefs() ? prefsSummary() : null), [], ['preferences']);
  const kitchen = useLive(() => ({ pantry: listPantry().length, prices: listLatestPrices().length }), [], ['pantry_items', 'food_prices']);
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

  // First time: a few optional preferences, then the plan. After that, straight to the plan.
  const planMy = (d: 1 | 7) => {
    if (!hasPlannerPrefs()) router.push({ pathname: '/nutrition/plan/preferences', params: { next: 'generate' } });
    else router.push({ pathname: '/nutrition/plan/generate', params: { days: String(d) } });
  };

  const row = (p: (typeof plans)[number]) => (
    <ListRow
      key={p.id}
      icon={p.isTemplate ? 'albums-outline' : p.generated ? 'sparkles-outline' : 'calendar-outline'}
      title={p.name}
      subtitle={`${p.days} day${p.days === 1 ? '' : 's'}${p.people > 1 ? ` · for ${p.people}` : ''} · ${p.itemCount ? `avg ${formatKcal(p.avgKcal)} kcal a day` : 'Empty'}`}
      onPress={() => nutritionNav.plan(p.id)}
    />
  );

  return (
    <Screen back title="Meal plans" right={<IconButton name="add" label="New empty plan" onPress={() => setCreating(true)} />}>
      <HeroCard>
        <Row gap={space.md} align="flex-start">
          <IconTile icon="sparkles" size={44} iconSize={22} />
          <Stack gap={2} style={{ flex: 1 }}>
            <Text variant="h2">Plan my week</Text>
            <Text variant="small" tone="muted">
              Meals from your own recipes, sized to your targets. Swap anything, then get a shopping list with what it costs.
            </Text>
          </Stack>
        </Row>
        <Row gap={space.sm}>
          <Button title="Plan my week" icon="sparkles" style={{ flex: 1 }} onPress={() => planMy(7)} />
          <Button title="Plan a day" variant="secondary" style={{ flex: 1 }} onPress={() => planMy(1)} />
        </Row>
        {summary ? (
          <Row gap={space.sm}>
            <Text variant="caption" tone="muted" style={{ flex: 1 }} numberOfLines={2}>
              {summary}
            </Text>
            <Button title="Preferences" size="sm" variant="ghost" icon="options-outline" onPress={() => router.push('/nutrition/plan/preferences')} />
          </Row>
        ) : (
          <Text variant="caption" tone="faint">
            Optional and separate from logging: nothing is logged until you log a planned day.
          </Text>
        )}
      </HeroCard>

      {templates.length > 0 && (
        <Section title="Templates">
          <Group>{templates.map(row)}</Group>
        </Section>
      )}
      {others.length > 0 && (
        <Section title="Your plans">
          <Group>{others.map(row)}</Group>
        </Section>
      )}

      <Section title="Kitchen">
        <Group>
          <ListRow icon="cart-outline" title="Shopping list" onPress={() => nutritionNav.grocery()} />
          <ListRow icon="file-tray-stacked-outline" title="Pantry" subtitle={kitchen.pantry ? `${kitchen.pantry} item${kitchen.pantry === 1 ? '' : 's'} at home` : 'What you already have at home'} onPress={() => router.push('/nutrition/pantry')} />
          <ListRow icon="pricetags-outline" title="Prices" subtitle={kitchen.prices ? `${kitchen.prices} remembered` : 'Prices you enter, for costs'} onPress={() => router.push('/nutrition/prices')} />
          <ListRow icon="restaurant-outline" title="Recipes" onPress={nutritionNav.recipes} />
        </Group>
      </Section>
      <Button title="New empty plan" variant="ghost" icon="add" onPress={() => setCreating(true)} />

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
