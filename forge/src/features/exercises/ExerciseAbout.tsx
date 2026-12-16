/**
 * The exercise detail's hero and "About" tab: a demonstration (animated drawing or pictogram),
 * a muscle map in group colours (primary solid, secondary light), names and type, equipment
 * and setup, the steps, cues, common mistakes, breathing and safety, the person's own notes,
 * progression settings, videos, saved machine settings, machine setup notes and substitutes by tier. Two columns on
 * tablets and desktop.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { likeForLikeNote, TIER_LABELS, type Substitute } from '@/core/training/substitutes';
import { EQUIPMENT_LABELS, LOAD_TYPE_LABELS, MUSCLE_LABELS, type LoadType, type MuscleId } from '@/core/types';
import type { WeightUnit } from '@/core/units';
import { guidanceFor } from '@/data/exercises/guidance';
import type { Exercise, ExercisePrefs } from '@/db/repos/exercises';
import { settingLabel, type EquipmentSettings, type MachineVideo } from '@/db/repos/gyms';
import { machineSetupForExercise } from '@/db/repos/machineSetup';
import type { PreviousPerformance } from '@/db/repos/sessions';
import { GROUP_OF } from '@/features/summary/muscles';
import { useLive } from '@/hooks/useLive';
import { compactSets } from '@/features/summary/setsText';
import { mixColor } from '@/ui/color';
import { HeroCard, InfoButton } from '@/ui/components';
import { TextField } from '@/ui/inputs';
import { Group, ListRow, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Badge, Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, type MuscleGroupKey } from '@/ui/tokens';

import { splitInstructions } from './education';
import { ExerciseVideos } from './ExerciseVideos';
import { EquipmentGlyph, ExerciseThumb, MuscleRoleList } from './ExerciseVisuals';
import { CATEGORY_LABELS } from './filters';
import { machineSetupLines } from './machineSetupText';
import { MovementDemo } from './MovementDemo';
import { PATTERN_LABELS } from './pictograms';
import { progressionPrefsSummary } from './progressionPrefs';

type Ex = Exercise & { prefs: ExercisePrefs | null };

/** A substitute with its exercise record, for the Alternatives card. */
export interface AltRow {
  ex: Exercise;
  sub: Substitute;
}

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

