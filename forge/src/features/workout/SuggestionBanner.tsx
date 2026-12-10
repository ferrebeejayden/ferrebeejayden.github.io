/**
 * The opt-in progression suggestion on an exercise card: "Try 62.5 kg × 8" with the reason and
 * two small buttons, Use (fills the remaining working sets' targets; undoable) and Not today
 * (hides it for this workout). Sets keep defaulting to last time's numbers until "Use" is tapped.
 */
import { memo } from 'react';
import { View } from 'react-native';

import type { DistanceUnit, WeightUnit } from '@/core/units';
import { canUseSuggestion, type DraftExercise } from '@/core/workout';
import { Button, Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { suggestionHeadline } from './plan';

export interface SuggestionBannerProps {
  ex: DraftExercise;
  unit: WeightUnit;
  distUnit: DistanceUnit;
  onUse: () => void;
  onDismiss: () => void;
  onUndo: () => void;
  /** Opens the exercise picker with this exercise's substitutes first. */
  onAlternatives: () => void;
}

function iconFor(ex: DraftExercise): IconName {
  const g = ex.suggestion!;
  if (g.hold === 'pain') return 'medkit-outline';
  if (g.hold) return 'pause-circle-outline';
  if (g.action === 'harder') return 'arrow-up-circle-outline';
  if (g.action === 'increase' || g.action === 'add_reps') return 'trending-up';
  if (g.action === 'deload') return 'trending-down';
  return 'repeat';
}

export const SuggestionBanner = memo(function SuggestionBanner({ ex, unit, distUnit, onUse, onDismiss, onUndo, onAlternatives }: SuggestionBannerProps) {
  const { c } = useTheme();
  const g = ex.suggestion;
  if (!g || ex.suggestionStatus === 'dismissed') return null;
  const headline = suggestionHeadline(g, ex, unit, distUnit);
  const used = ex.suggestionStatus === 'used';
  const usable = !used && canUseSuggestion(ex);
  const tint = g.hold === 'pain' ? c.warning : c.accent;
  return (
    <View style={{ marginTop: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface2, gap: space.xs }}>
      <Row gap={space.sm} align="flex-start">
        <Icon name={used ? 'checkmark-circle-outline' : iconFor(ex)} size={18} color={tint} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={used ? `Using the suggestion: ${headline}. Remaining sets filled in.` : `Suggestion: ${headline}. ${g.reason}`}>
          <Text variant="smallStrong">{used ? `Using: ${headline.replace(/^(Try|Hold|Deload:) /, '')}` : headline}</Text>
          <Text variant="caption" tone="muted">
            {used ? 'Filled in the remaining sets. Change any set as you go.' : g.reason}
          </Text>
        </View>
      </Row>
      {/* Lined up with the text: a ghost button's label sits inside its own padding. */}
      <Row gap={space.xs} wrap style={{ marginLeft: 18 + space.sm - (usable ? 0 : space.md) }}>
        {usable && <Button title="Use" size="sm" variant="tonal" onPress={onUse} accessibilityLabel={`Use suggestion for ${ex.name}: ${headline}`} />}
        {used ? (
          <Button title="Undo" icon="arrow-undo-outline" size="sm" variant="ghost" onPress={onUndo} accessibilityLabel={`Undo the suggestion for ${ex.name}`} />
        ) : (
          <Button title="Not today" size="sm" variant="ghost" onPress={onDismiss} accessibilityLabel={`Hide the suggestion for ${ex.name} for this workout`} />
        )}
        {g.alternatives && !used && <Button title="See alternatives" icon="swap-horizontal" size="sm" variant="ghost" onPress={onAlternatives} accessibilityLabel={`See alternatives to ${ex.name}`} />}
      </Row>
    </View>
  );
});
