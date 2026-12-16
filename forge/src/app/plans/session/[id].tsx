import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { moveExercise, removeExercise, renameSession, setSets, swapExercise } from '@/core/training/planEdit';
import { contextForPlan, resolveStandalone, sessionStats } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, LEVEL_LABELS, SESSION_KIND_LABELS, SESSION_TAG_LABELS, type PlanDraft, type PlanExercise, type PlanSession, type PremadeExercise } from '@/core/training/planTypes';
import { estimateLabel, estimateSpoken } from '@/core/training/templateStats';
import { EQUIPMENT_LABELS, MUSCLE_LABELS } from '@/core/types';
import { emphasisLabel, getPremadeSession, isRecoverySession, premadeKindOf, swapCandidates, versionLabel, versionsOf } from '@/data/premade';
import { hiddenExerciseIds, substitutesFor } from '@/db/repos/exercises';
import { copiesOfSession, saveSessionCopy } from '@/db/repos/premade';
import { FavoriteButton } from '@/features/plans/FavoriteButton';
import { CopyExistsSheet } from '@/features/plans/CopyExistsSheet';
import { sessionEquipment, sessionGroup, sessionMuscles } from '@/features/plans/format';
import { usePlanLookup, useUserEquipment } from '@/features/plans/hooks';
import { COMPARE_KINDS } from '@/features/plans/variations';
import { SessionBlock } from '@/features/plans/SessionBlock';
import { startPlanSession } from '@/features/plans/start';
import { useLive } from '@/hooks/useLive';
import { FadeIn, InfoButton } from '@/ui/components';
import { Sheet, toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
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

/** The premade prescription an exercise came from (its listed alternatives), matched by slot. */
function sourceOf(e: PlanExercise, premade: readonly PremadeExercise[]): Pick<PremadeExercise, 'slot' | 'exerciseId' | 'alts'> {
  return premade.find((p) => p.slot === e.slot && (p.exerciseId === e.exerciseId || p.alts?.includes(e.exerciseId))) ?? premade.find((p) => p.slot === e.slot) ?? { slot: e.slot, exerciseId: e.exerciseId, alts: [] };
}

/** One labelled fact in the overview ("Equipment", "Emphasis"). */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={1}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="small">{value}</Text>
    </Stack>
  );
}

