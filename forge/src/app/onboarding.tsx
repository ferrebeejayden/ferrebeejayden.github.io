/**
 * First-run setup (and "Redo setup" from Profile): Welcome, then five short steps with a progress
 * bar: About you, Body, Goals, Daily activity and Appearance (optional). Body and Daily activity
 * can be skipped with "Set up nutrition later" (Daily activity then drops out, and no targets are
 * saved until the person sets them up from Nutrition). Saving goes straight to
 * Home, where the app tour starts on a first run. Nothing is saved until the last step, except the
 * look on the Appearance step, which applies as you tap (Skip, or cancelling a redo, puts it
 * back). Training settings (experience, days, equipment, injuries, style), food and sleep are not
 * asked: the plan builder and Profile › Goals own them, and setup never changes them.
 * See features/onboarding/form.ts for what each step captures.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import type { AvatarConfig, Sex } from '@/core/types';
import { fromKg, toKg, trimNumber, type LengthUnit, type WeightUnit } from '@/core/units';
import { parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { getProfile, updatePreferences } from '@/db/repos/settings';
import { clearOwner, firstDownloadPending, getOwner } from '@/features/account/ownership';
import { endSession } from '@/services/auth';
import { cancelSync, syncNow } from '@/services/sync';
import { recordBackup } from '@/features/app/notices';
import { ActivityStep } from '@/features/onboarding/ActivityStep';
import {
  canContinue,
  initialForm,
  NUTRITION_STEPS,
  OPTIONAL_STEPS,
  selectionOf,
  stepProgress,
  stepsFor,
  WEIGHT_TARGET_GOALS,
  withGoals,
  withNutritionLater,
  withNutritionNow,
  withoutGoals,
  type OnboardingForm,
} from '@/features/onboarding/form';
import { GoalPicker } from '@/features/onboarding/GoalPicker';
import { Disclosure, FeatureRow, FieldLabel, HeightFtIn, NutritionLater, StepProgress, StepTitle } from '@/features/onboarding/parts';
import { loadOnboardingStart, saveOnboarding } from '@/features/onboarding/save';
import { LAYOUT_INFO } from '@/features/home/layout';
import { TargetFields } from '@/features/onboarding/TargetFields';
import { normalizeAvatar, sameAvatar } from '@/features/profile/avatar';
import { resolvedAvatar } from '@/features/profile/AvatarEditor';
import { AvatarEditorModal } from '@/features/profile/AvatarEditorModal';
import { discardAvatarFile } from '@/features/profile/avatarPhoto';
import { RestoreBackupDetails } from '@/features/settings/RestoreBackupDetails';
import { AppearanceQuickPicker } from '@/features/settings/appearance/QuickPicker';
import { lookOf, type LookState } from '@/features/settings/appearance/model';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { pickTextFile } from '@/services/files';
import { backendConfigured } from '@/services/supabase';
import { Avatar } from '@/ui/Avatar';
import { InfoButton } from '@/ui/components';
import { confirm, NumberField, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Logo } from '@/ui/Logo';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const sameLook = (a: LookState, b: LookState) => JSON.stringify(a) === JSON.stringify(b);
const WELCOME_CENTRED = { flexGrow: 1, justifyContent: 'center' } as const;

/**
 * Setup, unless this device signed in to download an account's data and the download hasn't
 * finished: setting up from scratch then would make a second, newer setup that wins over the
 * account's settings, goals and targets on every device.
 */
export default function Onboarding() {
  const downloading = useLive(firstDownloadPending, [], ['kv:sync.firstDownload', 'kv:account.owner']);
  return downloading ? <FinishDownload /> : <OnboardingSteps />;
}

function FinishDownload() {
  const owner = useLive(getOwner, [], ['kv:account.owner']);
  const [busy, setBusy] = useState<'sync' | 'out' | null>(null);
  const retry = async () => {
    setBusy('sync');
    const s = await syncNow();
    setBusy(null);
    if (!s.ok) return toast(s.error ?? 'Sync failed. Try again when you’re connected.');
    toast(s.pulled ? `${s.pulled} items downloaded.` : 'Downloaded.');
    if (getProfile().onboarded_at) router.replace('/');
  };
  const leave = async () => {
    setBusy('out');
    await cancelSync();
    await endSession();
    clearOwner();
    updatePreferences({ sync_enabled: false });
    setBusy(null);
    toast('Signed out. You can set up Forge on this device without an account.');
  };
  return (
    <Screen title="Almost there" subtitle={owner ? `Signed in as ${owner.email}` : undefined}>
      <Card>
        <Stack gap={space.sm}>
          <Text variant="bodyStrong">Your data hasn’t finished downloading</Text>
          <Text variant="small" tone="muted">
            Forge needs your account’s data on this device before you carry on, so your settings, goals and targets stay as you set them. Connect to the internet and try again.
          </Text>
        </Stack>
      </Card>
      <Button title="Try again" icon="cloud-download-outline" loading={busy === 'sync'} disabled={busy != null} onPress={() => void retry()} />
      <Button title="Sign out and use Forge without an account" variant="ghost" loading={busy === 'out'} disabled={busy != null} onPress={() => void leave()} />
    </Screen>
  );
}

