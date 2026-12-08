/**
 * The exercise detail's hero and "About" tab: a demonstration (animated drawing or pictogram),
 * a muscle map in group colours (primary solid, secondary light), equipment and setup, the
 * steps, cues, common mistakes, videos, saved machine settings and alternatives. Two columns
 * on tablets and desktop.
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { EQUIPMENT_LABELS, LOAD_TYPE_LABELS, MUSCLE_LABELS, type LoadType, type MuscleId } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import type { Exercise, ExercisePrefs } from '@/db/repos/exercises';
import { settingLabel, type EquipmentSettings, type MachineVideo } from '@/db/repos/gyms';
import type { PreviousPerformance } from '@/db/repos/sessions';
import { GROUP_OF } from '@/features/summary/muscles';
import { compactSets } from '@/features/summary/setsText';
import { mixColor } from '@/ui/color';
import { HeroCard, InfoButton } from '@/ui/components';
import { Group, ListRow, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, type MuscleGroupKey } from '@/ui/tokens';

import { splitInstructions } from './education';
import { ExerciseVideos } from './ExerciseVideos';
import { EquipmentGlyph, ExerciseThumb, MuscleRoleList } from './ExerciseVisuals';
import { MovementDemo } from './MovementDemo';
import { PATTERN_LABELS } from './pictograms';

type Ex = Exercise & { prefs: ExercisePrefs | null };

/** Muscle fills for one exercise: primary in its group colour, secondary at 40 %. */
export function exerciseFills(primary: readonly MuscleId[], secondary: readonly MuscleId[], colorOf: (m: MuscleId) => string, base: string): Partial<Record<MuscleId, string>> {
  const out: Partial<Record<MuscleId, string>> = {};
  for (const m of secondary) out[m] = mixColor(base, colorOf(m), 0.4);
  for (const m of primary) out[m] = colorOf(m);
  return out;
}

export function ExerciseHero({ ex }: { ex: Ex }) {
  const { c } = useTheme();
  const loadType = ex.prefs?.load_type ?? ex.loadType;
  const reps = `${ex.prefs?.rep_min ?? ex.repMin}–${ex.prefs?.rep_max ?? ex.repMax} reps`;
  return (
    <HeroCard>
      <Row gap={space.md} align="flex-start">
        <ExerciseThumb pattern={ex.pattern} primary={ex.primary} mediaUri={ex.mediaUri} size={ex.mediaUri ? 96 : 72} />
        <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Row gap={6}>
            <EquipmentGlyph equipment={ex.equipment} size={18} color={c.text} />
            <Text variant="smallStrong">{EQUIPMENT_LABELS[ex.equipment]}</Text>
          </Row>
          <Text variant="small" tone="muted">
            {PATTERN_LABELS[ex.pattern]} · {LOAD_TYPE_LABELS[loadType]}
          </Text>
          <Row gap={space.xs} wrap>
            <Badge label={ex.mechanic === 'compound' ? 'Compound' : 'Isolation'} tone="muted" />
            <Badge label={ex.level.charAt(0).toUpperCase() + ex.level.slice(1)} tone="muted" />
            <Badge label={reps} tone="muted" />
            {ex.unilateral && <Badge label="One side at a time" tone="muted" />}
            {!ex.isBuiltin && <Badge label="Custom" tone="accent" />}
          </Row>
        </Stack>
      </Row>
    </HeroCard>
  );
}

