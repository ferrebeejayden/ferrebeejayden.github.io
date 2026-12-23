import { router } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import { dayKey, relativeDay } from '@/core/dates';
import { loadUnitLabel } from '@/core/training/load';
import { alignPrevious } from '@/core/training/previous';
import { warmupRamp } from '@/core/training/warmups';
import { LOAD_TYPE_LABELS, LOAD_TYPES, SET_TYPE_LABELS, SET_TYPES, type EquipmentType, type LoadType } from '@/core/types';
import { fromKg, platesPerSide, toKg, trimNumber } from '@/core/units';
import { newSet, setDefaults, setOrdinal, type DraftExercise, type DraftSet } from '@/core/workout';
import { getEffectiveExercise, getExercise, setExercisePrefs } from '@/db/repos/exercises';
import { setEffortColumn } from '@/db/repos/loggerPrefs';
import { listEquipment, saveEquipment, saveGym, SETTING_FIELDS, settingLabel } from '@/db/repos/gyms';
import { previousPerformance } from '@/db/repos/sessions';
import { updatePreferences } from '@/db/repos/settings';
import { openExercisePicker } from '@/features/exercises/picker';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useWorkout, type ReplaceMode, type SwapScope } from '@/state/workout';
import { confirm, NumberField, Segmented, Sheet, Stepper, SwitchRow, TextField, toast } from '@/ui/inputs';
import { ListRow } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { fieldsFor } from './format';
import { livePrLabel } from './livePr';
import { planLines, restClock, targetSummary, targetSummaryLabel } from './plan';
import { COL, SetRow, setTypeColor, type PrevLike } from './SetRow';
import { cleanSetup, setupFields } from './setup';
import { SuggestionBanner } from './SuggestionBanner';
import { preferredSwaps, restoreSavedWorkout, savedWorkoutFor } from './swap';
import { useLivePrs } from './useLivePrs';

export interface ExerciseCardProps {
  ex: DraftExercise;
  index: number;
  count: number;
  gymId: string | null;
  before: number;
  supersetLetter: string | null;
  supersetNextName: string | null;
  /** Id of the set the lifter is on now (highlighted), if it is in this exercise. */
  currentSetId: string | null;
  /** Hands over the current set's row (measured on screen to keep it in view). */
  onCurrentRow?: (setId: string, node: ComponentRef<typeof View>) => void;
  onReorder: () => void;
  /** An RIR field on every set row (Workout logger setting; off: effort is logged on the rest timer). */
  effortColumn: boolean;
}

/** Equipment where "which one" matters for the numbers (stacks, cams and pulleys differ). */
const MACHINE_EQUIPMENT = new Set<EquipmentType>(['cable', 'smith_machine', 'machine_plate', 'machine_selectorized', 'hammer_strength', 'mts', 'assisted_machine', 'cardio_machine', 'sled']);

const MATCH_NOTE: Record<string, string> = {
  other_machine: 'from another machine',
  other_gym: 'at another gym',
};

/** "W1", "1", "2", "F", "D" … */
function rowLabel(e: DraftExercise, i: number): { label: string; name: string } {
  const s = e.sets[i];
  const o = setOrdinal(e, i);
  if (s.setType === 'warmup') return { label: `W${o.n}`, name: `Warm-up ${o.n}` };
  const tag = SET_TYPE_LABELS[s.setType].short;
  return { label: tag || String(o.n), name: `${s.setType === 'normal' ? 'Set' : SET_TYPE_LABELS[s.setType].long + ' set'} ${o.n}` };
}