/** Other names, kind of training and movement pattern. */
function FactsCard({ ex }: { ex: Ex }) {
  const rows: [string, string][] = [];
  // The library lists many spellings; the first few are the useful ones.
  if (ex.aliases.length) rows.push(['Also called', ex.aliases.length > 4 ? `${ex.aliases.slice(0, 4).join(', ')} and ${ex.aliases.length - 4} more` : ex.aliases.join(', ')]);
  rows.push(['Category', CATEGORY_LABELS[ex.category] ?? ex.category]);
  rows.push(['Movement', PATTERN_LABELS[ex.pattern]]);
  return (
    <Card style={{ gap: space.sm }}>
      {rows.map(([k, v]) => (
        <Row key={k} gap={space.md} align="flex-start">
          <Text variant="small" tone="muted" style={{ width: 96 }}>
            {k}
          </Text>
          <Text variant="smallStrong" style={{ flex: 1 }}>
            {v}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

/** Breathing and safety, from the movement pattern (with family and equipment details). */
function GuidanceCard({ ex }: { ex: Ex }) {
  const { c } = useTheme();
  const g = guidanceFor({ pattern: ex.pattern, category: ex.category, equipment: ex.equipment, family: ex.family, isBuiltin: ex.isBuiltin });
  return (
    <Card style={{ gap: space.sm, borderLeftWidth: 3, borderLeftColor: c.info }}>
      <Row gap={space.sm}>
        <Icon name="shield-checkmark-outline" size={18} color={c.info} />
        <Text variant="h3" style={{ flex: 1 }}>
          Breathing and safety
        </Text>
        <InfoButton topic="exercise_guidance" />
      </Row>
      {g.general && (
        <Text variant="caption" tone="muted">
          General guidance for this kind of movement.
        </Text>
      )}
      <Row gap={space.sm} align="flex-start">
        <Text variant="small" tone="muted" style={{ width: 72 }}>
          Breathing
        </Text>
        <Text variant="small" style={{ flex: 1 }}>
          {g.breathing}
        </Text>
      </Row>
      <Row gap={space.sm} align="flex-start">
        <Text variant="small" tone="muted" style={{ width: 72 }}>
          Safety
        </Text>
        <Stack gap={4} style={{ flex: 1 }}>
          {g.safety.map((t, i) => (
            <Text key={i} variant="small">
              {t}
            </Text>
          ))}
        </Stack>
      </Row>
    </Card>
  );
}

/** The person's own notes for this exercise (built-in or custom), edited in place. */
function NotesCard({ notes, onSave }: { notes: string | null; onSave: (notes: string | null) => void }) {
  const saved = notes ?? '';
  const [text, setText] = useState(saved);
  const [base, setBase] = useState(saved);
  // Saved somewhere else (or by Save here): follow it unless there are unsaved edits.
  if (saved !== base) {
    setBase(saved);
    if (text === base) setText(saved);
  }
  const dirty = text.trim() !== saved.trim();
  return (
    <Card style={{ gap: space.sm }}>
      <Text variant="h3">My notes</Text>
      <TextField
        value={text}
        onChangeText={setText}
        multiline
        maxLength={2000}
        placeholder="Seat height, grip, how it felt… Only you see these."
        accessibilityLabel="My notes for this exercise"
      />
      {dirty && (
        <Row gap={space.sm} justify="flex-end">
          <Button title="Cancel" variant="ghost" size="sm" onPress={() => setText(saved)} />
          <Button title="Save notes" size="sm" onPress={() => onSave(text.trim() ? text : null)} />
        </Row>
      )}
    </Card>
  );
}

/** Method, weight step and target effort for this exercise, with a link to change them. */
function ProgressionCard({ ex, unit }: { ex: Ex; unit: WeightUnit }) {
  const s = progressionPrefsSummary(ex.prefs, unit, { metric: ex.metric, loadType: ex.prefs?.load_type ?? ex.loadType });
  const rows: [string, string][] = [
    ['Method', s.method],
    ['Weight step', s.step],
    ['Effort', s.effort],
  ];
  return (
    <Card style={{ gap: space.sm }}>
      <Row gap={space.sm}>
        <Text variant="h3" style={{ flex: 1 }}>
          Progression
        </Text>
        <Button
          title="Edit"
          size="sm"
          variant="ghost"
          accessibilityLabel={`Edit progression settings for ${ex.name}`}
          onPress={() => router.push({ pathname: '/exercises/edit', params: { id: ex.id } })}
        />
      </Row>
      {rows.map(([k, v]) => (
        <Row key={k} gap={space.md} align="flex-start">
          <Text variant="small" tone="muted" style={{ width: 96 }}>
            {k}
          </Text>
          <Text variant="smallStrong" style={{ flex: 1 }}>
            {v}
          </Text>
        </Row>
      ))}
      {!s.custom && (
        <Text variant="caption" tone="muted">
          Forge’s defaults. Change them for this exercise with Edit.
        </Text>
      )}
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

function Alternatives({ ex, alts }: { ex: Ex; alts: AltRow[] }) {
  const { c } = useTheme();
  const tiers = (['close', 'same_muscle'] as const).map((tier) => ({ tier, rows: alts.filter((a) => a.sub.tier === tier) })).filter((t) => t.rows.length > 0);
  return (
    <Card style={{ gap: space.xs }}>
      <Row gap={space.sm}>
        <Text variant="h3" style={{ flex: 1 }}>
          Alternatives
        </Text>
        <InfoButton topic="exercise_substitutes" />
      </Row>
      <Text variant="caption" tone="muted">
        For a busy gym or different equipment. Each exercise keeps its own history and records.
      </Text>
      {tiers.map((t) => (
        <Stack key={t.tier} gap={0} style={{ marginTop: space.xs }}>
          <Text variant="overline" tone="muted" accessibilityRole="header">
            {TIER_LABELS[t.tier]}
          </Text>
          {t.tier === 'same_muscle' && likeForLikeNote(ex) ? (
            <Text variant="caption" tone="muted">
              {likeForLikeNote(ex)}
            </Text>
          ) : null}
          {t.rows.map(({ ex: a, sub }) => {
            const why = sub.reasons.slice(0, 2).join(' · ');
            const off = sub.flags?.includes('unavailable');
            return (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityLabel={`${a.name}, ${EQUIPMENT_LABELS[a.equipment]}. ${why}`}
                onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: a.id } })}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.xs, borderRadius: radius.md, opacity: pressed ? 0.8 : off ? 0.7 : 1 })}
              >
                <ExerciseThumb pattern={a.pattern} primary={a.primary} mediaUri={a.mediaUri} size={40} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text variant="smallStrong" numberOfLines={2}>
                    {a.name}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={2}>
                    {why}
                  </Text>
                </View>
                <Icon name="chevron-forward" size={18} color={c.textFaint} />
              </Pressable>
            );
          })}
        </Stack>
      ))}
    </Card>
  );
}

