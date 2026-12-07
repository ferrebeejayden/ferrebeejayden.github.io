import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { WEEKDAY_SHORT } from '@/core/dates';
import { ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { suggestedTrainingPrefs } from '@/core/nutrition/goals';
import { adjustmentForRate, maintenanceRange, safeAdjustmentRange, type EnergyContext } from '@/core/nutrition/targetEditor';
import { defaultStrategyForGoal, STRATEGY_ADJUST, STRATEGY_LABELS, type CalorieStrategy } from '@/core/nutrition/targets';
import { ACTIVITY_LEVELS, FITNESS_GOAL_LABELS, type Experience, type Sex } from '@/core/types';
import { CM_PER_IN, fromKg, toKg, trimNumber, type LengthUnit, type WeightUnit } from '@/core/units';
import { recordBackup } from '@/features/app/notices';
import { Explanation } from '@/features/nutrition/components';
import { AdjustmentPicker, MacroSplitBar, MacroTile, MaintenanceBreakdown, weeklyLabel, WhatIfList } from '@/features/nutrition/editor';
import { explainComputedPlan, planWhatIfs, plannedSessionsPerWeek } from '@/features/nutrition/plan';
import { canContinue, GAIN_PACES, initialForm, LOSS_PACES, ONBOARDING_STEPS as STEPS, planInputFor, profileDraft, selectionOf, targetPace, validTime, WEIGHT_TARGET_GOALS, type OnboardingForm } from '@/features/onboarding/form';
import { GoalInfluences, GoalPicker } from '@/features/onboarding/GoalPicker';
import { loadOnboardingStart, onboardingPlan, saveOnboarding } from '@/features/onboarding/save';
import { TargetFields } from '@/features/onboarding/TargetFields';
import { TrainingPrefsFields } from '@/features/onboarding/TrainingPrefsFields';
import { ALLERGENS, DIETS, EQUIPMENT_ACCESS } from '@/features/profile/options';
import { RestoreBackupDetails } from '@/features/settings/RestoreBackupDetails';
import { parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { getProfile } from '@/db/repos/settings';
import { pickTextFile } from '@/services/files';
import { HeroCard, IconTile, InfoButton } from '@/ui/components';
import { confirm, NumberField, OptionList, Segmented, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Chip, Icon, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

const signedKcal = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v)).toLocaleString('en-US')}`;

export default function Onboarding() {
  const { c } = useTheme();
  const [start] = useState(loadOnboardingStart);
  const existing = start.profile;
  // Redoing setup from Profile: every answer starts from what is saved now, and it can be cancelled.
  const redo = !!existing.onboarded_at;
  const [initial] = useState(() => initialForm(start));
  const [step, setStep] = useState(0);
  const [f, setF] = useState<OnboardingForm>(initial);
  const set = <K extends keyof OnboardingForm>(k: K, v: OnboardingForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const [restoring, setRestoring] = useState<{ backup: Backup; name: string } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [fineTune, setFineTune] = useState(false);
  const [adjusting, setAdjusting] = useState(false);

  // A new phone or browser: restore before setting up. Setting up first would create a profile,
  // settings and targets that are newer than the backup's, so the restore would keep them.
  const pickBackup = async () => {
    try {
      const file = await pickTextFile(['application/json', '*/*']);
      if (!file) return;
      const b = parseBackup(file.text);
      if ('error' in b) return toast(b.error);
      setRestoring({ backup: b, name: file.name });
    } catch (e) {
      toast((e as Error).message || 'Could not read that file');
    }
  };
  const applyBackup = () => {
    if (!restoring) return;
    setRestoreBusy(true);
    try {
      const r = restoreBackup(restoring.backup);
      if (restoring.backup.exported_at > 0) recordBackup(restoring.backup.exported_at); // that file is a backup
      setRestoring(null);
      if (getProfile().onboarded_at) {
        toast(`Restored ${r.written} items`);
        router.replace('/');
      } else toast(`Restored ${r.written} items. Finish setting up to continue.`);
    } catch (e) {
      toast((e as Error).message || 'Restore failed. Nothing was changed.');
    } finally {
      setRestoreBusy(false);
    }
  };
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const cancel = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your saved profile, goals and targets stay as they were.', confirm: 'Discard', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const draft = useMemo(() => profileDraft(existing, f), [existing, f]);
  const selection = selectionOf(f);
  const plan = useMemo(() => onboardingPlan(start, f), [start, f]);
  const whatIfs = useMemo(() => (f.weightKg ? planWhatIfs(draft, f.weightKg, f.bodyFat, f.stepGoal) : []), [draft, f.weightKg, f.bodyFat, f.stepGoal]);
  const ctx: EnergyContext | null = plan && f.sex && f.weightKg ? { maintenance: plan.maintenance, bmr: plan.tdee.bmr, sex: f.sex, weightKg: f.weightKg, goal: f.goal } : null;
  const weightGoal = WEIGHT_TARGET_GOALS.includes(f.goal);

  const canNext = canContinue(STEPS[step], f);
  const finish = () => {
    saveOnboarding(start, f);
    if (redo) {
      toast('Setup saved');
      // Back to the tabs: the profile editor underneath read the old values and must not be reused.
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
    } else router.replace('/');
  };
  const next = () => (step === STEPS.length - 1 ? finish() : setStep(step + 1));
  const w = (kg: number | null) => (kg == null ? null : Number(trimNumber(fromKg(kg, f.unitWeight), 1)));
  /** A deficit or surplus chosen by pace or by hand (always within the safety limits). */
  const setAdjustment = (adj: number, ratePct: number | null = null) => {
    const bounded = ctx ? Math.max(safeAdjustmentRange(ctx).min, Math.min(safeAdjustmentRange(ctx).max, adj)) : adj;
    setF((p) => ({ ...p, strategy: 'custom', customAdjust: bounded, ratePct }));
  };
  const pace = targetPace(f.weightKg, f.targetWeightKg, f.targetDate);
  const currentAdjust = f.strategy === 'custom' ? (f.customAdjust ?? 0) : STRATEGY_ADJUST[f.strategy];
  const sessionsNow = f.currentSessions ?? f.trainingDays.length;

  return (
    <Screen
      // A fresh screen per step starts at the top instead of keeping the previous step's scroll.
      key={step}
      back={false}
      close={redo}
      onBack={redo ? () => void cancel() : undefined}
      title={redo ? 'Redo setup' : undefined}
      largeTitle={false}
      footer={
        <Row gap={space.sm}>
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />}
          <Button title={step === 0 ? (redo ? 'Continue' : 'Get started') : step === STEPS.length - 1 ? (redo ? 'Save changes' : 'Start training') : 'Continue'} onPress={next} disabled={!canNext} style={{ flex: 2 }} />
        </Row>
      }
    >
      <View style={{ paddingTop: space.md, gap: space.sm }}>
        <ProgressBar value={(step + 1) / STEPS.length} />
        <Row justify="space-between">
          <Text variant="caption" tone="muted">
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </Text>
          {step > 0 && step < STEPS.length - 1 && STEPS[step] !== 'Body' && (
            <Text variant="caption" tone="faint">
              Optional answers can be skipped
            </Text>
          )}
        </Row>
      </View>

      {STEPS[step] === 'Welcome' && (
        <Stack gap={space.lg} style={{ paddingTop: space.xl }}>
          <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="barbell" size={34} color={c.onAccent} />
          </View>
          <Text variant="display">Train, eat and recover — in one place.</Text>
          <Text tone="muted">A few quick questions set up your training, nutrition targets and dashboard. Skip anything optional; you can change everything later in Settings.</Text>
          <Card>
            <Stack gap={space.md}>
              {(
                [
                  ['flag-outline', 'Goals', 'Up to three, with the trade-offs explained.'],
                  ['restaurant-outline', 'Nutrition', 'Calories and macros you can see the maths for.'],
                  ['lock-closed-outline', 'Private', 'Your data stays on this device unless you turn on sync.'],
                  ['cloud-offline-outline', 'Offline', 'Everything works offline. AI is optional.'],
                ] as [IconName, string, string][]
              ).map(([icon, title, t]) => (
                <Row key={title} gap={space.md} align="flex-start">
                  <IconTile icon={icon} size={32} />
                  <View style={{ flex: 1 }}>
                    <Text variant="smallStrong">{title}</Text>
                    <Text variant="small" tone="muted">
                      {t}
                    </Text>
                  </View>
                </Row>
              ))}
              <Text variant="caption" tone="faint">
                We never sell health data or use it for advertising.
              </Text>
            </Stack>
          </Card>
          {!redo && (
            <Stack gap={space.xs}>
              <Button title="Restore from a backup" icon="refresh-circle-outline" variant="secondary" onPress={() => void pickBackup()} />
              <Text variant="caption" tone="muted" center>
                Moving from another phone or browser? Restore your Forge backup file instead of setting up again.
              </Text>
            </Stack>
          )}
          <Sheet visible={!!restoring} onClose={() => setRestoring(null)} title="Restore backup?" footer={<Button title="Restore" loading={restoreBusy} onPress={applyBackup} />}>
            {restoring && <RestoreBackupDetails backup={restoring.backup} name={restoring.name} />}
          </Sheet>
        </Stack>
      )}

      {STEPS[step] === 'About you' && (
        <Stack gap={space.lg}>
          <StepTitle title="Let’s get to know you" />
          <TextField label="Name (optional)" value={f.name} onChangeText={(v) => set('name', v)} placeholder="What should we call you?" autoCapitalize="words" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Weight unit</Text>
            <Segmented
              options={[
                { value: 'lb', label: 'Pounds (lb)' },
                { value: 'kg', label: 'Kilograms (kg)' },
              ]}
              value={f.unitWeight}
              onChange={(v) => set('unitWeight', v as WeightUnit)}
            />
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Height & distance</Text>
            <Segmented
              options={[
                { value: 'in', label: 'ft / in · miles' },
                { value: 'cm', label: 'cm · km' },
              ]}
              value={f.unitLength}
              onChange={(v) => setF((p) => ({ ...p, unitLength: v as LengthUnit, unitDistance: v === 'cm' ? 'km' : 'mi', unitFluid: v === 'cm' ? 'ml' : 'oz' }))}
            />
            <Text variant="caption" tone="muted">
              Distance in {f.unitDistance === 'km' ? 'kilometres' : 'miles'}, fluids in {f.unitFluid === 'ml' ? 'millilitres' : 'fluid ounces'}. Fine-tune any unit later in Settings › Units.
            </Text>
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Week starts on</Text>
            <Segmented
              options={[
                { value: 0, label: 'Monday' },
                { value: 6, label: 'Sunday' },
              ]}
              value={f.weekStart}
              onChange={(v) => set('weekStart', v)}
            />
          </Stack>
        </Stack>
      )}

      {STEPS[step] === 'Body' && (
        <Stack gap={space.lg}>
          <StepTitle title="Body basics" sub="Used to estimate your energy needs. Sex refers to physiology for the resting-energy equation." />
          <Segmented
            options={[
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
            ]}
            value={f.sex ?? ('' as Sex)}
            onChange={(v) => set('sex', v as Sex)}
          />
          <NumberField label="Age" value={f.age} onChangeValue={(v) => set('age', v)} decimals={0} keyboardType="number-pad" suffix="years" />
          {f.unitLength === 'cm' ? (
            <NumberField label="Height" value={f.heightCm} onChangeValue={(v) => set('heightCm', v)} decimals={1} suffix="cm" />
          ) : (
            <HeightFtIn cm={f.heightCm} onChange={(v) => set('heightCm', v)} />
          )}
          <NumberField label="Current weight" value={w(f.weightKg)} onChangeValue={(v) => set('weightKg', v == null ? null : toKg(v, f.unitWeight))} decimals={1} suffix={f.unitWeight} />
          <NumberField label="Body fat % (optional)" hint="If known — improves the resting-energy estimate (Katch–McArdle)." value={f.bodyFat} onChangeValue={(v) => set('bodyFat', v)} decimals={1} suffix="%" />
        </Stack>
      )}

      {STEPS[step] === 'Goal' && (
        <Stack gap={space.lg}>
          <StepTitle title="What are your goals?" sub="Pick your main goal first: it sets your calories and protein. You can add up to two more below." />
          <GoalPicker
            value={selection}
            showInfluences={false}
            onChange={(s, strategy) =>
              setF((p) => {
                const primaryChanged = s.primary !== p.goal;
                return {
                  ...p,
                  goal: s.primary,
                  secondaryGoals: s.secondary,
                  ...(strategy ? { strategy, customAdjust: null, ratePct: null } : primaryChanged ? { strategy: defaultStrategyForGoal(s.primary), customAdjust: null, ratePct: null } : null),
                  ...(primaryChanged && !WEIGHT_TARGET_GOALS.includes(s.primary) ? { targetWeightKg: null, targetDate: null } : null),
                };
              })
            }
            afterPrimary={
              weightGoal ? (
                <Card level={2}>
                  <TargetFields
                    goal={f.goal}
                    unit={f.unitWeight}
                    currentKg={f.weightKg}
                    targetKg={f.targetWeightKg}
                    targetDate={f.targetDate}
                    onChange={(v) => setF((p) => ({ ...p, targetWeightKg: v.targetKg, targetDate: v.targetKg == null ? null : v.targetDate }))}
                  />
                </Card>
              ) : null
            }
          />
        </Stack>
      )}

      {STEPS[step] === 'Training' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your training" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Experience</Text>
            <Segmented
              options={[
                { value: 'beginner', label: 'Beginner' },
                { value: 'intermediate', label: 'Intermediate' },
                { value: 'advanced', label: 'Advanced' },
              ]}
              value={f.experience}
              onChange={(v) => set('experience', v as Experience)}
            />
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Days you plan to train</Text>
            <Row gap={space.xs} wrap>
              {WEEKDAY_SHORT.map((d, i) => (
                <Chip key={d} label={d} selected={f.trainingDays.includes(i)} onPress={() => set('trainingDays', f.trainingDays.includes(i) ? f.trainingDays.filter((x) => x !== i) : [...f.trainingDays, i].sort())} />
              ))}
            </Row>
            <Text variant="caption" tone="muted">
              {f.trainingDays.length} days per week. Other days count as planned rest — never as missed.
            </Text>
          </Stack>
          <Stack gap={space.xs}>
            <Row gap={4}>
              <Text variant="smallStrong" style={{ flex: 1 }}>
                Sessions a week right now
              </Text>
              <InfoButton topic="current_vs_planned" size={16} />
            </Row>
            <Row gap={space.xs} wrap>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
                <Chip
                  key={n}
                  label={String(n)}
                  accessibilityLabel={`${n} sessions a week right now`}
                  selected={sessionsNow === n}
                  onPress={() => set('currentSessions', n === f.trainingDays.length ? null : n)}
                />
              ))}
            </Row>
            <Text variant="caption" tone="muted">
              {sessionsNow === f.trainingDays.length
                ? 'Same as your plan. Maintenance counts the training you do now.'
                : `Maintenance counts the ${sessionsNow} you do now; your plan of ${f.trainingDays.length} is shown as a what-if.`}
            </Text>
          </Stack>
          <NumberField label="Typical session length" value={f.sessionMinutes} onChangeValue={(v) => set('sessionMinutes', v ?? 0)} decimals={0} keyboardType="number-pad" suffix="min" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Equipment you have access to</Text>
            <OptionList multi options={EQUIPMENT_ACCESS} value={f.equipment} onChange={(v) => set('equipment', f.equipment.includes(v) ? f.equipment.filter((x) => x !== v) : [...f.equipment, v])} />
          </Stack>
          <TextField label="Injuries or limitations (optional)" value={f.injuries} onChangeText={(v) => set('injuries', v)} multiline placeholder="e.g. avoid overhead pressing (left shoulder)" />
          <Disclosure open={fineTune} onToggle={() => setFineTune((o) => !o)} title="Fine-tune training (optional)" sub="Style, sets, reps, equipment and priority muscles. Sensible defaults come from your goals.">
            <TrainingPrefsFields value={f.prefs} onChange={(p) => set('prefs', p)} suggested={suggestedTrainingPrefs(selection, f.experience)} />
          </Disclosure>
        </Stack>
      )}

      {STEPS[step] === 'Lifestyle' && (
        <Stack gap={space.lg}>
          <StepTitle title="Daily activity" sub="Outside of workouts and walking — steps and training are counted separately so nothing is double counted." />
          <OptionList options={ACTIVITY_LEVELS.map((a) => ({ value: a, label: ACTIVITY_LABELS[a].label, hint: ACTIVITY_LABELS[a].hint }))} value={f.activity} onChange={(v) => set('activity', v)} />
          <NumberField
            label="Average daily steps (optional)"
            hint="What you walk now. Connect Apple Health or Health Connect later to use real step data."
            value={f.avgSteps}
            onChangeValue={(v) => set('avgSteps', v)}
            decimals={0}
            keyboardType="number-pad"
          />
          <Stepper
            showLabel
            label="Daily step goal"
            hint="A target, not counted in maintenance until you walk it"
            value={f.stepGoal}
            step={500}
            min={2000}
            max={30000}
            format={(v) => v.toLocaleString('en-US')}
            onChange={(v) => set('stepGoal', v)}
          />
          {plan && <WhatIfList items={whatIfs} maintenance={plan.maintenance} />}
        </Stack>
      )}

      {STEPS[step] === 'Food' && (
        <Stack gap={space.lg}>
          <StepTitle title="Food preferences" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Diet</Text>
            <Row gap={space.xs} wrap>
              {DIETS.map((d) => (
                <Chip
                  key={d}
                  label={d}
                  selected={f.diet.includes(d)}
                  onPress={() => set('diet', d === 'No preference' ? ['No preference'] : f.diet.includes(d) ? f.diet.filter((x) => x !== d) : [...f.diet.filter((x) => x !== 'No preference'), d])}
                />
              ))}
            </Row>
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Allergies & intolerances</Text>
            <Row gap={space.xs} wrap>
              {ALLERGENS.map((d) => (
                <Chip key={d} label={d} selected={f.allergies.includes(d)} onPress={() => set('allergies', f.allergies.includes(d) ? f.allergies.filter((x) => x !== d) : [...f.allergies, d])} />
              ))}
            </Row>
            <Text variant="caption" tone="muted">
              {'Forge warns you when a food’s data or name suggests one of these. It can’t confirm a food is free of them — always check the label.'}
            </Text>
          </Stack>
          <Stack gap={space.xs}>
            <Row gap={4}>
              <Text variant="smallStrong" style={{ flex: 1 }}>
                Calorie approach
              </Text>
              <InfoButton topic="target_adjustment" size={16} />
            </Row>
            <Text variant="caption" tone="muted">{`Suggested for your main goal, ${FITNESS_GOAL_LABELS[f.goal].toLowerCase()}. Other goals don’t change calories.`}</Text>
            <OptionList
              options={(Object.keys(STRATEGY_LABELS) as CalorieStrategy[])
                .filter((s) => s !== 'custom' || f.strategy === 'custom')
                .map((s) => ({
                  value: s,
                  label: STRATEGY_LABELS[s].label,
                  hint:
                    s === 'custom'
                      ? `${signedKcal(f.customAdjust ?? 0)} kcal a day${f.ratePct != null ? ` (${Math.abs(f.ratePct)}% of body weight a week)` : ''}`
                      : f.weightKg
                        ? `${STRATEGY_LABELS[s].hint} · ${weeklyLabel((STRATEGY_ADJUST[s] * 7) / 7700, ((STRATEGY_ADJUST[s] * 7) / 7700 / f.weightKg) * 100, f.unitWeight)}`
                        : STRATEGY_LABELS[s].hint,
                }))}
              value={f.strategy}
              onChange={(v) => setF((p) => ({ ...p, strategy: v, ratePct: v === 'custom' ? p.ratePct : null }))}
            />
          </Stack>
          {weightGoal && f.weightKg && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Or choose a pace (optional)</Text>
              <Row gap={space.xs} wrap>
                {(f.goal === 'muscle_building' ? GAIN_PACES : LOSS_PACES).map((pct) => (
                  <Chip
                    key={pct}
                    label={`${Math.abs(pct)}% a week`}
                    accessibilityLabel={`${pct < 0 ? 'Lose' : 'Gain'} ${Math.abs(pct)}% of body weight a week`}
                    selected={f.strategy === 'custom' && f.ratePct === pct}
                    onPress={() => setAdjustment(adjustmentForRate(pct, f.weightKg!), pct)}
                  />
                ))}
                {pace && pace.days > 0 && (
                  <Chip
                    label="Match my target date"
                    icon="flag-outline"
                    selected={f.strategy === 'custom' && f.ratePct != null && Math.abs(f.ratePct - Math.round(pace.pctPerWeek * 100) / 100) < 1e-9}
                    onPress={() => setAdjustment(pace.adjustment, Math.round(pace.pctPerWeek * 100) / 100)}
                  />
                )}
              </Row>
              <Text variant="caption" tone="muted">
                % of body weight a week. Forge keeps any pace within its safety limits.
              </Text>
            </Stack>
          )}
        </Stack>
      )}

      {STEPS[step] === 'Sleep' && (
        <Stack gap={space.lg}>
          <StepTitle title="Sleep schedule" sub="Optional. Used for your sleep goal and to keep reminders out of your sleep window (24-hour time, e.g. 22:30)." />
          <TextField
            label="Usual bedtime"
            value={f.bedtime}
            onChangeText={(v) => set('bedtime', v)}
            placeholder="22:30"
            keyboardType="numbers-and-punctuation"
            error={f.bedtime && !validTime(f.bedtime) ? 'Use HH:MM' : undefined}
          />
          <TextField
            label="Usual wake time"
            value={f.wake}
            onChangeText={(v) => set('wake', v)}
            placeholder="06:30"
            keyboardType="numbers-and-punctuation"
            error={f.wake && !validTime(f.wake) ? 'Use HH:MM' : undefined}
          />
        </Stack>
      )}

      {STEPS[step] === 'Your plan' && (
        <Stack gap={space.lg}>
          <Text variant="title">Your starting plan</Text>
          {plan && ctx ? (
            <>
              <HeroCard>
                <Stack gap={space.xs}>
                  <Text variant="overline" tone="muted">
                    Daily calories
                  </Text>
                  <Text variant="metricLarge" tabular>
                    {plan.calories.kcal.toLocaleString('en-US')}
                  </Text>
                  <Text variant="small" tone="muted">
                    {`kcal a day · ${STRATEGY_LABELS[plan.strategy].label} · ${weeklyLabel(plan.calories.projectedKgPerWeek, (plan.calories.projectedKgPerWeek / f.weightKg!) * 100, f.unitWeight)}`}
                  </Text>
                </Stack>
                <Row gap={space.md} wrap>
                  <MacroTile label="Protein" grams={plan.macros.protein} color={c.protein} />
                  <MacroTile label="Carbs" grams={plan.macros.carbs} color={c.carbs} />
                  <MacroTile label="Fat" grams={plan.macros.fat} color={c.fat} />
                  <MacroTile label="Fiber" grams={plan.macros.fiber} color={c.fiber} />
                </Row>
                <MacroSplitBar m={{ kcal: plan.calories.kcal, protein: plan.macros.protein, carbs: plan.macros.carbs, fat: plan.macros.fat }} />
                <Row gap={space.sm} align="flex-start" style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md }}>
                  <View style={{ flex: 1 }}>
                    <Text variant="smallStrong">{`Maintenance ${plan.maintenance.toLocaleString('en-US', { maximumFractionDigits: 0 })} kcal`}</Text>
                    <Text variant="caption" tone="muted">
                      {plan.maintenanceSource === 'custom'
                        ? 'The number you set yourself'
                        : (() => {
                            const r = maintenanceRange(plan.maintenance);
                            return `Likely between ${r.low.toLocaleString('en-US')} and ${r.high.toLocaleString('en-US')} kcal. Logging food and weight narrows this down.`;
                          })()}
                    </Text>
                  </View>
                  <InfoButton topic="maintenance_range" size={16} />
                </Row>
              </HeroCard>

              <Card>
                <Disclosure open={adjusting} onToggle={() => setAdjusting((o) => !o)} title="Adjust targets" sub="Pick a different deficit or surplus. Forge explains anything outside its safety limits." plain>
                  <AdjustmentPicker ctx={ctx} unit={f.unitWeight} value={currentAdjust} onChange={(adj) => setAdjustment(adj)} />
                  <Text variant="caption" tone="muted">
                    Macros, a training/rest split and your own maintenance number are in Nutrition › Targets.
                  </Text>
                </Disclosure>
              </Card>

              <GoalInfluences selection={selection} />

              <WhatIfList items={whatIfs} maintenance={plan.maintenance} />

              <Card>
                <Stack gap={space.md}>
                  <Row gap={4}>
                    <Text variant="smallStrong" style={{ flex: 1 }}>
                      How we estimated maintenance
                    </Text>
                    <InfoButton topic="maintenance" size={16} />
                  </Row>
                  <MaintenanceBreakdown t={plan.tdee} activity={f.activity} sessionMinutes={f.sessionMinutes} plannedSessions={plannedSessionsPerWeek(draft)} />
                  <Text variant="caption" tone="muted">
                    An estimate to start from. After 2–3 weeks of logging food and weight, weekly check-ins adapt it to what you really burn.
                  </Text>
                </Stack>
              </Card>
              <Explanation sections={explainComputedPlan(planInputFor(f, draft, start.goal?.maintenance_override_kcal ?? null)!, plan, f.unitWeight === 'lb' ? 'lb' : 'kg')} />
              {[...plan.calories.warnings, ...plan.macros.notes].map((wn) => (
                <Row key={wn} gap={space.sm} align="flex-start">
                  <Icon name="information-circle-outline" size={18} color={c.warning} />
                  <Text variant="small" tone="muted" style={{ flex: 1 }}>
                    {wn}
                  </Text>
                </Row>
              ))}
            </>
          ) : (
            <Text tone="muted">Add your body basics to calculate targets — you can do this later in Nutrition.</Text>
          )}
          <Text variant="caption" tone="faint">
            Not medical advice. If you are pregnant, have a medical condition or an eating-disorder history, talk to a qualified professional before changing your diet.
          </Text>
        </Stack>
      )}
    </Screen>
  );
}

function StepTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <Stack gap={space.xs}>
      <Text variant="title">{title}</Text>
      {sub && (
        <Text variant="small" tone="muted">
          {sub}
        </Text>
      )}
    </Stack>
  );
}

/** A folded section: one 44 pt row that opens the fields underneath. */
function Disclosure({ open, onToggle, title, sub, children, plain }: { open: boolean; onToggle: () => void; title: string; sub?: string; children: ReactNode; plain?: boolean }) {
  const { c } = useTheme();
  const body = (
    <Stack gap={space.md}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={title}
        onPress={onToggle}
        style={({ pressed }) => ({ minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, opacity: pressed ? 0.8 : 1 })}
      >
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{title}</Text>
          {sub && (
            <Text variant="caption" tone="muted">
              {sub}
            </Text>
          )}
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.textMuted} />
      </Pressable>
      {open && children}
    </Stack>
  );
  if (plain) return body;
  return <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space.md }}>{body}</View>;
}

function HeightFtIn({ cm, onChange }: { cm: number | null; onChange: (cm: number | null) => void }) {
  // Round to a tenth of an inch first so 5 ft 11.96 in shows as 6 ft 0 in, never "5 ft 12 in".
  const totalIn = cm ? Math.round((cm / CM_PER_IN) * 10) / 10 : null;
  const [ft, setFt] = useState<number | null>(totalIn ? Math.floor(totalIn / 12) : null);
  const [inch, setInch] = useState<number | null>(totalIn ? Math.round((totalIn % 12) * 10) / 10 : null);
  const update = (a: number | null, b: number | null) => {
    setFt(a);
    setInch(b);
    onChange(a == null ? null : (a * 12 + (b ?? 0)) * CM_PER_IN);
  };
  return (
    <Row gap={space.sm} align="flex-start">
      <NumberField label="Height" accessibilityLabel="Height, feet" value={ft} onChangeValue={(v) => update(v, inch)} decimals={0} keyboardType="number-pad" suffix="ft" containerStyle={{ flex: 1 }} />
      {/* The visible label sits over the feet box only; screen readers still need to hear "inches". */}
      <NumberField label=" " accessibilityLabel="Height, inches" value={inch} onChangeValue={(v) => update(ft, v)} decimals={1} suffix="in" containerStyle={{ flex: 1 }} />
    </Row>
  );
}
