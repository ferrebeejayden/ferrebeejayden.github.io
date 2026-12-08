/**
 * Multi-goal picker (onboarding and Settings › Goals): one primary goal that sets nutrition, up
 * to two more that shape training and health features, the trade-offs between them and what
 * each goal changes in Forge.
 */
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import {
  detectGoalConflicts,
  GOAL_CATEGORIES,
  GOAL_CATEGORY,
  GOAL_CATEGORY_LABELS,
  goalInfluences,
  setPrimaryGoal,
  toggleSecondaryGoal,
  type GoalCategory,
  type GoalConflict,
  type GoalSelection,
} from '@/core/nutrition/goals';
import type { CalorieStrategy } from '@/core/nutrition/targets';
import { FITNESS_GOAL_LABELS, FITNESS_GOALS, MAX_GOALS, type FitnessGoal } from '@/core/types';
import { IconTile, InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { Button, Card, Chip, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch, type Palette } from '@/ui/tokens';

export const GOAL_ICONS: Record<FitnessGoal, IconName> = {
  fat_loss: 'flame-outline',
  muscle_building: 'barbell-outline',
  recomposition: 'repeat-outline',
  maintenance: 'scale-outline',
  strength: 'trophy-outline',
  athletic: 'flash-outline',
  general_health: 'heart-outline',
  endurance: 'bicycle-outline',
  cardio_fitness: 'pulse-outline',
  mobility: 'body-outline',
  recovery: 'bed-outline',
  habits: 'calendar-outline',
};

const GOAL_HINTS: Record<FitnessGoal, string> = {
  fat_loss: 'Lose fat, keep muscle',
  muscle_building: 'Add muscle with a small surplus',
  recomposition: 'Lose fat and build muscle slowly',
  maintenance: 'Stay at your current weight',
  strength: 'Lift heavier on the main lifts',
  athletic: 'Power, speed and conditioning',
  general_health: 'Feel fit and healthy',
  endurance: 'Go longer: running, cycling, rowing',
  cardio_fitness: 'A stronger heart and lungs',
  mobility: 'Move freely, with less stiffness',
  recovery: 'Sleep and recover better',
  habits: 'Show up consistently',
};

export const categoryColor = (c: Palette, cat: GoalCategory): string => (cat === 'body' ? c.category.hypertrophy : cat === 'performance' ? c.category.strength : c.category.recovery);
export const goalColor = (c: Palette, g: FitnessGoal): string => categoryColor(c, GOAL_CATEGORY[g]);

function PrimaryOption({ goal, selected, onPress }: { goal: FitnessGoal; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const color = goalColor(c, goal);
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${FITNESS_GOAL_LABELS[goal]}. ${GOAL_HINTS[goal]}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.md,
        minHeight: 64,
        borderRadius: radius.lg,
        backgroundColor: selected ? c.accentDim : c.surface2,
        borderWidth: 1.5,
        borderColor: selected ? c.accent : 'transparent',
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <IconTile icon={GOAL_ICONS[goal]} color={color} size={40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong">{FITNESS_GOAL_LABELS[goal]}</Text>
        <Text variant="small" tone="muted">
          {GOAL_HINTS[goal]}
        </Text>
      </View>
      <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? c.accent : c.textFaint} />
    </Pressable>
  );
}

export function ConflictCard({ conflict, onApply }: { conflict: GoalConflict; onApply?: (selection: GoalSelection, strategy?: CalorieStrategy) => void }) {
  const { c } = useTheme();
  const tone = conflict.kind === 'tradeoff' ? c.warning : c.info;
  return (
    <Card level={2} style={{ borderLeftWidth: 3, borderLeftColor: tone }}>
      <Stack gap={space.sm}>
        <Row gap={space.sm} align="flex-start">
          <Icon name={conflict.kind === 'tradeoff' ? 'git-compare-outline' : 'information-circle-outline'} size={18} color={tone} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text variant="caption" tone="muted">
              {conflict.kind === 'tradeoff' ? 'Trade-off' : 'Overlap'}
            </Text>
            <Text variant="bodyStrong">{conflict.title}</Text>
          </View>
        </Row>
        <Text variant="small">{conflict.message}</Text>
        {conflict.advice.map((a) => (
          <Row key={a} gap={space.sm} align="flex-start">
            <Text variant="small" tone="muted">
              •
            </Text>
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {a}
            </Text>
          </Row>
        ))}
        {conflict.suggestion && onApply && (
          <Button
            title={conflict.suggestion.label}
            variant="secondary"
            size="sm"
            icon="swap-horizontal-outline"
            onPress={() => onApply(conflict.suggestion!.selection, conflict.suggestion!.strategy)}
            style={{ alignSelf: 'flex-start' }}
          />
        )}
      </Stack>
    </Card>
  );
}

/** What the selected goals change: nutrition from the primary, training and health from all. */
export function GoalInfluences({ selection }: { selection: GoalSelection }) {
  const { c } = useTheme();
  return (
    <Card level={2}>
      <Stack gap={space.md}>
        <Row gap={4}>
          <Text variant="smallStrong" style={{ flex: 1 }}>
            How your goals shape Forge
          </Text>
          <InfoButton topic="goals_primary" size={16} />
        </Row>
        {goalInfluences(selection).map((g) => (
          <Row key={g.goal} gap={space.md} align="flex-start">
            <IconTile icon={GOAL_ICONS[g.goal]} color={goalColor(c, g.goal)} size={32} />
            <Stack gap={2} style={{ flex: 1 }}>
              <Text variant="smallStrong">{`${FITNESS_GOAL_LABELS[g.goal]} · ${g.role === 'primary' ? 'primary' : 'also'}`}</Text>
              {g.nutrition && <Text variant="small">{`Nutrition: ${g.nutrition}`}</Text>}
              <Text variant="small" tone="muted">{`Training: ${g.training}`}</Text>
              {g.health && <Text variant="small" tone="muted">{`Health: ${g.health}`}</Text>}
            </Stack>
          </Row>
        ))}
      </Stack>
    </Card>
  );
}

export function GoalPicker({
  value,
  onChange,
  showInfluences = true,
  afterPrimary,
}: {
  value: GoalSelection;
  /** `strategy` is set when a suggestion also changes the calorie approach. */
  onChange: (selection: GoalSelection, strategy?: CalorieStrategy) => void;
  showInfluences?: boolean;
  /** Shown right under the main goal (e.g. target weight and date). */
  afterPrimary?: ReactNode;
}) {
  const conflicts = detectGoalConflicts(value);
  const others = FITNESS_GOALS.filter((g) => g !== value.primary);
  return (
    <Stack gap={space.lg}>
      <Stack gap={space.md}>
        {GOAL_CATEGORIES.map((cat) => (
          <Stack key={cat} gap={space.sm} accessibilityRole="radiogroup" accessibilityLabel={`Main goal: ${GOAL_CATEGORY_LABELS[cat]}`}>
            <Text variant="overline" tone="muted">
              {GOAL_CATEGORY_LABELS[cat]}
            </Text>
            {FITNESS_GOALS.filter((g) => GOAL_CATEGORY[g] === cat).map((g) => (
              <PrimaryOption key={g} goal={g} selected={value.primary === g} onPress={() => onChange(setPrimaryGoal(value, g))} />
            ))}
          </Stack>
        ))}
      </Stack>

      {afterPrimary}

      <Stack gap={space.sm}>
        <Row gap={4}>
          <Text variant="h3" style={{ flex: 1 }}>
            Anything else? (optional)
          </Text>
          <InfoButton topic="goals_conflicts" size={16} />
        </Row>
        <Text variant="small" tone="muted">
          {`Pick up to ${MAX_GOALS - 1} more. Forge combines them: calories follow your body-composition goals, and protein, carbs and fat consider every goal you pick.`}
        </Text>
        <Row gap={space.xs} wrap style={{ minHeight: touch.min }}>
          {others.map((g) => (
            <Chip
              key={g}
              label={FITNESS_GOAL_LABELS[g]}
              icon={GOAL_ICONS[g]}
              selected={value.secondary.includes(g)}
              accessibilityLabel={`Also: ${FITNESS_GOAL_LABELS[g]}`}
              onPress={() => {
                const r = toggleSecondaryGoal(value, g);
                if (r.limited) toast(`Up to ${MAX_GOALS} goals. Remove one first.`);
                else onChange(r.selection);
              }}
            />
          ))}
        </Row>
      </Stack>

      {conflicts.length > 0 && (
        <Stack gap={space.sm}>
          {conflicts.map((cf) => (
            <ConflictCard key={cf.id} conflict={cf} onApply={onChange} />
          ))}
        </Stack>
      )}

      {showInfluences && <GoalInfluences selection={value} />}
    </Stack>
  );
}