/**
 * Notes on the machines this exercise is done on, and the settings logged with the latest
 * workout on each (when they differ from the saved settings above). Empty until there are some.
 */
function MachineSetup({ exerciseId }: { exerciseId: string }) {
  const rows = useLive(() => machineSetupForExercise(exerciseId), [exerciseId], ['equipment', 'equipment_settings', 'exercise_logs', 'workout_sessions', 'gyms']) ?? [];
  if (!rows.length) return null;
  return (
    <Section title="Machine setup">
      <Group>
        {rows.map((m) => (
          <ListRow key={m.equipmentId} icon="build-outline" title={m.gymName ? `${m.name} · ${m.gymName}` : m.name} subtitle={machineSetupLines(m).join('\n')} subtitleLines={6} />
        ))}
      </Group>
    </Section>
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
  onSaveNotes,
}: {
  ex: Ex;
  last: PreviousPerformance | null;
  settings: (EquipmentSettings & { gym_name: string | null })[];
  /** Substitutes with their exercise records, close matches first. */
  alts: AltRow[];
  unit: WeightUnit;
  manage: ReactNode;
  /** Machines this exercise is done on that have a video link. */
  machineVideos: MachineVideo[];
  /** Saves (or with null, removes) the person's own video link for this exercise. */
  onSaveVideo: (url: string | null) => void;
  /** Saves (or with null, removes) the person's own notes for this exercise. */
  onSaveNotes: (notes: string | null) => void;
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
      <FactsCard ex={ex} />
      <SetupCard ex={ex} setup={setup} />
      {steps.length > 0 && <Steps steps={steps} note={note} />}
      {ex.cues.length > 0 && <TipList title="Coaching cues" items={ex.cues} icon="checkmark-circle-outline" color={c.success} />}
      {ex.mistakes.length > 0 && <TipList title="Common mistakes" items={ex.mistakes} icon="alert-circle-outline" color={c.warning} />}
      <GuidanceCard ex={ex} />
      {!ex.instructions.length && !ex.cues.length && !ex.mistakes.length && (
        <Card level={2}>
          <Text variant="small" tone="muted">
            {ex.isBuiltin ? 'No written instructions for this exercise yet.' : 'Add steps, cues and common mistakes from Edit so they are here mid-workout.'}
          </Text>
        </Card>
      )}
      <NotesCard notes={ex.prefs?.notes ?? null} onSave={onSaveNotes} />
      <ProgressionCard ex={ex} unit={unit} />
      <ExerciseVideos ex={ex} userUrl={ex.prefs?.video_url ?? null} machines={machineVideos} onSave={onSaveVideo} />
      {settings.length > 0 && (
        <Section title="Saved machine settings">
          <Group>
            {settings.map((s) => (
              <ListRow
                key={s.id}
                icon="construct-outline"
                title={s.gym_name ?? 'Any gym'}
                subtitle={[
                  Object.entries(s.values)
                    .map(([k, v]) => `${settingLabel(k)}: ${v}`)
                    .join(' · ') || 'No values',
                  s.notes?.trim() ? `Note: ${s.notes.trim()}` : '',
                ]
                  .filter(Boolean)
                  .join('\n')}
                subtitleLines={5}
              />
            ))}
          </Group>
        </Section>
      )}
      <MachineSetup exerciseId={ex.id} />
    </>
  );
  const side = (
    <>
      {demo}
      <MuscleCard ex={ex} />
      {alts.length > 0 && <Alternatives ex={ex} alts={alts} />}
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
      {alts.length > 0 && <Alternatives ex={ex} alts={alts} />}
      {manage}
    </Stack>
  );
}
