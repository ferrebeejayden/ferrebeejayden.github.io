/**
 * A saved workout on the Training tab: name, target muscles, exercises, working sets, an
 * estimated duration and when it was last done, with Start, Edit, Duplicate, a favourite star
 * and a menu for the rest.
 */
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { durationLabel } from '@/core/training/templateStats';
import { haptic } from '@/services/haptics';
import { MetaRow, MuscleChip } from '@/ui/components';
import { Button, Icon, IconButton, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import type { MyWorkout } from './data';
import { lastDoneLine } from './model';

/** Muscle chips shown before "+n". */
const MAX_CHIPS = 3;

export interface WorkoutCardActions {
  onStart: (w: MyWorkout) => void;
  onEdit: (w: MyWorkout) => void;
  onDuplicate: (w: MyWorkout) => void;
  onFavorite: (w: MyWorkout) => void;
  onMore: (w: MyWorkout) => void;
}

export const WorkoutCard = memo(function WorkoutCard({ w, today, collection, actions }: { w: MyWorkout; today: string; collection?: string | null; actions: WorkoutCardActions }) {
  const { c } = useTheme();
  const s = w.stats;
  const fav = !!w.favorite;
  const groups = s.groups.slice(0, MAX_CHIPS);
  const more = s.groups.length - groups.length;
  const names = w.exercise_names?.split(', ').filter(Boolean) ?? [];
  const summary = [
    `${s.exercises} exercise${s.exercises === 1 ? '' : 's'}${names.length ? `: ${names.join(', ')}` : ''}`,
    `${s.workingSets} working set${s.workingSets === 1 ? '' : 's'}`,
    s.minutes ? `about ${durationLabel(s.minutes)}` : null,
    lastDoneLine(w.lastDone, today).replace(/^./, (x) => x.toLowerCase()),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View style={{ flex: 1, backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: fav ? c.borderStrong : c.border, overflow: 'hidden' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${w.name}, ${summary}`}
        accessibilityHint="Opens the workout to edit"
        onPress={() => {
          haptic('selection');
          actions.onEdit(w);
        }}
        style={({ pressed }) => ({ flex: 1, padding: space.lg, paddingBottom: space.md, gap: space.sm, backgroundColor: pressed ? c.surface2 : 'transparent' })}
        {...insetFocus}
      >
        <View style={{ paddingRight: 36, gap: 2 }}>
          <Text variant="h3" numberOfLines={2}>
            {w.name}
          </Text>
          {collection ? (
            <Row gap={4}>
              <Icon name="folder-outline" size={12} color={c.textFaint} />
              <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
                {collection}
              </Text>
            </Row>
          ) : null}
        </View>
        {groups.length > 0 ? (
          <Row gap={6} wrap>
            {groups.map((g) => (
              <MuscleChip key={g.group} group={g.group} />
            ))}
            {more > 0 && (
              <Text variant="caption" tone="muted">
                +{more}
              </Text>
            )}
          </Row>
        ) : null}
        <Text variant="small" tone="muted" numberOfLines={1}>
          {names.length ? names.join(' · ') : 'No exercises yet'}
        </Text>
        <MetaRow
          items={[
            { icon: 'barbell-outline', label: `${s.exercises} exercise${s.exercises === 1 ? '' : 's'}` },
            { icon: 'layers-outline', label: `${s.workingSets} set${s.workingSets === 1 ? '' : 's'}` },
            s.minutes > 0 && { icon: 'time-outline', label: `≈ ${durationLabel(s.minutes)}` },
          ]}
        />
        <Row gap={4}>
          <Icon name={w.lastDone ? 'checkmark-circle-outline' : 'ellipse-outline'} size={14} color={w.lastDone ? c.success : c.textFaint} />
          <Text variant="caption" tone="faint">
            {lastDoneLine(w.lastDone, today)}
          </Text>
        </Row>
      </Pressable>
      <View style={{ position: 'absolute', top: space.sm, right: space.sm }}>
        <IconButton
          name={fav ? 'star' : 'star-outline'}
          size={20}
          color={fav ? c.gold : c.textMuted}
          label={fav ? `Remove ${w.name} from favourites` : `Add ${w.name} to favourites`}
          onPress={() => actions.onFavorite(w)}
        />
      </View>
      <Row gap={space.xs} style={{ paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: c.border }}>
        <Button title="Start" icon="play" size="sm" variant="tonal" onPress={() => actions.onStart(w)} accessibilityLabel={`Start ${w.name}`} style={{ marginRight: 'auto' }} />
        <IconButton name="create-outline" size={20} color={c.textMuted} label={`Edit ${w.name}`} onPress={() => actions.onEdit(w)} />
        <IconButton name="copy-outline" size={20} color={c.textMuted} label={`Duplicate ${w.name}`} onPress={() => actions.onDuplicate(w)} />
        <IconButton name="ellipsis-horizontal" size={20} color={c.textMuted} label={`More options for ${w.name}`} onPress={() => actions.onMore(w)} />
      </Row>
    </View>
  );
});
