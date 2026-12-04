import { router } from 'expo-router';
import { useState } from 'react';

import { ageFromBirthDate, formatDay, today } from '@/core/dates';
import { projectGoal } from '@/core/nutrition/adaptive';
import { ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { explainPlan } from '@/core/nutrition/explain';
import { formatKcal } from '@/core/nutrition/servings';
import { calorieTarget, defaultStrategyForGoal, macroKcal, macroTargets, MIN_KCAL, STRATEGY_LABELS, trainingRestSplit, type CalorieStrategy, type MacroTargets } from '@/core/nutrition/targets';
import { displayWeight, fromKg } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { latestTdeeEstimate } from '@/db/repos/nutrition';
import { getActiveGoal, updateGoal } from '@/db/repos/settings';
import { Explanation, KeyValue, Notice } from '@/features/nutrition/components';
import { nutritionNav } from '@/features/nutrition/nav';
import { computePlan, currentTargetSet, saveTargetSet, type MacroSet, type TargetRow } from '@/features/nutrition/plan';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { NumberField, OptionList, Segmented, Stepper, SwitchRow, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const STRATEGIES = Object.keys(STRATEGY_LABELS) as CalorieStrategy[];
const MIN_SETTABLE_KCAL = 1000;
const MAX_SETTABLE_KCAL = 7000;
const SOURCE_LABEL: Record<TargetRow['source'], string> = { calculated: 'Calculated', adaptive: 'Adjusted by check-in', manual: 'Set manually', coach: 'From your coach' };

const asSet = (t: Pick<MacroTargets, keyof MacroSet>): MacroSet => ({ kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), fiber: Math.round(t.fiber) });
const pct = (g: number, kcalPerG: number, kcal: number) => (kcal > 0 ? Math.round(((g * kcalPerG) / kcal) * 100) : 0);
const signed = (v: number, digits = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;

export default function TargetsScreen() {
  const prefs = usePrefs();
  const profile = useProfile();
  const [goal] = useState(getActiveGoal);
  const [weightKg] = useState(() => latestWeightKg());
  const [bodyFat] = useState(() => latestBodyFat());
  const [adaptive] = useState(latestTdeeEstimate);
  const [set] = useState(() => currentTargetSet());
  const goalType = goal?.type ?? 'maintenance';
  const trainingDays = profile.training_days.length;
  const canSplit = trainingDays > 0 && trainingDays < 7;

  const [strategy, setStrategy] = useState<CalorieStrategy>(goal?.calorie_strategy ?? defaultStrategyForGoal(goalType));
  const [customAdjust, setCustomAdjust] = useState<number>(goal?.custom_adjust_kcal ?? -300);
  const [basis, setBasis] = useState<'formula' | 'adaptive'>(adaptive ? 'adaptive' : 'formula');

  /** Recommended calories + macros for a strategy/basis (null without enough profile data). */
  const recommend = (s: CalorieStrategy, adj: number, b: 'formula' | 'adaptive') => {
    const formula = weightKg ? computePlan({ profile, weightKg, bodyFatPct: bodyFat, goal: goalType, strategy: s, customAdjust: adj }) : null;
    const tdee = b === 'adaptive' && adaptive ? adaptive.tdee : (formula?.tdee.tdee ?? null);
    if (tdee == null || !weightKg) return { formula, tdee, ct: null, macros: null };
    const sex = profile.sex ?? 'male';
    const bmr = formula?.tdee.bmr ?? MIN_KCAL[sex];
    const ct = calorieTarget({ tdee, bmr, sex, weightKg, strategy: s, customAdjust: adj });
    const macros = profile.height_cm ? macroTargets({ kcal: ct.kcal, weightKg, heightCm: profile.height_cm, goal: goalType, bodyFatPct: bodyFat }) : null;
    return { formula, tdee, ct, macros };
  };

  const rec = recommend(strategy, customAdjust, basis);
  const fallback: MacroSet = { kcal: 2000, protein: 120, carbs: 230, fat: 65, fiber: 28 };
  const [macros, setMacros] = useState<MacroSet>(() => (set.all ? asSet(set.all) : rec.macros ? asSet(rec.macros) : rec.ct ? { ...fallback, kcal: rec.ct.kcal } : fallback));
  const [manual, setManual] = useState(set.all ? set.all.source === 'manual' : !rec.macros);
  const [mode, setMode] = useState<'g' | 'pct'>('g');
  const [splitOn, setSplitOn] = useState(set.split && canSplit);
  const [shift, setShift] = useState(() => {
    if (!set.split || !set.training || !set.rest || !canSplit) return 200;
    const s = ((set.training.kcal - set.rest.kcal) * (7 - trainingDays)) / 7;
    return Math.max(0, Math.min(600, Math.round(s / 50) * 50));
  });

  const applyRecommendation = (s: CalorieStrategy, adj: number, b: 'formula' | 'adaptive') => {
    const r = recommend(s, adj, b);
    if (r.macros) setMacros(asSet(r.macros));
    else if (r.ct) setMacros((m) => fitCarbs({ ...m, kcal: r.ct!.kcal }));
    setManual(false);
  };

  const changeStrategy = (s: CalorieStrategy) => {
    setStrategy(s);
    if (!manual) applyRecommendation(s, customAdjust, basis);
  };

  const edit = (patch: Partial<MacroSet>) => {
    setMacros((m) => ({ ...m, ...patch }));
    setManual(true);
  };

  const editPct = (key: 'protein' | 'carbs' | 'fat', value: number | null) => {
    const per = key === 'fat' ? 9 : 4;
    edit({ [key]: Math.round((((value ?? 0) / 100) * macros.kcal) / per) });
  };

  const editKcal = (kcal: number | null) => {
    const k = kcal ?? 0;
    if (mode === 'pct' && macros.kcal > 0 && k > 0) {
      const f = k / macros.kcal;
      edit({ kcal: k, protein: Math.round(macros.protein * f), carbs: Math.round(macros.carbs * f), fat: Math.round(macros.fat * f), fiber: Math.round((k / 1000) * 14) });
    } else edit({ kcal: k });
  };

  const sum = macroKcal(macros.protein, macros.carbs, macros.fat);
  const mismatch = macros.kcal > 0 && Math.abs(sum - macros.kcal) > Math.max(50, macros.kcal * 0.05);
  const pctSum = pct(macros.protein, 4, macros.kcal) + pct(macros.carbs, 4, macros.kcal) + pct(macros.fat, 9, macros.kcal);
  const sex = profile.sex ?? 'male';
  const floor = Math.max(MIN_KCAL[sex], Math.round(rec.formula?.tdee.bmr ?? 0));
  // Rest days never go below the floor (when the base target itself is above it).
  const split = splitOn && canSplit ? trainingRestSplit({ ...macros, notes: [] }, trainingDays, shift, macros.kcal >= floor ? floor : 0) : null;
  const splitLimited = !!split && split.shift < shift;

  const errors: string[] = [];
  if (macros.kcal < MIN_SETTABLE_KCAL) errors.push(`Forge doesn’t set targets below ${formatKcal(MIN_SETTABLE_KCAL)} kcal.`);
  if (macros.kcal > MAX_SETTABLE_KCAL) errors.push(`That’s above ${formatKcal(MAX_SETTABLE_KCAL)} kcal — check the number.`);
  const warnings: string[] = [...(rec.ct && !manual ? rec.ct.warnings : [])];
  if (macros.kcal >= MIN_SETTABLE_KCAL && macros.kcal < floor)
    warnings.push(`${formatKcal(macros.kcal)} kcal is below your estimated resting needs (${formatKcal(floor)} kcal). We don’t recommend eating this low without medical supervision.`);
  if (weightKg && macros.protein > 0 && macros.protein < weightKg * 0.8) warnings.push('Protein is below 0.8 g per kg of bodyweight, the commonly cited minimum for adults.');
  if (macros.kcal > 0 && macros.fat > 0 && (macros.fat * 9) / macros.kcal < 0.15) warnings.push('Fat is under 15% of calories — very low-fat targets are hard to sustain; 20–35% is a typical range.');
  if (split && split.rest.kcal < floor) warnings.push(`Rest-day calories (${formatKcal(split.rest.kcal)} kcal) fall below your estimated resting needs. Consider a smaller shift.`);

  const tdeeForProjection = rec.tdee;
  const kgPerWeek = tdeeForProjection ? ((macros.kcal - tdeeForProjection) * 7) / 7700 : null;
  const goalKg = goal?.target_weight_kg ?? null;
  const projection = weightKg && goalKg != null && kgPerWeek != null ? projectGoal(weightKg, goalKg, kgPerWeek, today()) : null;
  const u = prefs.unit_weight;

  const save = () => {
    if (errors.length) {
      toast(errors[0]);
      return;
    }
    const strip = (m: MacroTargets): MacroSet => asSet(m);
    saveTargetSet({
      base: asSet(macros),
      split: split ? { training: strip(split.training), rest: strip(split.rest) } : null,
      source: manual ? 'manual' : basis === 'adaptive' && adaptive ? 'adaptive' : 'calculated',
      tdee: rec.tdee,
      notes: warnings.join('\n') || null,
    });
    if (goal && (goal.calorie_strategy !== strategy || (strategy === 'custom' && goal.custom_adjust_kcal !== customAdjust))) {
      updateGoal(goal.id, { calorie_strategy: strategy, custom_adjust_kcal: strategy === 'custom' ? customAdjust : goal.custom_adjust_kcal });
    }
    haptic('success');
    toast('Targets saved');
    router.back();
  };

  const breakdown = rec.formula?.tdee;
  const explanation =
    rec.ct && weightKg && profile.sex && profile.height_cm && profile.birth_date
      ? explainPlan({
          sex: profile.sex,
          weightKg,
          heightCm: profile.height_cm,
          age: ageFromBirthDate(profile.birth_date),
          bodyFatPct: bodyFat,
          activity: profile.activity_level,
          avgSteps: profile.avg_steps,
          trainingDaysPerWeek: trainingDays,
          sessionMinutes: profile.session_minutes,
          goal: goalType,
          strategy,
          tdee: breakdown ?? null,
          calories: rec.ct,
          macros: rec.macros,
          adaptive: basis === 'adaptive' && adaptive ? { tdee: adaptive.tdee, confidence: adaptive.confidence } : null,
          weightUnit: u === 'lb' ? 'lb' : 'kg',
        })
      : [];

  return (
    <Screen back title="Targets" largeTitle={false} footer={<Button title="Save targets" full onPress={save} disabled={errors.length > 0} />}>
      {set.all && (
        <Card>
          <Stack gap={space.xs}>
            <Text variant="small" tone="muted">
              {`Current · ${SOURCE_LABEL[set.all.source]} · since ${formatDay(set.all.effective_from)}`}
            </Text>
            <Text variant="h2" tabular>
              {`${formatKcal(set.all.kcal)} kcal · P ${set.all.protein} · C ${set.all.carbs} · F ${set.all.fat} g`}
            </Text>
            {set.split && set.training && set.rest && (
              <Text variant="small" tone="muted" tabular>
                {`Training ${formatKcal(set.training.kcal)} · Rest ${formatKcal(set.rest.kcal)} kcal`}
              </Text>
            )}
          </Stack>
        </Card>
      )}

      <Section title="Estimated maintenance" hint="Calories you burn on an average day (TDEE). This is an estimate — the weekly check-in refines it from your logging and weigh-ins.">
        {breakdown ? (
          <Card>
            <KeyValue label="Resting (BMR)" hint={breakdown.bmrMethod === 'katch_mcardle' ? 'Katch–McArdle (uses body fat)' : 'Mifflin–St Jeor'} value={`${formatKcal(breakdown.bmr)} kcal`} />
            <KeyValue label="Daily life" hint={ACTIVITY_LABELS[profile.activity_level].label} value={`+${formatKcal(breakdown.lifestyle)} kcal`} />
            <KeyValue label="Steps" hint={profile.avg_steps ? `${profile.avg_steps.toLocaleString('en-US')} a day` : 'Typical for your activity level'} value={`+${formatKcal(breakdown.steps)} kcal`} />
            <KeyValue label="Training" hint={`${trainingDays} session${trainingDays === 1 ? '' : 's'} a week × ${profile.session_minutes} min`} value={`+${formatKcal(breakdown.training)} kcal`} />
            <KeyValue label="Estimated TDEE" value={`${formatKcal(breakdown.tdee)} kcal`} strong />
          </Card>
        ) : (
          <Notice tone="info">Add your sex, age, height and a weigh-in to get a calculated estimate. You can still set targets manually below.</Notice>
        )}
        {adaptive && (
          <Card>
            <KeyValue label="From your check-ins" hint={`Updated ${formatDay(adaptive.date)} · ${Math.round(adaptive.confidence * 100)}% confidence`} value={`${formatKcal(adaptive.tdee)} kcal`} strong />
          </Card>
        )}
        {adaptive && breakdown && (
          <Segmented
            options={[
              { value: 'adaptive', label: 'Use check-in estimate' },
              { value: 'formula', label: 'Use formula' },
            ]}
            value={basis}
            onChange={(b) => {
              setBasis(b);
              if (!manual) applyRecommendation(strategy, customAdjust, b);
            }}
            size="sm"
          />
        )}
        <Group>
          <ListRow icon="person-outline" title="Edit profile & goal" subtitle="Age, height, activity, training days, goal weight" onPress={() => router.push('/settings/goals')} />
        </Group>
      </Section>

      <Section title="Goal">
        <OptionList options={STRATEGIES.map((s) => ({ value: s, label: STRATEGY_LABELS[s].label, hint: STRATEGY_LABELS[s].hint }))} value={strategy} onChange={changeStrategy} />
        {strategy === 'custom' && (
          <Row justify="space-between">
            <Text variant="bodyStrong">Daily adjustment</Text>
            <Stepper
              value={customAdjust}
              step={50}
              min={-1000}
              max={500}
              label="Daily calorie adjustment"
              format={(v) => `${v > 0 ? '+' : ''}${v}`}
              onChange={(v) => {
                setCustomAdjust(v);
                if (!manual) applyRecommendation(strategy, v, basis);
              }}
            />
          </Row>
        )}
        {rec.ct && (
          <Text variant="small" tone="muted" tabular>
            {`Recommended: ${formatKcal(rec.ct.kcal)} kcal (${rec.ct.adjustment >= 0 ? '+' : '−'}${formatKcal(Math.abs(rec.ct.adjustment))} vs maintenance)`}
          </Text>
        )}
        <Explanation sections={explanation} title="How the recommendation was worked out" />
      </Section>

      <Section title="Daily targets" action={manual && (rec.macros || rec.ct) ? 'Use recommended' : undefined} onAction={() => applyRecommendation(strategy, customAdjust, basis)}>
        {manual && (
          <Text variant="caption" tone="muted">
            Manual override — your numbers are used as entered.
          </Text>
        )}
        <NumberField label="Calories" value={macros.kcal} onChangeValue={editKcal} suffix="kcal" decimals={0} allowEmpty={false} />
        <Segmented
          options={[
            { value: 'g', label: 'Grams' },
            { value: 'pct', label: '% of calories' },
          ]}
          value={mode}
          onChange={setMode}
          size="sm"
        />
        {mode === 'g' ? (
          <Row gap={space.sm} align="flex-start">
            <NumberField
              label="Protein"
              value={macros.protein}
              onChangeValue={(v) => edit({ protein: v ?? 0 })}
              suffix="g"
              decimals={0}
              allowEmpty={false}
              containerStyle={{ flex: 1 }}
              hint={`${pct(macros.protein, 4, macros.kcal)}%`}
            />
            <NumberField
              label="Carbs"
              value={macros.carbs}
              onChangeValue={(v) => edit({ carbs: v ?? 0 })}
              suffix="g"
              decimals={0}
              allowEmpty={false}
              containerStyle={{ flex: 1 }}
              hint={`${pct(macros.carbs, 4, macros.kcal)}%`}
            />
            <NumberField label="Fat" value={macros.fat} onChangeValue={(v) => edit({ fat: v ?? 0 })} suffix="g" decimals={0} allowEmpty={false} containerStyle={{ flex: 1 }} hint={`${pct(macros.fat, 9, macros.kcal)}%`} />
          </Row>
        ) : (
          <Row gap={space.sm} align="flex-start">
            <NumberField
              label="Protein"
              value={pct(macros.protein, 4, macros.kcal)}
              onChangeValue={(v) => editPct('protein', v)}
              suffix="%"
              decimals={0}
              allowEmpty={false}
              containerStyle={{ flex: 1 }}
              hint={`${macros.protein} g`}
            />
            <NumberField
              label="Carbs"
              value={pct(macros.carbs, 4, macros.kcal)}
              onChangeValue={(v) => editPct('carbs', v)}
              suffix="%"
              decimals={0}
              allowEmpty={false}
              containerStyle={{ flex: 1 }}
              hint={`${macros.carbs} g`}
            />
            <NumberField label="Fat" value={pct(macros.fat, 9, macros.kcal)} onChangeValue={(v) => editPct('fat', v)} suffix="%" decimals={0} allowEmpty={false} containerStyle={{ flex: 1 }} hint={`${macros.fat} g`} />
          </Row>
        )}
        <NumberField label="Fiber" value={macros.fiber} onChangeValue={(v) => edit({ fiber: v ?? 0 })} suffix="g" decimals={0} allowEmpty={false} hint="About 14 g per 1,000 kcal is a common guideline." />
        {mode === 'pct' && Math.abs(pctSum - 100) > 2 && <Notice tone="warning">{`Percentages add up to ${pctSum}%. Adjust them to total 100%.`}</Notice>}
        {mismatch && (
          <Stack gap={space.sm}>
            <Notice tone="warning">{`Protein, carbs and fat add up to ${formatKcal(sum)} kcal, not ${formatKcal(macros.kcal)}.`}</Notice>
            <Button title="Fit carbs to calories" size="sm" variant="secondary" style={{ alignSelf: 'flex-start' }} onPress={() => edit(fitCarbs(macros))} />
          </Stack>
        )}
      </Section>

      <Section title="Training & rest days" hint="Eat a little more on training days and less on rest days. The weekly average stays the same.">
        {canSplit ? (
          <>
            <Group>
              <SwitchRow
                label="Different targets on training days"
                hint={`Training days are days you log a workout or your schedule plans one; otherwise your profile’s ${trainingDays} training weekday${trainingDays === 1 ? '' : 's'}.`}
                value={splitOn}
                onChange={setSplitOn}
              />
            </Group>
            {split && (
              <Card>
                <Stack gap={space.sm}>
                  <Row justify="space-between">
                    <Text variant="bodyStrong">Shift to training days</Text>
                    <Stepper value={shift} step={50} min={50} max={600} label="Calories shifted to training days" format={(v) => `${v}`} onChange={setShift} />
                  </Row>
                  <KeyValue label="Training days" value={`${formatKcal(split.training.kcal)} kcal · C ${split.training.carbs} g`} />
                  <KeyValue label="Rest days" value={`${formatKcal(split.rest.kcal)} kcal · C ${split.rest.carbs} g`} />
                  {splitLimited && (
                    <Text variant="caption" tone="muted">
                      {`Shift limited to ${split.shift} kcal so rest days stay at or above ${formatKcal(floor)} kcal, the lowest target Forge suggests for you.`}
                    </Text>
                  )}
                  <Text variant="caption" tone="faint">
                    {`The difference comes from carbs; protein and fat stay the same every day. Weekly average: (${formatKcal(split.training.kcal)} × ${trainingDays} + ${formatKcal(split.rest.kcal)} × ${7 - trainingDays}) ÷ 7 ≈ ${formatKcal(Math.round((split.training.kcal * trainingDays + split.rest.kcal * (7 - trainingDays)) / 7))} kcal.`}
                  </Text>
                </Stack>
              </Card>
            )}
          </>
        ) : (
          <Text variant="small" tone="muted">
            {trainingDays === 0 ? 'Choose your training days in your profile to use a training/rest split.' : 'You train every day, so a split isn’t needed.'}
          </Text>
        )}
      </Section>

      {(kgPerWeek != null || projection) && (
        <Section title="Projection" hint="A rough estimate at 7,700 kcal per kg. Real progress varies week to week.">
          <Card>
            {kgPerWeek != null && <KeyValue label="Expected change" value={Math.abs(kgPerWeek) < 0.02 ? 'About stable' : `≈ ${signed(fromKg(kgPerWeek, u))} ${u}/week`} />}
            {projection && goalKg != null && <KeyValue label={`Goal ${displayWeight(goalKg, u, 1)}`} value={`${formatDay(projection.earliest)} – ${formatDay(projection.latest)}`} hint="Estimated range" />}
          </Card>
        </Section>
      )}

      {warnings.map((w) => (
        <Notice key={w} tone="warning">
          {w}
        </Notice>
      ))}
      {errors.map((e) => (
        <Notice key={e} tone="danger">
          {e}
        </Notice>
      ))}

      <Group>
        <ListRow icon="pulse-outline" title="Weekly check-in" subtitle="Adjust targets from your real progress" onPress={nutritionNav.checkin} />
      </Group>
      <Text variant="caption" tone="faint">
        All numbers here are estimates from standard formulas, not medical advice. If you are pregnant, breastfeeding, managing a medical condition or have a history of disordered eating, talk to a healthcare
        professional before changing how you eat.
      </Text>
    </Screen>
  );
}

/** Sets carbs so protein/carbs/fat add up to the calorie target. */
function fitCarbs(m: MacroSet): MacroSet {
  return { ...m, carbs: Math.max(0, Math.round((m.kcal - m.protein * 4 - m.fat * 9) / 4)) };
}
