/**
 * Onboarding's Daily activity step: exactly what the calorie target reads about the day now.
 * Training sessions a week ("I don't train yet" = 0), and when training: how long, what kind
 * and (cardio only) how hard;
 * the work or study day; average steps, or "Not sure" and an activity level the person picks.
 * Nothing is assumed: each answer is given (or "not sure" with a visible choice) before Continue.
 * Once everything is answered it shows the starting target, which Nutrition › Targets can change.
 */
import { useMemo, type Dispatch, type SetStateAction } from 'react';

import { roundKcal, STANDARD_ACTIVITY_ORDER } from '@/core/nutrition/energy';
import { CARDIO_EFFORT_LABELS, DAILY_LIFE_LABELS, SESSION_TYPE_LABELS, SESSION_TYPES, usesEffort, type CardioEffort } from '@/core/nutrition/forgeEstimate';
import { COVERAGE_NOTE } from '@/core/nutrition/safety';
import type { TrainingIntensity } from '@/core/types';
import { WorkDayPicker } from '@/features/nutrition/targetsUi';
import { NumberField, OptionList, Stepper, SwitchRow } from '@/ui/inputs';
import { Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { MAX_SESSIONS, missingActivity, SESSION_CHOICES, SESSION_MINUTE_CHOICES, trainsNow, withOccupation, withSessions, withSteps, withStepsUnsure, type OnboardingForm, type OnboardingStart } from './form';
import { FieldLabel, StepTitle } from './parts';
import { onboardingPlan, targetsWillUpdate } from './save';

const INTENSITIES: readonly TrainingIntensity[] = ['light', 'moderate', 'hard'];
const EFFORT_OF: Record<TrainingIntensity, CardioEffort> = { light: 'easy', moderate: 'moderate', hard: 'hard' };

export function ActivityStep({ f, setF, start, initial }: { f: OnboardingForm; setF: Dispatch<SetStateAction<OnboardingForm>>; start: OnboardingStart; initial: OnboardingForm }) {
  const { c } = useTheme();
  const plan = useMemo(() => onboardingPlan(start, f), [start, f]);
  const missing = missingActivity(f);
  const trains = trainsNow(f);
  const sessions = f.currentSessions;
  const many = sessions != null && sessions >= 7;
  const minuteChoices = f.sessionMinutes != null && !SESSION_MINUTE_CHOICES.includes(f.sessionMinutes as (typeof SESSION_MINUTE_CHOICES)[number]) ? [...SESSION_MINUTE_CHOICES, f.sessionMinutes].sort((a, b) => a - b) : [...SESSION_MINUTE_CHOICES];
  const redo = !f.firstRun;
  const updatesTargets = targetsWillUpdate(start, f, initial);

  return (
    <Stack gap={space.lg}>
      <StepTitle title="Your daily activity" sub="So your calorie target fits your day. Answer for what you do now, not what you plan to do." />

      <Stack gap={space.xs}>
        <FieldLabel>Training sessions a week now</FieldLabel>
        <Row gap={space.xs} wrap>
          <Chip label="I don’t train yet" selected={sessions === 0} onPress={() => setF((p) => withSessions(p, 0))} />
          {SESSION_CHOICES.filter((n) => n > 0).map((n) => (
            <Chip key={n} label={String(n)} accessibilityLabel={`${n} ${n === 1 ? 'session' : 'sessions'} a week`} selected={sessions === n} onPress={() => setF((p) => withSessions(p, n))} />
          ))}
          <Chip label="7 or more" selected={many} onPress={() => setF((p) => withSessions(p, Math.max(7, p.currentSessions ?? 7)))} />
        </Row>
        {many && (
          <Stepper showLabel label="Sessions a week" hint="Two in one day count as two" value={sessions ?? 7} step={1} min={7} max={MAX_SESSIONS} onChange={(n) => setF((p) => withSessions(p, n))} />
        )}
      </Stack>

      {trains && (
        <>
          <Stack gap={space.xs}>
            <FieldLabel>About how long is a session?</FieldLabel>
            <Row gap={space.xs} wrap>
              {minuteChoices.map((m) => (
                <Chip key={m} label={`${m} min`} accessibilityLabel={`${m} minutes`} selected={f.sessionMinutes === m} onPress={() => setF((p) => ({ ...p, sessionMinutes: m }))} />
              ))}
            </Row>
          </Stack>
          <Stack gap={space.xs}>
            <FieldLabel>What kind of training, mostly?</FieldLabel>
            <Row gap={space.xs} wrap>
              {SESSION_TYPES.map((t) => (
                <Chip
                  key={t}
                  label={SESSION_TYPE_LABELS[t].label}
                  accessibilityLabel={`${SESSION_TYPE_LABELS[t].label}: ${SESSION_TYPE_LABELS[t].hint}`}
                  selected={f.sessionType === t}
                  onPress={() => setF((p) => ({ ...p, sessionType: t }))}
                />
              ))}
            </Row>
            <Text variant="caption" tone="faint">
              More than one kind? Add the others later in Nutrition › Targets.
            </Text>
          </Stack>
          {usesEffort(f.sessionType) && (
            <Stack gap={space.xs}>
              <FieldLabel>How hard are your sessions?</FieldLabel>
              <OptionList
                options={INTENSITIES.map((v) => ({ value: v, label: CARDIO_EFFORT_LABELS[EFFORT_OF[v]].label, hint: CARDIO_EFFORT_LABELS[EFFORT_OF[v]].hint }))}
                value={f.intensity ?? []}
                onChange={(v) => setF((p) => ({ ...p, intensity: v }))}
              />
            </Stack>
          )}
        </>
      )}

      <WorkDayPicker value={f.occupation} onChange={(o) => setF((p) => withOccupation(p, o))} emptyHint={redo ? undefined : 'Pick the closest. It sets how much you move outside workouts.'} />

      <Stack gap={space.xs}>
        <NumberField
          label="Average daily steps"
          hint={f.stepsUnsure ? 'Not counted while “Not sure” is on: pick the closest level below.' : 'From your phone or watch, if you know it.'}
          value={f.stepsUnsure ? null : f.avgSteps}
          onChangeValue={(v) => setF((p) => withSteps(p, v, initial.standardActivity))}
          decimals={0}
          keyboardType="number-pad"
        />
        <Row>
          <Chip
            label="Not sure"
            icon={f.stepsUnsure ? 'checkmark' : 'help-circle-outline'}
            accessibilityLabel="Not sure about my steps"
            selected={f.stepsUnsure}
            onPress={() => setF((p) => (p.stepsUnsure ? withSteps(p, null, initial.standardActivity) : withStepsUnsure(p)))}
          />
        </Row>
      </Stack>

      {f.stepsUnsure && (
        <Stack gap={space.xs}>
          <FieldLabel>Which sounds most like your usual day, outside training?</FieldLabel>
          <Text variant="caption" tone="muted">
            Forge assumes typical steps for this and shows a wider range. Training is counted separately, so leave it out here.
          </Text>
          <OptionList
            options={STANDARD_ACTIVITY_ORDER.map((l) => ({ value: l, label: DAILY_LIFE_LABELS[l].label, hint: DAILY_LIFE_LABELS[l].hint }))}
            value={f.standardActivity ?? []}
            onChange={(l) => setF((p) => ({ ...p, standardActivity: l }))}
          />
        </Stack>
      )}

      {plan && missing.length === 0 && (
        <Card level={2}>
          <Stack gap={space.xs}>
            <Row gap={space.sm}>
              <Icon name="flame-outline" size={20} color={c.accent} />
              <Text variant="smallStrong" style={{ flex: 1 }}>
                Starting daily target
              </Text>
              <Text variant="h3" tabular>{`${plan.calories.kcal.toLocaleString('en-US')} kcal`}</Text>
            </Row>
            <Text variant="caption" tone="muted">
              {`Maintenance ≈ ${roundKcal(plan.maintenance).toLocaleString('en-US')} kcal. Protein ${plan.macros.protein} g, carbs ${plan.macros.carbs} g, fat ${plan.macros.fat} g. Change any of it later in Nutrition › Targets.`}
            </Text>
            {[...plan.calories.warnings, ...plan.macros.notes].map((w) => (
              <Row key={w} gap={space.sm} align="flex-start">
                <Icon name="information-circle-outline" size={16} color={c.warning} />
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                  {w}
                </Text>
              </Row>
            ))}
          </Stack>
        </Card>
      )}

      {missing.length > 0 && (
        <Row gap={space.sm} align="flex-start">
          <Icon name="information-circle-outline" size={16} color={c.textMuted} />
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            Answer each question to see your starting calorie target. Forge doesn’t guess any of it.
          </Text>
        </Row>
      )}

      {redo && plan && start.targets && (
        <SwitchRow
          label="Update my nutrition targets"
          value={updatesTargets}
          onChange={(v) => setF((p) => ({ ...p, applyTargets: v }))}
          hint={updatesTargets ? 'Saving replaces your targets with this starting target.' : 'Your current targets stay as they are.'}
        />
      )}

      <Text variant="caption" tone="faint">
        {`Not medical advice. ${COVERAGE_NOTE}`}
      </Text>
    </Stack>
  );
}
