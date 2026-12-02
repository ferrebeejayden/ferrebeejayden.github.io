import { router } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { alignPrevious, setLabels } from '@/core/training/previous';
import { warmupRamp } from '@/core/training/warmups';
import { LOAD_TYPE_LABELS, LOAD_TYPES, SET_TYPE_LABELS, SET_TYPES, type LoadType, type SetType } from '@/core/types';
import { fromKg, platesPerSide, trimNumber } from '@/core/units';
import { newSet, type DraftExercise, type DraftSet } from '@/core/workout';
import { previousPerformance } from '@/db/repos/sessions';
import { setExercisePrefs } from '@/db/repos/exercises';
import { SETTING_FIELDS, settingLabel } from '@/db/repos/gyms';
import { openExercisePicker } from '@/features/exercises/picker';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useWorkout } from '@/state/workout';
import { confirm, NumberField, Segmented, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { ListRow } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { fieldsFor, showWeight } from './format';
import { COL, SetRow } from './SetRow';

const SHORT: Record<SetType, string> = Object.fromEntries(SET_TYPES.map((t) => [t, SET_TYPE_LABELS[t].short])) as Record<SetType, string>;

export interface ExerciseCardProps {
  ex: DraftExercise;
  index: number;
  count: number;
  gymId: string | null;
  before: number;
  supersetLetter: string | null;
  supersetNextName: string | null;
}

export const ExerciseCard = memo(function ExerciseCard({ ex, index, count, gymId, before, supersetLetter, supersetNextName }: ExerciseCardProps) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const w = useWorkout.getState();
  const [menu, setMenu] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [setSheet, setSetSheet] = useState<DraftSet | null>(null);
  const [plates, setPlates] = useState(false);
  const [showRir, setShowRir] = useState(ex.targetRir != null || ex.sets.some((s) => s.rir != null));

  const prev = useLive(() => previousPerformance(ex.exerciseId, gymId, before), [ex.exerciseId, gymId, before], ['exercise_logs', 'sets']);
  const prevSets = useMemo(
    () => alignPrevious(ex.sets, (prev?.sets ?? []).map((s) => ({ setType: s.set_type, weightKg: s.weight_kg, reps: s.reps, rir: s.rir, rpe: s.rpe, durationSec: s.duration_sec, distanceM: s.distance_m }))),
    [ex.sets, prev],
  );
  const labels = setLabels(ex.sets, SHORT);
  const fields = fieldsFor(ex.metric, ex.loadType !== 'none');
  const settingsText = [...Object.entries(ex.settings).filter(([, v]) => v).map(([k, v]) => `${settingLabel(k).replace(/ (height|position)$/i, '')}: ${v}`), LOAD_TYPE_LABELS[ex.loadType]].join(' · ');
  const allDone = ex.sets.length > 0 && ex.sets.every((s) => s.completed);
  const unitHead = ex.loadType === 'assisted' ? `−${u.toUpperCase()}` : ex.loadType === 'bodyweight_added' ? `+${u.toUpperCase()}` : u.toUpperCase();
  const head: Record<string, string> = { weight: unitHead, reps: 'REPS', time: 'TIME', distance: prefs.unit_distance.toUpperCase() };

  const addWarmups = () => {
    const firstWork = ex.sets.find((s) => s.setType !== 'warmup');
    const target = firstWork?.weightKg ?? firstWork?.targetWeightKg ?? prev?.sets.find((s) => s.set_type !== 'warmup')?.weight_kg;
    if (!target) {
      toast('Enter a working weight first');
      return;
    }
    const ramp = warmupRamp(target, { barKg: ex.loadType === 'total' && ex.category !== 'machine' ? prefs.bar_weight_kg : 0, incrementKg: u === 'kg' ? 2.5 : 2.267962, heavy: ex.repMax <= 6 });
    if (!ramp.length) {
      toast('Working weight is light — no warm-up sets needed');
      return;
    }
    const sets = [...ex.sets.filter((s) => s.setType === 'warmup' && s.completed), ...ramp.map((r) => newSet({ setType: 'warmup', targetWeightKg: r.weightKg, targetReps: r.reps })), ...ex.sets.filter((s) => s.setType !== 'warmup')];
    w.setExerciseSets(ex.id, sets, 'Add warm-ups');
    toast(`Added ${ramp.length} warm-up sets`, { label: 'Undo', onPress: () => useWorkout.getState().undo() });
  };

  return (
    <Card padded={space.md} style={supersetLetter ? { borderLeftWidth: 3, borderLeftColor: c.accent } : undefined}>
      <Row justify="space-between" align="flex-start">
        <Pressable style={{ flex: 1, gap: 2 }} onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: ex.exerciseId } })} accessibilityRole="button" accessibilityLabel={`${ex.name} details`}>
          <Row gap={space.xs}>
            {supersetLetter && <Badge label={`Superset ${supersetLetter}`} />}
            {allDone && <Icon name="checkmark-circle" size={16} color={c.accent} />}
          </Row>
          <Text variant="h2" numberOfLines={2}>
            {ex.name}
          </Text>
          <Pressable onPress={() => setSettingsOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Edit equipment settings">
            <Text variant="small" tone="muted" numberOfLines={2}>
              {settingsText}
              {'  '}
              <Text variant="small" tone="accent">
                Edit
              </Text>
            </Text>
          </Pressable>
        </Pressable>
        <IconButton name="ellipsis-horizontal" label={`${ex.name} options`} onPress={() => setMenu(true)} />
      </Row>

      {ex.suggestion && !allDone && (
        <View style={{ marginTop: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface2, flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Icon name={ex.suggestion.action === 'increase' ? 'trending-up' : ex.suggestion.action === 'deload' || ex.suggestion.action === 'decrease' ? 'trending-down' : 'repeat'} size={16} color={c.accent} />
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            {ex.suggestion.weightKg != null && (
              <Text variant="caption" style={{ color: c.text, fontWeight: '700' }}>
                {showWeight(ex.suggestion.weightKg, u)} {u}
                {ex.suggestion.targetReps ? ` × ${ex.suggestion.targetReps}` : ''} ·{' '}
              </Text>
            )}
            {ex.suggestion.reason}
          </Text>
        </View>
      )}
      {ex.notes ? (
        <Text variant="small" tone="muted" style={{ marginTop: space.sm, fontStyle: 'italic' }}>
          {ex.notes}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.md, marginBottom: 2 }}>
        <Text variant="overline" tone="faint" style={{ width: COL.set, textAlign: 'center' }}>
          Set
        </Text>
        <Text variant="overline" tone="faint" style={{ flex: COL.prev }}>
          Previous
        </Text>
        {fields.map((f) => (
          <Text key={f} variant="overline" tone="faint" style={{ flex: COL.field, textAlign: 'center' }}>
            {head[f]}
          </Text>
        ))}
        {showRir && (
          <Text variant="overline" tone="faint" style={{ flex: COL.rir, textAlign: 'center' }}>
            RIR
          </Text>
        )}
        <View style={{ width: COL.check, alignItems: 'center' }}>
          <Icon name="checkmark" size={14} color={c.textFaint} />
        </View>
      </View>

      {ex.sets.map((s, i) => (
        <SetRow
          key={s.id}
          set={s}
          label={labels[i]}
          previous={prevSets[i]}
          metric={ex.metric}
          loadType={ex.loadType}
          unit={u}
          distUnit={prefs.unit_distance}
          showRir={showRir}
          onChange={(patch) => w.updateSet(ex.id, s.id, patch)}
          onComplete={() => {
            const ok = useWorkout.getState().completeSet(ex.id, s.id);
            if (!ok && !s.completed) toast('Enter reps (and weight) to complete this set');
          }}
          onLabelPress={() => setSetSheet(s)}
        />
      ))}
      {supersetNextName && ex.sets.some((s) => !s.completed) && (
        <Text variant="caption" tone="muted" style={{ marginTop: 4 }}>
          Superset: next go to {supersetNextName}
        </Text>
      )}

      <Row gap={space.sm} style={{ marginTop: space.sm }}>
        <Button title="Add set" icon="add" variant="secondary" size="sm" onPress={() => w.addSet(ex.id)} style={{ flex: 1 }} />
        {ex.metric === 'weight_reps' && <Button title="Warm-ups" icon="flame-outline" variant="ghost" size="sm" onPress={addWarmups} />}
        {ex.loadType === 'total' && ex.metric === 'weight_reps' && <IconButton name="calculator-outline" label="Plate calculator" onPress={() => setPlates(true)} box={36} size={20} />}
      </Row>

      {/* ── Exercise menu ── */}
      <Sheet visible={menu} onClose={() => setMenu(false)} title={ex.name}>
        <ExerciseMenu ex={ex} index={index} count={count} showRir={showRir} setShowRir={setShowRir} close={() => setMenu(false)} />
      </Sheet>

      {/* ── Equipment settings ── */}
      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Equipment settings">
        <SettingsEditor ex={ex} close={() => setSettingsOpen(false)} />
      </Sheet>

      {/* ── Set options ── */}
      <Sheet visible={!!setSheet} onClose={() => setSetSheet(null)} title="Set options">
        {setSheet && <SetOptions exId={ex.id} set={ex.sets.find((x) => x.id === setSheet.id) ?? setSheet} close={() => setSetSheet(null)} />}
      </Sheet>

      {/* ── Plates ── */}
      <Sheet visible={plates} onClose={() => setPlates(false)} title="Plate calculator">
        <PlateCalc target={ex.sets.find((s) => !s.completed && s.setType !== 'warmup')?.weightKg ?? ex.sets.find((s) => !s.completed)?.targetWeightKg ?? null} />
      </Sheet>
    </Card>
  );
});

