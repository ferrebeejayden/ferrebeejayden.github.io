import { router } from 'expo-router';

import { formatDay, relativeDay } from '@/core/dates';
import { activeProgram, planFor, programPosition } from '@/db/repos/programs';
import { listSessions } from '@/db/repos/sessions';
import { listTemplates } from '@/db/repos/templates';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';
import { useWorkout } from '@/state/workout';
import { confirm } from '@/ui/inputs';
import { Badge, Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates'];

/** Repeat a past session with targets from the latest numbers (asks first if a workout is open). */
export function repeatSessionFlow(sessionId: string) {
  const w = useWorkout.getState();
  if (w.draft) {
    void confirm({ title: 'Workout in progress', message: `Finish or discard “${w.draft.name}” before starting another. Open it now?`, confirm: 'Open workout' }).then((ok) => ok && router.push('/workout'));
    return;
  }
  if (w.startRepeat(sessionId)) router.push('/workout');
}

/**
 * Today's training: resume, the planned session, a rest day, or quick-start options (repeat
 * the last workout, the most recently used template, or an empty workout). Used on Home and
 * Training. `compact` shows one line with the main action.
 */
export function TodayWorkoutCard({ readinessHint, showDate = true, compact = false }: { readinessHint?: string | null; showDate?: boolean; compact?: boolean }) {
  const t = useToday();
  const plan = useLive(() => planFor(t), [t], TABLES);
  const program = useLive(activeProgram, [], TABLES);
  const templates = useLive(listTemplates, [], TABLES);
  const last = useLive(() => listSessions({ limit: 1 })[0] ?? null, [], TABLES);
  const draft = useWorkout((s) => s.draft);
  const pos = program ? programPosition(program, t) : null;
  // Most recently used template first (falls back to the user's own order).
  const recent = [...templates].sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0))[0] ?? null;
  const overline = showDate ? `Today · ${formatDay(t, 'long')}` : 'Training';
  const planned = plan?.kind === 'workout' && plan.status === 'planned' && plan.template_id ? plan : null;
  const startPlanned = () => planned && startTemplateFlow(planned.template_id!, { scheduledId: planned.id, programId: planned.program_id, deload: !!planned.is_deload });

  if (compact) {
    const [title, sub, action, onPress] = draft
      ? [draft.name, 'In progress', 'Resume', () => router.push('/workout')]
      : planned
        ? [planned.template_name ?? planned.title ?? 'Workout', program && pos ? `${program.name} · Week ${pos.week}${planned.is_deload ? ' · Deload' : ''}` : 'Planned today', 'Start', startPlanned]
        : plan?.kind === 'rest'
          ? ['Rest day', 'Recovery is part of the plan', 'Train', startEmptyFlow]
          : last
            ? [plan?.status === 'completed' ? 'Done for today' : 'Ready when you are', `Last: ${last.name} · ${relativeDay(last.date, t)}`, 'Repeat', () => repeatSessionFlow(last.id)]
            : ['Ready when you are', 'Start a freestyle workout', 'Start', startEmptyFlow];
    return (
      <Card>
        <Row gap={space.md}>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Text variant="overline" tone="muted">
              {overline}
            </Text>
            <Text variant="h3" numberOfLines={1}>
              {title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {sub}
            </Text>
          </Stack>
          <Button title={action} icon={action === 'Repeat' ? 'repeat' : 'play'} size="sm" onPress={onPress} accessibilityLabel={`${action}: ${title}`} />
        </Row>
      </Card>
    );
  }

  return (
    <Card>
      <Stack gap={space.sm}>
        <Text variant="overline" tone="muted">
          {overline}
        </Text>
        {draft ? (
          <>
            <Text variant="h1">{draft.name}</Text>
            <Text tone="muted" variant="small">
              In progress
            </Text>
            <Button title="Resume workout" icon="play" onPress={() => router.push('/workout')} />
          </>
        ) : planned ? (
          <>
            <Row gap={space.xs}>
              <Text variant="h1" style={{ flex: 1 }}>
                {planned.template_name ?? planned.title ?? 'Workout'}
              </Text>
              {!!planned.is_deload && <Badge label="Deload" tone="info" />}
            </Row>
            {!!readinessHint && (
              <Text variant="small" tone="muted">
                {readinessHint}
              </Text>
            )}
            {program && pos && (
              <Text variant="small" tone="muted">
                {program.name} · Week {pos.week} of {program.lengthWeeks}
              </Text>
            )}
            <Row gap={space.sm}>
              <Button title="Start workout" icon="play" onPress={startPlanned} style={{ flex: 1 }} />
              <Button title="Preview" variant="secondary" onPress={() => router.push({ pathname: '/templates/[id]', params: { id: planned.template_id! } })} />
            </Row>
          </>
        ) : plan?.kind === 'rest' ? (
          <>
            <Text variant="h1">Rest day</Text>
            <Text variant="small" tone="muted">
              Recovery is part of the plan. Light walking or mobility is a great option.
            </Text>
            <Button title="Train anyway" variant="secondary" onPress={startEmptyFlow} />
          </>
        ) : (
          <>
            <Text variant="h1">{plan?.status === 'completed' ? 'Done for today 💪' : 'Ready when you are'}</Text>
            {last && (
              <Button
                title={`Repeat ${last.name}`}
                icon="repeat"
                variant={plan?.status === 'completed' ? 'secondary' : 'primary'}
                onPress={() => repeatSessionFlow(last.id)}
                accessibilityLabel={`Repeat last workout, ${last.name}, ${relativeDay(last.date, t)}`}
              />
            )}
            <Row gap={space.sm}>
              <Button title="Freestyle workout" icon="add" variant={last ? 'secondary' : 'primary'} onPress={startEmptyFlow} style={{ flex: 1 }} />
              {recent && recent.name !== last?.name && (
                <Button title={recent.name} variant="secondary" onPress={() => startTemplateFlow(recent.id)} style={{ flex: 1 }} accessibilityLabel={`Start saved workout ${recent.name}`} />
              )}
            </Row>
            {last && (
              <Text variant="caption" tone="muted">
                Last workout: {last.name} · {relativeDay(last.date, t)}
              </Text>
            )}
          </>
        )}
      </Stack>
    </Card>
  );
}
