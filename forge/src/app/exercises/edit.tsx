import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import {
  EQUIPMENT,
  EQUIPMENT_LABELS,
  EXERCISE_CATEGORIES,
  LOAD_TYPE_LABELS,
  LOAD_TYPES,
  MOVEMENT_PATTERNS,
  MUSCLE_GROUPS,
  MUSCLE_LABELS,
  TRACKING_METRICS,
  type EquipmentType,
  type ExerciseCategory,
  type LoadType,
  type Mechanic,
  type MovementPattern,
  type MuscleId,
  type TrackingMetric,
} from '@/core/types';
import { methodFor } from '@/core/training/progression';
import { isMachineLoad } from '@/core/training/prs';
import { fromKg, toKg, trimNumber } from '@/core/units';
import { familyMainId } from '@/data/exercises/library';
import {
  duplicateExercise,
  getEffectiveExercise,
  getExercise,
  invalidateExerciseIndex,
  saveCustomExercise,
  searchExercises,
  setExercisePrefs,
  validateExerciseInput,
  type ExerciseIndexItem,
  type ExerciseInput,
  type ExercisePrefs,
} from '@/db/repos/exercises';
import { getEquipmentSettings, listGyms, saveEquipmentSettings, SETTING_FIELDS } from '@/db/repos/gyms';
import { EquipmentGlyph, ExerciseThumb } from '@/features/exercises/ExerciseVisuals';
import { pickExercisePhoto } from '@/features/exercises/media';
import { setExercisePhoto } from '@/features/exercises/photos';
import { notifyExerciseCreated } from '@/features/exercises/picker';
import { PATTERN_LABELS } from '@/features/exercises/pictograms';
import { PROGRESSION_HELP, PROGRESSION_LABELS, progressionMethodsFor } from '@/features/exercises/progressionPrefs';
import { useMuscleColors } from '@/features/exercises/useMuscleColors';
import { usePrefs } from '@/hooks/usePrefs';
import { InfoButton } from '@/ui/components';
import { NumberField, Segmented, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { MuscleMap } from '@/ui/MuscleMap';
import { Button, Card, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

/** Machine setup fields shown first; the rest are behind "More settings". */
const MAIN_SETTINGS = ['seat', 'backrest', 'pad', 'chest_pad', 'cable_height', 'attachment'];

const LOAD_HELP: Record<LoadType, string> = {
  total: 'Everything you lift: bar plus plates, or the machine total.',
  per_side: 'Plates on one side only (e.g. 70 per side). Machine base weight is added from your gym settings.',
  per_dumbbell: 'The number on one dumbbell.',
  stack: 'The number at the pin on the weight stack.',
  bodyweight_added: 'Extra weight on a belt or vest; your body weight is added.',
  assisted: 'The assistance on the machine: a lower number is harder.',
  none: 'Bodyweight only; no weight to enter.',
};

/** Chips here meet the 44 pt minimum touch target. */
const CHIP = { minHeight: touch.min } as const;

const METRIC_LABELS: Record<TrackingMetric, string> = {
  weight_reps: 'Weight & reps',
  reps_only: 'Reps only',
  duration: 'Time',
  weight_duration: 'Weight & time',
  distance_duration: 'Distance & time',
  weight_distance: 'Weight & distance',
};
const human = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

type Progression = Pick<ExercisePrefs, 'progression' | 'increment_kg' | 'target_rir'>;
const RIR_OPTIONS = [0, 1, 2, 3, 4];

/** Picks the built-in a custom exercise is based on (its family), from a short searchable list. */
function BasedOnSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (it: ExerciseIndexItem) => void }) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const results = useMemo(() => (visible ? searchExercises({ query: q.trim(), excludeHidden: true, sort: q.trim() ? 'relevance' : 'frequent' }).filter((e) => e.isBuiltin).slice(0, 25) : []), [visible, q]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Based on">
      <Stack gap={space.sm}>
        <TextField value={q} onChangeText={setQ} placeholder="Search built-in exercises" icon="search" autoCorrect={false} accessibilityLabel="Search built-in exercises" />
        {results.map((e) => (
          <Pressable
            key={e.id}
            accessibilityRole="button"
            accessibilityLabel={`Based on ${e.name}`}
            onPress={() => onPick(e)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch.min + 8, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: pressed ? c.surface2 : 'transparent' })}
          >
            <ExerciseThumb pattern={e.pattern} primary={e.primary} size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong" numberOfLines={2}>
                {e.name}
              </Text>
              <Text variant="caption" tone="muted">
                {PATTERN_LABELS[e.pattern]}
              </Text>
            </View>
          </Pressable>
        ))}
      </Stack>
    </Sheet>
  );
}