function MuscleCard({ ex }: { ex: Ex }) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const colorOf = (m: MuscleId) => c.muscle[GROUP_OF[m] as MuscleGroupKey] ?? c.accent;
  const fills = exerciseFills(ex.primary, ex.secondary, colorOf, c.surface3);
  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <Text variant="h3" style={{ flex: 1 }}>
          Muscles worked
        </Text>
        <InfoButton topic="exercise_muscle_roles" />
      </Row>
      <View style={{ alignItems: 'center' }}>
        <MuscleMap
          fills={fills}
          width={wide ? 300 : 280}
          colors={{ base: c.surface3, outline: c.surface, accent: c.accent, background: c.surface, label: c.textMuted }}
          accessibilityLabel={`Muscle map. Primary: ${ex.primary.map((m) => MUSCLE_LABELS[m]).join(', ') || 'none'}. Secondary: ${ex.secondary.map((m) => MUSCLE_LABELS[m]).join(', ') || 'none'}.`}
          onPressMuscle={(m) => router.push({ pathname: '/exercises', params: { muscle: m } })}
        />
      </View>
      <Row gap={space.lg} wrap>
        <Row gap={6}>
          <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: c.textMuted }} />
          <Text variant="caption" tone="muted">
            Solid · primary
          </Text>
        </Row>
        <Row gap={6}>
          <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: mixColor(c.surface3, c.textMuted, 0.4) }} />
          <Text variant="caption" tone="muted">
            Light · secondary
          </Text>
        </Row>
      </Row>
      <MuscleRoleList primary={ex.primary} secondary={ex.secondary} />
    </Card>
  );
}

function SetupCard({ ex, setup }: { ex: Ex; setup: string[] }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: space.md }}>
      <Text variant="h3">Equipment and setup</Text>
      <Row gap={space.md}>
        <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <EquipmentGlyph equipment={ex.equipment} size={22} color={c.text} />
        </View>
        <Stack gap={0} style={{ flex: 1 }}>
          <Text variant="overline" tone="muted">
            Equipment
          </Text>
          <Text variant="bodyStrong">{EQUIPMENT_LABELS[ex.equipment]}</Text>
        </Stack>
      </Row>
      {setup.length > 0 && <NumberedList items={setup} />}
    </Card>
  );
}

function NumberedList({ items }: { items: string[] }) {
  const { c } = useTheme();
  return (
    <Stack gap={space.md}>
      {items.map((s, i) => (
        <Row key={i} gap={space.md} align="flex-start">
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.accentDim, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="caption" weight="800" color={c.accent}>
              {i + 1}
            </Text>
          </View>
          <Text variant="body" style={{ flex: 1 }}>
            {s}
          </Text>
        </Row>
      ))}
    </Stack>
  );
}

function Steps({ steps, note }: { steps: string[]; note: string | null }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: space.md }}>
      <Text variant="h3">How to do it</Text>
      <NumberedList items={steps} />
      {note && (
        <Row gap={space.sm} align="flex-start" style={{ padding: space.md, borderRadius: radius.md, backgroundColor: c.surface2 }}>
          <Icon name="information-circle-outline" size={18} color={c.info} />
          <Text variant="small" style={{ flex: 1 }}>
            {note}
          </Text>
        </Row>
      )}
    </Card>
  );
}

function TipList({ title, items, icon, color }: { title: string; items: string[]; icon: IconName; color: string }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: space.sm, borderLeftWidth: 3, borderLeftColor: color }}>
      <Row gap={space.sm}>
        <Icon name={icon} size={18} color={color} />
        <Text variant="h3">{title}</Text>
      </Row>
      {items.map((s, i) => (
        <Row key={i} gap={space.sm} align="flex-start">
          <Text variant="small" color={c.textFaint} style={{ width: 12 }}>
            •
          </Text>
          <Text variant="small" style={{ flex: 1 }}>
            {s}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

function LastTime({ last, unit, loadType }: { last: PreviousPerformance; unit: WeightUnit; loadType: LoadType }) {
  const done = last.sets.filter((s) => !!s.completed);
  const working = done.filter((s) => s.set_type !== 'warmup');
  const warmups = done.length - working.length;
  const shown = working.length ? working : done;
  return (
    <Card level={2} style={{ gap: 4 }}>
      <Text variant="overline" tone="muted">
        Last time · {formatDay(dayKey(last.performedAt), 'short')}
      </Text>
      <Text variant="bodyStrong" tabular>
        {compactSets(
          shown.map((s) => ({ weightKg: s.weight_kg, reps: s.reps })),
          loadType,
          unit,
        )}
      </Text>
      {warmups > 0 && working.length > 0 && (
        <Text variant="caption" tone="muted">
          Working sets · plus {warmups === 1 ? '1 warm-up' : `${warmups} warm-ups`}
        </Text>
      )}
    </Card>
  );
}

function Alternatives({ alts }: { alts: Exercise[] }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: space.xs }}>
      <Text variant="h3">Alternatives</Text>
      <Text variant="caption" tone="muted">
        Similar movement and muscles, for a busy gym or different equipment.
      </Text>
      {alts.map((a) => (
        <Pressable
          key={a.id}
          accessibilityRole="button"
          accessibilityLabel={`${a.name}, ${EQUIPMENT_LABELS[a.equipment]}`}
          onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: a.id } })}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.xs, borderRadius: radius.md, opacity: pressed ? 0.8 : 1 })}
        >
          <ExerciseThumb pattern={a.pattern} primary={a.primary} mediaUri={a.mediaUri} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="smallStrong" numberOfLines={2}>
              {a.name}
            </Text>
            <Row gap={4}>
              <EquipmentGlyph equipment={a.equipment} size={12} color={c.textFaint} />
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {EQUIPMENT_LABELS[a.equipment]}
              </Text>
            </Row>
          </View>
          <Icon name="chevron-forward" size={18} color={c.textFaint} />
        </Pressable>
      ))}
    </Card>
  );
}

