import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { ageFromBirthDate, birthDateFromAge, today, WEEKDAY_SHORT } from '@/core/dates';
import { ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { defaultStrategyForGoal, STRATEGY_LABELS, type CalorieStrategy } from '@/core/nutrition/targets';
import { ACTIVITY_LEVELS, FITNESS_GOAL_LABELS, FITNESS_GOALS, type ActivityLevel, type Experience, type FitnessGoal, type Sex } from '@/core/types';
import { CM_PER_IN, fromKg, toKg, trimNumber } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { getActiveGoal, getProfile, setGoal, updateGoal, updateProfile, type Profile } from '@/db/repos/settings';
import { applyPlan, computePlan } from '@/features/nutrition/plan';
import { ALLERGENS, DIETS, EQUIPMENT_ACCESS, EXPERIENCE_OPTIONS } from '@/features/profile/options';
import { TimeInput } from '@/features/settings/TimeInput';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, NumberField, OptionList, Segmented, TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function Goals() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const imperial = prefs.unit_length === 'in';
  const [saved] = useState<Profile>(() => getProfile());
  const [p, setP] = useState<Profile>(saved);
  const initialGoal = useMemo(() => getActiveGoal(), []);
  const [goal, setGoalType] = useState<FitnessGoal>(initialGoal?.type ?? 'general_health');
  const [strategy, setStrategy] = useState<CalorieStrategy>(initialGoal?.calorie_strategy ?? defaultStrategyForGoal(initialGoal?.type ?? 'general_health'));
  const [adjust, setAdjust] = useState<number | null>(initialGoal?.custom_adjust_kcal ?? null);
  const [target, setTarget] = useState<number | null>(initialGoal?.target_weight_kg ? Number(trimNumber(fromKg(initialGoal.target_weight_kg, u), 1)) : null);
  const [age, setAge] = useState<number | null>(p.birth_date ? ageFromBirthDate(p.birth_date) : null);
  // Round to whole inches first so 5 ft 11.6 in shows as 6 ft 0 in, never "5 ft 12 in".
  const [ft0, inch0] = useState(() => (p.height_cm ? [Math.floor(Math.round(p.height_cm / CM_PER_IN) / 12), Math.round(p.height_cm / CM_PER_IN) % 12] : [null, null]))[0];
  const [ft, setFt] = useState<number | null>(ft0);
  const [inch, setInch] = useState<number | null>(inch0);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'training_days' | 'equipment_access' | 'diet_prefs' | 'allergies', v: never) =>
    setP((x) => ({ ...x, [k]: (x[k] as unknown[]).includes(v) ? (x[k] as unknown[]).filter((y) => y !== v) : [...(x[k] as unknown[]), v] }));

  const weightKg = latestWeightKg();
  // Untouched ft/in keep the exact saved height (no rounding drift each time the screen is saved).
  const heightCm = imperial ? (ft === ft0 && inch === inch0 ? saved.height_cm : ft != null || inch != null ? ((ft ?? 0) * 12 + (inch ?? 0)) * CM_PER_IN : null) : p.height_cm;
  const draft: Profile = { ...p, height_cm: heightCm, birth_date: age ? (p.birth_date && ageFromBirthDate(p.birth_date) === age ? p.birth_date : birthDateFromAge(age)) : p.birth_date };
  const plan = weightKg ? computePlan({ profile: draft, weightKg, bodyFatPct: latestBodyFat(), goal, strategy, customAdjust: strategy === 'custom' ? adjust : null }) : null;

  const targetKgNow = target != null ? toKg(target, u) : null;
  const dirty =
    JSON.stringify({ ...p, height_cm: heightCm, birth_date: draft.birth_date }) !== JSON.stringify(saved) ||
    goal !== (initialGoal?.type ?? 'general_health') ||
    strategy !== (initialGoal?.calorie_strategy ?? defaultStrategyForGoal(initialGoal?.type ?? 'general_health')) ||
    (adjust ?? null) !== (initialGoal?.custom_adjust_kcal ?? null) ||
    Math.abs((targetKgNow ?? 0) - (initialGoal?.target_weight_kg ?? 0)) > 0.05;
  const leave = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your profile and goal edits haven’t been saved.', confirm: 'Discard', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  const save = (recalc: boolean) => {
    updateProfile(draft);
    const targetKg = target != null ? toKg(target, u) : null;
    if (!initialGoal || initialGoal.type !== goal)
      setGoal({
        type: goal,
        started_on: today(),
        start_weight_kg: weightKg,
        target_weight_kg: targetKg,
        target_body_fat: null,
        calorie_strategy: strategy,
        custom_adjust_kcal: strategy === 'custom' ? adjust : null,
        notes: null,
      });
    else updateGoal(initialGoal.id, { calorie_strategy: strategy, target_weight_kg: targetKg, custom_adjust_kcal: strategy === 'custom' ? adjust : null });
    if (recalc && plan) {
      applyPlan(plan, 'calculated');
      toast(`Targets updated: ${plan.calories.kcal.toLocaleString()} kcal`);
    } else toast('Saved');
    router.back();
  };

  return (
    <Screen
      back
      onBack={() => void leave()}
      title="Profile & goal"
      footer={
        <Row gap={space.sm}>
          <Button title="Save" variant="secondary" onPress={() => save(false)} style={{ flex: 1 }} accessibilityLabel="Save without changing nutrition targets" />
          <Button title="Update targets" disabled={!plan} onPress={() => save(true)} style={{ flex: 1.5 }} accessibilityLabel="Save and update nutrition targets" />
        </Row>
      }
    >
      <Section title="About you">
        <TextField label="Name" value={p.display_name ?? ''} onChangeText={(v) => set('display_name', v || null)} />
        <Segmented
          options={[
            { value: 'male', label: 'Male' },
            { value: 'female', label: 'Female' },
          ]}
          value={(p.sex ?? '') as Sex}
          onChange={(v) => set('sex', v)}
        />
        <Text variant="caption" tone="faint">
          Used only for energy-expenditure equations.
        </Text>
        <Row gap={space.sm}>
          <NumberField containerStyle={{ flex: 1 }} label="Age" value={age} onChangeValue={setAge} decimals={0} />
          {imperial ? (
            <>
              <NumberField containerStyle={{ flex: 1 }} label="Height (ft)" value={ft} onChangeValue={setFt} decimals={0} />
              <NumberField containerStyle={{ flex: 1 }} label="(in)" value={inch} onChangeValue={setInch} decimals={0} />
            </>
          ) : (
            <NumberField containerStyle={{ flex: 2 }} label="Height (cm)" value={p.height_cm} onChangeValue={(v) => set('height_cm', v)} decimals={1} />
          )}
        </Row>
        <Text variant="caption" tone="faint">
          Log body weight and body fat from Health → Body so your history stays intact.
        </Text>
      </Section>

      <Section title="Goal">
        <OptionList
          options={FITNESS_GOALS.map((g) => ({ value: g, label: FITNESS_GOAL_LABELS[g] }))}
          value={goal}
          onChange={(v) => (setGoalType(v as FitnessGoal), setStrategy(defaultStrategyForGoal(v as FitnessGoal)))}
        />
        <NumberField label={`Target weight (${u}, optional)`} value={target} onChangeValue={setTarget} />
        <Text variant="smallStrong">Pace</Text>
        <Row gap={space.xs} wrap>
          {(Object.keys(STRATEGY_LABELS) as CalorieStrategy[]).map((k) => (
            <Chip key={k} label={STRATEGY_LABELS[k].label} selected={strategy === k} onPress={() => setStrategy(k)} />
          ))}
        </Row>
        <Text variant="caption" tone="faint">
          {STRATEGY_LABELS[strategy].hint}
        </Text>
        {strategy === 'custom' && <NumberField label="Adjustment from maintenance (kcal/day, − for deficit)" value={adjust} onChangeValue={setAdjust} decimals={0} />}
      </Section>

      <Section title="Activity & training">
        <OptionList
          options={ACTIVITY_LEVELS.map((a) => ({ value: a, label: ACTIVITY_LABELS[a].label, hint: ACTIVITY_LABELS[a].hint }))}
          value={p.activity_level}
          onChange={(v) => set('activity_level', v as ActivityLevel)}
        />
        <NumberField
          label="Average daily steps (optional)"
          hint="Used for the energy estimate when no step data is synced."
          value={p.avg_steps}
          onChangeValue={(v) => set('avg_steps', v)}
          decimals={0}
          keyboardType="number-pad"
        />
        <OptionList options={EXPERIENCE_OPTIONS.map((e) => ({ value: e.value, label: e.label, hint: e.hint }))} value={p.experience} onChange={(v) => set('experience', v as Experience)} />
        <Text variant="smallStrong">Training days</Text>
        <Row gap={space.xs} wrap>
          {WEEKDAY_SHORT.map((d, i) => (
            <Chip key={d} label={d} selected={p.training_days.includes(i)} onPress={() => toggle('training_days', i as never)} />
          ))}
        </Row>
        <NumberField label="Typical session (minutes)" value={p.session_minutes} onChangeValue={(v) => set('session_minutes', v ?? 60)} decimals={0} />
        <Text variant="smallStrong">Equipment access</Text>
        <Row gap={space.xs} wrap>
          {EQUIPMENT_ACCESS.map((e) => (
            <Chip key={e.value} label={e.label} selected={p.equipment_access.includes(e.value)} onPress={() => toggle('equipment_access', e.value as never)} />
          ))}
        </Row>
        <TextField
          label="Injuries or limitations"
          value={p.injuries ?? ''}
          onChangeText={(v) => set('injuries', v || null)}
          multiline
          hint="Shared with the AI assistant only if you allow profile access. Not medical advice."
        />
      </Section>

      <Section title="Food">
        <Row gap={space.xs} wrap>
          {DIETS.map((d) => (
            <Chip key={d} label={d} selected={p.diet_prefs.includes(d)} onPress={() => toggle('diet_prefs', d as never)} />
          ))}
        </Row>
        <Text variant="smallStrong">Allergies</Text>
        <Row gap={space.xs} wrap>
          {ALLERGENS.map((a) => (
            <Chip key={a} label={a} selected={p.allergies.includes(a)} onPress={() => toggle('allergies', a as never)} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          {'Forge warns you when a food’s data or name suggests one of these. It can’t confirm a food is free of them — always check the label.'}
        </Text>
      </Section>

      <Section title="Sleep schedule">
        <Row gap={space.sm} align="flex-start">
          <TimeInput label="Bedtime" value={p.sleep_bedtime ?? '23:00'} onChange={(v) => set('sleep_bedtime', v)} />
          <TimeInput label="Wake" value={p.sleep_wake ?? '07:00'} onChange={(v) => set('sleep_wake', v)} />
        </Row>
        {!p.sleep_bedtime && !p.sleep_wake && (
          <Text variant="caption" tone="faint">
            Not set yet — 23:00 to 07:00 is shown as a starting point and saved only if you change it.
          </Text>
        )}
      </Section>

      {plan ? (
        <Card>
          <Stack gap={space.xs}>
            <Text variant="overline" tone="muted">
              Estimated targets with these settings
            </Text>
            <Text variant="h2" tabular>
              {plan.calories.kcal.toLocaleString()} kcal
            </Text>
            <Text variant="small" tone="muted" tabular>
              P {plan.macros.protein} g · C {plan.macros.carbs} g · F {plan.macros.fat} g · TDEE ≈ {Math.round(plan.tdee.tdee).toLocaleString()}
            </Text>
            {plan.calories.warnings.map((w) => (
              <Text key={w} variant="caption" tone="warning">
                {w}
              </Text>
            ))}
            <Text variant="caption" tone="faint">
              Estimates from standard equations. “Update targets” saves and applies them to Nutrition; adaptive check-ins refine them from your real intake and weight trend.
            </Text>
          </Stack>
        </Card>
      ) : (
        <Text variant="small" tone="muted">
          Add age, height and a weigh-in to calculate targets.
        </Text>
      )}

      <Button title="Redo full setup" variant="ghost" onPress={() => router.push('/onboarding')} />
    </Screen>
  );
}
