/**
 * Planner preferences: a short, skippable sheet of optional settings for "Plan my week".
 * Saved to `preferences.meal_planner_json`; diet and allergies are the profile's own lists
 * (shared with the rest of Nutrition), not a copy. Nothing here affects quick logging.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { COMMON_CURRENCIES, currencyForLocale, currencySymbol, MAX_PEOPLE, MAX_SNACKS, PROTEIN_LABELS, PROTEIN_PREFS, SKILLS, splitWords, type CookingSkill, type MealPlannerPrefs } from '@/core/nutrition/plannerPrefs';
import { getPlannerPrefs, updatePlannerPrefs } from '@/db/repos/nutrition/planner';
import { getProfile, updateProfile } from '@/db/repos/settings';
import { param } from '@/features/nutrition/nav';
import { ALLERGENS, DIETS } from '@/features/profile/options';
import { useProfile } from '@/hooks/usePrefs';
import { useLive } from '@/hooks/useLive';
import { NumberField, Segmented, Stepper, SwitchRow, TextField } from '@/ui/inputs';
import { Group, Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TIMES = [null, 15, 30, 45, 60] as const;
const SKILL_LABEL: Record<CookingSkill, string> = { beginner: 'Beginner', intermediate: 'Comfortable', advanced: 'Confident' };
const MEALS_LABEL = ['Dinner only', 'Lunch and dinner', 'Breakfast, lunch and dinner'];

function locale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

export default function PlannerPreferencesScreen() {
  const p = useLocalSearchParams<{ next?: string }>();
  const toGenerate = param(p.next) === 'generate';
  const prefs = useLive(getPlannerPrefs, [], ['preferences']);
  const profile = useProfile();
  const [exclude, setExclude] = useState(() => getPlannerPrefs().excludeWords.join(', '));
  const [dislikes, setDislikes] = useState(() => getPlannerPrefs().dislikes.join(', '));
  const [moreCurrencies, setMoreCurrencies] = useState(false);
  const { c } = useTheme();
  const [more, setMore] = useState(false);
  const set = (patch: Partial<MealPlannerPrefs>) => updatePlannerPrefs(patch);

  const toggleProfile = (key: 'diet_prefs' | 'allergies', v: string) => {
    const cur = getProfile()[key];
    updateProfile({ [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur.filter((x) => x !== 'No preference'), v] });
  };
  const toggle = <T,>(list: readonly T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const suggested = currencyForLocale(locale());
  const currencies = [...new Set([prefs.currency, suggested, ...COMMON_CURRENCIES].filter((x): x is string => !!x))];
  const shownCurrencies = moreCurrencies ? currencies : currencies.slice(0, 5);

  const moreCount = (prefs.proteins.length ? 1 : 0) + (prefs.dislikes.length ? 1 : 0) + (prefs.skill ? 1 : 0) + (prefs.batchPrepDays.length ? 1 : 0);

  const finish = () => {
    // Saving once marks the preferences as seen, so "Plan my week" goes straight to the plan next time.
    updatePlannerPrefs({ excludeWords: splitWords(exclude), dislikes: splitWords(dislikes) });
    if (toGenerate) router.replace('/nutrition/plan/generate');
    else if (router.canGoBack()) router.back();
    else router.replace('/nutrition/plan/generate');
  };

  return (
    <Screen
      back
      title="Planner preferences"
      subtitle="All optional. Skip anything you don’t care about."
      footer={<Button title={toGenerate ? 'Plan my week' : 'Done'} icon={toGenerate ? 'sparkles' : undefined} full onPress={finish} />}
      right={toGenerate ? <Button title="Skip" variant="ghost" size="sm" onPress={finish} /> : undefined}
    >
      <Section title="Meals">
        <Card>
          <Stack gap={space.sm}>
            <Stepper showLabel label="Meals a day" hint={MEALS_LABEL[prefs.mealsPerDay - 1]} value={prefs.mealsPerDay} min={1} max={3} onChange={(v) => set({ mealsPerDay: v })} />
            <Stepper showLabel label="Snacks a day" value={prefs.snacks} min={0} max={MAX_SNACKS} onChange={(v) => set({ snacks: v })} />
            <Stepper showLabel label="People" hint="Multiplies the shopping list" value={prefs.people} min={1} max={MAX_PEOPLE} onChange={(v) => set({ people: v })} />
          </Stack>
        </Card>
      </Section>

      <Section title="What you eat" hint="Shared with the rest of Nutrition.">
        <Stack gap={space.md}>
          <Row gap={space.xs} wrap>
            {DIETS.filter((d) => d !== 'No preference').map((d) => (
              <Chip key={d} label={d} selected={profile.diet_prefs.includes(d)} onPress={() => toggleProfile('diet_prefs', d)} />
            ))}
          </Row>
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              Allergies to leave out
            </Text>
            <Row gap={space.xs} wrap>
              {ALLERGENS.map((a) => (
                <Chip key={a} label={a} selected={profile.allergies.includes(a)} onPress={() => toggleProfile('allergies', a)} />
              ))}
            </Row>
          </Stack>
          <TextField
            label="Also leave out"
            placeholder="e.g. mushrooms, coriander"
            value={exclude}
            onChangeText={(t) => {
              setExclude(t);
              set({ excludeWords: splitWords(t) });
            }}
            maxLength={300}
          />
          <Text variant="caption" tone="muted">
            Meals are left out when an ingredient’s name or food data matches. It’s a filter, not a promise a meal is free of an allergen. Always read labels.
          </Text>
        </Stack>
      </Section>

      <Section title="Cooking">
        <Stack gap={space.md}>
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              Time per meal
            </Text>
            <Row gap={space.xs} wrap>
              {TIMES.map((t) => (
                <Chip key={String(t)} label={t == null ? 'Any' : `≤ ${t} min`} selected={prefs.maxMinutes === t} onPress={() => set({ maxMinutes: t })} />
              ))}
            </Row>
          </Stack>
          <Group>
            <SwitchRow
              label="Cook once, eat twice"
              hint={prefs.batchPrepDays.length ? 'Lunch is batch-cooked on your batch days and eaten for up to 3 days.' : 'Dinner’s leftovers become the next day’s lunch.'}
              value={prefs.leftovers}
              onChange={(v) => set({ leftovers: v })}
            />
            <SwitchRow label="Suggest basic meals" hint="Simple meals made from foods in Forge’s food data (USDA), for when your own recipes run short." value={prefs.useBasicFoods} onChange={(v) => set({ useBasicFoods: v })} />
          </Group>
        </Stack>
      </Section>

      <Section title="Budget" hint="Costs only come from prices you enter. Forge doesn’t look up shop prices.">
        <Stack gap={space.md}>
          <Row gap={space.xs} wrap>
            {shownCurrencies.map((cur) => (
              <Chip key={cur} label={`${currencySymbol(cur) && currencySymbol(cur) !== cur ? `${currencySymbol(cur)} ` : ''}${cur}`} selected={prefs.currency === cur} onPress={() => set({ currency: cur })} />
            ))}
            {!moreCurrencies && currencies.length > 5 && <Chip label="More" icon="chevron-down" onPress={() => setMoreCurrencies(true)} />}
          </Row>
          <Row gap={space.sm} align="flex-end">
            <NumberField
              label="Food budget"
              placeholder="No budget"
              value={prefs.budget?.amount ?? null}
              onChangeValue={(v) => set({ budget: v != null && v > 0 ? { amount: v, per: prefs.budget?.per ?? 'week' } : null })}
              containerStyle={{ flex: 1 }}
              suffix={currencySymbol(prefs.currency) || undefined}
            />
            <Segmented
              size="sm"
              accessibilityLabel="Budget period"
              options={[
                { value: 'week', label: 'a week' },
                { value: 'day', label: 'a day' },
              ]}
              value={prefs.budget?.per ?? 'week'}
              onChange={(per) => prefs.budget && set({ budget: { ...prefs.budget, per } })}
              style={{ width: 170, marginBottom: 2 }}
            />
          </Row>
        </Stack>
      </Section>

      <Pressable accessibilityRole="button" aria-expanded={more} onPress={() => setMore((v) => !v)} style={{ minHeight: 48, justifyContent: 'center', marginTop: space.sm }}>
        <Row gap={space.sm}>
          <Text variant="h2" style={{ flex: 1 }}>
            More preferences
          </Text>
          <Text variant="small" tone="muted">
            {moreCount ? `${moreCount} set` : 'Proteins, dislikes, skill'}
          </Text>
          <Icon name={more ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
        </Row>
      </Pressable>
      {more && (
        <Stack gap={space.md}>
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              Proteins you like
            </Text>
            <Row gap={space.xs} wrap>
              {PROTEIN_PREFS.map((x) => (
                <Chip key={x} label={PROTEIN_LABELS[x]} selected={prefs.proteins.includes(x)} onPress={() => set({ proteins: toggle(prefs.proteins, x) })} />
              ))}
            </Row>
          </Stack>
          <TextField
            label="Not keen on"
            placeholder="e.g. olives, liver"
            value={dislikes}
            onChangeText={(t) => {
              setDislikes(t);
              set({ dislikes: splitWords(t) });
            }}
            maxLength={300}
          />
          {prefs.leftovers && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong" tone="muted">
                Batch-cook lunch on
              </Text>
              <Row gap={space.xs} wrap>
                {WEEKDAY_SHORT.map((d, i) => (
                  <Chip key={d} label={d} selected={prefs.batchPrepDays.includes(i)} onPress={() => set({ batchPrepDays: toggle(prefs.batchPrepDays, i).sort((a, b) => a - b) })} />
                ))}
              </Row>
            </Stack>
          )}
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              Cooking skill
            </Text>
            <Row gap={space.xs} wrap>
              {SKILLS.map((sk) => (
                <Chip key={sk} label={SKILL_LABEL[sk]} selected={prefs.skill === sk} onPress={() => set({ skill: prefs.skill === sk ? null : sk })} />
              ))}
            </Row>
            <Text variant="caption" tone="faint">
              Kept for later: recipes don’t record how hard they are yet, so skill isn’t checked.
            </Text>
          </Stack>
        </Stack>
      )}
    </Screen>
  );
}