export function AboutTab({
  ex,
  last,
  settings,
  alts,
  unit,
  manage,
  machineVideos,
  onSaveVideo,
}: {
  ex: Ex;
  last: PreviousPerformance | null;
  settings: (EquipmentSettings & { gym_name: string | null })[];
  alts: Exercise[];
  unit: WeightUnit;
  manage: ReactNode;
  /** Machines this exercise is done on that have a video link. */
  machineVideos: MachineVideo[];
  /** Saves (or with null, removes) the person's own video link for this exercise. */
  onSaveVideo: (url: string | null) => void;
}) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const { width } = useWindowDimensions();
  const { setup, steps, note } = splitInstructions(ex);
  const demo = <MovementDemo ex={ex} width={wide ? 296 : Math.min(300, width - 4 * space.md)} />;
  const howTo = (
    <>
      {last && <LastTime last={last} unit={unit} loadType={ex.prefs?.load_type ?? ex.loadType} />}
      {!wide && demo}
      {!wide && <MuscleCard ex={ex} />}
      <SetupCard ex={ex} setup={setup} />
      {steps.length > 0 && <Steps steps={steps} note={note} />}
      {ex.cues.length > 0 && <TipList title="Coaching cues" items={ex.cues} icon="checkmark-circle-outline" color={c.success} />}
      {ex.mistakes.length > 0 && <TipList title="Common mistakes" items={ex.mistakes} icon="alert-circle-outline" color={c.warning} />}
      {!ex.instructions.length && !ex.cues.length && !ex.mistakes.length && (
        <Card level={2}>
          <Text variant="small" tone="muted">
            {ex.isBuiltin ? 'No written instructions for this exercise yet.' : 'Add steps, cues and common mistakes from Edit so they are here mid-workout.'}
          </Text>
        </Card>
      )}
      <ExerciseVideos ex={ex} userUrl={ex.prefs?.video_url ?? null} machines={machineVideos} onSave={onSaveVideo} />
      {settings.length > 0 && (
        <Section title="Saved machine settings">
          <Group>
            {settings.map((s) => (
              <ListRow
                key={s.id}
                icon="construct-outline"
                title={s.gym_name ?? 'Any gym'}
                subtitle={
                  Object.entries(s.values)
                    .map(([k, v]) => `${settingLabel(k)}: ${v}`)
                    .join(' · ') || 'No values'
                }
                subtitleLines={3}
              />
            ))}
          </Group>
        </Section>
      )}
    </>
  );
  const side = (
    <>
      {demo}
      <MuscleCard ex={ex} />
      {alts.length > 0 && <Alternatives alts={alts} />}
    </>
  );
  if (wide)
    return (
      <Row gap={space.lg} align="flex-start">
        <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
          {howTo}
          {manage}
        </Stack>
        <Stack gap={space.md} style={{ width: 360 }}>
          {side}
        </Stack>
      </Row>
    );
  return (
    <Stack gap={space.md}>
      {howTo}
      {alts.length > 0 && <Alternatives alts={alts} />}
      {manage}
    </Stack>
  );
}
