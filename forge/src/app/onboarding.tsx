/**
 * First-run setup (and "Redo setup" from Profile): Welcome, then eight short steps with a
 * progress bar. Optional steps can be skipped; nothing is saved until the last step, except the
 * look on the Appearance step, which applies as you tap (Skip, or cancelling a redo, puts it
 * back). See features/onboarding/form.ts for what each step captures.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { STANDARD_ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { suggestedTrainingPrefs } from '@/core/nutrition/goals';
import type { EnergyContext } from '@/core/nutrition/targetEditor';
import type { AvatarConfig, Experience, Sex } from '@/core/types';
import { fromKg, toKg, trimNumber, type LengthUnit, type WeightUnit } from '@/core/units';
import { parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { getProfile, updatePreferences } from '@/db/repos/settings';
import { recordBackup } from '@/features/app/notices';
import { WhatIfList } from '@/features/nutrition/editor';
import { explainComputedPlan, planWhatIfs } from '@/features/nutrition/plan';
import { GoalNutritionNote, IntensityPicker, MaintenanceDetails, TargetOptionPicker, TargetSummary, WorkDayPicker } from '@/features/nutrition/targetsUi';
import {
  adjustmentOf,
  canContinue,
  initialForm,
  OPTIONAL_STEPS,
  ONBOARDING_STEPS as STEPS,
  planInputFor,
  profileDraft,
  selectionOf,
  sessionsNowFor,
  STEP_FIELDS,
  stepProgress,
  targetPace,
  toggleDay,
  toggleDiet,
  validTime,
  WEIGHT_TARGET_GOALS,
  withAdjustment,
  withGoals,
  withOccupation,
  withoutGoals,
  type OnboardingForm,
} from '@/features/onboarding/form';
import { GoalInfluences, GoalPicker } from '@/features/onboarding/GoalPicker';
import { Disclosure, FeatureRow, FieldLabel, HeightFtIn, StepProgress, StepTitle, WeekdayToggles } from '@/features/onboarding/parts';
import { loadOnboardingStart, onboardingPlan, saveOnboarding, targetsWillUpdate } from '@/features/onboarding/save';
import { TargetFields } from '@/features/onboarding/TargetFields';
import { TrainingPrefsFields } from '@/features/onboarding/TrainingPrefsFields';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { AvatarEditor, resolvedAvatar } from '@/features/profile/AvatarEditor';
import { discardAvatarFile } from '@/features/profile/avatarPhoto';
import { ALLERGENS, DIETS, EQUIPMENT_ACCESS } from '@/features/profile/options';
import { RestoreBackupDetails } from '@/features/settings/RestoreBackupDetails';
import { AppearanceQuickPicker } from '@/features/settings/appearance/QuickPicker';
import { lookOf, type LookState } from '@/features/settings/appearance/model';
import { usePrefs } from '@/hooks/usePrefs';
import { pickTextFile } from '@/services/files';
import { Avatar } from '@/ui/Avatar';
import { InfoButton } from '@/ui/components';
import { confirm, NumberField, Segmented, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Logo } from '@/ui/Logo';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const sameLook = (a: LookState, b: LookState) => JSON.stringify(a) === JSON.stringify(b);

export default function Onboarding() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [start] = useState(loadOnboardingStart);
  const existing = start.profile;
  // Redoing setup from Profile: every answer starts from what is saved now, and it can be cancelled.
  const redo = !!existing.onboarded_at;
  const [initial] = useState(() => initialForm(start));
  const [initialLook] = useState(() => lookOf(start.prefs));
  const [step, setStep] = useState(0);
  const [f, setF] = useState<OnboardingForm>(initial);
  const set = <K extends keyof OnboardingForm>(k: K, v: OnboardingForm[K]) => setF((p) => ({ ...p, [k]: v }));
  // What the current step started from, so Skip can put it back.
  const entry = useRef<{ form: OnboardingForm; look: LookState }>({ form: initial, look: initialLook });
  const [restoring, setRestoring] = useState<{ backup: Backup; name: string } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);

  // Photos picked during setup: any that are not saved are deleted from the device on the way out.
  const picked = useRef(new Set<string>());
  const kept = useRef<string | null>(existing.avatar?.photoUri ?? null);
  useEffect(
    () => () => {
      for (const uri of picked.current) if (uri !== kept.current) discardAvatarFile(uri);
    },
    [],
  );
  const onAvatar = (v: AvatarConfig | null) => {
    if (v?.photoUri && v.photoUri !== existing.avatar?.photoUri) picked.current.add(v.photoUri);
    set('avatar', v);
  };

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

  const lookChanged = !sameLook(lookOf(prefs), initialLook);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial) || lookChanged;
  const cancel = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your saved profile, goals, targets and look stay as they were.', confirm: 'Discard', destructive: true }))) return;
    if (lookChanged) updatePreferences(initialLook);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const name = STEPS[step];
  const draft = useMemo(() => profileDraft(existing, f), [existing, f]);
  const selection = selectionOf(f);
  const plan = useMemo(() => onboardingPlan(start, f), [start, f]);
  const planInput = useMemo(() => planInputFor(f, draft, start.goal?.maintenance_override_kcal ?? null), [f, draft, start.goal]);
  const whatIfs = useMemo(() => (f.weightKg ? planWhatIfs(draft, f.weightKg, f.bodyFat, f.stepGoal, f.method) : []), [draft, f.weightKg, f.bodyFat, f.stepGoal, f.method]);
  const ctx: EnergyContext | null = plan && f.sex && f.weightKg ? { maintenance: plan.maintenance, bmr: plan.estimate.bmr, sex: f.sex, weightKg: f.weightKg, goal: f.goal } : null;
  const weightGoal = f.goalsChosen && WEIGHT_TARGET_GOALS.includes(f.goal);
  const pace = targetPace(f.weightKg, f.targetWeightKg, f.targetDate);
  const sessionsNow = f.currentSessions ?? f.trainingDays.length;
  const updatesTargets = targetsWillUpdate(start, f, initial);

  const finish = () => {
    const before = existing.avatar ?? null;
    const after = normalizeAvatar(f.avatar);
    const avatarChanged = !sameAvatar(before, after);
    saveOnboarding(start, f, initial);
    // The photo in use is kept; a saved photo that was replaced or removed is deleted from the device.
    kept.current = avatarChanged ? (after?.kind === 'photo' ? (after.photoUri ?? null) : null) : (before?.photoUri ?? null);
    if (avatarChanged && before?.photoUri && before.photoUri !== kept.current) discardAvatarFile(before.photoUri);
    if (redo) {
      toast('Setup saved');
      // Back to the tabs: the profile editor underneath read the old values and must not be reused.
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
    } else router.replace('/');
  };
  const goTo = (n: number) => {
    entry.current = { form: f, look: lookOf(prefs) };
    setStep(n);
  };
  const next = () => (step === STEPS.length - 1 ? finish() : goTo(step + 1));
  /** Skip an optional step: its answers go back to what they were when it opened. */
  const skip = () => {
    const fields = STEP_FIELDS[name] ?? [];
    const was = entry.current;
    setF((p) => {
      const out = { ...p };
      for (const k of fields) (out as Record<string, unknown>)[k] = was.form[k];
      return out;
    });
    if (name === 'Appearance' && !sameLook(lookOf(prefs), was.look)) updatePreferences(was.look);
    goTo(step + 1);
  };
  const w = (kg: number | null) => (kg == null ? null : Number(trimNumber(fromKg(kg, f.unitWeight), 1)));
  const progress = stepProgress(step);
  const last = step === STEPS.length - 1;
  const primaryTitle = step === 0 ? (redo ? 'Continue' : 'Get started') : last ? (redo ? 'Save changes' : 'Get started') : 'Continue';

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
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => goTo(step - 1)} style={{ flex: 1 }} />}
          <Button title={primaryTitle} onPress={next} disabled={!canContinue(name, f)} style={{ flex: 2 }} />
        </Row>
      }
    >
      {progress && <StepProgress current={progress.current} total={progress.total} name={name} onSkip={OPTIONAL_STEPS.includes(name) ? skip : undefined} />}

      {name === 'Welcome' && (
        <Stack gap={space.lg} style={{ paddingTop: space.lg }}>
          <View style={{ alignItems: 'center', gap: space.md }}>
            <Logo size={76} />
            <Stack gap={space.xs} style={{ alignItems: 'center' }}>
              <Text variant="display" center accessibilityRole="header">
                Forge
              </Text>
              <Text tone="muted" center>
                {redo ? 'Every answer starts from what is saved now. Close at any time to keep everything as it is.' : 'Train, eat and recover with one plan that fits your goals.'}
              </Text>
            </Stack>
          </View>
          {!redo && (
            <>
              <Card>
                <Stack gap={space.lg}>
                  <FeatureRow icon="barbell-outline" title="Training that fits" text="Plans built around your goals, days and equipment." />
                  <FeatureRow icon="restaurant-outline" title="Targets you can check" text="Calories and macros, with the maths a tap away." />
                  <FeatureRow icon="cloud-offline-outline" title="Works offline" text="Tracking works without a connection; food search, sync and Friends need one." right={<InfoButton topic="offline_use" size={16} />} />
                </Stack>
              </Card>
              <Text variant="caption" tone="faint" center>
                Your data stays on this device unless you turn on sync. Forge never sells health data.
              </Text>
              <Stack gap={space.xs}>
                <Button title="Restore from a backup" icon="refresh-circle-outline" variant="secondary" onPress={() => void pickBackup()} />
                <Text variant="caption" tone="muted" center>
                  New phone or browser? Restore your Forge backup instead of setting up again.
                </Text>
              </Stack>
            </>
          )}
          <Sheet visible={!!restoring} onClose={() => setRestoring(null)} title="Restore backup?" footer={<Button title="Restore" loading={restoreBusy} onPress={applyBackup} />}>
            {restoring && <RestoreBackupDetails backup={restoring.backup} name={restoring.name} />}
          </Sheet>
        </Stack>
      )}

      {name === 'About you' && (
        <Stack gap={space.lg}>
          <StepTitle title="About you" sub="Optional, except the units. Change any of it later in Profile." />
          <Row gap={space.md}>
            <Avatar avatar={resolvedAvatar(f.avatar)} name={f.name} size={56} label="Your profile picture" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong">Profile picture</Text>
              <Text variant="caption" tone="muted">
                {f.avatar ? 'Tap Change to edit or remove it.' : 'Optional. Your initials are used until you add one.'}
              </Text>
            </View>
            <Button title={f.avatar ? 'Change' : 'Add'} variant="secondary" size="sm" accessibilityLabel={f.avatar ? 'Change profile picture' : 'Add profile picture'} onPress={() => setAvatarOpen(true)} />
          </Row>
          <TextField label="Name (optional)" value={f.name} onChangeText={(v) => set('name', v)} placeholder="What should we call you?" autoCapitalize="words" />
          <Stack gap={space.xs}>
            <FieldLabel>Weight unit</FieldLabel>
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
            <FieldLabel>Height & distance</FieldLabel>
            <Segmented
              options={[
                { value: 'in', label: 'ft / in · miles' },
                { value: 'cm', label: 'cm · km' },
              ]}
              value={f.unitLength}
              onChange={(v) => setF((p) => ({ ...p, unitLength: v as LengthUnit, unitDistance: v === 'cm' ? 'km' : 'mi', unitFluid: v === 'cm' ? 'ml' : 'oz' }))}
            />
            <Text variant="caption" tone="muted">
              {`Fluids in ${f.unitFluid === 'ml' ? 'millilitres' : 'fluid ounces'}. Fine-tune any unit later in Settings › Units.`}
            </Text>
          </Stack>
          <Sheet visible={avatarOpen} onClose={() => setAvatarOpen(false)} title="Profile picture" footer={<Button title="Done" onPress={() => setAvatarOpen(false)} />}>
            <AvatarEditor value={f.avatar} onChange={onAvatar} name={f.name} previewSize={80} />
          </Sheet>
        </Stack>
      )}

      {name === 'Body' && (
        <Stack gap={space.lg}>
          <StepTitle title="Body basics" sub="For your energy estimate. Sex means physiology here, for the resting-energy equation." />
          <Segmented
            accessibilityLabel="Sex"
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
          <NumberField label="Body fat % (optional)" hint="If you know it. It refines the resting-energy estimate." value={f.bodyFat} onChangeValue={(v) => set('bodyFat', v)} decimals={1} suffix="%" />
        </Stack>
      )}

      {name === 'Goals' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your goals" />
          <GoalPicker
            value={selection}
            empty={!f.goalsChosen}
            showInfluences={false}
            onChange={(s, strategy) => setF((p) => withGoals(p, s, strategy))}
            onClear={() => setF((p) => withoutGoals(p))}
            afterPrimary={
              weightGoal ? (
                <Disclosure title="Target weight" sub={f.targetWeightKg != null ? `${w(f.targetWeightKg)} ${f.unitWeight}` : 'Optional. Add one to see the pace it needs.'} defaultOpen={f.targetWeightKg != null}>
                  <TargetFields
                    goal={f.goal}
                    unit={f.unitWeight}
                    currentKg={f.weightKg}
                    targetKg={f.targetWeightKg}
                    targetDate={f.targetDate}
                    onChange={(v) => setF((p) => ({ ...p, targetWeightKg: v.targetKg, targetDate: v.targetKg == null ? null : v.targetDate }))}
                  />
                </Disclosure>
              ) : null
            }
          />
        </Stack>
      )}

      {name === 'Training' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your training plan" sub="What you want to do. The next step asks what you do now." />
          <Stack gap={space.xs}>
            <FieldLabel>Experience</FieldLabel>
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
            <FieldLabel>Week starts on</FieldLabel>
            <Segmented
              accessibilityLabel="Week starts on"
              options={[
                { value: 0, label: 'Monday' },
                { value: 6, label: 'Sunday' },
              ]}
              value={f.weekStart}
              onChange={(v) => set('weekStart', v)}
            />
          </Stack>
          <Stack gap={space.xs}>
            <FieldLabel>Days you plan to train</FieldLabel>
            <WeekdayToggles value={f.trainingDays} weekStart={f.weekStart} onToggle={(d) => set('trainingDays', toggleDay(f.trainingDays, d))} />
            <Text variant="caption" tone="muted">
              {`${f.trainingDays.length} ${f.trainingDays.length === 1 ? 'day' : 'days'} a week. Other days are planned rest, never missed.`}
            </Text>
          </Stack>
          <NumberField label="Typical session length" value={f.sessionMinutes} onChangeValue={(v) => set('sessionMinutes', v ?? 0)} decimals={0} keyboardType="number-pad" suffix="min" />
          <Stack gap={space.xs}>
            <FieldLabel>Equipment you can use</FieldLabel>
            <Row gap={space.xs} wrap>
              {EQUIPMENT_ACCESS.map((e) => (
                <Chip
                  key={e.value}
                  label={e.label}
                  selected={f.equipment.includes(e.value)}
                  onPress={() => set('equipment', f.equipment.includes(e.value) ? f.equipment.filter((x) => x !== e.value) : [...f.equipment, e.value])}
                />
              ))}
            </Row>
          </Stack>
          <Disclosure title="Injuries and training style (optional)" sub="Limitations, style, sets, reps and priority muscles. Defaults come from your goals.">
            <TextField label="Injuries or limitations (optional)" value={f.injuries} onChangeText={(v) => set('injuries', v)} multiline placeholder="e.g. avoid overhead pressing (left shoulder)" />
            <TrainingPrefsFields value={f.prefs} onChange={(p) => set('prefs', p)} suggested={suggestedTrainingPrefs(selection, f.experience)} />
          </Disclosure>
        </Stack>
      )}

      {name === 'Right now' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your activity now" sub="What you do today sets your starting maintenance. Training you plan but don’t do yet isn’t counted." />
          <Stack gap={space.xs}>
            <Stepper showLabel label="Training sessions a week now" value={sessionsNow} step={1} min={0} max={14} onChange={(n) => set('currentSessions', sessionsNowFor(n, f.trainingDays.length))} />
            <Row gap={4} align="flex-start">
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                {sessionsNow === f.trainingDays.length ? 'The same as your plan.' : `Your plan of ${f.trainingDays.length} shows as a what-if on the last step.`}
              </Text>
              <InfoButton topic="current_vs_planned" size={15} />
            </Row>
          </Stack>
          <IntensityPicker value={f.intensity ?? 'moderate'} onChange={(v) => set('intensity', v)} />
          <WorkDayPicker value={f.occupation} onChange={(o) => setF((p) => withOccupation(p, o))} emptyHint={redo ? undefined : 'Pick the closest. It sets how much you move outside workouts.'} />
          <NumberField label="Average daily steps (optional)" hint="What you walk now, if you know it." value={f.avgSteps} onChangeValue={(v) => set('avgSteps', v)} decimals={0} keyboardType="number-pad" />
          <Stepper
            showLabel
            label="Daily step goal"
            hint="Counted in maintenance once you walk it"
            value={f.stepGoal}
            step={500}
            min={2000}
            max={30000}
            format={(v) => v.toLocaleString('en-US')}
            onChange={(v) => set('stepGoal', v)}
          />
          {plan && plan.method === 'standard' && (
            <Card level={2}>
              <Row gap={space.sm} align="flex-start">
                <Icon name="speedometer-outline" size={18} color={c.textMuted} style={{ marginTop: 1 }} />
                <Text variant="small" style={{ flex: 1 }}>
                  {`Suggested activity level: ${STANDARD_ACTIVITY_LABELS[plan.activity.level].label.toLowerCase()} (×\u00a0${plan.activity.multiplier}). You can change it on the last step.`}
                </Text>
              </Row>
            </Card>
          )}
        </Stack>
      )}

      {name === 'Food & sleep' && (
        <Stack gap={space.lg}>
          <StepTitle title="Food and sleep" sub="Optional. Skip it if you like; it’s all in Profile later." />
          <Stack gap={space.xs}>
            <FieldLabel>Diet</FieldLabel>
            <Row gap={space.xs} wrap>
              {DIETS.map((d) => (
                <Chip key={d} label={d} selected={f.diet.includes(d)} onPress={() => set('diet', toggleDiet(f.diet, d))} />
              ))}
            </Row>
          </Stack>
          <Stack gap={space.xs}>
            <FieldLabel>Allergies & intolerances</FieldLabel>
            <Row gap={space.xs} wrap>
              {ALLERGENS.map((d) => (
                <Chip key={d} label={d} selected={f.allergies.includes(d)} onPress={() => set('allergies', f.allergies.includes(d) ? f.allergies.filter((x) => x !== d) : [...f.allergies, d])} />
              ))}
            </Row>
            <Text variant="caption" tone="muted">
              {'Forge warns you when a food looks like it contains one. Always check the label.'}
            </Text>
          </Stack>
          <Stack gap={space.xs}>
            <FieldLabel>Sleep (24-hour time)</FieldLabel>
            <Row gap={space.sm} align="flex-start">
              <TextField
                label="Usual bedtime"
                value={f.bedtime}
                onChangeText={(v) => set('bedtime', v)}
                placeholder="22:30"
                keyboardType="numbers-and-punctuation"
                error={f.bedtime && !validTime(f.bedtime) ? 'Use HH:MM' : undefined}
                containerStyle={{ flex: 1 }}
              />
              <TextField
                label="Usual wake time"
                value={f.wake}
                onChangeText={(v) => set('wake', v)}
                placeholder="06:30"
                keyboardType="numbers-and-punctuation"
                error={f.wake && !validTime(f.wake) ? 'Use HH:MM' : undefined}
                containerStyle={{ flex: 1 }}
              />
            </Row>
            <Text variant="caption" tone="muted">
              Sets your sleep goal and keeps reminders out of your sleep.
            </Text>
          </Stack>
        </Stack>
      )}

      {name === 'Appearance' && (
        <Stack gap={space.lg}>
          <StepTitle title="Pick a look" sub="Applies as you tap. Optional: Skip keeps the current look. More in Profile › Appearance." />
          <AppearanceQuickPicker />
        </Stack>
      )}

      {name === 'Your plan' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your starting plan" sub="An estimate to start from. Weekly check-ins adjust it to what you really burn." />
          {plan && ctx && planInput ? (
            <>
              <Card>
                <TargetSummary plan={plan} weightKg={f.weightKg!} unit={f.unitWeight} sections={explainComputedPlan(planInput, plan, f.unitWeight === 'lb' ? 'lb' : 'kg')} />
              </Card>
              <GoalNutritionNote plan={plan} />
              <Card>
                <Stack gap={space.md}>
                  <Row gap={4}>
                    <Text variant="h3" style={{ flex: 1 }}>
                      Calorie target
                    </Text>
                    <InfoButton topic="target_adjustment" size={16} />
                  </Row>
                  <TargetOptionPicker ctx={ctx} unit={f.unitWeight} value={adjustmentOf(f)} onChange={(adj) => setF((p) => withAdjustment(p, adj))} />
                  {weightGoal && pace && pace.days > 0 && (
                    <Chip
                      label="Match my target date"
                      icon="flag-outline"
                      selected={f.strategy === 'custom' && f.ratePct != null && Math.abs(f.ratePct - Math.round(pace.pctPerWeek * 100) / 100) < 1e-9}
                      onPress={() => setF((p) => withAdjustment(p, pace.adjustment, Math.round(pace.pctPerWeek * 100) / 100))}
                      style={{ alignSelf: 'flex-start' }}
                    />
                  )}
                </Stack>
              </Card>
              <Disclosure title="Maintenance estimate" sub="Method and activity level. Forge suggests one; you can choose.">
                <MaintenanceDetails plan={plan} onMethod={(m) => set('method', m === 'standard' ? null : m)} onActivity={(l) => set('standardActivity', l)} />
              </Disclosure>
              {whatIfs.length > 0 && (
                <Disclosure title="What if" sub="How walking more or training your plan would change maintenance.">
                  <WhatIfList items={whatIfs} maintenance={plan.maintenance} />
                </Disclosure>
              )}
              <Disclosure title="What your goals change" sub="Nutrition, training and health, goal by goal.">
                <GoalInfluences selection={selection} />
              </Disclosure>
              {[...plan.calories.warnings, ...plan.macros.notes].map((wn) => (
                <Row key={wn} gap={space.sm} align="flex-start">
                  <Icon name="information-circle-outline" size={18} color={c.warning} />
                  <Text variant="small" tone="muted" style={{ flex: 1 }}>
                    {wn}
                  </Text>
                </Row>
              ))}
              {redo && (
                <SwitchRow
                  label="Update my nutrition targets"
                  value={updatesTargets}
                  onChange={(v) => set('applyTargets', v)}
                  hint={updatesTargets ? 'Saving replaces your targets with this plan.' : 'Your current targets stay as they are.'}
                />
              )}
            </>
          ) : (
            <Text tone="muted">Add your body basics to calculate targets. You can also do this later in Nutrition.</Text>
          )}
          <Text variant="caption" tone="faint">
            Not medical advice. If you are pregnant, have a medical condition or an eating-disorder history, talk to a qualified professional before changing your diet.
          </Text>
        </Stack>
      )}
    </Screen>
  );
}
