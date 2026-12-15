import { router } from 'expo-router';
import { useState } from 'react';

import { normalizeGoals, suggestedTrainingPrefs } from '@/core/nutrition/goals';
import type { Experience, TrainingPrefs } from '@/core/types';
import { getActiveGoal, getProfile, updateProfile } from '@/db/repos/settings';
import { TrainingPrefsFields } from '@/features/onboarding/TrainingPrefsFields';
import { cleanPrescription, prefsWithPrescription } from '@/features/plans/builder/answers';
import { PrescriptionFields } from '@/features/plans/builder/PrescriptionFields';
import { EXPERIENCE_OPTIONS } from '@/features/profile/options';
import { confirm, Segmented, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** Settings › Training preferences: what onboarding's "Fine-tune training" saved, all editable. */
export default function TrainingPrefsScreen() {
  const [saved] = useState(getProfile);
  const [goal] = useState(getActiveGoal);
  const [prefs, setPrefs] = useState<TrainingPrefs>(saved.training_prefs ?? {});
  const [experience, setExperience] = useState<Experience>(saved.experience);
  const suggested = suggestedTrainingPrefs(normalizeGoals(goal?.type ?? 'general_health', saved.secondary_goals), experience);
  const dirty = JSON.stringify(prefs) !== JSON.stringify(saved.training_prefs ?? {}) || experience !== saved.experience;

  const leave = async () => {
    if (dirty && !(await confirm({ title: 'Discard changes?', message: 'Your training preferences haven’t been saved.', confirm: 'Discard', destructive: true }))) return;
    if (router.canGoBack()) router.back();
    else router.replace('/settings/goals');
  };
  const save = () => {
    updateProfile({ training_prefs: prefs, experience });
    toast('Training preferences saved');
    if (router.canGoBack()) router.back();
    else router.replace('/settings/goals');
  };

  return (
    <Screen back onBack={() => void leave()} title="Training preferences" footer={<Button title="Save" full onPress={save} disabled={!dirty} />}>
      <Text variant="small" tone="muted">
        Used when Forge suggests workouts, sets and reps. Anything you leave alone follows your goals and experience.
      </Text>
      <Section title="Experience">
        <Stack gap={space.xs}>
          <Segmented options={EXPERIENCE_OPTIONS.map((e) => ({ value: e.value as Experience, label: e.label }))} value={experience} onChange={setExperience} accessibilityLabel="Experience" />
          <Text variant="caption" tone="muted">
            {EXPERIENCE_OPTIONS.find((e) => e.value === experience)?.hint}
          </Text>
        </Stack>
      </Section>
      <Section title="Preferences">
        <TrainingPrefsFields value={prefs} onChange={setPrefs} suggested={suggested} hideSetsReps />
      </Section>
      <Section title="Sets, reps and effort">
        <PrescriptionFields
          value={{ workingSets: prefs.workingSets ?? null, prescription: cleanPrescription(prefs.prescription), legacyReps: prefs.prescription?.compoundReps ? null : (prefs.repRange ?? null) }}
          onChange={(v) => setPrefs(prefsWithPrescription(prefs, v))}
          level={experience}
          volumeStyle={prefs.volumeStyle}
        />
      </Section>
      {Object.keys(prefs).length > 0 && (
        <Button
          title="Reset to suggestions"
          variant="ghost"
          icon="refresh-outline"
          onPress={() => {
            setPrefs({});
            toast('Back to the suggestions for your goals');
          }}
        />
      )}
    </Screen>
  );
}
