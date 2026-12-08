/**
 * Multi-goal picker (onboarding and Settings › Goals): compact tiles, up to three goals. The
 * first goal picked is the main goal (marked "Main", changeable); calories follow the
 * body-composition goals and protein, carbs and fat consider all of them. Trade-offs between
 * goals fold into one line each, with the details a tap away.
 */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { detectGoalConflicts, GOAL_CATEGORIES, GOAL_CATEGORY, GOAL_CATEGORY_LABELS, goalInfluences, setPrimaryGoal, type GoalCategory, type GoalConflict, type GoalSelection } from '@/core/nutrition/goals';
import type { CalorieStrategy } from '@/core/nutrition/targets';
import { FITNESS_GOAL_LABELS, FITNESS_GOALS, MAX_GOALS, type FitnessGoal } from '@/core/types';
import { IconTile, InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { Badge, Button, Card, Chip, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch, type Palette } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { toggleGoal } from './form';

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

/** Tile labels: short enough for two tiles a row on a 320 pt screen. Screen readers hear the full label. */
export const GOAL_SHORT_LABELS: Record<FitnessGoal, string> = {
  fat_loss: 'Lose fat',
  muscle_building: 'Build muscle',
  recomposition: 'Body recomp',
  maintenance: 'Maintain weight',
  strength: 'Get stronger',
  athletic: 'Athletic',
  general_health: 'General health',
  endurance: 'Endurance',
  cardio_fitness: 'Cardio fitness',
  mobility: 'Mobility',
  recovery: 'Recovery',
  habits: 'Habits',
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

/** One goal: icon, short label, a check when picked and a "Main" badge on the main goal. */
function GoalTile({ goal, selected, main, onPress }: { goal: FitnessGoal; selected: boolean; main: boolean; onPress: () => void }) {
  const { c, ui } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${FITNESS_GOAL_LABELS[goal]}${main ? ', main goal' : ''}. ${GOAL_HINTS[goal]}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexBasis: '40%',
        flexGrow: 1,
        minWidth: 0,
        minHeight: touch.large,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingHorizontal: space.sm,
        paddingVertical: space.sm,
        borderRadius: Math.min(ui.cardRadius, radius.lg),
        backgroundColor: selected ? c.accentSoft : c.surface2,
        // Same width either way so picking a goal never moves the grid.
        borderWidth: 2,
        borderColor: selected ? c.accent : c.border,
        opacity: pressed ? 0.85 : 1,
      })}
      {...insetFocus}
    >
      <View>
        <IconTile icon={GOAL_ICONS[goal]} color={goalColor(c, goal)} size={30} />
        {selected && (
          <View
            style={{
              position: 'absolute',
              right: -6,
              bottom: -6,
              width: 18,
              height: 18,
              borderRadius: 9,
              backgroundColor: c.accent,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 2,
              borderColor: c.surface,
            }}
          >
            <Icon name="checkmark" size={11} color={c.onAccent} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text variant="small" weight={selected ? '700' : '500'} numberOfLines={2}>
          {GOAL_SHORT_LABELS[goal]}
        </Text>
        {main && <Badge label="Main" />}
      </View>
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
        <ConflictBody conflict={conflict} onApply={onApply} />
      </Stack>
    </Card>
  );
}

function ConflictBody({ conflict, onApply }: { conflict: GoalConflict; onApply?: (selection: GoalSelection, strategy?: CalorieStrategy) => void }) {
  return (
    <Stack gap={space.sm}>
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
  );
}

