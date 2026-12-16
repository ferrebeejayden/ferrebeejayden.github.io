/**
 * "Set up your targets": what Nutrition › Targets shows before there is anything to work targets
 * out from (no saved targets and no body basics, e.g. after "Set up nutrition later" in setup,
 * audit HH-6). Nothing is invented: it asks for sex, age, height and weight, saves them (profile
 * and a weigh-in) and hands over to the targets editor, which then shows its calculated estimate.
 * People who already know their numbers can enter them by hand instead, from an empty start.
 */
import { useState } from 'react';
import { View } from 'react-native';

import { ageFromBirthDate } from '@/core/dates';
import type { Sex } from '@/core/types';
import { fromKg, toKg, trimNumber } from '@/core/units';
import { latestBodyFat, latestWeightKg } from '@/db/repos/body';
import { HeightFtIn } from '@/features/onboarding/parts';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { NumberField, Segmented, toast } from '@/ui/inputs';
import { Screen } from '@/ui/layout';
import { Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

import { bodyBasicsValid, saveBodyBasics } from './bodyBasics';

export function TargetsSetup({ onReady, onByHand }: { onReady: () => void; onByHand: () => void }) {
  const prefs = usePrefs();
  const profile = useProfile();
  const [sex, setSex] = useState<Sex | null>(profile.sex);
  const [age, setAge] = useState<number | null>(profile.birth_date ? ageFromBirthDate(profile.birth_date) : null);
  const [heightCm, setHeightCm] = useState<number | null>(profile.height_cm);
  const [weightKg, setWeightKg] = useState<number | null>(() => latestWeightKg());
  const [bodyFat, setBodyFat] = useState<number | null>(() => latestBodyFat());
  const u = prefs.unit_weight;
  const shownWeight = weightKg == null ? null : Number(trimNumber(fromKg(weightKg, u), 1));
  const valid = bodyBasicsValid({ sex, age, heightCm, weightKg, bodyFat });

  const save = () => {
    if (!valid || !sex || age == null || heightCm == null || weightKg == null) return;
    saveBodyBasics({ sex, age, heightCm, weightKg, bodyFat }, profile.birth_date);
    toast('Body basics saved');
    onReady();
  };

  return (
    <Screen back title="Targets" footer={<Button title="Work out my targets" icon="calculator-outline" full disabled={!valid} onPress={save} />}>
      <Stack gap={space.lg}>
        <Card>
          <Row gap={space.md} align="flex-start">
            <IconTile icon="flag-outline" size={40} iconSize={20} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text variant="h3" accessibilityRole="header">
                Set up your targets
              </Text>
              <Text variant="small" tone="muted">
                Forge works out calories and macros from your body and how active you are. Nothing is filled in until you add these. Change any of it later.
              </Text>
            </View>
          </Row>
        </Card>
        <Stack gap={space.md}>
          <Text variant="overline" tone="muted" accessibilityRole="header">
            Body basics
          </Text>
          <Segmented
            accessibilityLabel="Sex"
            options={[
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
            ]}
            value={sex ?? ('' as Sex)}
            onChange={(v) => setSex(v as Sex)}
          />
          <Text variant="caption" tone="muted">
            Sex means physiology here, for the resting-energy equation.
          </Text>
          <NumberField label="Age" value={age} onChangeValue={setAge} decimals={0} keyboardType="number-pad" suffix="years" />
          {prefs.unit_length === 'cm' ? (
            <NumberField label="Height" plausible="heightCm" value={heightCm} onChangeValue={setHeightCm} decimals={1} suffix="cm" />
          ) : (
            <HeightFtIn cm={heightCm} onChange={setHeightCm} />
          )}
          <NumberField
            label="Current weight"
            plausible="bodyWeightKg"
            toBase={(v) => toKg(v, u)}
            value={shownWeight}
            onChangeValue={(v) => setWeightKg(v == null ? null : toKg(v, u))}
            decimals={1}
            suffix={u}
          />
          <NumberField label="Body fat % (optional)" plausible="bodyFatPct" hint="If you know it. It refines the resting-energy estimate." value={bodyFat} onChangeValue={setBodyFat} decimals={1} suffix="%" />
          <Text variant="caption" tone="muted">
            Your weight is saved as a weigh-in. Next, the targets screen asks how you train and shows the calculated targets before anything is saved.
          </Text>
        </Stack>
        <Stack gap={space.xs} style={{ alignItems: 'flex-start' }}>
          <Text variant="small" tone="muted">
            Already have numbers from a coach or dietitian?
          </Text>
          <Button title="Enter targets by hand" variant="ghost" size="sm" icon="create-outline" onPress={onByHand} />
        </Stack>
      </Stack>
    </Screen>
  );
}
