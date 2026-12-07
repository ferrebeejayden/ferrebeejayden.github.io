import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { moveExercise, removeExercise, renameSession, setSets, swapExercise } from '@/core/training/planEdit';
import { contextForPlan, resolveStandalone, sessionStats } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, LEVEL_LABELS, type PlanDraft, type PlanSession } from '@/core/training/planTypes';
import { durationLabel } from '@/core/training/templateStats';
import { getPremadeSession, variantsOf } from '@/data/premade';
import { copiesOfSession, saveSessionCopy } from '@/db/repos/premade';
import { CopyExistsSheet } from '@/features/plans/CopyExistsSheet';
import { sessionGroup } from '@/features/plans/format';
import { usePlanLookup, useUserEquipment } from '@/features/plans/hooks';
import { SessionBlock } from '@/features/plans/SessionBlock';
import { startPlanSession } from '@/features/plans/start';
import { useLive } from '@/hooks/useLive';
import { FadeIn, InfoButton, MuscleChip } from '@/ui/components';
import { Segmented, toast } from '@/ui/inputs';
import { EmptyState, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

/** A one-session draft, so the plan editing helpers work on a single workout. */
const asDraft = (s: PlanSession): PlanDraft => ({
  sourceId: s.sourceId,
  name: s.name,
  description: '',
  goal: 'hypertrophy',
  level: 'beginner',
  split: 'full_body',
  equipment: 'gym',
  category: s.category,
  daysPerWeek: 1,
  scheduleMode: 'rotation',
  cycle: [s.key],
  lengthWeeks: 1,
  deload: null,
  sessions: [s],
});

/** Preview of a premade workout: start it now, adjust it, or save it to My workouts. */
export default function PremadeSessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const premade = getPremadeSession(id);
  const base = useMemo(() => (premade ? resolveStandalone(premade, contextForPlan(premade.equipment, user), lookup) : null), [premade, user, lookup]);
  const [edited, setEdited] = useState<{ id: string; session: PlanSession } | null>(null);
  const [asking, setAsking] = useState(false);
  const copies = useLive(() => copiesOfSession(id), [id], ['workout_templates']);

  if (!premade || !base)
    return (
      <Screen back title="Workout">
        <EmptyState icon="barbell-outline" title="Workout not found" message="It may have been removed from the library." action="Explore training plans" onAction={() => router.replace('/plans')} />
      </Screen>
    );

  const session = edited?.id === id ? edited.session : base;
  const stats = sessionStats(session, lookup);
  const variants = [premade, ...variantsOf(premade)].filter((v) => v.variant).sort((a, b) => (a.variant ?? '').localeCompare(b.variant ?? ''));
  const ctx = contextForPlan(premade.equipment, user);
  const apply = (fn: (d: PlanDraft) => PlanDraft) => setEdited({ id, session: fn(asDraft(session)).sessions[0]! });

  const save = () => {
    setAsking(false);
    try {
      const tid = saveSessionCopy(session, lookup);
      setEdited(null);
      toast('Saved to My workouts', { label: 'Open', onPress: () => router.push({ pathname: '/templates/[id]', params: { id: tid } }) });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save this workout');
    }
  };

  const overview = (
    <Card>
      <Stack gap={space.md}>
        <Row gap={space.sm} wrap>
          <Badge label={LEVEL_LABELS[premade.level]} tone="muted" />
          <Badge label={EQUIPMENT_PLAN_LABELS[premade.equipment]} tone="muted" />
          {copies.length > 0 && <Badge label="In My workouts" tone="success" />}
        </Row>
        <Row gap={space.lg} wrap>
          <Stack gap={0}>
            <Text variant="metric">{stats.exercises}</Text>
            <Text variant="caption" tone="muted">
              exercises
            </Text>
          </Stack>
          <Stack gap={0}>
            <Text variant="metric">{stats.workingSets}</Text>
            <Text variant="caption" tone="muted">
              working sets
            </Text>
          </Stack>
          <Stack gap={0}>
            <Row gap={4}>
              <Text variant="metric">{stats.minutes ? `~${durationLabel(stats.minutes)}` : '—'}</Text>
              <InfoButton topic="plan_duration" size={16} />
            </Row>
            <Text variant="caption" tone="muted">
              estimated
            </Text>
          </Stack>
        </Row>
        {stats.groups.length > 0 && (
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Sets per muscle group</Text>
            <Row gap={space.xs} wrap>
              {stats.groups.map((g) => (
                <MuscleChip key={g.group} group={g.group} sets={g.sets} />
              ))}
            </Row>
          </Stack>
        )}
        {premade.warmupNotes && (
          <Row gap={space.sm} align="flex-start">
            <Icon name="flame-outline" size={16} color={c.textMuted} />
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {premade.warmupNotes}
            </Text>
          </Row>
        )}
      </Stack>
    </Card>
  );

  const exercises = (
    <Stack gap={space.sm}>
      {variants.length > 1 && (
        <Segmented
          accessibilityLabel="Version"
          value={premade.id}
          onChange={(v) => router.replace({ pathname: '/plans/session/[id]', params: { id: v } })}
          options={variants.map((v) => ({ value: v.id, label: `Version ${v.variant}` }))}
        />
      )}
      <SessionBlock
        session={session}
        lookup={lookup}
        ctx={ctx}
        group={sessionGroup(session, lookup)}
        edits={{
          rename: (n) => apply((d) => renameSession(d, session.key, n)),
          swap: (i, x) => apply((d) => swapExercise(d, session.key, i, x)),
          sets: (i, n) => apply((d) => setSets(d, session.key, i, n)),
          move: (i, dir) => apply((d) => moveExercise(d, session.key, i, dir)),
          remove: (i) => apply((d) => removeExercise(d, session.key, i)),
        }}
      />
      <Row gap={space.xs}>
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          Tap an exercise to swap it, change its sets or move it. Changes apply to this workout only.
        </Text>
        {edited?.id === id && <Button title="Reset" variant="ghost" size="sm" onPress={() => setEdited(null)} />}
      </Row>
    </Stack>
  );

  return (
    <Screen
      back
      title={session.name}
      subtitle={premade.description}
      overline={premade.focus}
      width="default"
      footer={
        <Row gap={space.sm}>
          <Button title="Save for later" icon="bookmark-outline" variant="secondary" onPress={() => (copies.length ? setAsking(true) : save())} accessibilityLabel="Save to My workouts" />
          <Button title="Start workout" icon="play" onPress={() => startPlanSession(session, lookup)} style={{ flex: 1 }} />
        </Row>
      }
    >
      <FadeIn>
        {wide ? (
          <Row align="flex-start" gap={space.lg}>
            <Stack style={{ flex: 1, minWidth: 0 }}>{exercises}</Stack>
            <Stack style={{ width: 320 }}>{overview}</Stack>
          </Row>
        ) : (
          <Stack gap={space.lg}>
            {overview}
            <Section title="Exercises">{exercises}</Section>
          </Stack>
        )}
      </FadeIn>
      <CopyExistsSheet
        visible={asking}
        onClose={() => setAsking(false)}
        title="Already in My workouts"
        message={`You already have a copy of ${session.name}. Open it, or save another copy with its own name.`}
        copies={copies}
        onOpen={(tid) => {
          setAsking(false);
          router.push({ pathname: '/templates/[id]', params: { id: tid } });
        }}
        onSaveAnother={save}
        saveLabel="Save another copy"
      />
    </Screen>
  );
}
