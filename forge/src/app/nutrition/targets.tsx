import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, ageFromBirthDate, formatDay, today } from '@/core/dates';
import { roundKcal } from '@/core/nutrition/energy';
import { explainPlan } from '@/core/nutrition/explain';
import { totalSessions, type CurrentActivity } from '@/core/nutrition/forgeEstimate';
import { parseBasis, parseExtras, valueIn, type MacroUnit, type NutrientExtras } from '@/core/nutrition/macroFormats';
import { COVERAGE_NOTE, projectGoalFromEstimate, Z80 } from '@/core/nutrition/safety';
import { formatKcal } from '@/core/nutrition/servings';
import { distributeWeek, macrosForDayKcal } from '@/core/nutrition/weekly';
import {
  adjustmentForTarget,
  evaluateAdjustment,
  macroEnergy,
  macroIssues,
  maintenanceRange,
  MAX_MAINTENANCE,
  MIN_MAINTENANCE,
  rateLabel,
  rebalanceMacros,
  strategyForAdjustment,
  weeklyChange,
  type EnergyContext,
  type MaintenanceSource,
  type TargetIssue,
} from '@/core/nutrition/targetEditor';
import { calorieTarget, defaultStrategyForGoals, macroTargets, MIN_KCAL, STRATEGY_ADJUST, trainingRestSplit, type MacroTargets } from '@/core/nutrition/targets';
import type { StandardActivity, TdeeMethod } from '@/core/types';
import { displayWeight } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { stepsSeries } from '@/db/repos/health/activity';
import { getNutritionPrefs, latestTdeeEstimate, updateNutritionPrefs, type NutritionMode } from '@/db/repos/nutrition';
import { getActiveGoal, updateGoal, updateProfile } from '@/db/repos/settings';
import { Explanation, KeyValue, Notice } from '@/features/nutrition/components';
import { hasBodyBasics } from '@/features/nutrition/bodyBasics';
import { TargetsSetup } from '@/features/nutrition/TargetsSetup';
import { IssueList, MacroEditor, MacroSplitBar, MacroTile, MaintenanceSummary, WhatIfList } from '@/features/nutrition/editor';
import { nutritionNav } from '@/features/nutrition/nav';
import { checkinStatus, previewCheckin } from '@/features/nutrition/checkin';
import { CONFIDENCE_LABEL } from '@/core/nutrition/expenditure';
import { activityLines, AssumptionsEditor, CurrentActivityEditor, Disclosure, METHOD_CHOICES, MethodChoice, SummaryEditCard, type MethodChoiceValue } from '@/features/nutrition/forgeUi';
import {
  actualTrainingDaysFor,
  computePlan,
  currentActivityFor,
  currentTargetSet,
  loggedActivitySuggestion,
  planWhatIfs,
  saveTargetSet,
  weekdayTargets,
  type MacroSet,
  type TargetRow,
} from '@/features/nutrition/plan';
import { GoalNutritionNote, MaintenanceDetails, ReviewTargetsCard, TargetOptionPicker, useTargetsReviewOnTargets } from '@/features/nutrition/targetsUi';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { HeroCard, InfoButton } from '@/ui/components';
import { confirm, NumberField, Segmented, Stepper, SwitchRow, toast } from '@/ui/inputs';
import { useLive } from '@/hooks/useLive';
import { Group, ListRow, Screen, Section, Split } from '@/ui/layout';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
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

/**
 * Nutrition › Targets. With no saved targets and nothing to work them out from (no body basics,
 * e.g. after "Set up nutrition later" in setup), it starts with "Set up your targets" instead of
 * made-up numbers (audit HH-6): body basics, then this editor with its calculated estimate, or
 * the editor from an empty start for people who enter their own numbers.
 */
