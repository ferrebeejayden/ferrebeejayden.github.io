import { router } from 'expo-router';

import { formatDay, today } from '@/core/dates';
import { activeProgram, planFor, programPosition } from '@/db/repos/programs';
import { listTemplates } from '@/db/repos/templates';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { useWorkout } from '@/state/workout';
import { Badge, Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates'];

/** Today's training: resume, the planned session, a rest day, or quick-start options. Used on Home and Training. */
export function TodayWorkoutCard({ readinessHint }: { readinessHint?: string | null }) {
  const t = today();
  const plan = useLive(() => planFor(t), [t], TABLES);
  const program = useLive(activeProgram, [], TABLES);
  const templates = useLive(listTemplates, [], TABLES);
  const draft = useWorkout((s) => s.draft);
  const pos = program ? programPosition(program, t) : null;

  return (
    <Card>
      <Stack gap={space.sm}>
        <Text variant="overline" tone="muted">
          Today · {formatDay(t, 'long')}
        </Text>
        {draft ? (
          <>
            <Text variant="h1">{draft.name}</Text>
            <Text tone="muted" variant="small">
              In progress
            </Text>
            <Button title="Resume workout" icon="play" onPress={() => router.push('/workout')} />
          </>
        ) : plan?.kind === 'workout' && plan.status === 'planned' && plan.template_id ? (
          <>
            <Row gap={space.xs}>
              <Text variant="h1" style={{ flex: 1 }}>
                {plan.template_name ?? plan.title ?? 'Workout'}
              </Text>
              {!!plan.is_deload && <Badge label="Deload" tone="info" />}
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
              <Button
                title="Start workout"
                icon="play"
                onPress={() =>
                  startTemplateFlow(plan.template_id!, {
                    scheduledId: plan.id,
                    programId: plan.program_id,
                    deload: !!plan.is_deload,
                  })
                }
                style={{ flex: 1 }}
              />
              <Button
                title="Preview"
                variant="secondary"
                onPress={() =>
                  router.push({
                    pathname: '/templates/[id]',
                    params: { id: plan.template_id! },
                  })
                }
              />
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
            <Row gap={space.sm}>
              <Button title="Empty workout" icon="add" onPress={startEmptyFlow} style={{ flex: 1 }} />
              {templates[0] && <Button title={templates[0].name} variant="secondary" onPress={() => startTemplateFlow(templates[0].id)} style={{ flex: 1 }} />}
            </Row>
          </>
        )}
      </Stack>
    </Card>
  );
}
