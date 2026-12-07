import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, ageFromBirthDate, formatDay, today } from '@/core/dates';
import { projectGoal } from '@/core/nutrition/adaptive';
import { explainPlan } from '@/core/nutrition/explain';
import { formatKcal } from '@/core/nutrition/servings';
import {
  adjustmentForTarget,
  evaluateAdjustment,
  macroEnergy,
  macroIssues,
  maintenanceRange,
  MAX_MAINTENANCE,
  MIN_MAINTENANCE,
  rebalanceMacros,
  strategyForAdjustment,
  weeklyChange,
  type EnergyContext,
  type MaintenanceSource,
  type TargetIssue,
} from '@/core/nutrition/targetEditor';
import { calorieTarget, defaultStrategyForGoal, macroTargets, MIN_KCAL, STRATEGY_ADJUST, trainingRestSplit, type MacroTargets } from '@/core/nutrition/targets';
import { displayWeight } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { stepsSeries } from '@/db/repos/health/activity';
import { latestTdeeEstimate } from '@/db/repos/nutrition';
import { getActiveGoal, updateGoal, updateProfile } from '@/db/repos/settings';
import { Explanation, KeyValue, Notice } from '@/features/nutrition/components';
import { AdjustmentPicker, IssueList, MacroEditor, MacroSplitBar, MacroTile, MaintenanceBreakdown, MaintenanceSummary, weeklyLabel, WhatIfList } from '@/features/nutrition/editor';
import { nutritionNav } from '@/features/nutrition/nav';
import { computePlan, currentTargetSet, planWhatIfs, plannedSessionsPerWeek, saveTargetSet, type MacroSet, type TargetRow } from '@/features/nutrition/plan';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { HeroCard, InfoButton } from '@/ui/components';
import { confirm, NumberField, Segmented, Stepper, SwitchRow, toast } from '@/ui/inputs';
import { Group, ListRow, Screen, Section, Split } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const SOURCE_LABEL: Record<TargetRow['source'], string> = { calculated: 'Calculated', adaptive: 'Adjusted by check-in', manual: 'Set manually', coach: 'From your coach' };
const asSet = (t: Pick<MacroTargets, keyof MacroSet>): MacroSet => ({ kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), fiber: Math.round(t.fiber) });
const validMaintenance = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= MIN_MAINTENANCE && v <= MAX_MAINTENANCE;

/** Average steps over the last two weeks of synced data (null with fewer than 7 days). */
function recentSteps(): number | null {
  try {
    const rows = stepsSeries(addDays(today(), -14), addDays(today(), -1)).filter((r) => r.steps != null && r.steps > 0);
    if (rows.length < 7) return null;
    return Math.round(rows.reduce((s, r) => s + (r.steps ?? 0), 0) / rows.length / 100) * 100;
  } catch {
    return null;
  }
}