export default function TargetsScreen() {
  const profile = useProfile();
  const state = useLive(() => ({ saved: !!currentTargetSet().all, weightKg: latestWeightKg() }), [], ['nutrition_targets', 'body_measurements']);
  // Decided once (and again after the setup step), so saving a weigh-in in the editor never swaps screens.
  const [stage, setStage] = useState<'setup' | 'editor' | 'hand'>(() => (state.saved || hasBodyBasics(profile, state.weightKg) ? 'editor' : 'setup'));
  if (stage === 'setup') return <TargetsSetup onReady={() => setStage('editor')} onByHand={() => setStage('hand')} />;
  return <TargetsEditor key={stage} onSetup={() => setStage('setup')} />;
}

function TargetsEditor({ onSetup }: { onSetup: () => void }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const [goal] = useState(getActiveGoal);
  const [weightKg] = useState(() => latestWeightKg());
  const [bodyFat] = useState(() => latestBodyFat());
  const [adaptive] = useState(latestTdeeEstimate);
  const [saved] = useState(() => currentTargetSet());
  const [stepData] = useState(recentSteps);
  const [actual] = useState(() => actualTrainingDaysFor());
  const [logged] = useState(() => loggedActivitySuggestion());
  const nprefs = useLive(getNutritionPrefs, [], ['preferences']);
  const mode: NutritionMode = nprefs.mode;
  const simple = mode === 'simple';
  const goalType = goal?.type ?? 'maintenance';
  // Training days for the split come from the actual schedule or logged workouts, never planned weekdays (NC-10).
  const trainingDays = actual.perWeek;
  const canSplit = trainingDays > 0 && trainingDays < 7;
  const u = prefs.unit_weight;

  // Maintenance: the formula from the live profile (so a step update shows at once), check-ins, or the person's own number.
  const formula = useMemo(() => (weightKg ? computePlan({ profile, weightKg, bodyFatPct: bodyFat, goal: goalType }) : null), [profile, weightKg, bodyFat, goalType]);
  const formulaKcal = formula ? roundKcal(formula.estimate.tdee) : null;
  const adaptiveKcal = adaptive ? roundKcal(adaptive.tdee) : null;
  const review = useTargetsReviewOnTargets();
  const { wide } = useBreakpoint();
  const [basis, setBasis] = useState<MaintenanceSource>(validMaintenance(goal?.maintenance_override_kcal) ? 'custom' : adaptive ? 'adaptive' : 'formula');
  const [override, setOverride] = useState<number | null>(goal?.maintenance_override_kcal ?? formulaKcal ?? adaptiveKcal);
  const maintenance: number | null = basis === 'custom' && validMaintenance(override) ? override : basis === 'adaptive' && adaptiveKcal != null ? adaptiveKcal : (formulaKcal ?? adaptiveKcal);
  const source: MaintenanceSource = basis === 'custom' && validMaintenance(override) ? 'custom' : basis === 'adaptive' && adaptive ? 'adaptive' : 'formula';
  // The estimate's range comes from its parts (NC-18); check-ins narrow with confidence; your own number is exact.
  const range =
    maintenance == null ? null : source === 'formula' && formula && formulaKcal === maintenance ? formula.range : maintenanceRange(maintenance, source, adaptive?.confidence ?? 0);
  const sex = profile.sex ?? 'male';
  const bmr = formula?.estimate.bmr ?? MIN_KCAL[sex];
  const age = profile.birth_date ? ageFromBirthDate(profile.birth_date) : null;
  const ctx: EnergyContext | null = maintenance != null && weightKg ? { maintenance, bmr, sex, weightKg, goal: goalType, age, heightCm: profile.height_cm } : null;

  const strategy = goal?.calorie_strategy ?? defaultStrategyForGoals(formula?.goals ?? [goalType]).strategy;
  const strategyAdjust = strategy === 'custom' ? (goal?.custom_adjust_kcal ?? 0) : STRATEGY_ADJUST[strategy];
  const goals = formula?.goals ?? [goalType];
  const lifts = formula?.resistanceTraining ?? ((currentActivityFor(profile)?.sessions.length ?? 0) > 0 || profile.training_days.length > 0);
  /** Full macro recommendation for a calorie target, from every selected goal. */
  const recommendedFull = (kcal: number, m: number | null = maintenance): MacroTargets | null =>
    weightKg && profile.height_cm
      ? macroTargets({ kcal, weightKg, heightCm: profile.height_cm, goal: goalType, goals, bodyFatPct: bodyFat, resistanceTraining: lifts, adjustment: m != null ? kcal - m : null })
      : null;
  /** Protein/carbs/fat Forge recommends for a calorie target. */
  const recommended = (kcal: number, m: number | null = maintenance): MacroSet | null => {
    const r = recommendedFull(kcal, m);
    return r ? asSet(r) : null;
  };

  const [init] = useState(() => {
    // Nothing saved and nothing to calculate from: an empty start, never made-up numbers (HH-6).
    const fallback: MacroSet = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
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
    const stored = saved.all ? parseBasis(saved.all.basis_json).split?.shift : null;
    if (stored != null) return stored;
    if (!saved.split || !saved.training || !saved.rest || !canSplit) return 200;
    const s = ((saved.training.kcal - saved.rest.kcal) * (7 - trainingDays)) / 7;
    return Math.max(0, Math.min(600, Math.round(s / 50) * 50));
  });
  const savedBasis = parseBasis(saved.all?.basis_json);
  const [unit, setUnit] = useState<MacroUnit>(savedBasis.macros?.protein?.unit ?? 'g');
  const [extras, setExtras] = useState<NutrientExtras>(() => parseExtras(saved.all?.extras_json));
  const [savedWeek] = useState(() => weekdayTargets());
  const [week, setWeek] = useState<{ days: number[]; locked: boolean[] } | null>(() =>
    savedWeek && savedWeek.every(Boolean) ? { days: savedWeek.map((r) => r!.kcal), locked: savedWeek.map((r) => parseBasis(r!.basis_json).locked === true) } : null,
  );
  const [method, setMethod] = useState<MethodChoiceValue>(() =>
    validMaintenance(goal?.maintenance_override_kcal) ? 'known' : profile.tdee_method === 'standard' ? 'standard' : getNutritionPrefs().useAssumptions ? 'adjusted' : 'forge',
  );
  const [howOpen, setHowOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(() => currentActivityFor(profile) == null);
  const [methodOpen, setMethodOpen] = useState(false);

  /** New calorie target: recommended macros in auto mode, else carbs/fat absorb the change. */
  const retarget = (kcal: number, m: number | null = maintenance) => {
    const rec = auto ? recommended(kcal, m) : null;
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
    retarget(evaluateAdjustment({ maintenance: m, bmr, sex, weightKg, goal: goalType }, adjustment).kcal, m);
  };
  const changeBasis = (b: MaintenanceSource) => {
    setBasis(b);
    const m = b === 'custom' ? (validMaintenance(override) ? override : null) : b === 'adaptive' && adaptiveKcal != null ? adaptiveKcal : formulaKcal;
    onMaintenance(m);
  };
  /** Method or activity level changed: saved in the profile (estimate only; targets change when you save). */
  const changeEstimate = (patch: { tdee_method?: TdeeMethod; standard_activity?: StandardActivity | null; current_activity?: CurrentActivity | null; current_sessions_per_week?: number | null }) => {
    updateProfile(patch);
    if (!weightKg || basis !== 'formula') return;
    const next = computePlan({ profile: { ...profile, ...patch }, weightKg, bodyFatPct: bodyFat, goal: goalType });
    if (next) onMaintenance(roundKcal(next.estimate.tdee));
  };
  /** What you do now changed: saved with the 1.5 count kept in step. */
  const changeCurrent = (a: CurrentActivity) => changeEstimate({ current_activity: a, current_sessions_per_week: totalSessions(a) });
  /** Edited assumptions: saved in nutrition preferences, then the estimate is rebuilt. */
  const refreshEstimate = () => {
    if (!weightKg || basis !== 'formula') return;
    const next = computePlan({ profile, weightKg, bodyFatPct: bodyFat, goal: goalType });
    if (next) onMaintenance(roundKcal(next.estimate.tdee));
  };
  const chooseMethod = (m: MethodChoiceValue) => {
    setMethod(m);
    if (m === 'known') return changeBasis('custom');
    if (m === 'custom') {
      setAuto(false);
      return toast('Type your calories under Macros');
    }
    if (basis === 'custom') changeBasis('formula');
    updateNutritionPrefs({ useAssumptions: m === 'adjusted' });
    changeEstimate({ tdee_method: m === 'standard' ? 'standard' : 'forge' });
  };

  const evaluation = ctx ? evaluateAdjustment(ctx, adjustment) : null;
  const errors: string[] = [];
  if (macros.kcal < MIN_MAINTENANCE) errors.push(`Forge doesn’t set targets below ${formatKcal(MIN_MAINTENANCE)} kcal.`);
  if (macros.kcal > MAX_MAINTENANCE) errors.push(`That’s above ${formatKcal(MAX_MAINTENANCE)} kcal — check the number.`);
  if (basis === 'custom' && !validMaintenance(override)) errors.push(`Enter your maintenance between ${formatKcal(MIN_MAINTENANCE)} and ${formatKcal(MAX_MAINTENANCE)} kcal.`);
  const floor = Math.max(MIN_KCAL[sex], Math.round(bmr));
  const split = !simple && !week && splitOn && canSplit ? trainingRestSplit({ ...macros, notes: [] }, trainingDays, shift, macros.kcal >= floor ? floor : 0) : null;
  const weekPlan = !simple && week ? distributeWeek({ weeklyKcal: macros.kcal * 7, days: week.days, locked: week.locked, floorKcal: macros.kcal >= floor ? floor : 0 }) : null;
  const splitLimited = !!split && split.shift < shift;
  const splitIssue: TargetIssue | null = split && split.rest.kcal < floor ? { code: 'below_floor', level: 'caution', message: `Rest-day calories (${formatKcal(split.rest.kcal)} kcal) fall below your estimated resting needs. Consider a smaller shift.` } : null;
  const issues = [...(evaluation?.issues ?? []), ...macroIssues(macros, weightKg, goalType, { resistanceTraining: lifts, refKg: formula?.macros.basis?.refKg }), ...(splitIssue ? [splitIssue] : [])];
  const unsuitable = issues.some((i) => i.level === 'unsuitable');

  const change = maintenance != null && weightKg ? weeklyChange(macros.kcal - maintenance, weightKg) : null;
  const goalKg = goal?.target_weight_kg ?? null;
  const projection =
    weightKg && goalKg != null && maintenance != null && range
      ? projectGoalFromEstimate({ from: today(), currentKg: weightKg, goalKg, targetKcal: macros.kcal, expenditure: maintenance, expenditureSd: (range.high - range.low) / 2 / Z80 })
      : null;
  // Shown rounded to 10 kcal; a what-if never changes targets.
  const whatIfs = (weightKg ? planWhatIfs(profile, weightKg, bodyFat, prefs.step_goal) : []).map((w) => ({ ...w, tdee: roundKcal(w.tdee), delta: roundKcal(w.delta) }));

  const save = async () => {
    if (errors.length) return toast(errors[0]);
    if (unsuitable && !(await confirm({ title: 'Save anyway?', message: 'This target is outside Forge’s safety limits. You can still save it, but we don’t recommend it.', confirm: 'Save anyway', destructive: true }))) return;
    const ctxU = { weightKg: weightKg ?? 0, kcal: macros.kcal };
    const hasExtras = Object.values(extras).some((v) => v && typeof v === 'object' && Object.values(v).some((x) => x != null));
    saveTargetSet({
      base: macros,
      split: split ? { training: asSet(split.training), rest: asSet(split.rest), shift } : null,
      week: weekPlan && !weekPlan.infeasible ? { days: weekPlan.days.map((k) => macrosForDayKcal(macros, k, weightKg ? Math.round(weightKg * 0.5) : 0)), locked: week!.locked } : null,
      source: !auto || source === 'custom' ? 'manual' : source === 'adaptive' ? 'adaptive' : 'calculated',
      tdee: maintenance,
      notes: issues.map((i) => i.message).join('\n') || null,
      basis: {
        carbsRemainder: auto,
        weightKg: unit === 'g_per_kg' || unit === 'g_per_lb' ? weightKg : null,
        macros:
          unit === 'g'
            ? undefined
            : { protein: { unit, value: valueIn('protein', macros.protein, unit, ctxU) }, fat: { unit, value: valueIn('fat', macros.fat, unit, ctxU) }, carbs: { unit, value: valueIn('carbs', macros.carbs, unit, ctxU) } },
      },
      extras: hasExtras ? extras : null,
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
          intensity: profile.training_intensity,
          goal: goalType,
          goals,
          strategy,
          method: formula.method,
          estimate: formula.estimate,
          tdee: formula.tdee,
          maintenanceOverride: source === 'custom' ? maintenance : null,
          calories: calorieTarget({ tdee: maintenance!, bmr, sex: profile.sex, weightKg, strategy: 'custom', customAdjust: adjustment }),
          macros: recommendedFull(macros.kcal),
          adaptive: source === 'adaptive' && adaptive ? { tdee: adaptive.tdee, confidence: adaptive.confidence } : null,
          weightUnit: u === 'lb' ? 'lb' : 'kg',
        })
      : [];

  const edited = !saved.all || (['kcal', 'protein', 'carbs', 'fat'] as const).some((k) => Math.round(saved.all![k]) !== macros[k]);
  const reviewCard = review ? <ReviewTargetsCard review={review} onAccepted={() => router.back()} /> : null;
  const hero = (
    <HeroCard>
      <Stack gap={space.xs}>
        <Row gap={4}>
          <Text variant="overline" tone="muted" style={{ flex: 1 }}>
            {edited ? 'New daily target' : 'Daily target'}
          </Text>
          <InfoButton topic="calories" size={16} />
        </Row>
        {macros.kcal > 0 ? (
          <Row gap={6} align="flex-end">
            <Text variant="metricLarge" tabular>
              {formatKcal(macros.kcal)}
            </Text>
            <Text variant="small" tone="muted" style={{ marginBottom: 6 }}>
              kcal
            </Text>
          </Row>
        ) : (
          <Text variant="h2">Type your calories and macros under Macros</Text>
        )}
        {change && maintenance != null && (
          <Text variant="small" tone="muted" tabular>
            {`${adjustment === 0 ? 'At maintenance' : `${adjustment > 0 ? '+' : '−'}${formatKcal(Math.abs(adjustment))} vs ${formatKcal(maintenance)}`} · ${rateLabel(change.kgPerWeek, u === 'lb' ? 'lb' : 'kg')}`}
          </Text>
        )}
      </Stack>
      <Row gap={space.md} wrap>
        <MacroTile label="Protein" grams={macros.protein} color={c.protein} />
        {!simple && <MacroTile label="Carbs" grams={macros.carbs} color={c.carbs} />}
        {!simple && <MacroTile label="Fat" grams={macros.fat} color={c.fat} />}
        {!simple && <MacroTile label="Fiber" grams={macros.fiber} color={c.fiber} />}
      </Row>
      {!simple && <MacroSplitBar m={macros} />}
      {split && (
        <Text variant="small" tone="muted" tabular>
          {`Training days ${formatKcal(split.training.kcal)} · rest days ${formatKcal(split.rest.kcal)} kcal`}
        </Text>
      )}
      {!simple && Math.abs(macroEnergy(macros) - macros.kcal) > 10 && (
        <Text variant="caption" tone="warning">{`Protein, carbs and fat add up to ${formatKcal(macroEnergy(macros))} kcal.`}</Text>
      )}
    </HeroCard>
  );

  const main = (
    <>
      {!wide && reviewCard}
      {!wide && hero}
      <Segmented<NutritionMode>
        size="sm"
        accessibilityLabel="Targets view"
        value={mode}
        onChange={(m) => updateNutritionPrefs({ mode: m })}
        options={[
          { value: 'simple', label: 'Simple: calories and protein' },
          { value: 'advanced', label: 'Advanced' },
        ]}
      />
      {formula?.safety.message && <Notice tone="info">{formula.safety.message}</Notice>}
      {formula?.calories.needsProfessional && (
        <Notice tone="warning">Your estimated maintenance is below the lowest target Forge suggests, so it won’t suggest a deficit. Please talk to a doctor or dietitian.</Notice>
      )}
      <Section title="Maintenance" hint="What you burn on an average day. Weekly check-ins refine it from your logs.">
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
            {basis === 'custom' && (formulaKcal != null || adaptiveKcal != null) && (
              <Text variant="caption" tone="muted">
                {[formulaKcal != null ? `Estimate ${formatKcal(formulaKcal)} kcal` : null, adaptiveKcal != null ? `check-ins ${formatKcal(adaptiveKcal)} kcal` : null].filter(Boolean).join(' · ')}
              </Text>
            )}
          </MaintenanceSummary>
        ) : (
          <Stack gap={space.sm}>
            <Notice tone="info">Add your sex, age, height and a weigh-in to get a calculated estimate. You can still set targets by hand below.</Notice>
            <Button title="Add body basics" icon="body-outline" variant="tonal" size="sm" style={{ alignSelf: 'flex-start' }} onPress={onSetup} />
          </Stack>
        )}
        {!adaptive && maintenance != null && <CheckinHint maintenance={maintenance} />}
        {formula?.trainingUnknown && (
          <Notice tone="info">How do you train now? Forge counts no training until you say, so the range reaches up to your plan. Add it below.</Notice>
        )}
        <Card>
          <SummaryEditCard
            title="Training now"
            info={<InfoButton topic="training_energy" size={16} />}
            lines={activityLines(currentActivityFor(profile))}
            empty={currentActivityFor(profile) ? 'No regular training right now' : 'Not answered yet'}
            open={activityOpen}
            onToggle={() => setActivityOpen((o) => !o)}
          >
            <CurrentActivityEditor value={currentActivityFor(profile)} onChange={changeCurrent} />
          </SummaryEditCard>
          {logged && logged.sessions.length > 0 && profile.current_activity?.source !== 'logged' && (
            <Card level={2} style={{ marginTop: space.sm }}>
              <Stack gap={space.xs}>
                <Text variant="smallStrong">From your last 4 weeks of workouts</Text>
                {activityLines(logged).map((l) => (
                  <Text key={l} variant="small" tone="muted">
                    {l}
                  </Text>
                ))}
                <Button title="Use my logged workouts" variant="secondary" size="sm" style={{ alignSelf: 'flex-start' }} onPress={() => changeCurrent({ ...logged, updatedAt: Date.now() })} />
              </Stack>
            </Card>
          )}
        </Card>
        <Card>
          <Stack gap={space.sm}>
            <SummaryEditCard
              title="Method"
              info={<InfoButton topic="maintenance_method" size={16} />}
              lines={[METHOD_CHOICES.find((m) => m.value === method)?.label ?? 'Forge estimate']}
              open={methodOpen}
              onToggle={() => setMethodOpen((o) => !o)}
              editLabel="Change"
            >
              <MethodChoice title={false} value={method} onChange={chooseMethod} />
            </SummaryEditCard>
            {method === 'adjusted' && (
              <AssumptionsEditor
                occupation={formula?.forge?.occupation ?? profile.occupation ?? 'desk'}
                value={nprefs.assumptions}
                onChange={(a) => {
                  updateNutritionPrefs({ assumptions: a, useAssumptions: true });
                  refreshEstimate();
                }}
              />
            )}
            {formula && (method === 'forge' || method === 'adjusted' || method === 'standard') && (
              <>
                <Disclosure title={howOpen ? 'Hide how it’s built' : 'How it’s built'} open={howOpen} onToggle={() => setHowOpen((o) => !o)} />
                {howOpen && <MaintenanceDetails embedded plan={formula} onMethod={(m) => chooseMethod(m === 'standard' ? 'standard' : 'forge')} onActivity={(l) => changeEstimate({ standard_activity: l })} />}
              </>
            )}
          </Stack>
        </Card>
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
            <TargetOptionPicker ctx={ctx} unit={u} value={adjustment} onChange={chooseAdjustment} />
          </Card>
        ) : (
          <Text variant="small" tone="muted">
            Set your maintenance first, or type calories directly under Macros.
          </Text>
        )}
        {projection && goalKg != null && (
          <Card level={2}>
            <KeyValue
              label={`Reach ${displayWeight(goalKg, u, 1)} ${u}`}
              hint={`Likely ${projection.latest ? `${formatDay(projection.earliest)} – ${formatDay(projection.latest)}` : `${formatDay(projection.earliest)} or later`}, from the likely range of your maintenance. Real change slows as weight changes.`}
              value={`Around ${formatDay(addDays(today(), Math.round(projection.weeks * 7)))}`}
            />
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
            simple={simple}
            unit={simple ? 'g' : unit}
            onUnit={simple ? undefined : setUnit}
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
            Recommended for your goals and body weight. Fiber is part of carbs. Edit any number to set your own; the others rebalance.
          </Text>
        )}
        {formula && <GoalNutritionNote plan={formula} />}
      </Section>

      {!simple && (
      <Section title="Training & rest days" hint="Eat a little more on training days and less on rest days. The weekly total stays the same.">
        {week ? (
          <Text variant="small" tone="muted">
            Weekday targets are on, so the training/rest split is off.
          </Text>
        ) : canSplit ? (
          <>
            <Group>
              <SwitchRow
                label="Different targets on training days"
                hint={`${trainingDays} training day${trainingDays === 1 ? '' : 's'} a week from ${actual.source === 'schedule' ? 'your program’s schedule' : 'your workouts logged in the last 4 weeks'}. Rebalanced when that changes.`}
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
            {trainingDays === 0 ? 'A split uses your actual training: start a program or log a few weeks of workouts first.' : 'You train every day, so a split isn’t needed.'}
          </Text>
        )}
      </Section>
      )}
      {!simple && (
        <Section title="Weekday targets" hint="Calorie cycling: lock the days you want, the others share the rest. The weekly total stays the same.">
          <Group>
            <SwitchRow
              label="Different targets by weekday"
              value={!!week}
              onChange={(on) => setWeek(on ? { days: Array.from({ length: 7 }, () => macros.kcal), locked: Array.from({ length: 7 }, () => false) } : null)}
            />
          </Group>
          {week && weekPlan && (
            <Card>
              <Stack gap={space.xs}>
                {WEEKDAYS.map((name, d) => (
                  <Row key={name} gap={space.sm} justify="space-between" wrap>
                    <Text variant="small" style={{ width: 44 }}>
                      {name}
                    </Text>
                    <Stepper
                      value={weekPlan.days[d]}
                      step={50}
                      min={MIN_MAINTENANCE}
                      max={MAX_MAINTENANCE}
                      label={`${name} calories`}
                      format={(v) => formatKcal(v)}
                      onChange={(v) => setWeek({ days: week.days.map((x, i) => (i === d ? v : weekPlan.days[i])), locked: week.locked.map((x, i) => (i === d ? true : x)) })}
                    />
                    <Chip
                      label={week.locked[d] ? 'Locked' : 'Auto'}
                      icon={week.locked[d] ? 'lock-closed-outline' : 'lock-open-outline'}
                      selected={week.locked[d]}
                      accessibilityLabel={`${name}: ${week.locked[d] ? 'locked, tap to unlock' : 'shares the rest, tap to lock'}`}
                      onPress={() => setWeek({ days: weekPlan.days, locked: week.locked.map((x, i) => (i === d ? !x : x)) })}
                    />
                  </Row>
                ))}
                <Text variant="caption" tone={weekPlan.infeasible ? 'warning' : 'faint'} tabular>
                  {weekPlan.infeasible
                    ? 'The locked days leave too little for the others. Unlock a day or lower a locked one.'
                    : `Week ${formatKcal(weekPlan.total)} kcal (${formatKcal(macros.kcal)} a day on average). Protein and fat stay the same; carbs take the difference.`}
                </Text>
              </Stack>
            </Card>
          )}
        </Section>
      )}
      {!simple && (
        <Section title="Optional targets" hint="Only nutrients your food data carries. Forge doesn’t set these for you.">
          <Card>
            <Stack gap={space.sm}>
              <Row gap={space.sm}>
                <View style={{ flex: 1 }}>
                  <NumberField label="Sodium from" suffix="mg" decimals={0} keyboardType="number-pad" value={extras.sodium?.min ?? null} onChangeValue={(v) => setExtras({ ...extras, sodium: { ...extras.sodium, min: v } })} />
                </View>
                <View style={{ flex: 1 }}>
                  <NumberField label="Sodium to" suffix="mg" decimals={0} keyboardType="number-pad" value={extras.sodium?.max ?? null} onChangeValue={(v) => setExtras({ ...extras, sodium: { ...extras.sodium, max: v } })} />
                </View>
              </Row>
              <NumberField
                label="Sugar limit"
                hint="Foods list total sugar, not added sugar, so fruit and milk count too."
                suffix="g"
                decimals={0}
                keyboardType="number-pad"
                value={extras.sugar?.max ?? null}
                onChangeValue={(v) => setExtras({ ...extras, sugar: v == null ? null : { max: v } })}
              />
              <NumberField
                label="Saturated fat limit"
                suffix="g"
                decimals={0}
                keyboardType="number-pad"
                value={extras.satFat?.max ?? null}
                onChangeValue={(v) => setExtras({ ...extras, satFat: v == null ? null : { max: v } })}
              />
            </Stack>
          </Card>
        </Section>
      )}

      <Explanation sections={explanation} title="How the recommendation was worked out" />
    </>
  );

  const side = (
    <>
      {wide && reviewCard}
      {wide && hero}
      {saved.all && (wide || edited) && (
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
          {`All numbers here are estimates, not medical advice. ${COVERAGE_NOTE}`}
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

/**
 * Before the first check-in has been applied, maintenance is the formula's. When the logs
 * already point somewhere clearly different, say so and link to the check-in (which can change
 * targets only when the user applies it). Nothing shows while the estimate is uncertain.
 */
function CheckinHint({ maintenance }: { maintenance: number }) {
  const [hint] = useState(() => {
    try {
      const st = checkinStatus();
      if (!st.due && !st.pending) return null;
      const r = previewCheckin();
      if (!r.ok || !r.preview.adaptive.used || r.preview.adaptive.confidence === 'low') return null;
      return r.preview.adaptive;
    } catch {
      return null;
    }
  });
  if (!hint) return null;
  const kcal = roundKcal(hint.estimate);
  if (Math.abs(kcal - maintenance) < 100) return null;
  return (
    <Card level={2}>
      <Stack gap={space.sm}>
        <Text variant="bodyStrong">{`Your logs point to about ${formatKcal(kcal)} kcal a day`}</Text>
        <Text variant="small" tone="muted">
          {`${CONFIDENCE_LABEL[hint.confidence]} confidence, from ${hint.completeDays} fully logged days and ${hint.weighIns} weigh-ins: ${kcal < maintenance ? 'less' : 'more'} than the ${formatKcal(maintenance)} kcal here. Your weekly check-in can update your targets; nothing changes until you apply it.`}
        </Text>
        <Button title="Review check-in" icon="pulse-outline" variant="secondary" size="sm" onPress={nutritionNav.checkin} style={{ alignSelf: 'flex-start' }} />
      </Stack>
    </Card>
  );
}
