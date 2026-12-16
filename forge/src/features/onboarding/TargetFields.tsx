/**
 * Target weight and an optional date to reach it, with how realistic that pace is. Shared by
 * onboarding and Settings › Goals.
 */
import { View } from 'react-native';

import { diffDays, formatDay, today, type DayKey } from '@/core/dates';
import { targetWeightIssue } from '@/core/nutrition/safety';
import type { FitnessGoal } from '@/core/types';
import { fromKg, toKg, trimNumber, type WeightUnit } from '@/core/units';
import { InfoButton } from '@/ui/components';
import { NumberField } from '@/ui/inputs';
import { Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { TARGET_WEEKS, targetDateIn, targetPace, type PaceLevel } from './form';

const PACE_TEXT: Record<PaceLevel, string> = {
  gentle: 'A gentle pace — easy to sustain.',
  steady: 'A steady, realistic pace.',
  fast: 'Ambitious. Doable, but expect it to feel hard.',
  too_fast: 'Faster than Forge recommends. A later date keeps more muscle and energy.',
};

export function TargetFields({
  unit,
  currentKg,
  targetKg,
  targetDate,
  onChange,
  goal,
  heightCm,
  age,
}: {
  /** Primary goal, to point out a target in the other direction. */
  goal?: FitnessGoal;
  /** For the underweight-target check (1.6, audit NC-15). */
  heightCm?: number | null;
  age?: number | null;
  unit: WeightUnit;
  currentKg: number | null;
  targetKg: number | null;
  targetDate: DayKey | null;
  onChange: (v: { targetKg: number | null; targetDate: DayKey | null }) => void;
}) {
  const { c } = useTheme();
  const shown = targetKg == null ? null : Number(trimNumber(fromKg(targetKg, unit), 1));
  const weeks = targetDate ? Math.round(diffDays(today(), targetDate) / 7) : null;
  const pace = targetPace(currentKg, targetKg, targetDate);
  const custom = targetDate != null && !TARGET_WEEKS.some((w) => targetDateIn(w) === targetDate);
  const toneColor = pace ? (pace.level === 'too_fast' ? c.danger : pace.level === 'fast' ? c.warning : c.success) : c.textMuted;
  const lower = currentKg != null && targetKg != null && targetKg < currentKg - 0.1;
  const higher = currentKg != null && targetKg != null && targetKg > currentKg + 0.1;
  const otherWay = (goal === 'muscle_building' && lower) || (goal === 'fat_loss' && higher);
  const issue = targetWeightIssue({ targetKg, heightCm, age, currentKg });
  return (
    <Stack gap={space.md}>
      <NumberField label="Target weight (optional)" value={shown} onChangeValue={(v) => onChange({ targetKg: v == null ? null : toKg(v, unit), targetDate })} decimals={1} suffix={unit} />
      {issue && (
        <Row gap={space.sm} align="flex-start" accessibilityRole="alert">
          <Icon name="alert-circle-outline" size={18} color={c.warning} style={{ marginTop: 1 }} />
          <Text variant="small" style={{ flex: 1 }}>
            {issue}
          </Text>
        </Row>
      )}
      {otherWay && (
        <Row gap={space.sm} align="flex-start">
          <Icon name="information-circle-outline" size={18} color={c.info} style={{ marginTop: 1 }} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {goal === 'muscle_building'
              ? 'A lower target weight usually goes with fat loss or body recomposition. Your calories follow your goals, not the target.'
              : 'A higher target weight usually goes with muscle building. Your calories follow your goals, not the target.'}
          </Text>
        </Row>
      )}
      {targetKg != null && (
        <Stack gap={space.xs}>
          <Row gap={4}>
            <Text variant="smallStrong" style={{ flex: 1 }}>
              Reach it by (optional)
            </Text>
            <InfoButton topic="goals_target_date" size={16} />
          </Row>
          <Row gap={space.xs} wrap>
            <Chip label="No date" selected={targetDate == null} onPress={() => onChange({ targetKg, targetDate: null })} />
            {TARGET_WEEKS.map((w) => {
              const d = targetDateIn(w);
              return <Chip key={w} label={`${w} weeks`} accessibilityLabel={`In ${w} weeks, ${formatDay(d, 'long')}`} selected={targetDate === d} onPress={() => onChange({ targetKg, targetDate: d })} />;
            })}
            {custom && targetDate && <Chip label={formatDay(targetDate)} selected onPress={() => undefined} />}
          </Row>
          {pace && weeks != null && weeks > 0 ? (
            <Row gap={space.sm} align="flex-start" style={{ marginTop: space.xs }}>
              <Icon name={pace.level === 'too_fast' ? 'alert-circle-outline' : pace.level === 'fast' ? 'warning-outline' : 'checkmark-circle-outline'} size={18} color={toneColor} style={{ marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <Text variant="small" tabular>
                  {`${pace.kgPerWeek < 0 ? '−' : '+'}${trimNumber(Math.abs(fromKg(pace.kgPerWeek, unit)), 2)} ${unit} a week (${Math.abs(pace.pctPerWeek).toFixed(2)}% of body weight) to get there by ${formatDay(targetDate!)}.`}
                </Text>
                <Text variant="caption" tone="muted">
                  {PACE_TEXT[pace.level]}
                </Text>
              </View>
            </Row>
          ) : targetDate && weeks != null && weeks <= 0 ? (
            <Text variant="caption" tone="danger">
              That date has passed. Pick a new one.
            </Text>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}