export const ExerciseCard = memo(function ExerciseCard({ ex, index, count, gymId, before, supersetLetter, supersetNextName, currentSetId, onCurrentRow, onReorder, effortColumn }: ExerciseCardProps) {
  const { c } = useTheme();
  const prefs = usePrefs();
  // Under 375 pt the previous column is too narrow for "PREVIOUS" (it broke mid-word): "PREV".
  const narrow = useWindowDimensions().width < 375;
  const u = prefs.unit_weight;
  const w = useWorkout.getState();
  const [menu, setMenu] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [setSheet, setSetSheet] = useState<string | null>(null);
  const [plates, setPlates] = useState(false);
  /** Swap in progress: the exercise picked, what happens to logged sets (null = ask), and the saved workout it could also change. */
  const [swap, setSwap] = useState<{ id: string; name: string; mode: ReplaceMode | null; saved: { id: string; name: string } | null } | null>(null);
  // Effort is one tap on the rest timer after each set, and shows by a ticked set's number; the
  // column is for those who want to type it on every row (it used to show whenever the exercise
  // had an RIR target, as a grey "RIR" on every row).
  const showRir = effortColumn;
  const plan = useMemo(() => planLines(ex, u), [ex, u]);
  const exId = ex.id;

  // Drafts from older versions have no snapshot: fall back to a live lookup.
  const live = useLive(
    () => (ex.previous === undefined ? previousPerformance(ex.exerciseId, gymId, before, ex.equipmentId) : null),
    [ex.exerciseId, gymId, before, ex.equipmentId, ex.previous === undefined],
    ['exercise_logs', 'sets'],
  );
  const prev = useMemo(() => {
    if (ex.previous !== undefined) return ex.previous;
    if (!live) return null;
    return {
      at: live.performedAt,
      sessionName: live.sessionName,
      match: live.match,
      equipmentId: live.log.equipment_id,
      sets: live.sets.map((s) => ({
        setType: s.set_type,
        weightKg: s.weight_kg,
        reps: s.reps,
        rir: s.rir,
        rpe: s.rpe,
        durationSec: s.duration_sec,
        distanceM: s.distance_m,
        leftReps: s.left_reps ?? null,
        rightReps: s.right_reps ?? null,
      })),
    };
  }, [ex.previous, live]);
  const exWithPrev = useMemo(() => ({ sets: ex.sets, previous: prev, suggestion: ex.suggestion, suggestionStatus: ex.suggestionStatus }), [ex.sets, prev, ex.suggestion, ex.suggestionStatus]);
  const prevSets = useMemo(() => alignPrevious(ex.sets, prev?.sets ?? []) as (PrevLike | null)[], [ex.sets, prev]);
  const machines = useLive(() => (gymId ? listEquipment(gymId) : []), [gymId], ['equipment']);
  const prMarks = useLivePrs(ex, before, gymId);

  const fields = fieldsFor(ex.metric, ex.loadType !== 'none');
  // The setup note (the person's own, per gym) follows the numbers on the same chip.
  const settingsText = [
    ...Object.entries(ex.settings)
      .filter(([, v]) => v)
      .map(([k, v]) => `${settingLabel(k).replace(/ (height|position)$/i, '')} ${v}`),
    ex.setupNotes?.trim() || null,
  ]
    .filter(Boolean)
    .join(' · ');
  const allDone = ex.sets.length > 0 && ex.sets.every((s) => s.completed);
  const unitHead = loadUnitLabel(ex.loadType, u, { unilateral: ex.unilateral }).toUpperCase();
  const head: Record<string, string> = { weight: unitHead, reps: ex.splitSides ? 'REPS L · R' : 'REPS', time: 'TIME', distance: prefs.unit_distance.toUpperCase() };
  const equipment = useMemo(() => getExercise(ex.exerciseId)?.equipment ?? null, [ex.exerciseId]);
  const machineLike = machines.length > 0 || ex.equipmentId != null || ex.loadType === 'stack' || ex.loadType === 'assisted' || (equipment != null && MACHINE_EQUIPMENT.has(equipment));
  const prevNote = prev ? [`Last: ${relativeDay(dayKey(prev.at))}`, MATCH_NOTE[prev.match]].filter(Boolean).join(' · ') : null;
  const done = ex.sets.filter((s) => s.completed).length;
  const step = ex.incrementKg ?? (u === 'kg' ? 2.5 : 2.267962);

  const addWarmups = () => {
    const firstWork = ex.sets.find((s) => s.setType !== 'warmup');
    const firstIdx = firstWork ? ex.sets.indexOf(firstWork) : -1;
    const target = firstWork?.weightKg ?? firstWork?.targetWeightKg ?? (firstIdx >= 0 ? setDefaults(exWithPrev, firstIdx).weightKg : null);
    if (!target) {
      toast('Enter a working weight first');
      return;
    }
    const ramp = warmupRamp(target, { barKg: ex.loadType === 'total' && ex.category !== 'machine' ? prefs.bar_weight_kg : 0, incrementKg: step, heavy: ex.repMax <= 6 });
    if (!ramp.length) {
      toast('Working weight is light — no warm-up sets needed');
      return;
    }
    const sets = [
      ...ex.sets.filter((s) => s.setType === 'warmup' && s.completed),
      ...ramp.map((r) => newSet({ setType: 'warmup', targetWeightKg: r.weightKg, targetReps: r.reps })),
      ...ex.sets.filter((s) => s.setType !== 'warmup'),
    ];
    w.setExerciseSets(ex.id, sets, 'Add warm-ups');
    toast(`Added ${ramp.length} warm-up sets`, { label: 'Undo', onPress: () => useWorkout.getState().undo() });
  };

  const removeLast = () => {
    if (useWorkout.getState().removeLastSet(ex.id)) toast('Set removed', { label: 'Undo', onPress: () => useWorkout.getState().undo() });
    else toast('Only logged sets left — open a set to delete it');
  };

  /** Swaps now; a saved workout changed too can be taken back from the toast. */
  const doReplace = (id: string, name: string, mode: ReplaceMode, scope: SwapScope) => {
    setSwap(null);
    const res = useWorkout.getState().replaceExercise(exId, id, mode, scope);
    const undo = () => {
      if (res) restoreSavedWorkout(res.before);
      useWorkout.getState().undo();
    };
    toast(res ? `Swapped to ${name} here and in ${res.name}` : `Swapped to ${name} for today`, { label: 'Undo', onPress: undo });
  };

  // Stable (per exercise) so the memoised set rows and banner don't re-render on every keystroke elsewhere.
  const pickReplacement = useCallback(() => {
    const draft = useWorkout.getState().draft;
    const cur = draft?.exercises.find((e) => e.id === exId);
    if (!cur) return;
    openExercisePicker({
      title: 'Replace exercise',
      replacing: cur.exerciseId,
      preferred: preferredSwaps(cur),
      // Swaps follow the equipment at this workout's gym, which may not be the active one.
      gymId: draft?.gymId ?? null,
      onPick: (r) => {
        const id = r.ids[0];
        const st = useWorkout.getState();
        const now = st.draft?.exercises.find((e) => e.id === exId);
        if (!id || !now || id === now.exerciseId) return;
        const name = getEffectiveExercise(id)?.name ?? 'the new exercise';
        const logged = now.sets.some((s) => s.completed);
        const saved = st.meta.mode === 'edit' ? null : savedWorkoutFor(st.draft, now);
        // Nothing to ask: swap for today straight away.
        if (!logged && !saved) {
          setSwap(null);
          st.replaceExercise(exId, id, 'keep', 'today');
          toast(`Swapped to ${name}`, { label: 'Undo', onPress: () => useWorkout.getState().undo() });
          return;
        }
        setSwap({ id, name, mode: logged ? null : 'keep', saved });
      },
    });
  }, [exId]);
  const completeMsg = ex.loadType === 'none' || ex.metric !== 'weight_reps' ? 'Enter reps (or time) to complete this set' : 'Enter weight and reps to complete this set';
  const onSetChange = useCallback((setId: string, patch: Partial<DraftSet>) => useWorkout.getState().updateSet(exId, setId, patch), [exId]);
  const onSetComplete = useCallback(
    (setId: string) => {
      const st = useWorkout.getState();
      const was = st.draft?.exercises.find((e) => e.id === exId)?.sets.find((s) => s.id === setId)?.completed;
      if (!st.completeSet(exId, setId) && !was) toast(completeMsg);
    },
    [exId, completeMsg],
  );
  const onSetLabel = useCallback((setId: string) => setSetSheet(setId), []);
  const onUseSuggestion = useCallback(() => useWorkout.getState().acceptSuggestion(exId), [exId]);
  const onUndoSuggestion = useCallback(() => useWorkout.getState().revertSuggestion(exId), [exId]);
  const onDismissSuggestion = useCallback(() => {
    useWorkout.getState().dismissSuggestion(exId);
    toast('Suggestion hidden for this workout', { label: 'Undo', onPress: () => useWorkout.getState().undo() });
  }, [exId]);
  // Per-set defaults (last time's numbers) only change with the sets or the previous snapshot.
  const defaults = useMemo(() => ex.sets.map((_, i) => setDefaults(exWithPrev, i)), [exWithPrev, ex.sets]);
  const target = targetSummary(ex, plan.length > 0);
  const openGuide = () => router.push({ pathname: '/exercises/[id]', params: { id: ex.exerciseId, tab: 'about' } });

  return (
    <Card padded={space.md} style={supersetLetter ? { borderLeftWidth: 3, borderLeftColor: c.accent } : undefined}>
      <Row justify="space-between" align="flex-start">
        <Pressable
          style={{ flex: 1, gap: 2, minHeight: touch.min, justifyContent: 'center' }}
          onPress={openGuide}
          accessibilityRole="button"
          accessibilityLabel={`${ex.name}. How to do it and details`}
        >
          <Row gap={space.xs}>
            {supersetLetter && <Badge label={`Superset ${supersetLetter}`} />}
            {allDone && <Icon name="checkmark-circle" size={16} color={c.accent} />}
            {ex.splitSides && <Badge label="L / R" tone="info" />}
          </Row>
          <Text variant="h2" numberOfLines={2}>
            {ex.name}
          </Text>
          {ex.replaces ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              In place of {ex.replaces.name}
            </Text>
          ) : null}
        </Pressable>
        <IconButton name="play-circle-outline" color={c.accent} label={`How to do ${ex.name}`} onPress={openGuide} />
        <IconButton name="swap-horizontal" label={`Swap ${ex.name} for another exercise`} onPress={pickReplacement} />
        <IconButton name="ellipsis-horizontal" label={`${ex.name} options`} onPress={() => setMenu(true)} />
      </Row>

      {/* Machine + setup (visible without a tap, tap to change) and the one-line target. The load
          type ("per dumbbell") is in the weight column's heading, so it isn't repeated here. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: 0, marginTop: 2 }}>
        {machineLike && (
          <Pressable
            onPress={() => setMachineOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={ex.equipmentName ? `Machine ${ex.equipmentName}. Change machine` : 'Choose machine'}
            style={({ pressed }) => [chipHit, { opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={chipStyle(c)}>
              <Icon name="hardware-chip-outline" size={14} color={ex.equipmentName ? c.accent : c.textMuted} />
              <Text variant="small" style={{ color: ex.equipmentName ? c.text : c.textMuted, flexShrink: 1 }} numberOfLines={1}>
                {ex.equipmentName ?? 'Choose machine'}
              </Text>
              <Icon name="chevron-down" size={12} color={c.textMuted} />
            </View>
          </Pressable>
        )}
        <Pressable
          onPress={() => setSettingsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={settingsText ? `Setup: ${settingsText}. Edit` : 'Add machine setup, like seat or pad positions'}
          style={({ pressed }) => [chipHit, { opacity: pressed ? 0.8 : 1, flexShrink: 1 }]}
        >
          <View style={chipStyle(c)}>
            <Icon name="options-outline" size={14} color={settingsText ? c.accent : c.textMuted} />
            <Text variant="small" style={{ color: settingsText ? c.text : c.textMuted, flexShrink: 1 }} numberOfLines={2}>
              {settingsText || 'Setup'}
            </Text>
          </View>
        </Pressable>
        {target ? (
          <Text variant="caption" tone="muted" style={{ flexShrink: 1, paddingVertical: space.xs }} numberOfLines={2} accessibilityLabel={targetSummaryLabel(ex, plan.length > 0) || undefined}>
            {target}
          </Text>
        ) : null}
      </View>

      {!allDone && (
        <SuggestionBanner ex={ex} unit={u} distUnit={prefs.unit_distance} onUse={onUseSuggestion} onDismiss={onDismissSuggestion} onUndo={onUndoSuggestion} onAlternatives={pickReplacement} />
      )}
      {plan.length > 0 && !allDone && (
        <View
          accessible
          accessibilityLabel={`Plan. ${plan.join('. ')}`}
          style={{ marginTop: space.sm, padding: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}
        >
          <Icon name="flag-outline" size={16} color={c.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="overline" tone="faint">
              Plan
            </Text>
            {plan.map((l) => (
              <Text key={l} variant="caption" tone="muted">
                {l}
              </Text>
            ))}
          </View>
        </View>
      )}
      {ex.notes ? (
        <Pressable onPress={() => setNoteOpen(true)} accessibilityRole="button" accessibilityLabel={`Note: ${ex.notes}. Edit`} style={({ pressed }) => ({ marginTop: space.sm, opacity: pressed ? 0.7 : 1 })}>
          <Text variant="small" tone="muted" style={{ fontStyle: 'italic' }}>
            {ex.notes}
          </Text>
        </Pressable>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, marginTop: space.md, marginBottom: 2 }}>
        <Text variant="overline" tone="faint" style={{ width: COL.set, textAlign: 'center' }}>
          Set
        </Text>
        <View style={{ flex: ex.splitSides ? COL.prevSplit : COL.prev }}>
          <Text variant="overline" tone="faint">
            {narrow ? 'Prev' : 'Previous'}
          </Text>
        </View>
        {fields.map((f) => (
          <Text
            key={f}
            variant="overline"
            tone={f === 'weight' && ex.loadType !== 'total' && ex.loadType !== 'stack' ? 'accent' : 'faint'}
            // "KG EACH" / "KG / SIDE" wrap onto two lines in the narrow columns of a 360–375 pt phone.
            numberOfLines={2}
            style={{ flex: f === 'reps' && ex.splitSides ? COL.split : COL.field, textAlign: 'center' }}
          >
            {head[f]}
          </Text>
        ))}
        {showRir && (
          <Text variant="overline" tone="faint" style={{ width: COL.rir, textAlign: 'center' }}>
            RIR
          </Text>
        )}
        <View style={{ width: COL.check, alignItems: 'center' }}>
          <Icon name="checkmark" size={14} color={c.textFaint} />
        </View>
      </View>
      {prevNote && (
        <Text variant="caption" tone={prev?.match === 'other_machine' || prev?.match === 'other_gym' ? 'warning' : 'faint'} style={{ marginLeft: COL.set + space.xs, marginBottom: 2 }} numberOfLines={1}>
          {prevNote}
        </Text>
      )}

      <View style={{ gap: 2 }}>
        {ex.sets.map((s, i) => {
          const l = rowLabel(ex, i);
          const isCur = s.id === currentSetId;
          // The end of a drop chain: one tap adds the next drop, about 20% lighter.
          const chainEnd = s.setType === 'drop' && ex.sets[i + 1]?.setType !== 'drop';
          return (
            <View key={s.id} ref={isCur && onCurrentRow ? (n) => void (n && onCurrentRow(s.id, n)) : undefined}>
              <SetRow
                set={s}
                label={l.label}
                a11yName={l.name}
                previous={prevSets[i]}
                defaults={defaults[i]}
                metric={ex.metric}
                loadType={ex.loadType}
                unit={u}
                distUnit={prefs.unit_distance}
                showRir={showRir}
                splitSides={!!ex.splitSides}
                current={isCur}
                pr={livePrLabel(prMarks.get(s.id) ?? [])}
                onChange={onSetChange}
                onComplete={onSetComplete}
                onLabelPress={onSetLabel}
              />
              {chainEnd && <AddDropButton ex={ex} setId={s.id} />}
            </View>
          );
        })}
      </View>
      {supersetNextName && ex.sets.some((s) => !s.completed) && (
        <Text variant="caption" tone="muted" style={{ marginTop: 4 }}>
          Superset: next go to {supersetNextName}
        </Text>
      )}

      <Row gap={space.sm} style={{ marginTop: space.sm }}>
        <Button title="Add set" icon="add" variant="secondary" onPress={() => w.addSet(ex.id)} style={{ flex: 1 }} accessibilityLabel={`Add a set to ${ex.name}`} />
        <IconButton name="remove" label={`Remove the last unticked set of ${ex.name}`} onPress={removeLast} disabled={ex.sets.every((s) => s.completed)} bg={c.surface2} box={46} style={{ borderRadius: radius.lg }} />
        {ex.metric === 'weight_reps' && <IconButton name="flame-outline" label="Add warm-up sets" color={c.warning} onPress={addWarmups} bg={c.surface2} box={46} style={{ borderRadius: radius.lg }} />}
        {ex.loadType === 'total' && ex.metric === 'weight_reps' && (
          <IconButton name="calculator-outline" label="Plate calculator" onPress={() => setPlates(true)} bg={c.surface2} box={46} style={{ borderRadius: radius.lg }} />
        )}
      </Row>
      <Row gap={space.xs} style={{ marginTop: 2 }}>
        {/* Unticked sets are simply left out when the workout is finished (the Finish sheet says so). */}
        <Text variant="caption" tone="faint" style={{ flex: 1 }}>
          {done} of {ex.sets.length} sets done
        </Text>
        {/* A note is one tap from the card (it used to sit at the bottom of the options sheet, behind Apply). */}
        <Pressable
          onPress={() => setNoteOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={ex.notes ? `Edit the note for ${ex.name}` : `Add a note to ${ex.name}`}
          style={({ pressed }) => ({ minHeight: touch.min, paddingHorizontal: space.xs, flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}
        >
          <Icon name="create-outline" size={16} color={c.accent} />
          <Text variant="caption" tone="accent">
            {ex.notes ? 'Edit note' : 'Note'}
          </Text>
        </Pressable>
      </Row>

      {/* ── Exercise menu ── */}
      <Sheet visible={menu} onClose={() => setMenu(false)} title={ex.name}>
        <ExerciseMenu ex={ex} index={index} count={count} showRir={showRir} close={() => setMenu(false)} onReplace={pickReplacement} onReorder={onReorder} onNote={() => setNoteOpen(true)} />
      </Sheet>

      {/* ── Exercise note: saved as it is typed ── */}
      <Sheet visible={noteOpen} onClose={() => setNoteOpen(false)} title="Exercise note" footer={<Button title="Done" onPress={() => setNoteOpen(false)} />}>
        {noteOpen && <NoteEditor ex={ex} />}
      </Sheet>

      {/* ── Machine ── */}
      <Sheet visible={machineOpen} onClose={() => setMachineOpen(false)} title="Machine">
        <MachinePicker ex={ex} gymId={gymId} close={() => setMachineOpen(false)} />
      </Sheet>

      {/* ── Equipment settings ── */}
      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Setup" footer={<Button title="Done" onPress={() => setSettingsOpen(false)} />}>
        {settingsOpen && <SettingsEditor ex={ex} equipment={equipment} />}
      </Sheet>

      {/* ── Set options ── */}
      <Sheet visible={!!setSheet} onClose={() => setSetSheet(null)} title="Set options">
        {setSheet && ex.sets.some((x) => x.id === setSheet) && <SetOptions ex={ex} set={ex.sets.find((x) => x.id === setSheet)!} close={() => setSetSheet(null)} />}
      </Sheet>

      {/* ── Replace: what happens to logged sets, then today only or the saved workout too ── */}
      <Sheet visible={!!swap} onClose={() => setSwap(null)} title={`Swap to ${swap?.name ?? 'another exercise'}`}>
        {swap && swap.mode == null && (
          <Stack gap={space.md}>
            <Text tone="muted">
              You’ve logged {done} set{done === 1 ? '' : 's'} of {ex.name}.
            </Text>
            <Button
              title={`Keep them, continue with ${swap.name}`}
              onPress={() => (swap.saved ? setSwap({ ...swap, mode: 'keep' }) : doReplace(swap.id, swap.name, 'keep', 'today'))}
            />
            <Button
              title={`They were ${swap.name} — move them`}
              variant="secondary"
              onPress={() => (swap.saved ? setSwap({ ...swap, mode: 'move' }) : doReplace(swap.id, swap.name, 'move', 'today'))}
            />
            <Button title="Cancel" variant="ghost" onPress={() => setSwap(null)} />
          </Stack>
        )}
        {swap && swap.mode != null && swap.saved && (
          <Stack gap={space.md}>
            <Text tone="muted">
              Swap for today, or change {swap.saved.name} as well? Sets, rep range, rest and notes stay the same. Sets you log stay with the exercise you did them on.
            </Text>
            <Button title="Only today" onPress={() => doReplace(swap.id, swap.name, swap.mode!, 'today')} accessibilityLabel={`Swap to ${swap.name} only today`} />
            <Button
              title={`Also change ${swap.saved.name}`}
              variant="secondary"
              onPress={() => doReplace(swap.id, swap.name, swap.mode!, 'workout')}
              accessibilityLabel={`Swap to ${swap.name} today and in the saved workout ${swap.saved.name}`}
            />
            <Button title="Cancel" variant="ghost" onPress={() => setSwap(null)} />
          </Stack>
        )}
      </Sheet>

      {/* ── Plates ── */}
      <Sheet visible={plates} onClose={() => setPlates(false)} title="Plate calculator">
        <PlateCalc target={ex.sets.find((s) => !s.completed && s.setType !== 'warmup')?.weightKg ?? ex.sets.find((s) => !s.completed)?.targetWeightKg ?? null} />
      </Sheet>
    </Card>
  );
});

/** "+ Drop" under the last set of a drop chain, lined up with the Previous column. */
function AddDropButton({ ex, setId }: { ex: DraftExercise; setId: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => useWorkout.getState().addDrop(ex.id, setId)}
      accessibilityRole="button"
      accessibilityLabel={`Add another drop to ${ex.name}, about 20% lighter`}
      style={{ minHeight: touch.min, marginLeft: COL.set + space.xs, alignSelf: 'flex-start', justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: c.info, opacity: pressed ? 0.7 : 1 }}>
          <Icon name="trending-down" size={14} color={c.info} />
          <Text variant="caption" weight="700" style={{ color: c.info }}>
            Add drop
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/** Chips look 36 pt tall but take a full 44 pt touch target (hitSlop does nothing on web). */
const chipHit = { minHeight: touch.min, justifyContent: 'center' as const, maxWidth: '100%' as const };

const chipStyle = (c: ReturnType<typeof useTheme>['c']) => ({
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 6,
  minHeight: 36,
  paddingHorizontal: 10,
  borderRadius: radius.pill,
  backgroundColor: c.surface2,
  borderWidth: 1,
  borderColor: c.border,
  maxWidth: '100%' as const,
});

function ExerciseMenu({
  ex,
  index,
  count,
  showRir,
  close,
  onReplace,
  onReorder,
  onNote,
}: {
  ex: DraftExercise;
  index: number;
  count: number;
  showRir: boolean;
  close: () => void;
  onReplace: () => void;
  onReorder: () => void;
  onNote: () => void;
}) {
  const w = useWorkout.getState();
  const prefs = usePrefs();
  const [rest, setRest] = useState(ex.restSec);
  const [repMin, setRepMin] = useState(ex.repMin);
  const [repMax, setRepMax] = useState(ex.repMax);
  const [loadType, setLoadType] = useState<LoadType>(ex.loadType);
  const save = (remember: boolean) => {
    const lo = Math.min(repMin, repMax);
    const hi = Math.max(repMin, repMax);
    w.updateExercise(ex.id, { restSec: rest, customRest: rest !== ex.restSec || ex.customRest, repMin: lo, repMax: hi, loadType });
    if (remember) setExercisePrefs(ex.exerciseId, { rest_sec: rest, rep_min: lo, rep_max: hi, load_type: loadType });
    close();
  };
  return (
    <Stack gap={space.md}>
      <View>
        <ListRow
          icon="swap-horizontal"
          title="Replace exercise"
          subtitle="Machine taken? Swap it — you choose what happens to logged sets"
          subtitleLines={3}
          onPress={() => {
            close();
            onReplace();
          }}
        />
        {count > 1 && <ListRow icon="reorder-three" title="Reorder exercises" onPress={() => (close(), onReorder())} />}
        {index > 0 && <ListRow icon="arrow-up" title="Move up" onPress={() => (w.moveExercise(ex.id, -1), close())} />}
        {index < count - 1 && <ListRow icon="arrow-down" title="Move down" onPress={() => (w.moveExercise(ex.id, 1), close())} />}
        {index < count - 1 && <ListRow icon="link" title={ex.supersetGroup != null ? 'Add next exercise to superset' : 'Superset with next exercise'} onPress={() => (w.linkSuperset(ex.id), close())} />}
        {ex.supersetGroup != null && <ListRow icon="unlink" title="Remove from superset" onPress={() => (w.unlinkSuperset(ex.id), close())} />}
        <ListRow icon="create-outline" title={ex.notes ? 'Edit note' : 'Add a note'} subtitle={ex.notes ?? 'Cues, setup, how it felt'} onPress={() => (close(), onNote())} />
        <ListRow icon="stats-chart-outline" title="History & progress" onPress={() => (close(), router.push({ pathname: '/exercises/[id]', params: { id: ex.exerciseId, tab: 'history' } }))} />
      </View>
      {(ex.metric === 'weight_reps' || ex.metric === 'reps_only') && (
        <SwitchRow
          label="Log left and right separately"
          value={!!ex.splitSides}
          onChange={(v) => w.setSplitSides(ex.id, v)}
          hint={ex.unilateral ? 'Enter reps for each side. History, PRs and progression use the weaker side.' : 'For single-arm or single-leg work. History and PRs use the weaker side.'}
        />
      )}
      <SwitchRow
        label="RIR column on every set"
        value={showRir}
        onChange={setEffortColumn}
        hint="Reps in reserve: how many more you could have done. For every exercise. Without it, tap the effort on the rest timer after a set, or tap a set number."
      />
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
      <Row gap={space.sm}>
        <Button title="Apply" onPress={() => save(false)} style={{ flex: 1 }} />
        <Button title="Apply & remember" variant="tonal" onPress={() => save(true)} style={{ flex: 1.5 }} />
      </Row>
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
      <Text variant="caption" tone="faint">
        Default rest {prefs.default_rest_sec}s. Smart rest adjusts for compound vs isolation, rep range, warm-ups, supersets and failure sets.
      </Text>
    </Stack>
  );
}

/** Pick the machine used at this gym (each has its own history and setup), or add one. */
function MachinePicker({ ex, gymId, close }: { ex: DraftExercise; gymId: string | null; close: () => void }) {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const machines = useLive(() => (gymId ? listEquipment(gymId) : []), [gymId], ['equipment']);
  const [name, setName] = useState('');
  const [stepVal, setStepVal] = useState<number | null>(null);
  const [gymName, setGymName] = useState('');
  const choose = (id: string | null) => {
    useWorkout.getState().setEquipment(ex.id, id);
    close();
  };
  if (!gymId)
    return (
      <Stack gap={space.md}>
        <Text tone="muted">Machines belong to a gym. Name the gym you’re in — previous numbers and seat settings are then kept per gym and per machine.</Text>
        <TextField label="Gym name" value={gymName} onChangeText={setGymName} placeholder="e.g. City gym" autoFocus />
        <Button
          title="Create gym"
          disabled={!gymName.trim()}
          onPress={() => {
            const id = saveGym({ name: gymName });
            updatePreferences({ active_gym_id: id });
            useWorkout.getState().update({ gymId: id });
            setGymName('');
          }}
        />
      </Stack>
    );
  return (
    <Stack gap={space.md}>
      <Text variant="small" tone="muted">
        Each machine keeps its own previous numbers, progression and setup for {ex.name}.
      </Text>
      <View>
        {machines.map((m) => (
          <ListRow
            key={m.id}
            icon={ex.equipmentId === m.id ? 'radio-button-on' : 'radio-button-off'}
            title={m.name}
            subtitle={m.increment_kg ? `${trimNumber(fromKg(m.increment_kg, u), 2)} ${u} steps` : undefined}
            onPress={() => choose(m.id)}
            chevron={false}
          />
        ))}
        <ListRow icon={ex.equipmentId == null ? 'radio-button-on' : 'radio-button-off'} title="No specific machine" onPress={() => choose(null)} chevron={false} />
      </View>
      <Text variant="smallStrong">Add a machine at this gym</Text>
      <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Chest press (by the window)" />
      <NumberField label={`Weight steps (${u}, optional)`} value={stepVal} onChangeValue={setStepVal} decimals={2} />
      <Button
        title="Add and use"
        icon="add"
        disabled={!name.trim()}
        onPress={() => {
          const id = saveEquipment({ gym_id: gymId, name, kind: ex.loadType === 'stack' ? 'machine_selectorized' : 'other', increment_kg: stepVal ? toKg(stepVal, u) : null });
          setName('');
          setStepVal(null);
          choose(id);
        }}
      />
    </Stack>
  );
}

/**
 * The exercise note. Saved into the workout as it is typed, so a reload, a closed tab or a sheet
 * dismissed without "Done" keeps it (it used to live in the options sheet, lost unless Apply).
 */
function NoteEditor({ ex }: { ex: DraftExercise }) {
  const [text, setText] = useState(ex.notes ?? '');
  const exId = ex.id;
  // Trailing spaces and blank lines are trimmed when the sheet closes.
  useEffect(
    () => () => {
      const cur = useWorkout.getState().draft?.exercises.find((e) => e.id === exId)?.notes;
      if (cur != null && cur !== cur.trim()) useWorkout.getState().updateExercise(exId, { notes: cur.trim() || null });
    },
    [exId],
  );
  return (
    <TextField
      accessibilityLabel={`Note for ${ex.name}`}
      value={text}
      onChangeText={(v) => {
        setText(v);
        useWorkout.getState().updateExercise(exId, { notes: v.trim() ? v : null });
      }}
      multiline
      autoFocus
      placeholder="Cues, setup, how it felt"
      hint="Saved as you type. Shown on this exercise today and kept with the workout."
    />
  );
}

/**
 * Seat, pad, cable height … The fields that matter for this kind of equipment are shown straight
 * away (a pushdown gets cable height and handle, a chest press seat and backrest); the others are
 * one tap away. Every change is saved into the workout as it is typed, so nothing waits on a button.
 */
function SettingsEditor({ ex, equipment }: { ex: DraftExercise; equipment: EquipmentType | null }) {
  const [values, setValues] = useState<Record<string, string>>({ ...ex.settings });
  const latest = useRef(values);
  // The fields shown stay put while editing (clearing one does not move it back to the chips).
  const [shown, setShown] = useState(() => setupFields({ equipment, loadType: ex.loadType, filled: Object.keys(cleanSetup(ex.settings)), all: SETTING_FIELDS.map((f) => f.key) }).fields);
  // Adding a setup (none yet): the first field is ready to type in. Editing one: nothing pops up.
  const [focusKey, setFocusKey] = useState<string | null>(() => (Object.keys(cleanSetup(ex.settings)).length ? null : (shown[0] ?? null)));
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState(ex.setupNotes ?? '');
  const exId = ex.id;
  const change = (k: string, v: string) => {
    const next = { ...latest.current, [k]: v };
    latest.current = next;
    setValues(next);
    useWorkout.getState().updateExercise(exId, { settings: cleanSetup(next) });
  };
  const show = (k: string) => {
    setShown((p) => (p.includes(k) ? p : [...p, k]));
    setFocusKey(k);
  };
  return (
    <Stack gap={space.md}>
      <Text variant="small" tone="muted">
        {ex.equipmentName ? `Saved as you type, for ${ex.equipmentName}, and filled in next time you use it.` : 'Saved as you type, per gym, and filled in next time you do this exercise here.'}
      </Text>
      {shown.map((k) => (
        <TextField
          key={k}
          label={settingLabel(k)}
          value={values[k] ?? ''}
          placeholder={SETTING_FIELDS.find((f) => f.key === k)?.placeholder}
          onChangeText={(v) => change(k, v)}
          autoFocus={k === focusKey}
        />
      ))}
      <Row gap={space.xs} wrap>
        {SETTING_FIELDS.filter((f) => !shown.includes(f.key)).map((f) => (
          <Chip key={f.key} label={`+ ${f.label}`} onPress={() => show(f.key)} />
        ))}
      </Row>
      <Row gap={space.sm}>
        <TextField containerStyle={{ flex: 1 }} placeholder="Custom setting name" value={custom} onChangeText={setCustom} />
        <Button
          title="Add"
          variant="secondary"
          disabled={!custom.trim()}
          onPress={() => {
            show(custom.trim().toLowerCase().replace(/\s+/g, '_'));
            setCustom('');
          }}
        />
      </Row>
      <TextField
        label="Setup notes"
        value={note}
        onChangeText={(v) => {
          setNote(v);
          // Kept with the setup at this gym when the workout is saved ('' clears a saved note).
          useWorkout.getState().updateExercise(exId, { setupNotes: v });
        }}
        multiline
        placeholder="e.g. Left-hand machine, pin behind the seat"
      />
    </Stack>
  );
}

const EFFORT: { label: string; value: number | 'failure' }[] = [
  { label: 'Failure', value: 'failure' },
  { label: 'RIR 0', value: 0 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
  { label: '3', value: 3 },
  { label: '4+', value: 4 },
];

function SetOptions({ ex, set, close }: { ex: DraftExercise; set: DraftSet; close: () => void }) {
  const { c } = useTheme();
  const w = useWorkout.getState();
  const effortSel = set.setType === 'failure' ? 'failure' : set.rir;
  return (
    <Stack gap={space.md}>
      <Stack gap={space.xs}>
        <Text variant="smallStrong">Set type</Text>
        <Row gap={space.xs} wrap>
          {SET_TYPES.map((t) => {
            const col = setTypeColor(t, c);
            return (
              <Chip key={t} label={SET_TYPE_LABELS[t].long} selected={set.setType === t} onPress={() => w.updateSet(ex.id, set.id, { setType: t })} style={col && set.setType !== t ? { borderColor: col } : undefined} />
            );
          })}
        </Row>
      </Stack>
      {/* Straight after the set type: a drop is usually decided with the bar still in hand. */}
      {set.setType !== 'warmup' && (
        <Button
          title={set.setType === 'drop' ? 'Add another drop' : 'Add a drop set after this'}
          icon="trending-down"
          variant="secondary"
          onPress={() => {
            w.addDrop(ex.id, set.id);
            close();
          }}
          accessibilityLabel={`Add a drop set after this set of ${ex.name}, about 20% lighter`}
        />
      )}
      <Stack gap={space.xs}>
        <Text variant="smallStrong">Effort (reps left in the tank)</Text>
        <Row gap={space.xs} wrap>
          {EFFORT.map((e) => (
            <Chip
              key={String(e.value)}
              label={e.label}
              selected={effortSel === e.value || (e.value === 4 && typeof effortSel === 'number' && effortSel >= 4)}
              onPress={() => w.setEffort(ex.id, set.id, effortSel === e.value ? null : e.value)}
              style={{ minHeight: 44 }}
            />
          ))}
        </Row>
      </Stack>
      <Row gap={space.sm}>
        <NumberField containerStyle={{ flex: 1 }} label="RPE" value={set.rpe} decimals={1} onChangeValue={(v) => w.updateSet(ex.id, set.id, { rpe: v == null ? null : Math.max(1, Math.min(10, v)) })} />
        <NumberField containerStyle={{ flex: 1 }} label="RIR" value={set.rir} decimals={1} onChangeValue={(v) => w.updateSet(ex.id, set.id, { rir: v == null ? null : Math.max(0, Math.min(10, v)) })} />
      </Row>
      {!ex.splitSides && (
        <Segmented
          options={[
            { value: 'both', label: 'Both sides' },
            { value: 'left', label: 'Left only' },
            { value: 'right', label: 'Right only' },
          ]}
          value={set.side}
          onChange={(v) => w.updateSet(ex.id, set.id, { side: v })}
          size="sm"
        />
      )}
      <Row gap={space.sm}>
        <TextField containerStyle={{ flex: 1 }} label="Tempo" placeholder="3-1-1-0" value={set.tempo ?? ''} onChangeText={(v) => w.updateSet(ex.id, set.id, { tempo: v || null })} />
        <TextField containerStyle={{ flex: 1 }} label="Range of motion" placeholder="full / partial" value={set.rom ?? ''} onChangeText={(v) => w.updateSet(ex.id, set.id, { rom: v || null })} />
      </Row>
      <TextField label="Set note" value={set.notes ?? ''} onChangeText={(v) => w.updateSet(ex.id, set.id, { notes: v || null })} placeholder="e.g. slight pain at bottom" />
      <Stack gap={2}>
        <Stepper
          label="Rest after this set"
          value={set.restAfterSec ?? ex.restSec}
          step={15}
          min={0}
          max={900}
          onChange={(v) => w.updateSet(ex.id, set.id, { restAfterSec: v === ex.restSec ? null : v })}
          format={restClock}
        />
        <Text variant="caption" tone="faint">
          {set.restAfterSec != null ? `This set only. The others rest ${restClock(ex.restSec)}.` : `Same as the exercise (${restClock(ex.restSec)}). Change it for this set only.`}
        </Text>
      </Stack>
      <Row gap={space.sm}>
        <Button title="Duplicate" icon="copy-outline" variant="secondary" onPress={() => (w.duplicateSet(ex.id, set.id), close())} style={{ flex: 1 }} />
        <Button
          title="Delete set"
          icon="trash-outline"
          variant="danger"
          onPress={() => {
            w.removeSet(ex.id, set.id);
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
