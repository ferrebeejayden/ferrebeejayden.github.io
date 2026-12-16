/**
 * The latest missed workout and what to do about it: do it today, skip it and continue with the
 * next, or shift the plan. Nothing changes until the user taps; every choice can be undone, and
 * a dismissed workout doesn't come back to the card (the calendar still shows the day). Renders
 * nothing when no workout was missed in the last two weeks. Rest, cardio and recovery days are
 * never missed.
 *
 * Self-contained, so any screen can place it: the Training tab shows it above the week.
 */
import type { StyleProp, ViewStyle } from 'react-native';

import type { DayKey } from '@/core/dates';
import { dismissedMissed, dismissMissed, MISSED_DISMISSED_TABLE, missedWorkouts } from '@/db/repos/programs';
import { useLive } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';
import { IconTile } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { latestMissed, missedChoices, missedName, missedWhen, type MissedChoiceKey } from './missed';

const SHORT: Record<MissedChoiceKey, string> = { today: 'Do it today', skip: 'Skip it', shift: 'Shift plan' };

const TABLES = ['scheduled_workouts', 'programs', 'workout_sessions', 'workout_templates', MISSED_DISMISSED_TABLE];

export function MissedWorkoutCard({ style, today }: { style?: StyleProp<ViewStyle>; /** Defaults to the current day. */ today?: DayKey }) {
  const { c } = useTheme();
  const current = useToday();
  const t = today ?? current;
  const missed = useLive(() => missedWorkouts(t), [t], TABLES);
  const dismissed = useLive(dismissedMissed, [], TABLES);
  const row = latestMissed(missed, dismissed);
  if (!row) return null;
  const name = missedName(row);
  const others = missed.filter((m) => m.id !== row.id && !dismissed.has(m.id)).length;
  const when = [missedWhen(row, t), row.program_name].filter(Boolean).join(' · ');
  return (
    <Card padded={false} style={[{ overflow: 'hidden' }, style]}>
      <Row gap={space.md} align="flex-start" style={{ padding: space.lg, paddingBottom: space.md }}>
        <IconTile icon="calendar-clear-outline" color={c.warning} size={36} />
        <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
          <Text variant="overline" tone="muted">
            Missed workout
          </Text>
          <Text variant="bodyStrong" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {when}
            {others > 0 ? ` · ${others} more missed` : ''}
          </Text>
        </Stack>
        <IconButton
          name="close"
          size={20}
          label={`Dismiss ${name}`}
          onPress={() => {
            const undo = dismissMissed(row.id);
            toast('Dismissed. The calendar still shows the day.', { label: 'Undo', onPress: undo });
          }}
        />
      </Row>
      {/* The choices as three buttons (short names; the full choice is in the label and the toast). */}
      <Row gap={space.sm} wrap style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
        {missedChoices(row, t).map((choice) => (
          <Button
            key={choice.key}
            title={SHORT[choice.key]}
            icon={choice.icon}
            size="sm"
            variant={choice.key === 'today' ? 'tonal' : 'secondary'}
            accessibilityLabel={`${choice.title}: ${choice.detail}`}
            onPress={() => {
              const undo = choice.run();
              toast(choice.done, { label: 'Undo', onPress: undo });
            }}
            style={{ flexGrow: 1 }}
          />
        ))}
      </Row>
    </Card>
  );
}