/** Preview of a premade workout: its versions, what it trains, the exercises and swaps; start it now or save a copy. */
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
  const [showSwaps, setShowSwaps] = useState(false);
  const [swapping, setSwapping] = useState<number | null>(null);
  const copies = useLive(() => copiesOfSession(id), [id], ['workout_templates']);
  const hidden = useLive(hiddenExerciseIds, [], ['exercise_prefs']);

  if (!premade || !base)
    return (
      <Screen back title="Workout">
        <EmptyState icon="barbell-outline" title="Workout not found" message="It may have been removed from the library." action="Explore training plans" onAction={() => router.replace('/plans')} />
      </Screen>
    );

  const session = edited?.id === id ? edited.session : base;
  const stats = sessionStats(session, lookup);
  const versions = versionsOf(premade);
  const kind = premadeKindOf(premade);
  const recovery = isRecoverySession(premade);
  const ctx = contextForPlan(premade.equipment, user);
  const muscles = sessionMuscles(session, lookup);
  const equipment = sessionEquipment(session, lookup);
  const emphasis = emphasisLabel(premade);
  const tags = (premade.tags ?? []).filter((t) => t !== 'hypertrophy');
  const apply = (fn: (d: PlanDraft) => PlanDraft) => setEdited({ id, session: fn(asDraft(session)).sessions[0]! });
  const used = new Set(session.exercises.map((e) => e.exerciseId));
  const swapsFor = (i: number) => {
    const e = session.exercises[i]!;
    return swapCandidates(sourceOf(e, premade.exercises), ctx, lookup, 6, e.exerciseId).filter((x) => !used.has(x) && !hidden.has(x));
  };
  /** The engine's reasons for each swap in the open sheet ("Same movement · Dumbbells instead of a barbell"). */
  const swapReasons = (i: number): Map<string, string> => {
    const e = session.exercises[i]!;
    return new Map(substitutesFor(e.exerciseId, { only: swapsFor(i) }).map((x) => [x.id, x.reasons.slice(0, 2).join(' · ')]));
  };
  const swapExerciseAt = swapping != null ? session.exercises[swapping] : null;
  const why = swapping != null ? swapReasons(swapping) : new Map<string, string>();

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

  const versionPicker = versions.length > 1 && (
    <Stack gap={space.xs}>
      <Row gap={4}>
        <Text variant="smallStrong" accessibilityRole="header" style={{ flex: 1 }}>
          {versions.length} versions of {SESSION_KIND_LABELS[kind].toLowerCase()}
        </Text>
        <InfoButton topic="premade_versions" size={16} />
        {COMPARE_KINDS.includes(kind) && (
          <Button
            title="Compare"
            icon="git-compare-outline"
            size="sm"
            variant="ghost"
            accessibilityLabel={`Compare ${SESSION_KIND_LABELS[kind].toLowerCase()} versions side by side`}
            onPress={() => router.push({ pathname: '/plans/compare', params: { kind, highlight: premade.id } })}
          />
        )}
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 4 }} accessibilityLabel="Versions">
        {versions.map((v) => (
          <Chip
            key={v.id}
            label={versionLabel(v)}
            selected={v.id === premade.id}
            accessibilityLabel={`${v.name}${v.id === premade.id ? ', shown' : ''}`}
            onPress={() => v.id !== premade.id && router.replace({ pathname: '/plans/session/[id]', params: { id: v.id } })}
          />
        ))}
      </ScrollView>
    </Stack>
  );

  // Level, equipment and style tags, each label once ("Bodyweight" is both an equipment and a tag).
  const badges = [...new Set([LEVEL_LABELS[premade.level], EQUIPMENT_PLAN_LABELS[premade.equipment], ...tags.map((t) => SESSION_TAG_LABELS[t])])];
  const rirs = premade.exercises.map((e) => e.rir).filter((r): r is number => r != null);
  const lo = rirs.length ? Math.min(...rirs) : null;
  const hi = rirs.length ? Math.max(...rirs) : null;
  const effort =
    recovery || lo == null || hi == null
      ? 'Easy: nothing hard, no sets to failure'
      : lo === hi
        ? `Stop each set ${lo === 0 ? 'at failure' : `${lo} rep${lo === 1 ? '' : 's'} short of failure`}`
        : `Stop sets ${lo}–${hi} reps short of failure`;

  const overview = (
    <Card>
      <Stack gap={space.md}>
        <Row gap={space.xs} wrap>
          {badges.map((b) => (
            <Badge key={b} label={b} tone="muted" />
          ))}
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
              {recovery ? 'easy sets' : 'working sets'}
            </Text>
          </Stack>
          <Stack gap={0}>
            <Row gap={4}>
              <Text variant="metric" accessibilityLabel={estimateSpoken(stats)}>
                {estimateLabel(stats)}
              </Text>
              <InfoButton topic="plan_duration" size={16} />
            </Row>
            <Text variant="caption" tone="muted">
              estimated
            </Text>
          </Stack>
        </Row>
        {emphasis && <Fact label="Emphasis" value={emphasis} />}
        {equipment.length > 0 && <Fact label="Equipment" value={equipment.map((e) => EQUIPMENT_LABELS[e]).join(', ')} />}
        <Fact label="Effort" value={effort} />
        {premade.warmupNotes && (
          <Row gap={space.sm} align="flex-start">
            <Icon name="flame-outline" size={16} color={c.textMuted} />
            <Stack gap={1} style={{ flex: 1 }}>
              <Text variant="smallStrong">Warm-up</Text>
              <Text variant="small" tone="muted">
                {premade.warmupNotes}
                {session.exercises.some((e) => e.warmups) ? ' Warm-up sets are listed on the first lifts.' : ''}
              </Text>
            </Stack>
          </Row>
        )}
      </Stack>
    </Card>
  );

  const muscleCard = muscles.primary.length > 0 && (
    <Card>
      <Stack gap={space.md}>
        <Text variant="smallStrong" accessibilityRole="header">
          Muscles worked
        </Text>
        <View style={{ alignItems: 'center' }}>
          <MuscleMap
            primary={muscles.primary}
            secondary={muscles.secondary}
            width={wide ? 280 : 260}
            colors={{ base: c.surface3, outline: c.surface, accent: c.accent, background: c.surface, label: c.textMuted }}
            accessibilityLabel={`Muscle map. Mainly: ${muscles.primary.map((m) => MUSCLE_LABELS[m]).join(', ')}. Also: ${muscles.secondary.map((m) => MUSCLE_LABELS[m]).join(', ') || 'none'}.`}
          />
        </View>
        <Fact label="Mainly" value={muscles.primary.map((m) => MUSCLE_LABELS[m]).join(', ')} />
        {muscles.secondary.length > 0 && <Fact label="Also" value={muscles.secondary.map((m) => MUSCLE_LABELS[m]).join(', ')} />}
      </Stack>
    </Card>
  );

  const exercises = (
    <Stack gap={space.sm}>
      <SessionBlock
        session={session}
        lookup={lookup}
        ctx={ctx}
        group={sessionGroup(session, lookup)}
        edits={{
          rename: (n) => apply((d) => renameSession(d, session.key, n)),
          swap: (i, x) => apply((d) => swapExercise(d, session.key, i, x, lookup)),
          sets: (i, n) => apply((d) => setSets(d, session.key, i, n)),
          move: (i, dir) => apply((d) => moveExercise(d, session.key, i, dir)),
          remove: (i) => apply((d) => removeExercise(d, session.key, i)),
        }}
      />
      <Row gap={space.xs} wrap>
        <Text variant="caption" tone="muted" style={{ flex: 1, minWidth: 200 }}>
          Sets × reps · reps in reserve · rest. Tap an exercise to change its sets, move or swap it; changes apply to this workout only.
        </Text>
        <InfoButton topic="rir" size={16} label="About reps in reserve" />
        <InfoButton topic="rest" size={16} label="About rest between sets" />
        {edited?.id === id && <Button title="Reset" variant="ghost" size="sm" onPress={() => setEdited(null)} />}
      </Row>
    </Stack>
  );

  const swaps = (
    <Section title="Swaps">
      <Group>
        <ListRow
          icon="swap-horizontal-outline"
          title={showSwaps ? 'Hide swaps' : 'Show swaps for each exercise'}
          subtitle="Exercises that train the same movement with your equipment."
          chevron={false}
          right={<Icon name={showSwaps ? 'chevron-up' : 'chevron-down'} size={18} color={c.textFaint} />}
          onPress={() => setShowSwaps((v) => !v)}
          accessibilityLabel={showSwaps ? 'Hide swaps' : 'Show swaps for each exercise'}
        />
        {showSwaps &&
          session.exercises.map((e, i) => {
            const subs = swapsFor(i);
            const name = lookup(e.exerciseId)?.name ?? 'Exercise';
            return (
              <ListRow
                key={`${e.exerciseId}-${i}`}
                dense
                title={name}
                subtitle={subs.length ? `Or: ${subs.slice(0, 3).map((x) => lookup(x)?.name ?? x).join(', ')}` : 'No other option with your equipment'}
                onPress={subs.length ? () => setSwapping(i) : undefined}
                accessibilityLabel={`${name}. ${subs.length} swaps. Choose a swap`}
              />
            );
          })}
      </Group>
    </Section>
  );

  return (
    <Screen
      back
      title={session.name}
      subtitle={premade.description}
      right={<FavoriteButton kind="premade_session" id={premade.id} name={premade.name} />}
      overline={`${SESSION_KIND_LABELS[kind]} · ${versionLabel(premade)}`}
      width="default"
      footer={
        <Row gap={space.sm}>
          <Button title="Save a copy" icon="bookmark-outline" variant="secondary" onPress={() => (copies.length ? setAsking(true) : save())} accessibilityLabel="Save a copy to My workouts" />
          <Button title="Start workout" icon="play" onPress={() => startPlanSession(session, lookup)} style={{ flex: 1 }} accessibilityLabel="Start this workout now" />
        </Row>
      }
    >
      <FadeIn>
        {wide ? (
          <Stack gap={space.lg}>
            {versionPicker}
            <Row align="flex-start" gap={space.lg}>
              <Stack gap={space.lg} style={{ flex: 1, minWidth: 0 }}>
                {exercises}
                {swaps}
              </Stack>
              <Stack gap={space.lg} style={{ width: 320 }}>
                {overview}
                {muscleCard}
              </Stack>
            </Row>
          </Stack>
        ) : (
          <Stack gap={space.lg}>
            {versionPicker}
            {overview}
            <Section title="Exercises">{exercises}</Section>
            {swaps}
            {muscleCard}
          </Stack>
        )}
      </FadeIn>
      <Sheet visible={swapExerciseAt != null} onClose={() => setSwapping(null)} title={swapExerciseAt ? `Swap ${lookup(swapExerciseAt.exerciseId)?.name ?? 'exercise'}` : ''}>
        {swapExerciseAt && swapping != null && (
          <Stack gap={space.sm}>
            <Row gap={4}>
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                Same sets, reps and rest. The first options are the ones this workout was written with in mind.
              </Text>
              <InfoButton topic="premade_substitutes" size={16} />
            </Row>
            <Group>
              {swapsFor(swapping).map((x) => {
                const info = lookup(x);
                if (!info) return null;
                return (
                  <ListRow
                    key={x}
                    dense
                    title={info.name}
                    subtitle={why.get(x) ?? EQUIPMENT_LABELS[info.equipment]}
                    chevron={false}
                    onPress={() => {
                      apply((d) => swapExercise(d, session.key, swapping, x, lookup));
                      setSwapping(null);
                    }}
                    accessibilityLabel={`Swap for ${info.name}, ${EQUIPMENT_LABELS[info.equipment]}${why.get(x) ? `. ${why.get(x)}` : ''}`}
                  />
                );
              })}
            </Group>
          </Stack>
        )}
      </Sheet>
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