/** A trade-off or overlap as one line; the explanation and any suggestion open underneath. */
function ConflictNote({ conflict, onApply }: { conflict: GoalConflict; onApply: (selection: GoalSelection, strategy?: CalorieStrategy) => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const tone = conflict.kind === 'tradeoff' ? c.warning : c.info;
  const kind = conflict.kind === 'tradeoff' ? 'Trade-off' : 'Overlap';
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: tone, backgroundColor: c.surface2, borderRadius: radius.md, paddingHorizontal: space.md }}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={`${kind}: ${conflict.title}`}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => ({ minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, opacity: pressed ? 0.8 : 1 })}
        {...insetFocus}
      >
        <Icon name={conflict.kind === 'tradeoff' ? 'git-compare-outline' : 'information-circle-outline'} size={16} color={tone} />
        <Text variant="small" style={{ flex: 1 }}>
          <Text variant="smallStrong">{`${kind}: `}</Text>
          {conflict.title}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
      </Pressable>
      {open && (
        <View style={{ paddingBottom: space.md }}>
          <ConflictBody conflict={conflict} onApply={onApply} />
        </View>
      )}
    </View>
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
              <Text variant="smallStrong">{`${FITNESS_GOAL_LABELS[g.goal]} · ${g.role === 'primary' ? 'main' : 'also'}`}</Text>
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

/** How goals combine, in one line (the "i" has the details). */
export const GOALS_COMBINE_LINE = 'Calories follow your body-composition goals; protein, carbs and fat consider every goal.';

export function GoalPicker({
  value,
  onChange,
  showInfluences = true,
  afterPrimary,
  empty = false,
  onClear,
}: {
  value: GoalSelection;
  /** `strategy` is set when a suggestion also changes the calorie approach. */
  onChange: (selection: GoalSelection, strategy?: CalorieStrategy) => void;
  showInfluences?: boolean;
  /** Shown right under the goals (e.g. target weight and date). */
  afterPrimary?: ReactNode;
  /** Nothing picked yet: `value` is ignored and the first tap picks the main goal. */
  empty?: boolean;
  /** Called when the last goal is removed. Without it, the last goal can't be removed. */
  onClear?: () => void;
}) {
  const current = empty ? null : value;
  const picked = current ? [current.primary, ...current.secondary] : [];
  const conflicts = current ? detectGoalConflicts(current) : [];
  const tap = (g: FitnessGoal) => {
    const r = toggleGoal(current, g);
    if (r.limited) return toast(`Up to ${MAX_GOALS} goals. Remove one first.`);
    if (r.selection) return onChange(r.selection);
    if (onClear) onClear();
    else toast('Keep at least one goal');
  };
  return (
    <Stack gap={space.lg}>
      <Row gap={4} align="flex-start">
        <Text variant="small" tone="muted" style={{ flex: 1 }}>
          {`Pick up to ${MAX_GOALS}. ${GOALS_COMBINE_LINE}`}
        </Text>
        <InfoButton topic="goals_primary" size={16} />
      </Row>

      <Stack gap={space.md}>
        {GOAL_CATEGORIES.map((cat) => (
          <Stack key={cat} gap={space.xs}>
            <Text variant="overline" tone="muted" accessibilityRole="header">
              {GOAL_CATEGORY_LABELS[cat]}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {FITNESS_GOALS.filter((g) => GOAL_CATEGORY[g] === cat).map((g) => (
                <GoalTile key={g} goal={g} selected={picked.includes(g)} main={current?.primary === g} onPress={() => tap(g)} />
              ))}
            </View>
          </Stack>
        ))}
      </Stack>

      {current && picked.length > 1 && (
        <Stack gap={space.xs}>
          <Row gap={4}>
            <Text variant="smallStrong" style={{ flex: 1 }}>
              Main goal
            </Text>
          </Row>
          <Row gap={space.xs} wrap accessibilityRole="radiogroup" accessibilityLabel="Main goal">
            {picked.map((g) => (
              <Chip
                key={g}
                label={GOAL_SHORT_LABELS[g]}
                icon={GOAL_ICONS[g]}
                selected={current.primary === g}
                accessibilityLabel={`Main goal: ${FITNESS_GOAL_LABELS[g]}`}
                onPress={() => onChange(setPrimaryGoal(current, g))}
              />
            ))}
          </Row>
          <Text variant="caption" tone="faint">
            Your main goal leads your training style. Your first pick starts as the main goal.
          </Text>
        </Stack>
      )}

      {afterPrimary}

      {conflicts.length > 0 && (
        <Stack gap={space.xs}>
          {conflicts.map((cf) => (
            <ConflictNote key={cf.id} conflict={cf} onApply={onChange} />
          ))}
        </Stack>
      )}

      {showInfluences && current && <GoalInfluences selection={current} />}
    </Stack>
  );
}