export default function TargetsScreen() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const [goal] = useState(getActiveGoal);
  const [weightKg] = useState(() => latestWeightKg());
  const [bodyFat] = useState(() => latestBodyFat());
  const [adaptive] = useState(latestTdeeEstimate);
  const [saved] = useState(() => currentTargetSet());
  const [stepData] = useState(recentSteps);
  const goalType = goal?.type ?? 'maintenance';
  const trainingDays = plannedSessionsPerWeek(profile);
  const canSplit = trainingDays > 0 && trainingDays < 7;
  const u = prefs.unit_weight;

  // Maintenance: the formula from the live profile (so a step update shows at once), check-ins, or the person's own number.
  const formula = useMemo(() => (weightKg ? computePlan({ profile, weightKg, bodyFatPct: bodyFat, goal: goalType }) : null), [profile, weightKg, bodyFat, goalType]);
  const formulaKcal = formula ? Math.round(formula.tdee.tdee) : null;
  const [basis, setBasis] = useState<MaintenanceSource>(validMaintenance(goal?.maintenance_override_kcal) ? 'custom' : adaptive ? 'adaptive' : 'formula');
  const [override, setOverride] = useState<number | null>(goal?.maintenance_override_kcal ?? formulaKcal ?? (adaptive ? Math.round(adaptive.tdee) : null));
  const maintenance: number | null = basis === 'custom' && validMaintenance(override) ? override : basis === 'adaptive' && adaptive ? Math.round(adaptive.tdee) : (formulaKcal ?? (adaptive ? Math.round(adaptive.tdee) : null));
  const source: MaintenanceSource = basis === 'custom' && validMaintenance(override) ? 'custom' : basis === 'adaptive' && adaptive ? 'adaptive' : 'formula';
  const range = maintenance != null ? maintenanceRange(maintenance, source, adaptive?.confidence ?? 0) : null;
  const sex = profile.sex ?? 'male';
  const bmr = formula?.tdee.bmr ?? MIN_KCAL[sex];
  const ctx: EnergyContext | null = maintenance != null && weightKg ? { maintenance, bmr, sex, weightKg, goal: goalType } : null;

  const strategy = goal?.calorie_strategy ?? defaultStrategyForGoal(goalType);
  const strategyAdjust = strategy === 'custom' ? (goal?.custom_adjust_kcal ?? 0) : STRATEGY_ADJUST[strategy];
  /** Protein/carbs/fat Forge recommends for a calorie target. */
  const recommended = (kcal: number): MacroSet | null => (weightKg && profile.height_cm ? asSet(macroTargets({ kcal, weightKg, heightCm: profile.height_cm, goal: goalType, bodyFatPct: bodyFat })) : null);

  const [init] = useState(() => {
    const fallback: MacroSet = { kcal: 2000, protein: 120, carbs: 230, fat: 65, fiber: 28 };
    if (saved.all) return { macros: asSet(saved.all), adjustment: maintenance != null ? adjustmentForTarget(maintenance, saved.all.kcal, [strategyAdjust]) : 0, auto: saved.all.source !== 'manual' };
    if (ctx) {
      const kcal = calorieTarget({ tdee: ctx.maintenance, bmr, sex, weightKg: ctx.weightKg, strategy, customAdjust: goal?.custom_adjust_kcal }).kcal;
      return { macros: recommended(kcal) ?? { ...fallback, kcal }, adjustment: strategyAdjust, auto: true };
    }
    return { macros: fallback, adjustment: 0, auto: false };
  });
  const [macros, setMacros] = useState<MacroSet>(init.macros);
  const [adjustment, setAdjustment] = useState(init.adjustment);
  const [auto, setAuto] = useState(init.auto);
  const [moved, setMoved] = useState<string[]>([]);
  const [splitOn, setSplitOn] = useState(saved.split && canSplit);
  const [shift, setShift] = useState(() => {
    if (!saved.split || !saved.training || !saved.rest || !canSplit) return 200;
    const s = ((saved.training.kcal - saved.rest.kcal) * (7 - trainingDays)) / 7;
    return Math.max(0, Math.min(600, Math.round(s / 50) * 50));
  });
  const [showBreakdown, setShowBreakdown] = useState(false);

  /** New calorie target: recommended macros in auto mode, else carbs/fat absorb the change. */
  const retarget = (kcal: number) => {
    const rec = auto ? recommended(kcal) : null;
    if (rec) setMacros(rec);
    else setMacros((m) => {
      const r = rebalanceMacros(m, 'kcal', kcal, { minFat: weightKg ? Math.round(weightKg * 0.5) : 30 });
      return { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fiber: r.fiber };
    });
  };
  const chooseAdjustment = (adj: number) => {
    setAdjustment(adj);
    if (ctx) retarget(evaluateAdjustment(ctx, adj).kcal);
  };
  /** Maintenance changed (basis or own number): keep the same deficit/surplus. */
  const onMaintenance = (m: number | null) => {
    if (m == null || !weightKg) return;
    retarget(evaluateAdjustment({ maintenance: m, bmr, sex, weightKg, goal: goalType }, adjustment).kcal);
  };
  const changeBasis = (b: MaintenanceSource) => {
    setBasis(b);
    const m = b === 'custom' ? (validMaintenance(override) ? override : null) : b === 'adaptive' && adaptive ? Math.round(adaptive.tdee) : formulaKcal;
    onMaintenance(m);
  };

  const evaluation = ctx ? evaluateAdjustment(ctx, adjustment) : null;
  const errors: string[] = [];
  if (macros.kcal < MIN_MAINTENANCE) errors.push(`Forge doesn’t set targets below ${formatKcal(MIN_MAINTENANCE)} kcal.`);
  if (macros.kcal > MAX_MAINTENANCE) errors.push(`That’s above ${formatKcal(MAX_MAINTENANCE)} kcal — check the number.`);
  if (basis === 'custom' && !validMaintenance(override)) errors.push(`Enter your maintenance between ${formatKcal(MIN_MAINTENANCE)} and ${formatKcal(MAX_MAINTENANCE)} kcal.`);
  const floor = Math.max(MIN_KCAL[sex], Math.round(bmr));
  const split = splitOn && canSplit ? trainingRestSplit({ ...macros, notes: [] }, trainingDays, shift, macros.kcal >= floor ? floor : 0) : null;
  const splitLimited = !!split && split.shift < shift;
  const splitIssue: TargetIssue | null = split && split.rest.kcal < floor ? { code: 'below_floor', level: 'caution', message: `Rest-day calories (${formatKcal(split.rest.kcal)} kcal) fall below your estimated resting needs. Consider a smaller shift.` } : null;
  const issues = [...(evaluation?.issues ?? []), ...macroIssues(macros, weightKg, goalType), ...(splitIssue ? [splitIssue] : [])];
  const unsuitable = issues.some((i) => i.level === 'unsuitable');

  const change = maintenance != null && weightKg ? weeklyChange(macros.kcal - maintenance, weightKg) : null;
  const goalKg = goal?.target_weight_kg ?? null;
  const projection = weightKg && goalKg != null && change ? projectGoal(weightKg, goalKg, change.kgPerWeek, today()) : null;
  const whatIfs = weightKg ? planWhatIfs(profile, weightKg, bodyFat, prefs.step_goal) : [];

  const save = async () => {
    if (errors.length) return toast(errors[0]);
    if (unsuitable && !(await confirm({ title: 'Save anyway?', message: 'This target is outside Forge’s safety limits. You can still save it, but we don’t recommend it.', confirm: 'Save anyway', destructive: true }))) return;
    saveTargetSet({
      base: macros,
      split: split ? { training: asSet(split.training), rest: asSet(split.rest) } : null,
      source: !auto || source === 'custom' ? 'manual' : source === 'adaptive' ? 'adaptive' : 'calculated',
      tdee: maintenance,
      notes: issues.map((i) => i.message).join('\n') || null,
    });
    if (goal) {
      const s = strategyForAdjustment(adjustment, goal.calorie_strategy);
      const rate = s.strategy === 'custom' && weightKg ? Math.round(weeklyChange(s.customAdjust ?? 0, weightKg).pctPerWeek * 100) / 100 : null;
      updateGoal(goal.id, {
        calorie_strategy: s.strategy,
        custom_adjust_kcal: s.strategy === 'custom' ? s.customAdjust : goal.custom_adjust_kcal,
        rate_pct_per_week: s.strategy === 'custom' && adjustment === init.adjustment ? (goal.rate_pct_per_week ?? rate) : rate,
        maintenance_override_kcal: source === 'custom' ? override : null,
      });
    }
    haptic('success');
    toast('Targets saved');
    router.back();
  };

  const explanation =
    evaluation && weightKg && profile.sex && profile.height_cm && profile.birth_date && formula
      ? explainPlan({
          sex: profile.sex,
          weightKg,
          heightCm: profile.height_cm,
          age: ageFromBirthDate(profile.birth_date),
          bodyFatPct: bodyFat,
          activity: profile.activity_level,
          avgSteps: profile.avg_steps,
          trainingDaysPerWeek: formula.tdee.sessionsPerWeek,
          plannedSessionsPerWeek: trainingDays,
          sessionMinutes: profile.session_minutes,
          goal: goalType,
          strategy,
          tdee: formula.tdee,
          maintenanceOverride: source === 'custom' ? maintenance : null,
          calories: calorieTarget({ tdee: maintenance!, bmr, sex: profile.sex, weightKg, strategy: 'custom', customAdjust: adjustment }),
          macros: recommended(macros.kcal) ? macroTargets({ kcal: macros.kcal, weightKg, heightCm: profile.height_cm, goal: goalType, bodyFatPct: bodyFat }) : null,
          adaptive: source === 'adaptive' && adaptive ? { tdee: adaptive.tdee, confidence: adaptive.confidence } : null,
          weightUnit: u === 'lb' ? 'lb' : 'kg',
        })
      : [];

  const main = (
    <>
      <Section title="Maintenance" hint="What you burn on an average day. An estimate to start from — logging food and weigh-ins refines it.">
        {maintenance != null && range ? (
          <MaintenanceSummary kcal={maintenance} range={range} source={source} confidence={adaptive?.confidence}>
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Build targets on</Text>
              <Segmented
                size="sm"
                accessibilityLabel="Maintenance to use"
                options={[
                  ...(formulaKcal != null ? [{ value: 'formula' as const, label: 'Estimate' }] : []),
                  ...(adaptive ? [{ value: 'adaptive' as const, label: 'Check-ins' }] : []),
                  { value: 'custom' as const, label: 'Your number' },
                ]}
                value={basis}
                onChange={changeBasis}
              />
            </Stack>
            {basis === 'custom' && (
              <NumberField
                label="Your maintenance"
                hint="From a coach, a metabolic test or months of your own tracking. Replaces the estimate until you switch back."
                value={override}
                onChangeValue={(v) => {
                  setOverride(v);
                  if (validMaintenance(v)) onMaintenance(v);
                }}
                suffix="kcal"
                decimals={0}
                keyboardType="number-pad"
                error={override != null && !validMaintenance(override) ? `Between ${formatKcal(MIN_MAINTENANCE)} and ${formatKcal(MAX_MAINTENANCE)} kcal` : undefined}
              />
            )}
            {basis === 'adaptive' && adaptive && (
              <Text variant="caption" tone="muted">{`From your weekly check-ins, updated ${formatDay(adaptive.date)}.${formulaKcal != null ? ` The formula estimate is ${formatKcal(formulaKcal)} kcal.` : ''}`}</Text>
            )}
            {basis === 'custom' && (formulaKcal != null || adaptive) && (
              <Text variant="caption" tone="muted">
                {[formulaKcal != null ? `Estimate ${formatKcal(formulaKcal)} kcal` : null, adaptive ? `check-ins ${formatKcal(adaptive.tdee)} kcal` : null].filter(Boolean).join(' · ')}
              </Text>
            )}
          </MaintenanceSummary>
        ) : (
          <Notice tone="info">Add your sex, age, height and a weigh-in to get a calculated estimate. You can still set targets by hand below.</Notice>
        )}
        {formula && (
          <Card>
            <Button title={showBreakdown ? 'Hide the breakdown' : 'How the estimate is built'} variant="ghost" size="sm" icon={showBreakdown ? 'chevron-up' : 'chevron-down'} onPress={() => setShowBreakdown((o) => !o)} style={{ alignSelf: 'flex-start' }} />
            {showBreakdown && <MaintenanceBreakdown t={formula.tdee} activity={profile.activity_level} sessionMinutes={profile.session_minutes} plannedSessions={trainingDays} />}
          </Card>
        )}
        {stepData != null && Math.abs(stepData - (profile.avg_steps ?? 0)) >= 1000 && (
          <Card level={2}>
            <Stack gap={space.sm}>
              <Text variant="small">{`Your step data averages ${stepData.toLocaleString('en-US')} a day over the last two weeks${profile.avg_steps ? `; your profile says ${profile.avg_steps.toLocaleString('en-US')}` : ''}.`}</Text>
              <Button
                title={`Use ${stepData.toLocaleString('en-US')} steps`}
                variant="secondary"
                size="sm"
                icon="footsteps-outline"
                style={{ alignSelf: 'flex-start' }}
                onPress={() => {
                  updateProfile({ avg_steps: stepData });
                  toast('Current steps updated');
                }}
              />
            </Stack>
          </Card>
        )}
        {maintenance != null && <WhatIfList items={whatIfs} maintenance={maintenance} />}
      </Section>

      <Section title="Calorie target">
        {ctx ? (
          <Card>
            <AdjustmentPicker ctx={ctx} unit={u} value={adjustment} onChange={chooseAdjustment} />
          </Card>
        ) : (
          <Text variant="small" tone="muted">
            Set your maintenance first, or type calories directly under Macros.
          </Text>
        )}
        {projection && goalKg != null && (
          <Card level={2}>
            <KeyValue label={`Reach ${displayWeight(goalKg, u, 1)}`} hint="Estimated range at this target" value={`${formatDay(projection.earliest)} – ${formatDay(projection.latest)}`} />
          </Card>
        )}
      </Section>

      <Section title="Macros" action={!auto && recommended(macros.kcal) ? 'Use recommended' : undefined} onAction={() => {
        const r = recommended(macros.kcal);
        if (r) {
          setMacros(r);
          setAuto(true);
          setMoved([]);
        }
      }}>
        <Card>
          <MacroEditor
            value={macros}
            weightKg={weightKg}
            goal={goalType}
            onChange={(m, mv) => {
              setMacros(m);
              setAuto(false);
              setMoved(mv);
              if (m.kcal !== macros.kcal && maintenance != null) setAdjustment(Math.round(m.kcal - maintenance));
            }}
          />
          {moved.length > 0 && (
            <Text variant="caption" tone="muted" style={{ marginTop: space.sm }}>
              {`Rebalanced ${moved.join(' and ')} to keep calories at ${formatKcal(macros.kcal)} kcal.`}
            </Text>
          )}
        </Card>
        {auto && (
          <Text variant="caption" tone="muted">
            Recommended for your goal and body weight. Edit any number to set your own; the others rebalance.
          </Text>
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
                  {splitIssue && <IssueList issues={[splitIssue]} />}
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
            {trainingDays === 0 ? 'Choose your training days in Settings › Goals to use a training/rest split.' : 'You train every day, so a split isn’t needed.'}
          </Text>
        )}
      </Section>

      <Explanation sections={explanation} title="How the recommendation was worked out" />
    </>
  );

  const side = (
    <>
      <HeroCard>
        <Stack gap={space.xs}>
          <Row gap={4}>
            <Text variant="overline" tone="muted" style={{ flex: 1 }}>
              New daily target
            </Text>
            <InfoButton topic="calories" size={16} />
          </Row>
          <Row gap={6} align="flex-end">
            <Text variant="metricLarge" tabular>
              {formatKcal(macros.kcal)}
            </Text>
            <Text variant="small" tone="muted" style={{ marginBottom: 6 }}>
              kcal
            </Text>
          </Row>
          {change && maintenance != null && (
            <Text variant="small" tone="muted" tabular>
              {`${adjustment === 0 ? 'At maintenance' : `${adjustment > 0 ? '+' : '−'}${formatKcal(Math.abs(adjustment))} vs maintenance`} · ${weeklyLabel(change.kgPerWeek, change.pctPerWeek, u)}`}
            </Text>
          )}
        </Stack>
        <Row gap={space.md} wrap>
          <MacroTile label="Protein" grams={macros.protein} color={c.protein} />
          <MacroTile label="Carbs" grams={macros.carbs} color={c.carbs} />
          <MacroTile label="Fat" grams={macros.fat} color={c.fat} />
          <MacroTile label="Fiber" grams={macros.fiber} color={c.fiber} />
        </Row>
        <MacroSplitBar m={macros} />
        {split && (
          <Text variant="small" tone="muted" tabular>
            {`Training days ${formatKcal(split.training.kcal)} · rest days ${formatKcal(split.rest.kcal)} kcal`}
          </Text>
        )}
        {Math.abs(macroEnergy(macros) - macros.kcal) > 5 && (
          <Text variant="caption" tone="warning">{`Protein, carbs and fat add up to ${formatKcal(macroEnergy(macros))} kcal.`}</Text>
        )}
      </HeroCard>
      {saved.all && (
        <Card level={2}>
          <Stack gap={2}>
            <Text variant="caption" tone="muted">
              {`Now · ${SOURCE_LABEL[saved.all.source]} · since ${formatDay(saved.all.effective_from)}`}
            </Text>
            <Text variant="bodyStrong" tabular>
              {`${formatKcal(saved.all.kcal)} kcal · P ${saved.all.protein} · C ${saved.all.carbs} · F ${saved.all.fat} g`}
            </Text>
            {saved.split && saved.training && saved.rest && (
              <Text variant="small" tone="muted" tabular>
                {`Training ${formatKcal(saved.training.kcal)} · Rest ${formatKcal(saved.rest.kcal)} kcal`}
              </Text>
            )}
          </Stack>
        </Card>
      )}
      {unsuitable && <Notice tone="danger">Part of this target is outside Forge’s safety limits — see the notes above.</Notice>}
      {errors.map((e) => (
        <Notice key={e} tone="danger">
          {e}
        </Notice>
      ))}
      <Group>
        <ListRow icon="pulse-outline" title="Weekly check-in" subtitle="Adjust targets from your real progress" onPress={nutritionNav.checkin} />
        <ListRow icon="flag-outline" title="Goals" subtitle="Goals, current activity, target weight and date" onPress={() => router.push('/settings/goals')} />
      </Group>
      <View>
        <Text variant="caption" tone="faint">
          All numbers here are estimates from standard formulas, not medical advice. If you are pregnant, breastfeeding, managing a medical condition or have a history of disordered eating, talk to a healthcare
          professional before changing how you eat.
        </Text>
      </View>
    </>
  );

  return (
    <Screen back title="Targets" width="wide" footer={<Button title="Save targets" full onPress={() => void save()} disabled={errors.length > 0} />}>
      <Split main={main} side={side} sideWidth={380} />
    </Screen>
  );
}