function OnboardingSteps() {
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
  // The look when the current step opened, so Skip can put it back.
  const entryLook = useRef<LookState>(initialLook);
  const [restoring, setRestoring] = useState<{ backup: Backup; name: string } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const owner = useLive(getOwner, [], ['kv:account.owner']);
  // First run with accounts available: Create an account / Sign in / Continue without an account.
  const accountChoice = !redo && backendConfigured() && !owner;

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

  // Daily activity drops out once nutrition is set up later (Body or Daily activity skipped).
  const STEPS = stepsFor(f);
  const name = STEPS[step];
  const selection = selectionOf(f);
  const weightGoal = f.goalsChosen && WEIGHT_TARGET_GOALS.includes(f.goal);

  const finish = () => {
    const before = existing.avatar ?? null;
    const after = normalizeAvatar(f.avatar);
    const avatarChanged = !sameAvatar(before, after);
    const saved = saveOnboarding(start, f, initial);
    // The photo in use is kept; a saved photo that was replaced or removed is deleted from the device.
    kept.current = avatarChanged ? (after?.kind === 'photo' ? (after.photoUri ?? null) : null) : (before?.photoUri ?? null);
    if (avatarChanged && before?.photoUri && before.photoUri !== kept.current) discardAvatarFile(before.photoUri);
    if (redo) {
      toast(saved.homeLayout ? `Setup saved. Home now uses the ${LAYOUT_INFO[saved.homeLayout].title} layout.` : 'Setup saved');
      // Back to the tabs: the profile editor underneath read the old values and must not be reused.
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
    } else router.replace('/'); // Home: the app tour starts there.
  };
  const goTo = (n: number) => {
    entryLook.current = lookOf(prefs);
    setStep(n);
  };
  const last = step === STEPS.length - 1;
  const next = () => {
    // Body answered: nutrition is set up now after all (Daily activity comes back).
    if (name === 'Body') setF(withNutritionNow);
    if (last) finish();
    else goTo(step + 1);
  };
  /**
   * Skip an optional step. Body and Daily activity: "Set up nutrition later" (the step's answers
   * go back to how setup found them, no targets are worked out, and Daily activity drops out of
   * the steps, so the same index is the next step after it). Appearance: the look goes back to
   * what it was when the step opened.
   */
  const skip = () => {
    if (NUTRITION_STEPS.includes(name)) {
      setF((p) => withNutritionLater(p, name, initial));
      goTo(name === 'Daily activity' ? step : step + 1);
      return;
    }
    if (name === 'Appearance' && !sameLook(lookOf(prefs), entryLook.current)) updatePreferences(entryLook.current);
    next();
  };
  const w = (kg: number | null) => (kg == null ? null : Number(trimNumber(fromKg(kg, f.unitWeight), 1)));
  const progress = stepProgress(step, STEPS.length);
  const primaryTitle = step === 0 ? (redo ? 'Continue' : accountChoice ? 'Continue without an account' : 'Get started') : last ? (redo ? 'Save changes' : 'Get started') : 'Continue';

  return (
    <Screen
      // A fresh screen per step starts at the top instead of keeping the previous step's scroll.
      key={`${step}-${name}`}
      back={false}
      close={redo}
      onBack={redo ? () => void cancel() : undefined}
      title={redo ? 'Redo setup' : undefined}
      largeTitle={false}
      // First run: the welcome sits in the middle of the window instead of leaving the lower half
      // empty on tablets and desktop (a taller-than-the-window welcome still starts at the top).
      contentStyle={name === 'Welcome' && !redo ? WELCOME_CENTRED : undefined}
      footer={
        <Row gap={space.sm}>
          {step > 0 && <Button title="Back" variant="secondary" onPress={() => goTo(step - 1)} style={{ flex: 1 }} />}
          <Button title={primaryTitle} variant={step === 0 && accountChoice ? 'ghost' : undefined} onPress={next} disabled={!canContinue(name, f)} style={{ flex: 2 }} />
        </Row>
      }
    >
      {progress && (
        <StepProgress
          current={progress.current}
          total={progress.total}
          name={name}
          onSkip={OPTIONAL_STEPS.includes(name) ? skip : undefined}
          skipLabel={NUTRITION_STEPS.includes(name) ? `Skip ${name}: set up nutrition later` : undefined}
        />
      )}

      {name === 'Welcome' && (
        <Stack gap={space.lg} style={{ paddingTop: space.lg }}>
          <View style={{ alignItems: 'center', gap: space.md }}>
            <Logo size={76} />
            <Stack gap={space.xs} style={{ alignItems: 'center' }}>
              <Text variant="display" center accessibilityRole="header">
                Forge
              </Text>
              <Text tone="muted" center>
                {redo ? 'Every answer starts from what is saved now. Close at any time to keep everything as it is.' : 'Your workouts, meals, water, sleep, steps and weight in one place.'}
              </Text>
            </Stack>
          </View>
          {!redo && (
            <>
              <Stack gap={space.md} style={{ paddingHorizontal: space.xs }}>
                <FeatureRow icon="barbell-outline" title="Training that fits" text="Plans built around your goals, days and equipment." />
                <FeatureRow icon="restaurant-outline" title="Nutrition that adapts" text="Calorie and macro targets that adapt to your intake and weight trend, only when you say so." />
                <FeatureRow icon="heart-outline" title="Health in one place" text="Sleep, steps, water, habits and recovery." />
                <FeatureRow icon="trending-up-outline" title="Progress you can see" text="Strength, body weight trend and a level that grows with your training." />
                <FeatureRow
                  icon="shield-checkmark-outline"
                  title="Private and free"
                  text={backendConfigured() ? 'Saved on this device and works offline. An account is optional. No ads, never sold.' : 'Stored on this device and works offline. No account, no ads, never sold.'}
                  right={<InfoButton topic="offline_use" size={16} />}
                />
              </Stack>
              <Stack gap={space.xs}>
                {accountChoice && (
                  <>
                    <Button title="Create an account" icon="person-add-outline" onPress={() => router.push({ pathname: '/account/create', params: { from: 'welcome' } })} accessibilityHint="Keeps your data safe in the cloud and on your other devices" />
                    <Button title="Sign in" variant="secondary" icon="log-in-outline" onPress={() => router.push({ pathname: '/account/sign-in', params: { from: 'welcome' } })} accessibilityHint="Already use Forge? Your data comes with you" />
                  </>
                )}
                {!!owner && !redo && (
                  <Text variant="small" tone="success" center>
                    {`Signed in as ${owner.email}. Your setup is saved to your account.`}
                  </Text>
                )}
                <Button title="Restore from a backup" icon="refresh-circle-outline" variant="ghost" onPress={() => void pickBackup()} accessibilityHint="New phone or browser? Restore your Forge backup instead of setting up again" />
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
                {f.avatar ? 'Tap Change to edit or remove it.' : 'Optional: make a custom avatar, add a photo or skip it. Your initials are used until then.'}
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
            <Text variant="caption" tone="muted">
              {`Fluids in ${f.unitFluid === 'ml' ? 'millilitres' : 'fluid ounces'}. Fine-tune any of these later in Settings › Units.`}
            </Text>
          </Stack>
          <AvatarEditorModal visible={avatarOpen} onClose={() => setAvatarOpen(false)} value={f.avatar} onChange={onAvatar} name={f.name} />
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
            <NumberField label="Height" plausible="heightCm" value={f.heightCm} onChangeValue={(v) => set('heightCm', v)} decimals={1} suffix="cm" />
          ) : (
            <HeightFtIn cm={f.heightCm} onChange={(v) => set('heightCm', v)} />
          )}
          <NumberField label="Current weight" plausible="bodyWeightKg" toBase={(v) => toKg(v, f.unitWeight)} value={w(f.weightKg)} onChangeValue={(v) => set('weightKg', v == null ? null : toKg(v, f.unitWeight))} decimals={1} suffix={f.unitWeight} />
          <NumberField label="Body fat % (optional)" plausible="bodyFatPct" hint="If you know it. It refines the resting-energy estimate." value={f.bodyFat} onChangeValue={(v) => set('bodyFat', v)} decimals={1} suffix="%" />
          <NutritionLater onPress={skip} redo={redo} />
        </Stack>
      )}

      {name === 'Goals' && (
        <Stack gap={space.lg}>
          <StepTitle title="Your goals" sub="Pick a main goal and up to two more. Home starts with widgets for your main goal, and your training plan comes later, from the Training tab." />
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
                    heightCm={f.heightCm}
                    age={f.age}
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

      {name === 'Daily activity' && (
        <Stack gap={space.lg}>
          <ActivityStep f={f} setF={setF} start={start} initial={initial} />
          <NutritionLater onPress={skip} redo={redo} />
        </Stack>
      )}

      {name === 'Appearance' && (
        <Stack gap={space.lg}>
          <StepTitle title="Pick a look" sub="Applies as you tap. Optional: Skip keeps the current look. More in Profile › Appearance." />
          <AppearanceQuickPicker />
        </Stack>
      )}
    </Screen>
  );
}
