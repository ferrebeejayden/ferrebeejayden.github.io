import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { EQUIPMENT, EQUIPMENT_LABELS, EXERCISE_CATEGORIES, LOAD_TYPE_LABELS, LOAD_TYPES, MOVEMENT_PATTERNS, MUSCLE_GROUPS, MUSCLE_LABELS, TRACKING_METRICS, type EquipmentType, type ExerciseCategory, type LoadType, type Mechanic, type MovementPattern, type MuscleId, type TrackingMetric } from '@/core/types';
import { getEffectiveExercise, invalidateExerciseIndex, saveCustomExercise, setExercisePrefs, validateExerciseInput, type ExerciseInput } from '@/db/repos/exercises';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { Segmented, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Button, Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const METRIC_LABELS: Record<TrackingMetric, string> = { weight_reps: 'Weight & reps', reps_only: 'Reps only', duration: 'Time', weight_duration: 'Weight & time', distance_duration: 'Distance & time', weight_distance: 'Weight & distance' };
const human = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function EditExercise() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = id ? getEffectiveExercise(id) : null;
  const builtin = !!existing?.isBuiltin;
  const colors = useMuscleColors();
  const [f, setF] = useState<ExerciseInput>(() =>
    existing
      ? { name: existing.name, aliases: existing.aliases, primary: existing.primary, secondary: existing.secondary, equipment: existing.equipment, category: existing.category, pattern: existing.pattern, mechanic: existing.mechanic, level: existing.level, metric: existing.metric, loadType: existing.prefs?.load_type ?? existing.loadType, unilateral: existing.unilateral, instructions: existing.instructions, cues: existing.cues, mistakes: existing.mistakes, repMin: existing.prefs?.rep_min ?? existing.repMin, repMax: existing.prefs?.rep_max ?? existing.repMax, restSec: existing.prefs?.rest_sec ?? existing.restSec, alternatives: existing.alternatives }
      : { name: '', primary: [], secondary: [], equipment: 'machine_plate', category: 'strength', pattern: 'other' as MovementPattern, mechanic: 'compound', level: 'intermediate', metric: 'weight_reps', loadType: 'total', unilateral: false, repMin: 8, repMax: 12, restSec: 120, instructions: [], cues: [], mistakes: [] },
  );
  const [role, setRole] = useState<'primary' | 'secondary'>('primary');
  const [texts, setTexts] = useState({ instructions: (f.instructions ?? []).join('\n'), cues: (f.cues ?? []).join('\n'), mistakes: (f.mistakes ?? []).join('\n'), aliases: (f.aliases ?? []).join(', ') });
  const set = <K extends keyof ExerciseInput>(k: K, v: ExerciseInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = validateExerciseInput(f);

  const toggleMuscle = (m: MuscleId) => {
    const prim = f.primary.includes(m);
    const sec = (f.secondary ?? []).includes(m);
    if (role === 'primary') setF((p) => ({ ...p, primary: prim ? p.primary.filter((x) => x !== m) : [...p.primary, m], secondary: (p.secondary ?? []).filter((x) => x !== m) }));
    else setF((p) => ({ ...p, secondary: sec ? (p.secondary ?? []).filter((x) => x !== m) : [...(p.secondary ?? []), m], primary: p.primary.filter((x) => x !== m) }));
  };

  const save = () => {
    if (builtin && existing) {
      // Built-in exercises: only personal preferences change (library data stays intact).
      setExercisePrefs(existing.id, { rep_min: f.repMin ?? null, rep_max: f.repMax ?? null, rest_sec: f.restSec ?? null, load_type: f.loadType ?? null });
      toast('Preferences saved');
      router.back();
      return;
    }
    if (err) return;
    const newId = saveCustomExercise({ ...f, name: f.name.trim(), aliases: texts.aliases.split(',').map((a) => a.trim()).filter(Boolean), instructions: lines(texts.instructions), cues: lines(texts.cues), mistakes: lines(texts.mistakes) }, id || undefined);
    invalidateExerciseIndex();
    toast(id ? 'Exercise updated' : 'Exercise created');
    if (id) router.back();
    else router.replace({ pathname: '/exercises/[id]', params: { id: newId } });
  };

  const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean);

  return (
    <Screen back title={builtin ? 'Your preferences' : id ? 'Edit exercise' : 'New exercise'} footer={<Button title="Save" onPress={save} disabled={!builtin && !!err} full />}>
      {builtin && (
        <Text variant="small" tone="muted">
          {existing?.name} is part of the built-in library. You can change how you track it; the library entry itself stays the same.
        </Text>
      )}
      {!builtin && (
        <>
          <TextField label="Name" value={f.name} onChangeText={(v) => set('name', v)} placeholder="e.g. Hammer Strength Iso-Lateral Row" error={f.name && err === 'Name is too long' ? err : undefined} />
          <TextField label="Also known as (comma separated)" value={texts.aliases} onChangeText={(v) => setTexts((t) => ({ ...t, aliases: v }))} placeholder="e.g. HS row, iso row" />
          <Section title="Muscles" hint="Tap the body or the chips">
            <Segmented size="sm" options={[{ value: 'primary', label: 'Primary' }, { value: 'secondary', label: 'Secondary' }]} value={role} onChange={setRole} />
            <Card>
              <MuscleMap primary={f.primary} secondary={f.secondary} colors={colors} onPressMuscle={toggleMuscle} width={300} style={{ alignSelf: 'center' }} />
            </Card>
            {Object.entries(MUSCLE_GROUPS).map(([g, ms]) => (
              <Row key={g} gap={space.xs} wrap>
                {ms.map((m) => (
                  <Chip key={m} label={`${MUSCLE_LABELS[m]}${f.primary.includes(m) ? ' ●' : (f.secondary ?? []).includes(m) ? ' ○' : ''}`} selected={f.primary.includes(m) || (f.secondary ?? []).includes(m)} onPress={() => toggleMuscle(m)} />
                ))}
              </Row>
            ))}
          </Section>
          <Section title="Equipment">
            <Row gap={space.xs} wrap>
              {EQUIPMENT.map((e) => (
                <Chip key={e} label={EQUIPMENT_LABELS[e]} selected={f.equipment === e} onPress={() => set('equipment', e as EquipmentType)} />
              ))}
            </Row>
          </Section>
          <Section title="Type">
            <Segmented size="sm" options={[{ value: 'compound', label: 'Compound' }, { value: 'isolation', label: 'Isolation' }]} value={f.mechanic ?? 'compound'} onChange={(v) => set('mechanic', v as Mechanic)} />
            <Row gap={space.xs} wrap>
              {EXERCISE_CATEGORIES.map((cat) => (
                <Chip key={cat} label={human(cat)} selected={f.category === cat} onPress={() => set('category', cat as ExerciseCategory)} />
              ))}
            </Row>
            <Row gap={space.xs} wrap>
              {MOVEMENT_PATTERNS.map((p) => (
                <Chip key={p} label={human(p)} selected={f.pattern === p} onPress={() => set('pattern', p)} />
              ))}
            </Row>
          </Section>
          <Section title="Tracking">
            <Row gap={space.xs} wrap>
              {TRACKING_METRICS.map((m) => (
                <Chip key={m} label={METRIC_LABELS[m]} selected={f.metric === m} onPress={() => set('metric', m)} />
              ))}
            </Row>
            <SwitchRow label="Unilateral (one side at a time)" value={!!f.unilateral} onChange={(v) => set('unilateral', v)} />
          </Section>
        </>
      )}
      <Section title="How weight is entered">
        <Row gap={space.xs} wrap>
          {LOAD_TYPES.map((t) => (
            <Chip key={t} label={LOAD_TYPE_LABELS[t]} selected={f.loadType === t} onPress={() => set('loadType', t as LoadType)} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          Per side: enter the plates on one side (e.g. 70 per side). Stack: the pin number weight. Assisted: assistance amount (lower = harder).
        </Text>
      </Section>
      <Section title="Defaults">
        <Row gap={space.sm}>
          <Stack style={{ flex: 1 }}>
            <Stepper label="Min reps" value={f.repMin ?? 8} min={1} max={100} onChange={(v) => set('repMin', v)} />
          </Stack>
          <Stack style={{ flex: 1 }}>
            <Stepper label="Max reps" value={f.repMax ?? 12} min={1} max={100} onChange={(v) => set('repMax', v)} />
          </Stack>
        </Row>
        <Stepper label="Rest" value={f.restSec ?? 120} step={15} min={0} max={900} onChange={(v) => set('restSec', v)} format={(v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`} />
      </Section>
      {!builtin && (
        <Section title="Notes">
          <TextField label="Instructions (one step per line)" multiline value={texts.instructions} onChangeText={(v) => setTexts((t) => ({ ...t, instructions: v }))} />
          <TextField label="Cues (one per line)" multiline value={texts.cues} onChangeText={(v) => setTexts((t) => ({ ...t, cues: v }))} />
          <TextField label="Common mistakes (one per line)" multiline value={texts.mistakes} onChangeText={(v) => setTexts((t) => ({ ...t, mistakes: v }))} />
        </Section>
      )}
      {!builtin && err && f.name ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}
    </Screen>
  );
}
