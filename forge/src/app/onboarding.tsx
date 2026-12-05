import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { ageFromBirthDate, birthDateFromAge, hmToMinutes, today, WEEKDAY_SHORT } from '@/core/dates';
import { ACTIVITY_LABELS } from '@/core/nutrition/energy';
import { defaultStrategyForGoal, STRATEGY_LABELS, type CalorieStrategy } from '@/core/nutrition/targets';
import { ACTIVITY_LEVELS, FITNESS_GOAL_LABELS, FITNESS_GOALS, type ActivityLevel, type Experience, type FitnessGoal, type Sex } from '@/core/types';
import { CM_PER_IN, fromKg, toKg, trimNumber, type DistanceUnit, type FluidUnit, type LengthUnit, type WeightUnit } from '@/core/units';
import { batch } from '@/db/bus';
import { db } from '@/db/driver';
import { parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { latestBodyFat, latestWeightKg, logMeasurement } from '@/db/repos/body';
import { listGyms, saveGym } from '@/db/repos/gyms';
import { getActiveGoal, getPreferences, getProfile, setGoal, updateGoal, updatePreferences, updateProfile, type Goal, type Preferences, type Profile } from '@/db/repos/settings';
import { Explanation } from '@/features/nutrition/components';
import { applyPlan, computePlan, explainComputedPlan } from '@/features/nutrition/plan';
import { DEFAULT_WATER_ML, deviceLocale, localeDefaults } from '@/features/profile/locale';
import { ALLERGENS, DIETS, EQUIPMENT_ACCESS } from '@/features/profile/options';
import { RestoreBackupDetails } from '@/features/settings/RestoreBackupDetails';
import { pickTextFile } from '@/services/files';
import { confirm, NumberField, OptionList, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Chip, Icon, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { recordBackup } from '@/features/app/notices';

interface Form {
  name: string;
  unitWeight: WeightUnit;
  unitLength: LengthUnit;
  unitDistance: DistanceUnit;
  unitFluid: FluidUnit;
  weekStart: number;
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyFat: number | null;
  goal: FitnessGoal;
  targetWeightKg: number | null;
  experience: Experience;
  trainingDays: number[];
  sessionMinutes: number;
  equipment: string[];
  activity: ActivityLevel;
  avgSteps: number | null;
  diet: string[];
  allergies: string[];
  strategy: CalorieStrategy;
  bedtime: string;
  wake: string;
  injuries: string;
}

const STEPS = ['Welcome', 'About you', 'Body', 'Goal', 'Training', 'Lifestyle', 'Food', 'Sleep', 'Your plan'] as const;

export default function Onboarding() {
  const { c } = useTheme();
  const [existing] = useState(getProfile);
  // Redoing setup from Profile: every answer starts from what is saved now, and it can be cancelled.
  const redo = !!existing.onboarded_at;
  const [start] = useState(() => {
    const prefs = getPreferences();
    const goal = getActiveGoal();
    const latestKg = latestWeightKg();
    const latestBf = latestBodyFat();
    return { prefs, goal, latestKg, latestBf, form: initialForm(existing, prefs, goal, latestKg, latestBf) };
  });
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Form>(start.form);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const [restoring, setRestoring] = useState<{ backup: Backup; name: string } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);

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
  const dirty = JSON.stringify(f) !== JSON.stringify(start.form);
  const cancel = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your saved profile, goal and targets stay as they were.', confirm: 'Discard', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const profileDraft: Profile = useMemo(
    () => ({
      ...existing,
      display_name: f.name.trim() || null,
      sex: f.sex,
      birth_date: f.age ? birthDateFromAge(f.age) : null,
      height_cm: f.heightCm,
      activity_level: f.activity,
      avg_steps: f.avgSteps,
      experience: f.experience,
      training_days: f.trainingDays,
      session_minutes: f.sessionMinutes,
    }),
    [existing, f],
  );
  const plan = useMemo(
    () => (f.weightKg ? computePlan({ profile: profileDraft, weightKg: f.weightKg, bodyFatPct: f.bodyFat, goal: f.goal, strategy: f.strategy }) : null),
    [profileDraft, f.weightKg, f.bodyFat, f.goal, f.strategy],
  );

  const validTime = (t: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.trim());
  const canNext = (() => {
    switch (STEPS[step]) {
      case 'Body':
        return (
          !!f.sex &&
          !!f.age &&
          f.age >= 13 &&
          f.age <= 100 &&
          !!f.heightCm &&
          f.heightCm > 100 &&
          f.heightCm < 250 &&
          !!f.weightKg &&
          f.weightKg > 30 &&
          f.weightKg < 350 &&
          (f.bodyFat == null || (f.bodyFat >= 3 && f.bodyFat <= 60))
        );
      case 'Training':
        return f.sessionMinutes >= 10;
      case 'Sleep':
        return (!f.bedtime || validTime(f.bedtime)) && (!f.wake || validTime(f.wake));
      default:
        return true;
    }
  })();

  const finish = () => {
    const prev = start.prefs;
    batch(() =>
      db().tx(() => {
        const unitChanged = !redo || prev.unit_weight !== f.unitWeight;
        const fluidChanged = prev.unit_fluid !== f.unitFluid;
        updatePreferences({
          unit_weight: f.unitWeight,
          unit_length: f.unitLength,
          unit_distance: f.unitDistance,
          unit_fluid: f.unitFluid,
          week_start: f.weekStart,
          // Only reset the bar and plates when the weight unit actually changes (keeps a custom bar on redo).
          ...(unitChanged ? { bar_weight_kg: f.unitWeight === 'kg' ? 20 : 20.411656, plates: [] } : {}),
          // Swap an untouched default water goal to the round number of the new unit (2.5 L / 100 fl oz).
          ...(fluidChanged && prev.water_goal_ml === DEFAULT_WATER_ML[prev.unit_fluid] ? { water_goal_ml: DEFAULT_WATER_ML[f.unitFluid] } : {}),
        });
        updateProfile({
          display_name: profileDraft.display_name,
          sex: f.sex,
          // Keep an exact birth date when the age didn't change.
          birth_date: existing.birth_date && f.age === ageFromBirthDate(existing.birth_date) ? existing.birth_date : profileDraft.birth_date,
          height_cm: f.heightCm,
          activity_level: f.activity,
          avg_steps: f.avgSteps,
          experience: f.experience,
          training_days: f.trainingDays,
          session_minutes: f.sessionMinutes,
          equipment_access: f.equipment,
          diet_prefs: f.diet.filter((d) => d !== 'No preference'),
          allergies: f.allergies,
          sleep_bedtime: f.bedtime.trim() || null,
          sleep_wake: f.wake.trim() || null,
          injuries: f.injuries.trim() || null,
          onboarded_at: existing.onboarded_at ?? Date.now(),
        });
        // Log a weigh-in / body fat only when it is new or changed (redoing setup must not add duplicates).
        if (f.weightKg && (start.latestKg == null || Math.abs(f.weightKg - start.latestKg) >= 0.05)) logMeasurement({ kind: 'weight', value: f.weightKg });
        if (f.bodyFat && (start.latestBf == null || Math.abs(f.bodyFat - start.latestBf) >= 0.05)) logMeasurement({ kind: 'body_fat', value: f.bodyFat });
        // Same goal type: update it in place so its start date and start weight are kept.
        if (start.goal && start.goal.type === f.goal) updateGoal(start.goal.id, { target_weight_kg: f.targetWeightKg, calorie_strategy: f.strategy });
        else
          setGoal({
            type: f.goal,
            started_on: today(),
            start_weight_kg: f.weightKg,
            target_weight_kg: f.targetWeightKg,
            target_body_fat: null,
            calorie_strategy: f.strategy,
            custom_adjust_kcal: f.strategy === 'custom' ? (start.goal?.custom_adjust_kcal ?? null) : null,
            notes: null,
          });
        if (plan) applyPlan(plan, 'calculated');
        if ((f.equipment.includes('commercial_gym') || f.equipment.includes('home_gym')) && listGyms().length === 0) {
          const id = saveGym({ name: f.equipment.includes('commercial_gym') ? 'My Gym' : 'Home Gym', is_default: true });
          updatePreferences({ active_gym_id: id });
        }
        if (f.bedtime && f.wake && validTime(f.bedtime) && validTime(f.wake)) {
          const min = (hmToMinutes(f.wake) - hmToMinutes(f.bedtime) + 1440) % 1440;
          if (min >= 300) updatePreferences({ sleep_goal_min: Math.round(min / 15) * 15 });
        }
      }),
    );
    if (redo) {
      toast('Setup saved');
      // Back to the tabs: the profile editor underneath read the old values and must not be reused.
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
    } else router.replace('/');
  };

  const next = () => (step === STEPS.length - 1 ? finish() : setStep(step + 1));
  const w = (kg: number | null) => (kg == null ? null : Number(trimNumber(fromKg(kg, f.unitWeight), 1)));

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
        <Text variant="caption" tone="muted">
          Step {step + 1} of {STEPS.length} · {STEPS[step]}
        </Text>
      </View>

      {STEPS[step] === 'Welcome' && (
        <Stack gap={space.lg} style={{ paddingTop: space.xl }}>
          <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="barbell" size={34} color={c.onAccent} />
          </View>
          <Text variant="display">Train, eat and recover — in one place.</Text>
          <Text tone="muted">A few questions set up your training, nutrition targets and dashboard. You can change everything later in Profile.</Text>
          <Card>
            <Stack gap={space.sm}>
              {[
                ['lock-closed-outline', 'Your data stays on this device unless you turn on sync.'],
                ['cloud-offline-outline', 'Everything works offline. AI is optional.'],
                ['shield-checkmark-outline', 'We never sell health data or use it for advertising.'],
              ].map(([icon, t]) => (
                <Row key={t} gap={space.sm} align="flex-start">
                  <Icon name={icon as 'lock-closed-outline'} size={18} color={c.accent} />
                  <Text variant="small" style={{ flex: 1 }}>
                    {t}
                  </Text>
                </Row>
              ))}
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
          <Text variant="title">Let’s get to know you</Text>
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
          <Text variant="title">Body basics</Text>
          <Text tone="muted" variant="small">
            Used to estimate your energy needs. Sex refers to physiology for the BMR equation.
          </Text>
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
          <NumberField label="Body fat % (optional)" hint="If known — improves the BMR estimate (Katch-McArdle)." value={f.bodyFat} onChangeValue={(v) => set('bodyFat', v)} decimals={1} suffix="%" />
        </Stack>
      )}

      {STEPS[step] === 'Goal' && (
        <Stack gap={space.lg}>
          <Text variant="title">What’s your main goal?</Text>
          <OptionList options={FITNESS_GOALS.map((g) => ({ value: g, label: FITNESS_GOAL_LABELS[g] }))} value={f.goal} onChange={(g) => setF((p) => ({ ...p, goal: g, strategy: defaultStrategyForGoal(g) }))} />
          {(f.goal === 'fat_loss' || f.goal === 'muscle_building' || f.goal === 'recomposition') && (
            <NumberField label="Target weight (optional)" value={w(f.targetWeightKg)} onChangeValue={(v) => set('targetWeightKg', v == null ? null : toKg(v, f.unitWeight))} decimals={1} suffix={f.unitWeight} />
          )}
        </Stack>
      )}

      {STEPS[step] === 'Training' && (
        <Stack gap={space.lg}>
          <Text variant="title">Your training</Text>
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
            <Text variant="smallStrong">Preferred training days</Text>
            <Row gap={space.xs} wrap>
              {WEEKDAY_SHORT.map((d, i) => (
                <Chip key={d} label={d} selected={f.trainingDays.includes(i)} onPress={() => set('trainingDays', f.trainingDays.includes(i) ? f.trainingDays.filter((x) => x !== i) : [...f.trainingDays, i].sort())} />
              ))}
            </Row>
            <Text variant="caption" tone="muted">
              {f.trainingDays.length} days per week. Other days count as planned rest — never as missed.
            </Text>
          </Stack>
          <NumberField label="Typical session length" value={f.sessionMinutes} onChangeValue={(v) => set('sessionMinutes', v ?? 0)} decimals={0} keyboardType="number-pad" suffix="min" />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Equipment you have access to</Text>
            <OptionList multi options={EQUIPMENT_ACCESS} value={f.equipment} onChange={(v) => set('equipment', f.equipment.includes(v) ? f.equipment.filter((x) => x !== v) : [...f.equipment, v])} />
          </Stack>
          <TextField label="Injuries or limitations (optional)" value={f.injuries} onChangeText={(v) => set('injuries', v)} multiline placeholder="e.g. avoid overhead pressing (left shoulder)" />
        </Stack>
      )}

      {STEPS[step] === 'Lifestyle' && (
        <Stack gap={space.lg}>
          <Text variant="title">Daily activity</Text>
          <Text variant="small" tone="muted">
            Outside of workouts and walking — steps and training are counted separately so nothing is double counted.
          </Text>
          <OptionList options={ACTIVITY_LEVELS.map((a) => ({ value: a, label: ACTIVITY_LABELS[a].label, hint: ACTIVITY_LABELS[a].hint }))} value={f.activity} onChange={(v) => set('activity', v)} />
          <NumberField
            label="Average daily steps (optional)"
            hint="Connect Apple Health or Health Connect later to use real step data."
            value={f.avgSteps}
            onChangeValue={(v) => set('avgSteps', v)}
            decimals={0}
            keyboardType="number-pad"
          />
        </Stack>
      )}

      {STEPS[step] === 'Food' && (
        <Stack gap={space.lg}>
          <Text variant="title">Food preferences</Text>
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
            <Text variant="smallStrong">Calorie approach</Text>
            <OptionList
              options={(Object.keys(STRATEGY_LABELS) as CalorieStrategy[])
                .filter((s) => s !== 'custom' || start.goal?.calorie_strategy === 'custom')
                .map((s) => ({ value: s, label: STRATEGY_LABELS[s].label, hint: STRATEGY_LABELS[s].hint }))}
              value={f.strategy}
              onChange={(v) => set('strategy', v)}
            />
          </Stack>
        </Stack>
      )}

      {STEPS[step] === 'Sleep' && (
        <Stack gap={space.lg}>
          <Text variant="title">Sleep schedule</Text>
          <Text variant="small" tone="muted">
            Optional. Used for your sleep goal and to keep reminders out of your sleep window (24-hour time, e.g. 22:30).
          </Text>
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
          {plan ? (
            <>
              <Card>
                <Stack gap={space.sm}>
                  <Text variant="overline" tone="muted">
                    Daily calories
                  </Text>
                  <Text variant="metricLarge">{plan.calories.kcal.toLocaleString()}</Text>
                  <Text variant="small" tone="muted">
                    Estimated maintenance {Math.round(plan.tdee.tdee).toLocaleString()} kcal · {STRATEGY_LABELS[plan.strategy].label}
                  </Text>
                  <Row gap={space.md} style={{ marginTop: space.sm }}>
                    <Macro label="Protein" g={plan.macros.protein} color={c.protein} />
                    <Macro label="Carbs" g={plan.macros.carbs} color={c.carbs} />
                    <Macro label="Fat" g={plan.macros.fat} color={c.fat} />
                    <Macro label="Fiber" g={plan.macros.fiber} color={c.fiber} />
                  </Row>
                </Stack>
              </Card>
              <Card level={2}>
                <Stack gap={6}>
                  <Text variant="smallStrong">How we estimated maintenance</Text>
                  <Breakdown label={`Resting (BMR, ${plan.tdee.bmrMethod === 'katch_mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor'})`} v={plan.tdee.bmr} />
                  <Breakdown label="Daily life (excl. walking & exercise)" v={plan.tdee.lifestyle} />
                  <Breakdown label="Steps" v={plan.tdee.steps} />
                  <Breakdown label="Training" v={plan.tdee.training} />
                  <Text variant="caption" tone="muted">
                    This is an estimate. After 2–3 weeks of logging food and weight, weekly check-ins adapt it to your real expenditure.
                  </Text>
                </Stack>
              </Card>
              <Explanation sections={explainComputedPlan({ profile: profileDraft, weightKg: f.weightKg!, bodyFatPct: f.bodyFat, goal: f.goal, strategy: f.strategy }, plan, f.unitWeight === 'lb' ? 'lb' : 'kg')} />
              {[...plan.calories.warnings, ...plan.macros.notes].map((wn) => (
                <Row key={wn} gap={space.sm} align="flex-start">
                  <Icon name="information-circle-outline" size={18} color={c.warning} />
                  <Text variant="small" tone="muted" style={{ flex: 1 }}>
                    {wn}
                  </Text>
                </Row>
              ))}
              {f.targetWeightKg && f.weightKg && plan.calories.projectedKgPerWeek !== 0 && (
                <Text variant="small" tone="muted">
                  At this target you’d change about {trimNumber(Math.abs(fromKg(plan.calories.projectedKgPerWeek, f.unitWeight)), 2)} {f.unitWeight}/week (estimate).
                </Text>
              )}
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

/**
 * First run: units and week start from the device locale. Redoing setup: every answer starts
 * from what is saved (units, goal, latest weigh-in), so nothing silently resets.
 */
function initialForm(p: Profile, prefs: Preferences, goal: Goal | null, weightKg: number | null, bodyFat: number | null): Form {
  const loc = localeDefaults(deviceLocale());
  const redo = !!p.onboarded_at;
  const goalType: FitnessGoal = goal?.type ?? 'muscle_building';
  return {
    name: p.display_name ?? '',
    unitWeight: redo ? prefs.unit_weight : loc.unitWeight,
    unitLength: redo ? prefs.unit_length : loc.unitLength,
    unitDistance: redo ? prefs.unit_distance : loc.unitDistance,
    unitFluid: redo ? prefs.unit_fluid : loc.unitFluid,
    weekStart: redo ? prefs.week_start : loc.weekStart,
    sex: p.sex,
    age: p.birth_date ? ageFromBirthDate(p.birth_date) : null,
    heightCm: p.height_cm,
    weightKg,
    bodyFat,
    goal: goalType,
    targetWeightKg: goal?.target_weight_kg ?? null,
    experience: p.experience,
    trainingDays: p.training_days.length ? p.training_days : [0, 1, 3, 4],
    sessionMinutes: p.session_minutes || 60,
    equipment: p.equipment_access.length ? p.equipment_access : ['commercial_gym'],
    activity: p.activity_level,
    avgSteps: p.avg_steps,
    diet: p.diet_prefs,
    allergies: p.allergies,
    strategy: goal?.calorie_strategy ?? defaultStrategyForGoal(goalType),
    bedtime: p.sleep_bedtime ?? '',
    wake: p.sleep_wake ?? '',
    injuries: p.injuries ?? '',
  };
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

function Macro({ label, g, color }: { label: string; g: number; color: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <View style={{ height: 3, borderRadius: 2, backgroundColor: color, width: 20 }} />
      <Text variant="h3" tabular>
        {g}g
      </Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}

function Breakdown({ label, v }: { label: string; v: number }) {
  return (
    <Row justify="space-between">
      <Text variant="small" tone="muted" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="smallStrong" tabular>
        {Math.round(v).toLocaleString()} kcal
      </Text>
    </Row>
  );
}