function ExerciseMenu({ ex, index, count, showRir, setShowRir, close }: { ex: DraftExercise; index: number; count: number; showRir: boolean; setShowRir: (v: boolean) => void; close: () => void }) {
  const w = useWorkout.getState();
  const prefs = usePrefs();
  const [rest, setRest] = useState(ex.restSec);
  const [repMin, setRepMin] = useState(ex.repMin);
  const [repMax, setRepMax] = useState(ex.repMax);
  const [notes, setNotes] = useState(ex.notes ?? '');
  const [loadType, setLoadType] = useState<LoadType>(ex.loadType);
  const save = (remember: boolean) => {
    const lo = Math.min(repMin, repMax);
    const hi = Math.max(repMin, repMax);
    w.updateExercise(ex.id, { restSec: rest, customRest: rest !== ex.restSec || ex.customRest, repMin: lo, repMax: hi, notes: notes.trim() || null, loadType });
    if (remember) setExercisePrefs(ex.exerciseId, { rest_sec: rest, rep_min: lo, rep_max: hi, load_type: loadType });
    close();
  };
  return (
    <Stack gap={space.md}>
      <Stepper label="Rest between sets" value={rest} step={15} min={0} max={900} onChange={setRest} format={(v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`} />
      <Row gap={space.sm}>
        <View style={{ flex: 1 }}>
          <Stepper label="Rep range min" value={repMin} min={1} max={100} onChange={setRepMin} />
        </View>
        <View style={{ flex: 1 }}>
          <Stepper label="max" value={repMax} min={1} max={100} onChange={setRepMax} />
        </View>
      </Row>
      <Stack gap={space.xs}>
        <Text variant="smallStrong">How weight is entered</Text>
        <Row gap={space.xs} wrap>
          {LOAD_TYPES.map((t) => (
            <Chip key={t} label={LOAD_TYPE_LABELS[t]} selected={loadType === t} onPress={() => setLoadType(t)} />
          ))}
        </Row>
      </Stack>
      <SwitchRow label="Show RIR column" value={showRir} onChange={setShowRir} hint="Reps in reserve — how many more reps you could have done." />
      <TextField label="Notes for this exercise" value={notes} onChangeText={setNotes} multiline placeholder="Cues, setup, how it felt" />
      <Row gap={space.sm}>
        <Button title="Apply" onPress={() => save(false)} style={{ flex: 1 }} />
        <Button title="Apply & remember" variant="tonal" onPress={() => save(true)} style={{ flex: 1 }} />
      </Row>
      <View>
        <ListRow
          icon="swap-horizontal"
          title="Replace exercise"
          onPress={() => {
            close();
            openExercisePicker({ title: 'Replace exercise', replacing: ex.exerciseId, onPick: (r) => r.ids[0] && w.replaceExercise(ex.id, r.ids[0]) });
          }}
        />
        {index < count - 1 && <ListRow icon="link" title={ex.supersetGroup != null ? 'Add next exercise to superset' : 'Superset with next exercise'} onPress={() => (w.linkSuperset(ex.id), close())} />}
        {ex.supersetGroup != null && <ListRow icon="unlink" title="Remove from superset" onPress={() => (w.unlinkSuperset(ex.id), close())} />}
        {index > 0 && <ListRow icon="arrow-up" title="Move up" onPress={() => (w.moveExercise(ex.id, -1), close())} />}
        {index < count - 1 && <ListRow icon="arrow-down" title="Move down" onPress={() => (w.moveExercise(ex.id, 1), close())} />}
        <ListRow icon="stats-chart-outline" title="History & progress" onPress={() => (close(), router.push({ pathname: '/exercises/[id]', params: { id: ex.exerciseId, tab: 'history' } }))} />
        <ListRow
          icon="trash-outline"
          title="Remove exercise"
          destructive
          onPress={async () => {
            const logged = ex.sets.some((s) => s.completed);
            if (logged && !(await confirm({ title: 'Remove exercise?', message: `${ex.name} has completed sets. They will be removed from this workout.`, confirm: 'Remove', destructive: true }))) return;
            close();
            w.removeExercise(ex.id);
            toast(`Removed ${ex.name}`, { label: 'Undo', onPress: () => useWorkout.getState().undo() });
          }}
        />
      </View>
      <Text variant="caption" tone="faint">
        Default rest {prefs.default_rest_sec}s. Smart rest adjusts for compound vs isolation, rep range, warm-ups, supersets and failure sets.
      </Text>
    </Stack>
  );
}

function SettingsEditor({ ex, close }: { ex: DraftExercise; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({ ...ex.settings });
  const [custom, setCustom] = useState('');
  const keys = Array.from(new Set([...SETTING_FIELDS.slice(0, 6).map((f) => f.key), ...Object.keys(values)]));
  return (
    <Stack gap={space.md}>
      <Text variant="small" tone="muted">
        Saved per gym and pre-filled next time you do this exercise here.
      </Text>
      {keys.map((k) => (
        <TextField key={k} label={settingLabel(k)} value={values[k] ?? ''} placeholder={SETTING_FIELDS.find((f) => f.key === k)?.placeholder} onChangeText={(v) => setValues((p) => ({ ...p, [k]: v }))} />
      ))}
      <Row gap={space.xs} wrap>
        {SETTING_FIELDS.filter((f) => !keys.includes(f.key)).map((f) => (
          <Chip key={f.key} label={`+ ${f.label}`} onPress={() => setValues((p) => ({ ...p, [f.key]: '' }))} />
        ))}
      </Row>
      <Row gap={space.sm}>
        <TextField containerStyle={{ flex: 1 }} placeholder="Custom setting name" value={custom} onChangeText={setCustom} />
        <Button
          title="Add"
          variant="secondary"
          disabled={!custom.trim()}
          onPress={() => {
            const k = custom.trim().toLowerCase().replace(/\s+/g, '_');
            setValues((p) => ({ ...p, [k]: '' }));
            setCustom('');
          }}
        />
      </Row>
      <Button
        title="Save settings"
        onPress={() => {
          const clean = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
          useWorkout.getState().updateExercise(ex.id, { settings: clean });
          close();
        }}
      />
    </Stack>
  );
}

function SetOptions({ exId, set, close }: { exId: string; set: DraftSet; close: () => void }) {
  const w = useWorkout.getState();
  return (
    <Stack gap={space.md}>
      <Stack gap={space.xs}>
        <Text variant="smallStrong">Set type</Text>
        <Row gap={space.xs} wrap>
          {SET_TYPES.map((t) => (
            <Chip key={t} label={SET_TYPE_LABELS[t].long} selected={set.setType === t} onPress={() => w.updateSet(exId, set.id, { setType: t })} />
          ))}
        </Row>
      </Stack>
      <Row gap={space.sm}>
        <NumberField containerStyle={{ flex: 1 }} label="RPE" value={set.rpe} decimals={1} onChangeValue={(v) => w.updateSet(exId, set.id, { rpe: v == null ? null : Math.max(1, Math.min(10, v)) })} />
        <NumberField containerStyle={{ flex: 1 }} label="RIR" value={set.rir} decimals={1} onChangeValue={(v) => w.updateSet(exId, set.id, { rir: v == null ? null : Math.max(0, Math.min(10, v)) })} />
      </Row>
      <Segmented options={[{ value: 'both', label: 'Both sides' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} value={set.side} onChange={(v) => w.updateSet(exId, set.id, { side: v })} size="sm" />
      <Row gap={space.sm}>
        <TextField containerStyle={{ flex: 1 }} label="Tempo" placeholder="3-1-1-0" value={set.tempo ?? ''} onChangeText={(v) => w.updateSet(exId, set.id, { tempo: v || null })} />
        <TextField containerStyle={{ flex: 1 }} label="Range of motion" placeholder="full / partial" value={set.rom ?? ''} onChangeText={(v) => w.updateSet(exId, set.id, { rom: v || null })} />
      </Row>
      <TextField label="Set note" value={set.notes ?? ''} onChangeText={(v) => w.updateSet(exId, set.id, { notes: v || null })} placeholder="e.g. slight pain at bottom" />
      <Row gap={space.sm}>
        <Button title="Duplicate" icon="copy-outline" variant="secondary" onPress={() => (w.duplicateSet(exId, set.id), close())} style={{ flex: 1 }} />
        <Button
          title="Delete set"
          icon="trash-outline"
          variant="danger"
          onPress={() => {
            w.removeSet(exId, set.id);
            close();
            toast('Set deleted', { label: 'Undo', onPress: () => useWorkout.getState().undo() });
          }}
          style={{ flex: 1 }}
        />
      </Row>
    </Stack>
  );
}

function PlateCalc({ target }: { target: number | null }) {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [kg, setKg] = useState<number | null>(target);
  const res = kg ? platesPerSide(kg, prefs.bar_weight_kg, u, prefs.plates) : null;
  return (
    <Stack gap={space.md}>
      <NumberField label={`Target total (${u})`} value={kg == null ? null : Number(trimNumber(fromKg(kg, u), 2))} onChangeValue={(v) => setKg(v == null ? null : u === 'kg' ? v : v * 0.45359237)} decimals={2} />
      <Text variant="small" tone="muted">
        Bar {trimNumber(fromKg(prefs.bar_weight_kg, u), 1)} {u} · change bar & plates in Settings › Training
      </Text>
      {res && (
        <Card level={2}>
          <Text variant="overline" tone="muted">
            Per side
          </Text>
          <Text variant="h1" tabular>
            {res.plates.length ? res.plates.map((p) => trimNumber(p, 2)).join(' + ') : 'Empty bar'}
          </Text>
          {res.remainder > 0 && (
            <Text variant="small" tone="warning">
              {trimNumber(res.remainder, 2)} {u} per side can’t be made with your plates
            </Text>
          )}
        </Card>
      )}
    </Stack>
  );
}
