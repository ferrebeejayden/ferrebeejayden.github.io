import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { ageFromBirthDate, birthDateFromAge, today, WEEKDAY_SHORT, weekdayOrder, type DayKey } from '@/core/dates';
import { hasGoal, NO_GOAL, suggestedStepGoal } from '@/core/health/goals';
import { OCCUPATION_ACTIVITY_LEVEL, roundKcal } from '@/core/nutrition/energy';
import { totalSessions } from '@/core/nutrition/forgeEstimate';
import { targetWeightIssue } from '@/core/nutrition/safety';
import { allGoals, normalizeGoals, type GoalSelection } from '@/core/nutrition/goals';
import { defaultStrategyForGoals, STRATEGY_LABELS, type CalorieStrategy } from '@/core/nutrition/targets';
import type { Experience, Sex } from '@/core/types';
import { CM_PER_IN } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { getActiveGoal, getProfile, setGoal, updateGoal, updatePreferences, updateProfile, type Profile } from '@/db/repos/settings';
import { WhatIfList } from '@/features/nutrition/editor';
import { CurrentActivityEditor } from '@/features/nutrition/forgeUi';
import { applyPlan, computePlan, currentActivityFor, explainComputedPlan, planWhatIfs } from '@/features/nutrition/plan';
import { ActivityLevelPicker, GoalNutritionNote, MethodPicker, TargetSummary, WorkDayPicker } from '@/features/nutrition/targetsUi';
import { WEIGHT_TARGET_GOALS } from '@/features/onboarding/form';
import { GoalPicker } from '@/features/onboarding/GoalPicker';
import { TargetFields } from '@/features/onboarding/TargetFields';
import { ALLERGENS, DIETS, EQUIPMENT_ACCESS, EXPERIENCE_OPTIONS } from '@/features/profile/options';
import { TimeInput } from '@/features/settings/TimeInput';
import { replayTutorial } from '@/features/tutorial/state';
import { usePrefs } from '@/hooks/usePrefs';
import { HeroCard, InfoButton } from '@/ui/components';
import { confirm, NumberField, OptionList, Segmented, Stepper, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

export default function Goals() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const imperial = prefs.unit_length === 'in';
  const [saved] = useState<Profile>(() => getProfile());
  const [p, setP] = useState<Profile>(saved);
  const initialGoal = useMemo(() => getActiveGoal(), []);
  const initialType = initialGoal?.type ?? 'general_health';
  const initialStrategy = initialGoal?.calorie_strategy ?? defaultStrategyForGoals([initialType, ...saved.secondary_goals]).strategy;
  const [selection, setSelection] = useState<GoalSelection>(() => normalizeGoals(initialType, saved.secondary_goals));
  const goal = selection.primary;
  const [strategy, setStrategy] = useState<CalorieStrategy>(initialStrategy);
  const [adjust, setAdjust] = useState<number | null>(initialGoal?.custom_adjust_kcal ?? null);
  const [targetKg, setTargetKg] = useState<number | null>(initialGoal?.target_weight_kg ?? null);
  const [targetDate, setTargetDate] = useState<DayKey | null>(initialGoal?.target_date ?? null);
  // The step goal is optional (core/health/goals): null = no goal, saved as 0. Saved only when changed.
  const savedStepGoal = hasGoal(prefs.step_goal) ? prefs.step_goal : null;
  const [stepGoal, setStepGoal] = useState<number | null>(savedStepGoal);
  const [age, setAge] = useState<number | null>(p.birth_date ? ageFromBirthDate(p.birth_date) : null);
  // Round to whole inches first so 5 ft 11.6 in shows as 6 ft 0 in, never "5 ft 12 in".
  const [ft0, inch0] = useState(() => (p.height_cm ? [Math.floor(Math.round(p.height_cm / CM_PER_IN) / 12), Math.round(p.height_cm / CM_PER_IN) % 12] : [null, null]))[0];
  const [ft, setFt] = useState<number | null>(ft0);
  const [inch, setInch] = useState<number | null>(inch0);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'training_days' | 'equipment_access' | 'diet_prefs' | 'allergies', v: never) =>
    setP((x) => ({ ...x, [k]: (x[k] as unknown[]).includes(v) ? (x[k] as unknown[]).filter((y) => y !== v) : [...(x[k] as unknown[]), v] }));

  const [weightKg] = useState(latestWeightKg);
  const [bodyFat] = useState(latestBodyFat);
  const weightGoal = WEIGHT_TARGET_GOALS.includes(goal);
  // Untouched ft/in keep the exact saved height (no rounding drift each time the screen is saved).
  const heightCm = imperial ? (ft === ft0 && inch === inch0 ? saved.height_cm : ft != null || inch != null ? ((ft ?? 0) * 12 + (inch ?? 0)) * CM_PER_IN : null) : p.height_cm;
  const draft: Profile = {
    ...p,
    height_cm: heightCm,
    birth_date: age ? (p.birth_date && ageFromBirthDate(p.birth_date) === age ? p.birth_date : birthDateFromAge(age)) : p.birth_date,
    secondary_goals: selection.secondary,
  };
  const planInput = weightKg
    ? { profile: draft, weightKg, bodyFatPct: bodyFat, goal, strategy, customAdjust: strategy === 'custom' ? adjust : null, maintenanceOverride: initialGoal?.maintenance_override_kcal }
    : null;
  const plan = planInput ? computePlan(planInput) : null;
  const sections = planInput && plan ? explainComputedPlan(planInput, plan, u === 'lb' ? 'lb' : 'kg') : [];
  // Shown rounded to 10 kcal; a what-if never changes targets.
  const whatIfs = (weightKg ? planWhatIfs(draft, weightKg, bodyFat, stepGoal) : []).map((w) => ({ ...w, tdee: roundKcal(w.tdee), delta: roundKcal(w.delta) }));
  // What the person does now (1.6, audit NC-2): never the planned days. null = not answered yet.
  const activityNow = currentActivityFor(draft);
  const sessionsNow = activityNow ? totalSessions(activityNow) : null;
  // An underweight target (or weight loss under 18) can't be newly set; a saved one only shows the note.
  const targetIssue = weightGoal ? targetWeightIssue({ targetKg, heightCm, age, currentKg: weightKg }) : null;
  const blockedTarget = !!targetIssue && Math.abs((targetKg ?? 0) - (initialGoal?.target_weight_kg ?? 0)) > 0.05;

  const goalFields = {
    target_weight_kg: weightGoal ? targetKg : null,
    target_date: weightGoal && targetKg != null ? targetDate : null,
    calorie_strategy: strategy,
    custom_adjust_kcal: strategy === 'custom' ? adjust : null,
    // A preferred pace only describes the adjustment it was chosen with.
    rate_pct_per_week: strategy === 'custom' && adjust === (initialGoal?.custom_adjust_kcal ?? null) ? (initialGoal?.rate_pct_per_week ?? null) : null,
  };
  const dirty =
    JSON.stringify(draft) !== JSON.stringify({ ...saved, secondary_goals: normalizeGoals(initialType, saved.secondary_goals).secondary }) ||
    goal !== initialType ||
    strategy !== initialStrategy ||
    (adjust ?? null) !== (initialGoal?.custom_adjust_kcal ?? null) ||
    Math.abs((targetKg ?? 0) - (initialGoal?.target_weight_kg ?? 0)) > 0.05 ||
    (targetDate ?? null) !== (initialGoal?.target_date ?? null) ||
    stepGoal !== savedStepGoal;
  const leave = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your profile and goal edits haven’t been saved.', confirm: 'Discard', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  const save = (recalc: boolean) => {
    updateProfile(draft);
    if (stepGoal !== savedStepGoal) updatePreferences({ step_goal: stepGoal ?? NO_GOAL });
    if (!initialGoal || initialGoal.type !== goal)
      setGoal({
        type: goal,
        started_on: today(),
        start_weight_kg: weightKg,
        target_body_fat: null,
        notes: null,
        maintenance_override_kcal: initialGoal?.maintenance_override_kcal ?? null,
        ...goalFields,
      });
    else updateGoal(initialGoal.id, goalFields);
    if (recalc && plan) {
      applyPlan(plan, 'calculated');
      toast(`Targets updated: ${plan.calories.kcal.toLocaleString('en-US')} kcal`);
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
          <Button title="Save" variant="secondary" disabled={blockedTarget} onPress={() => save(false)} style={{ flex: 1 }} accessibilityLabel="Save without changing nutrition targets" />
          <Button title="Update targets" disabled={!plan || blockedTarget} onPress={() => save(true)} style={{ flex: 1.5 }} accessibilityLabel="Save and update nutrition targets" />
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
            <NumberField containerStyle={{ flex: 2 }} label="Height (cm)" plausible="heightCm" value={p.height_cm} onChangeValue={(v) => set('height_cm', v)} decimals={1} />
          )}
        </Row>
        <Text variant="caption" tone="faint">
          Log body weight and body fat from Health → Body so your history stays intact.
        </Text>
      </Section>

      <Section title="Goals">
        <GoalPicker
          value={selection}
          onChange={(s, st) => {
            setSelection(s);
            if (st) setStrategy(st);
            else {
              // Follow the goals only when they now imply a different approach (a hand-picked one stays).
              const next = defaultStrategyForGoals(allGoals(s)).strategy;
              if (next !== defaultStrategyForGoals(allGoals(selection)).strategy) setStrategy(next);
            }
          }}
          afterPrimary={
            weightGoal ? (
              <TargetFields
                goal={goal}
                unit={u}
                heightCm={heightCm}
                age={age}
                currentKg={weightKg}
                targetKg={targetKg}
                targetDate={targetDate}
                onChange={(v) => {
                  setTargetKg(v.targetKg);
                  setTargetDate(v.targetKg == null ? null : v.targetDate);
                }}
              />
            ) : null
          }
        />
      </Section>

      <Section title="Calorie approach">
        <Row gap={space.xs} wrap>
          {(Object.keys(STRATEGY_LABELS) as CalorieStrategy[]).map((k) => (
            <Chip key={k} label={STRATEGY_LABELS[k].label} selected={strategy === k} onPress={() => setStrategy(k)} />
          ))}
        </Row>
        <Text variant="caption" tone="faint">
          {STRATEGY_LABELS[strategy].hint}
        </Text>
        {strategy === 'custom' && <NumberField label="Adjustment from maintenance (kcal/day, − for deficit)" value={adjust} onChangeValue={setAdjust} decimals={0} />}
        {plan && <GoalNutritionNote plan={plan} />}
        <Group>
          <ListRow icon="options-outline" title="Nutrition targets" subtitle="Maintenance, calorie target and macros" onPress={() => router.push('/nutrition/targets')} />
        </Group>
      </Section>

      <Section title="Right now" hint="Maintenance is estimated from what you do now, never from plans you haven’t started.">
        <WorkDayPicker
          value={p.occupation}
          onChange={(o) => setP((x) => ({ ...x, occupation: o, activity_level: OCCUPATION_ACTIVITY_LEVEL[o] }))}
        />
        <NumberField
          label="Average daily steps (optional)"
          hint="What you walk now. Used for the energy estimate when no step data is synced."
          value={p.avg_steps}
          onChangeValue={(v) => set('avg_steps', v)}
          decimals={0}
          keyboardType="number-pad"
        />
        <Stack gap={space.xs}>
          <Row gap={4}>
            <Text variant="smallStrong" style={{ flex: 1 }}>
              Training right now
            </Text>
            <InfoButton topic="current_vs_planned" size={16} />
          </Row>
          <CurrentActivityEditor value={activityNow} onChange={(a) => setP((x) => ({ ...x, current_activity: a, current_sessions_per_week: totalSessions(a) }))} />
        </Stack>
        {plan && (
          <Stack gap={space.md}>
            <MethodPicker value={plan.method} onChange={(m) => set('tdee_method', m)} />
            {plan.method === 'standard' && <ActivityLevelPicker estimate={plan.estimate.standard} onChange={(l) => set('standard_activity', l)} />}
          </Stack>
        )}
      </Section>

      <Section title="Plans">
        <Text variant="smallStrong">Training days</Text>
        <Row gap={space.xs} wrap>
          {weekdayOrder(prefs.week_start).map((i) => (
            <Chip key={i} label={WEEKDAY_SHORT[i]} selected={p.training_days.includes(i)} onPress={() => toggle('training_days', i as never)} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          {sessionsNow == null
            ? `${p.training_days.length} a week planned. Add how you train now above: until then maintenance counts no training and shows a wider range.`
            : sessionsNow === p.training_days.length
              ? `${p.training_days.length} a week planned, the same as you train now.`
              : `${p.training_days.length} a week planned, ${sessionsNow} now. Maintenance counts what you do now; the plan is a what-if below.`}
        </Text>
        <NumberField label="Typical session (minutes)" value={p.session_minutes} onChangeValue={(v) => set('session_minutes', v ?? 60)} decimals={0} />
        {stepGoal != null ? (
          <>
            <Stepper showLabel label="Daily step goal" hint="Counted in maintenance only once you walk it" value={stepGoal} step={500} min={2000} max={30000} format={(v) => v.toLocaleString('en-US')} onChange={setStepGoal} />
            <Button title="No step goal" size="sm" variant="ghost" onPress={() => setStepGoal(null)} accessibilityLabel="Remove the step goal: show counts only" />
          </>
        ) : (
          <Row justify="space-between" gap={space.sm} wrap>
            <View style={{ flexShrink: 1 }}>
              <Text variant="bodyStrong">Daily step goal</Text>
              <Text variant="small" tone="muted">
                None · optional. Steps still show; nothing counts as missed.
              </Text>
            </View>
            <Button title="Set a goal" size="sm" variant="tonal" onPress={() => setStepGoal(Math.max(2000, Math.min(30000, suggestedStepGoal(p.avg_steps))))} accessibilityLabel="Set a daily step goal" />
          </Row>
        )}
        {plan && <WhatIfList items={whatIfs} maintenance={plan.maintenance} />}
      </Section>

      <Section title="Training">
        <OptionList options={EXPERIENCE_OPTIONS.map((e) => ({ value: e.value, label: e.label, hint: e.hint }))} value={p.experience} onChange={(v) => set('experience', v as Experience)} />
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
        <Group>
          <ListRow icon="barbell-outline" title="Training preferences" subtitle="Style, sets, reps, equipment, priority muscles and schedule" onPress={() => router.push('/settings/training-prefs')} />
        </Group>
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

      {plan && weightKg ? (
        <HeroCard>
          <Text variant="overline" tone="muted">
            Estimated targets with these settings
          </Text>
          <TargetSummary plan={plan} weightKg={weightKg} unit={u} sections={sections} />
          {plan.calories.warnings.map((w) => (
            <Text key={w} variant="caption" tone="warning">
              {w}
            </Text>
          ))}
          <Text variant="caption" tone="faint">
            Estimates from standard equations. “Update targets” saves and applies them to Nutrition; “Save” keeps your current targets. Weekly check-ins can refine them from your real intake and weight trend.
          </Text>
        </HeroCard>
      ) : (
        <Text variant="small" tone="muted">
          Add age, height and a weigh-in to calculate targets.
        </Text>
      )}

      <Button title="Redo full setup" variant="ghost" onPress={() => router.push('/onboarding')} />
      <Button title="Show the app tour" icon="compass-outline" variant="ghost" onPress={replayTutorial} />
    </Screen>
  );
}
