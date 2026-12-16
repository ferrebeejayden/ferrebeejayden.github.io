/**
 * The progression suggestion on an exercise card: "Try 24 kg × 9" with the reason.
 *
 * Two kinds, so the card never says one thing while the rows show another:
 *  - keeps or lowers the load (another rep, a little more time, a deload): it is today's target,
 *    and the set rows and the dock already show its numbers. "Not today" goes back to last time's
 *    numbers (or the plan) for this workout.
 *  - adds load (more weight, less assistance): the sets keep last time's numbers until "Use"
 *    (fills the remaining working sets' targets; undoable). The card says so.
 */
import { memo } from 'react';
import { View } from 'react-native';

import type { DistanceUnit, WeightUnit } from '@/core/units';
import { canUseSuggestion, suggestionInEffect, type DraftExercise } from '@/core/workout';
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
  const live = suggestionInEffect(ex);
  const usable = !used && canUseSuggestion(ex);
  const tint = g.hold === 'pain' ? c.warning : c.accent;
  const caption = used ? 'Filled in the remaining sets. Change any set as you go.' : usable ? `${g.reason} Your sets show last time’s numbers until you tap Use.` : g.reason;
  const label = used ? `Using the suggestion: ${headline}. Remaining sets filled in.` : `Suggestion: ${headline}. ${g.reason}${live ? ' Your sets show these numbers.' : ''}`;
  return (
    <View style={{ marginTop: space.sm, paddingVertical: space.xs + 2, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: c.surface2, gap: 2 }}>
      <Row gap={space.sm} align="center" style={{ minHeight: live ? 36 : undefined }}>
        <Icon name={used ? 'checkmark-circle-outline' : iconFor(ex)} size={18} color={tint} />
        <Text variant="smallStrong" style={{ flex: 1 }} accessibilityElementsHidden importantForAccessibility="no">
          {used ? `Using: ${headline.replace(/^(Try|Hold|Deload:) /, '')}` : headline}
        </Text>
        {/* In effect already: one quiet way back, beside the headline instead of a row of its own. */}
        {live && <Button title="Not today" size="sm" variant="ghost" onPress={onDismiss} style={{ marginRight: -space.sm }} accessibilityLabel={`Not today: hide the suggestion for ${ex.name} and go back to last time’s numbers`} />}
      </Row>
      <View accessible accessibilityLabel={label} style={{ marginLeft: 18 + space.sm }}>
        <Text variant="caption" tone="muted">
          {caption}
        </Text>
      </View>
      {(!live || g.alternatives) && (
        // Lined up with the text: a ghost button's label sits inside its own padding.
        <Row gap={space.xs} wrap style={{ marginLeft: 18 + space.sm - (usable ? 0 : space.md), marginTop: space.xs }}>
          {usable && <Button title="Use" size="sm" variant="tonal" onPress={onUse} accessibilityLabel={`Use suggestion for ${ex.name}: ${headline}`} />}
          {used ? (
            <Button title="Undo" icon="arrow-undo-outline" size="sm" variant="ghost" onPress={onUndo} accessibilityLabel={`Undo the suggestion for ${ex.name}`} />
          ) : live ? null : (
            <Button title="Not today" size="sm" variant="ghost" onPress={onDismiss} accessibilityLabel={`Hide the suggestion for ${ex.name} for this workout`} />
          )}
          {g.alternatives && !used && <Button title="See alternatives" icon="swap-horizontal" size="sm" variant="ghost" onPress={onAlternatives} accessibilityLabel={`See alternatives to ${ex.name}`} />}
        </Row>
      )}
    </View>
  );
});