export default function EditExercise() {
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  // Keyed so switching to another exercise (e.g. after "Duplicate") starts a fresh form.
  return <EditExerciseForm key={id || 'new'} id={id || undefined} fromPicker={from === 'pick'} />;
}

function EditExerciseForm({ id, fromPicker }: { id?: string; fromPicker: boolean }) {
  const existing = id ? getEffectiveExercise(id) : null;
  const builtin = !!existing?.isBuiltin;
  const colors = useMuscleColors();
  const [f, setF] = useState<ExerciseInput>(() =>
    existing
      ? {
          name: existing.name,
          aliases: existing.aliases,
          primary: existing.primary,
          secondary: existing.secondary,
          equipment: existing.equipment,
          category: existing.category,
          pattern: existing.pattern,
          mechanic: existing.mechanic,
          level: existing.level,
          metric: existing.metric,
          loadType: existing.prefs?.load_type ?? existing.loadType,
          unilateral: existing.unilateral,
          instructions: existing.instructions,
          cues: existing.cues,
          mistakes: existing.mistakes,
          repMin: existing.prefs?.rep_min ?? existing.repMin,
          repMax: existing.prefs?.rep_max ?? existing.repMax,
          restSec: existing.prefs?.rest_sec ?? existing.restSec,
          alternatives: existing.alternatives,
        }
      : {
          name: '',
          primary: [],
          secondary: [],
          equipment: 'machine_plate',
          category: 'strength',
          pattern: 'other' as MovementPattern,
          mechanic: 'compound',
          level: 'intermediate',
          metric: 'weight_reps',
          loadType: 'total',
          unilateral: false,
          repMin: 8,
          repMax: 12,
          restSec: 120,
          instructions: [],
          cues: [],
          mistakes: [],
        },
  );
  const [role, setRole] = useState<'primary' | 'secondary'>('primary');
  const unit = usePrefs().unit_weight;
  // Progression settings live in exercise_prefs for built-ins and custom exercises alike.
  const [prog, setProg] = useState<Progression>(() => ({
    progression: existing?.prefs?.progression ?? null,
    increment_kg: existing?.prefs?.increment_kg ?? null,
    target_rir: existing?.prefs?.target_rir ?? null,
  }));
  const [progDirty, setProgDirty] = useState(false);
  // Only the methods that fit how this exercise is tracked (plus a saved one, so it can be cleared).
  const track = { metric: f.metric, loadType: f.loadType };
  const fitting = progressionMethodsFor(track);
  const methodChoices = prog.progression && !fitting.includes(prog.progression) ? [...fitting, prog.progression] : fitting;
  const defaultMethod = methodFor('double', track.metric ?? 'weight_reps', track.loadType ?? 'total');
  const setP = (patch: Partial<Progression>) => {
    setProg((x) => ({ ...x, ...patch }));
    setProgDirty(true);
  };
  // "Based on": the built-in family a custom exercise is a version of (substitutes and guidance use it).
  const [family, setFamily] = useState<string | null>(() => (existing && !builtin ? existing.family : null));
  const [familyDirty, setFamilyDirty] = useState(false);
  const [basedOnOpen, setBasedOnOpen] = useState(false);
  const basedOnName = useMemo(() => {
    const main = familyMainId(family);
    return main ? (getExercise(main)?.name ?? null) : null;
  }, [family]);
  const [photo, setPhoto] = useState<string | null>(existing?.mediaUri ?? null);
  // Machine settings are saved for the default gym (or for any gym when there is none).
  const [gym] = useState(() => listGyms()[0] ?? null);
  const [machine, setMachine] = useState<Record<string, string>>(() => (existing ? (getEquipmentSettings(existing.id, gym?.id ?? null)?.values ?? {}) : {}));
  const [machineDirty, setMachineDirty] = useState(false);
  const [moreSettings, setMoreSettings] = useState(false);
  const isMachine = isMachineLoad(f.loadType ?? 'total', f.equipment);

  const choosePhoto = async (source: 'camera' | 'library') => {
    const r = await pickExercisePhoto(source);
    if (r.ok) return setPhoto(r.uri);
    if (r.reason === 'denied') toast(source === 'camera' ? 'Camera access is off for Forge. Turn it on in Settings.' : 'Photo access is off for Forge. Turn it on in Settings.');
    else if (r.reason === 'too_large') toast('That photo is too large. Try another one.');
    else if (r.reason === 'error') toast('Could not use that photo.');
  };
  const saveExtras = (exerciseId: string) => {
    if (!builtin && photo !== (existing?.mediaUri ?? null)) setExercisePhoto(exerciseId, photo);
    if (machineDirty) saveEquipmentSettings(exerciseId, gym?.id ?? null, { values: machine });
    if (progDirty) setExercisePrefs(exerciseId, prog);
  };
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
      saveExtras(existing.id);
      toast('Preferences saved');
      router.back();
      return;
    }
    if (err) return;
    let newId: string;
    try {
      newId = saveCustomExercise(
        {
          ...f,
          name: f.name.trim(),
          ...(familyDirty ? { family } : {}),
          aliases: texts.aliases
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          instructions: lines(texts.instructions),
          cues: lines(texts.cues),
          mistakes: lines(texts.mistakes),
        },
        id || undefined,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the exercise');
      return;
    }
    saveExtras(newId);
    invalidateExerciseIndex();
    toast(id ? 'Exercise updated' : 'Exercise created');
    if (id) router.back();
    else if (fromPicker) {
      // Opened from the exercise picker: hand the new exercise back to it.
      notifyExerciseCreated(newId);
      router.back();
    } else router.replace({ pathname: '/exercises/[id]', params: { id: newId } });
  };

  const lines = (v: string) =>
    v
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

  return (
    <Screen back title={builtin ? 'Your preferences' : id ? 'Edit exercise' : 'New exercise'} footer={<Button title="Save" onPress={save} disabled={!builtin && !!err} full />}>
      {builtin && existing && (
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            {existing.name} is part of the built-in library. You can change how you track it; the library entry itself stays the same.
          </Text>
          <Button
            title="Duplicate as my own exercise"
            icon="copy-outline"
            variant="secondary"
            onPress={() => {
              const copy = duplicateExercise(existing.id);
              toast('Copy created. Rename it and change anything you like.');
              router.replace({ pathname: '/exercises/edit', params: { id: copy } });
            }}
          />
        </Stack>
      )}
      {!builtin && (
        <>
          <TextField label="Name" value={f.name} onChangeText={(v) => set('name', v)} placeholder="e.g. Hammer Strength Iso-Lateral Row" error={f.name && err === 'Name is too long' ? err : undefined} />
          <TextField label="Also known as (comma separated)" value={texts.aliases} onChangeText={(v) => setTexts((t) => ({ ...t, aliases: v }))} placeholder="e.g. HS row, iso row" />
          <Section title="Picture" hint="Your own photo of the machine or setup, or the movement drawing">
            <Card>
              <Row gap={space.md} align="flex-start">
                <ExerciseThumb pattern={f.pattern} primary={f.primary} mediaUri={photo} size={88} />
                <Stack gap={space.xs} style={{ flex: 1 }}>
                  <Text variant="small" tone="muted">
                    {photo ? 'Your photo is shown in lists and on the exercise page. It stays on this device and in your backups.' : 'Without a photo, a drawing of the movement is shown in its muscle colour.'}
                  </Text>
                  <Row gap={space.xs} wrap>
                    <Button title={photo ? 'Change photo' : 'Choose photo'} icon="image-outline" size="sm" variant="tonal" onPress={() => void choosePhoto('library')} />
                    {Platform.OS !== 'web' && <Button title="Take photo" icon="camera-outline" size="sm" variant="secondary" onPress={() => void choosePhoto('camera')} />}
                    {photo && <Button title="Remove" icon="trash-outline" size="sm" variant="ghost" onPress={() => setPhoto(null)} />}
                  </Row>
                </Stack>
              </Row>
            </Card>
          </Section>
          <Section title="Muscles" hint="Tap the body or the chips">
            <Segmented
              options={[
                { value: 'primary', label: 'Primary' },
                { value: 'secondary', label: 'Secondary' },
              ]}
              value={role}
              onChange={setRole}
            />
            <Card>
              <MuscleMap primary={f.primary} secondary={f.secondary} colors={colors} onPressMuscle={toggleMuscle} width={300} style={{ alignSelf: 'center' }} />
            </Card>
            {Object.entries(MUSCLE_GROUPS).map(([g, ms]) => (
              <Row key={g} gap={space.xs} wrap>
                {ms.map((m) => (
                  <Chip
                    key={m}
                    label={`${MUSCLE_LABELS[m]}${f.primary.includes(m) ? ' ●' : (f.secondary ?? []).includes(m) ? ' ○' : ''}`}
                    selected={f.primary.includes(m) || (f.secondary ?? []).includes(m)}
                    onPress={() => toggleMuscle(m)}
                    style={CHIP}
                  />
                ))}
              </Row>
            ))}
          </Section>
          <Section title="Equipment">
            <Row gap={space.xs}>
              <EquipmentGlyph equipment={f.equipment} size={18} />
              <Text variant="smallStrong">{EQUIPMENT_LABELS[f.equipment]}</Text>
            </Row>
            <Row gap={space.xs} wrap>
              {EQUIPMENT.map((e) => (
                <Chip key={e} label={EQUIPMENT_LABELS[e]} selected={f.equipment === e} onPress={() => set('equipment', e as EquipmentType)} style={CHIP} />
              ))}
            </Row>
          </Section>
          <Section title="Type" hint="The movement decides the drawing shown for this exercise">
            <Segmented
              options={[
                { value: 'compound', label: 'Compound' },
                { value: 'isolation', label: 'Isolation' },
              ]}
              value={f.mechanic ?? 'compound'}
              onChange={(v) => set('mechanic', v as Mechanic)}
            />
            <Row gap={space.xs} wrap>
              {EXERCISE_CATEGORIES.map((cat) => (
                <Chip key={cat} label={human(cat)} selected={f.category === cat} onPress={() => set('category', cat as ExerciseCategory)} style={CHIP} />
              ))}
            </Row>
            <Row gap={space.xs} wrap>
              {MOVEMENT_PATTERNS.map((p) => (
                <Chip key={p} label={PATTERN_LABELS[p]} selected={f.pattern === p} onPress={() => set('pattern', p)} style={CHIP} />
              ))}
            </Row>
          </Section>
          <Section title="Based on" hint="Optional: the library exercise this is a version of">
            <Card style={{ gap: space.sm }}>
              {basedOnName ? (
                <Row gap={space.sm}>
                  <Icon name="git-branch-outline" size={18} color={undefined} />
                  <Text variant="bodyStrong" style={{ flex: 1 }}>
                    {basedOnName}
                  </Text>
                  <Button
                    title="Remove"
                    size="sm"
                    variant="ghost"
                    accessibilityLabel="Remove based on"
                    onPress={() => {
                      setFamily(null);
                      setFamilyDirty(true);
                    }}
                  />
                </Row>
              ) : null}
              <Text variant="caption" tone="muted">
                {basedOnName
                  ? `Substitutes treat it as a version of ${basedOnName}, and the guide shows that movement’s breathing and safety notes.`
                  : 'Pick a library exercise to get better substitutes and guidance. Your history stays with this exercise.'}
              </Text>
              <Button title={basedOnName ? 'Change' : 'Choose exercise'} icon="search" size="sm" variant="tonal" style={{ alignSelf: 'flex-start' }} onPress={() => setBasedOnOpen(true)} />
            </Card>
            <BasedOnSheet
              visible={basedOnOpen}
              onClose={() => setBasedOnOpen(false)}
              onPick={(it) => {
                setBasedOnOpen(false);
                setFamily(it.family);
                setFamilyDirty(true);
                // Fill in what is still unset from the built-in.
                setF((p) => ({
                  ...p,
                  pattern: p.pattern && p.pattern !== 'other' ? p.pattern : it.pattern,
                  primary: p.primary.length ? p.primary : [...it.primary],
                  secondary: p.primary.length ? p.secondary : [...it.secondary],
                }));
              }}
            />
          </Section>
          <Section title="Tracking">
            <Row gap={space.xs} wrap>
              {TRACKING_METRICS.map((m) => (
                <Chip key={m} label={METRIC_LABELS[m]} selected={f.metric === m} onPress={() => set('metric', m)} style={CHIP} />
              ))}
            </Row>
            <SwitchRow label="Unilateral (one side at a time)" value={!!f.unilateral} onChange={(v) => set('unilateral', v)} />
          </Section>
        </>
      )}
      <Section title="How weight is entered">
        <Row gap={space.sm}>
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            Records and comparisons only compare sets entered the same way.
          </Text>
          <InfoButton topic="exercise_load_method" />
        </Row>
        <Row gap={space.xs} wrap>
          {LOAD_TYPES.map((t) => (
            <Chip key={t} label={LOAD_TYPE_LABELS[t]} selected={f.loadType === t} onPress={() => set('loadType', t as LoadType)} style={CHIP} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          {LOAD_HELP[f.loadType ?? 'total']}
        </Text>
      </Section>
      {isMachine && (
        <Section title="Machine settings" hint={gym ? `Saved for ${gym.name}` : 'Saved for any gym'}>
          <Card style={{ gap: space.sm }}>
            {SETTING_FIELDS.filter((fd) => moreSettings || MAIN_SETTINGS.includes(fd.key) || machine[fd.key]).map((fd) => (
              <TextField
                key={fd.key}
                label={fd.label}
                value={machine[fd.key] ?? ''}
                placeholder={fd.placeholder}
                onChangeText={(v) => {
                  setMachine((m) => ({ ...m, [fd.key]: v }));
                  setMachineDirty(true);
                }}
                maxLength={40}
              />
            ))}
            {!moreSettings && <Button title="More settings" icon="add" variant="ghost" size="sm" onPress={() => setMoreSettings(true)} />}
            <Text variant="caption" tone="faint">
              Shown when you log this exercise, so you can set the machine up the same way each time.
            </Text>
          </Card>
        </Section>
      )}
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
      <Section title="Progression" hint="How Forge suggests your next weight and reps for this exercise">
        <Row gap={space.xs} wrap accessibilityLabel="Progression method">
          <Chip label="Default" selected={!prog.progression} onPress={() => setP({ progression: null })} style={CHIP} />
          {methodChoices.map((m) => (
            <Chip key={m} label={PROGRESSION_LABELS[m]} selected={prog.progression === m} onPress={() => setP({ progression: m })} style={CHIP} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          {prog.progression ? PROGRESSION_HELP[prog.progression] : `Default: ${PROGRESSION_HELP[defaultMethod].charAt(0).toLowerCase()}${PROGRESSION_HELP[defaultMethod].slice(1)}`}
        </Text>
        <NumberField
          label={`Weight step (${unit})`}
          value={prog.increment_kg ? Number(trimNumber(fromKg(prog.increment_kg, unit), 2)) : null}
          onChangeValue={(v) => setP({ increment_kg: v == null || v <= 0 ? null : toKg(v, unit) })}
          placeholder="Usual step for the equipment"
          hint="Leave empty to use the machine’s or equipment’s usual step."
        />
        <Text variant="smallStrong" tone="muted">
          Target effort (reps in reserve)
        </Text>
        <Row gap={space.xs} wrap accessibilityLabel="Target reps in reserve">
          <Chip label="From workout" selected={prog.target_rir == null} onPress={() => setP({ target_rir: null })} style={CHIP} />
          {RIR_OPTIONS.map((r) => (
            <Chip key={r} label={`${r} RIR`} selected={prog.target_rir === r} onPress={() => setP({ target_rir: r })} style={CHIP} />
          ))}
        </Row>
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
