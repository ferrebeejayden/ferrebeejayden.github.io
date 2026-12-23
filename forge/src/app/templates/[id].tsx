/**
 * Workout builder (`/templates/new` builds a new workout; `/templates/<id>` edits a saved one).
 *
 * Exercises come first: each card shows every set's own targets ("Set 1 · 70 lb per side ×
 * 6–8 at 1 RIR") and, muted, what was done last time. Tap a card for the full editor (sets,
 * targets, machine and setup); drag the grip or use the arrows to reorder. "Movements" shows
 * the same workout as movement categories with like-for-like swaps. Workout defaults, notes,
 * the collection and a live summary (duration, sets, muscles, weekly volume) sit below — or,
 * on wide screens, in a side panel. Saving never changes workout history.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { applyDefaultsChange, duplicateExerciseIn, materializeDefaults, moveTo, timesPerWeek, type BuilderDefaults } from '@/core/training/builder';
import { addSlotGroup, moveSlotGroup, removeSlotGroup, loadsComparable, setSlotGroupCount, swapExercise } from '@/core/training/builderSlots';
import { getSlot, type EquipmentFocus } from '@/core/training/slots';
import { kvGet, kvSet } from '@/db/helpers';
import { getEffectiveExercise } from '@/db/repos/exercises';
import { activeProgram } from '@/db/repos/programs';
import { deleteTemplate, getTemplate, listFolders, listVariants, saveTemplate, statsForTemplate, validateTemplate, type Template, type TemplateExercise } from '@/db/repos/templates';
import { BuilderPreview } from '@/features/builder/BuilderPreview';
import { exerciseForSlotPick, exerciseFromLibrary, machineById, slotOfExercise } from '@/features/builder/data';
import { DefaultsSheet } from '@/features/builder/DefaultsSheet';
import { DragList } from '@/features/builder/DragList';
import { ExerciseCard } from '@/features/builder/ExerciseCard';
import { ExerciseEditor } from '@/features/builder/ExerciseEditor';
import { useExerciseInfo, useLastPerformances, useLibrary, useMachines } from '@/features/builder/hooks';
import { AddMovementSheet, MovementView, SwapSheet } from '@/features/builder/Movements';
import { DefaultsSummary, MuscleSummary, SummaryStats, SummaryStrip } from '@/features/builder/Summary';
import { VariationSheet } from '@/features/builder/VariationSheet';
import { createVariation, duplicateWorkout } from '@/features/builder/variants';
import { openExercisePicker } from '@/features/exercises/picker';
import { moveItem, normalizeSupersets, toggleSupersetWithNext } from '@/features/templates/helpers';
import { FolderSheet } from '@/features/training/FolderSheet';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { confirm, Segmented, Sheet, TextField, toast } from '@/ui/inputs';
import { EmptyState, ListRow, Screen } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Badge, Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type Draft = Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string };
type View_ = 'exercises' | 'movements';

const PROGRAM_TABLES = ['programs', 'program_days', 'program_blocks'];
/** Side panel from this content width (narrower screens stack the summary under the list). */
const TWO_PANE_MIN = 960;
const SIDE_WIDTH = 360;

export default function WorkoutBuilder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const prefs = usePrefs();
  const profile = useProfile();
  const u = prefs.unit_weight;
  const layout = useBreakpoint();
  const twoPane = layout.contentWidth >= TWO_PANE_MIN;

  const [missing] = useState(() => !isNew && !getTemplate(id));
  const [t, setT] = useState<Draft>(() => {
    const ex = !isNew ? getTemplate(id) : null;
    // Workouts built before movements existed get each exercise's natural movement, so Swap
    // can suggest like-for-like replacements (saved with the next change; nothing else moves).
    if (ex) return { ...ex, defaults: ex.defaults ?? {}, exercises: ex.exercises.map((e) => (e.slot ? e : { ...e, slot: slotOfExercise(e.exerciseId) })) };
    const tp = profile.training_prefs ?? {};
    return {
      name: '',
      folderId: null,
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [],
      // Rep ranges start from each exercise's own (a barbell press 5–8, a raise 12–15) rather than
      // one range for everything; the preferred range from training preferences shapes generated
      // plans, and Workout defaults can still set one range for all.
      defaults: { workingSets: tp.workingSets ?? 3, warmupSets: 0 },
    };
  });
  const [dirty, setDirty] = useState(isNew);
  const [editing, setEditing] = useState<string | null>(null);
  const [swapping, setSwapping] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [folderSheet, setFolderSheet] = useState(false);
  const [defaultsSheet, setDefaultsSheet] = useState(false);
  const [movementSheet, setMovementSheet] = useState(false);
  const [variationSheet, setVariationSheet] = useState(false);
  const [preview, setPreview] = useState(false);
  const [view, setViewState] = useState<View_>(() => (kvGet<string>('builder.view', 'exercises') === 'movements' ? 'movements' : 'exercises'));

  const folders = useLive(listFolders, [], ['template_folders']);
  const siblings = useLive(() => (t.variantGroup ? listVariants(t.variantGroup) : []), [t.variantGroup], ['workout_templates']);
  const weekly = useLive(() => (isNew ? 0 : timesPerWeek(activeProgram(), id)), [id, isNew], PROGRAM_TABLES);
  const info = useExerciseInfo(t.exercises.map((e) => e.exerciseId));
  const last = useLastPerformances(t.exercises, prefs.active_gym_id);
  const machines = useMachines(prefs.active_gym_id);
  const lib = useLibrary();
  const stats = statsForTemplate(t, prefs.default_rest_sec);
  const err = validateTemplate(t);
  const d = t.defaults ?? {};
  const focus: EquipmentFocus = profile.training_prefs?.equipmentPref ?? 'mixed';
  const nameOf = (e: TemplateExercise) => info.get(e.exerciseId)?.name ?? e.name;
  const machineName = (eqId: string | null | undefined) => (eqId ? (machines.find((m) => m.id === eqId)?.name ?? machineById(eqId)?.name ?? null) : null);

  // ── Draft updates (functional, so callbacks from the exercise picker never use a stale draft) ──
  const update = (fn: (x: Draft) => Draft) => {
    setT(fn);
    setDirty(true);
  };
  const patch = (p: Partial<Draft>) => update((x) => ({ ...x, ...p }));
  const updateExercises = (fn: (list: TemplateExercise[]) => TemplateExercise[]) => update((x) => ({ ...x, exercises: normalizeSupersets(fn(x.exercises)) }));
  const patchEx = (teId: string, p: Partial<TemplateExercise>) => update((x) => ({ ...x, exercises: x.exercises.map((e) => (e.id === teId ? { ...e, ...p } : e)) }));
  const setView = (v: View_) => {
    setViewState(v);
    kvSet('builder.view', v);
  };
  const makeForSlot = (exerciseId: string, slot: NonNullable<ReturnType<typeof getSlot>>, like: TemplateExercise | null) => exerciseForSlotPick(exerciseId, slot, like, d);

  const save = (thenStart = false): string | null => {
    if (err) {
      toast(err);
      return null;
    }
    const exercises = materializeDefaults(t.exercises, t.defaults).map((e) => ({ ...e, name: nameOf(e) }));
    const savedId = saveTemplate({ ...t, id: isNew ? undefined : id, exercises });
    setT((x) => ({ ...x, exercises }));
    setDirty(false);
    toast(isNew ? 'Workout created' : 'Changes saved · past workouts are unchanged');
    // A new workout gets its real URL first, so coming back from the workout lands on it.
    if (isNew) router.replace({ pathname: '/templates/[id]', params: { id: savedId } });
    if (thenStart) startTemplateFlow(savedId);
    return savedId;
  };

  const confirmDiscard = async () => {
    if (!dirty || (!t.name.trim() && !t.exercises.length)) return true;
    return confirm({
      title: 'Discard changes?',
      message: isNew ? 'This workout hasn’t been created yet.' : 'Your edits to this workout haven’t been saved.',
      confirm: 'Discard',
      cancel: 'Keep editing',
      destructive: true,
    });
  };
  const leave = async () => {
    if (!(await confirmDiscard())) return;
    if (router.canGoBack()) router.back();
    else router.replace('/training');
  };

  const addExercises = () =>
    openExercisePicker({
      multi: true,
      title: 'Add to workout',
      onPick: (r) => {
        update((x) => {
          const items = r.ids.map((eid) => exerciseFromLibrary(eid, x.defaults)).filter((e): e is TemplateExercise => !!e);
          const group = r.superset && items.length > 1 ? Math.max(0, ...x.exercises.map((e) => e.supersetGroup ?? 0)) + 1 : null;
          return { ...x, exercises: normalizeSupersets([...x.exercises, ...items.map((i) => ({ ...i, supersetGroup: group }))]) };
        });
      },
    });

  const removeExercise = (teId: string) => {
    const at = t.exercises.findIndex((e) => e.id === teId);
    const removed = t.exercises[at];
    if (!removed) return;
    setEditing(null);
    updateExercises((list) => list.filter((e) => e.id !== teId));
    toast(`Removed ${nameOf(removed)}`, {
      label: 'Undo',
      onPress: () =>
        updateExercises((list) => {
          const next = [...list];
          next.splice(Math.min(at, next.length), 0, removed);
          return next;
        }),
    });
  };

  /** Swap for another exercise, keeping sets and targets (weights only for a comparable lift: same equipment and movement). */
  const replaceWith = (teId: string, exerciseId: string) => {
    const ex = getEffectiveExercise(exerciseId);
    if (!ex) return;
    update((x) => ({
      ...x,
      exercises: x.exercises.map((e) => {
        if (e.id !== teId) return e;
        const next = swapExercise(e, exerciseId, ex.name, { clearWeights: !loadsComparable(getEffectiveExercise(e.exerciseId), ex), unilateral: ex.unilateral });
        return { ...next, slot: next.slot ?? slotOfExercise(exerciseId) };
      }),
    }));
    toast(`Swapped to ${ex.name} · sets and targets kept`);
  };

  const pickReplacement = (teId: string, replacing: string) => {
    setEditing(null);
    setSwapping(null);
    openExercisePicker({ title: 'Replace exercise', replacing, equipment: t.defaults?.equipment ?? null, onPick: (r) => r.ids[0] && replaceWith(teId, r.ids[0]) });
  };

  const addAlternative = (teId: string, exerciseId: string) => {
    setEditing(null);
    openExercisePicker({
      title: 'Add an alternative',
      replacing: exerciseId,
      onPick: (r) => {
        update((x) => ({
          ...x,
          exercises: x.exercises.map((e) => (e.id === teId ? { ...e, alternatives: [...new Set([...e.alternatives, ...r.ids.filter((a) => a !== e.exerciseId)])] } : e)),
        }));
        setEditing(teId);
      },
    });
  };

  const changeDefaults = (next: BuilderDefaults) => update((x) => ({ ...x, defaults: next, exercises: applyDefaultsChange(x.exercises, x.defaults, next) }));

  const duplicate = () => {
    setMenu(false);
    if (dirty && !save()) return;
    const nid = duplicateWorkout(id);
    if (nid) {
      toast('Duplicated · this is the copy');
      router.replace({ pathname: '/templates/[id]', params: { id: nid } });
    }
  };

  const makeVariation = (mode: 'same' | 'swap', f: EquipmentFocus) => {
    setVariationSheet(false);
    if (dirty && !save()) return;
    const r = createVariation(id, { mode, focus: f });
    if (!r) return;
    setT((x) => ({ ...x, name: r.originalName, variantLabel: r.originalLabel }));
    toast(mode === 'swap' ? `Created ${r.name} · ${r.swapped} exercise${r.swapped === 1 ? '' : 's'} swapped` : `Created ${r.name}`);
    router.push({ pathname: '/templates/[id]', params: { id: r.id } });
  };

  const openSibling = async (sid: string) => {
    if (sid === id || !(await confirmDiscard())) return;
    router.replace({ pathname: '/templates/[id]', params: { id: sid } });
  };

  const current = t.exercises.find((e) => e.id === editing) ?? null;
  const curIndex = current ? t.exercises.indexOf(current) : -1;
  const swapTarget = t.exercises.find((e) => e.id === swapping) ?? null;

  if (missing)
    return (
      <Screen back title="Workout">
        <EmptyState
          icon="list-outline"
          title="Workout not found"
          message="It may have been deleted. Workouts you logged from it are still in your history."
          action="Back to Training"
          onAction={() => router.replace('/training')}
        />
      </Screen>
    );

  // ── Pieces ──
  const variantRow = t.variantGroup && siblings.length > 1 && (
    <Row gap={space.xs} wrap>
      <Text variant="small" tone="muted">
        Variations
      </Text>
      {siblings.map((s) => (
        <Chip key={s.id} label={s.id === id ? t.name || s.name : s.name} selected={s.id === id} onPress={() => void openSibling(s.id)} accessibilityLabel={s.id === id ? `${s.name}, open now` : `Open ${s.name}`} />
      ))}
    </Row>
  );

  const exerciseList = (
    <Stack gap={space.md}>
      {t.exercises.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon="barbell-outline"
            title="No exercises yet"
            message="Add exercises, or plan by movement. Each set can have its own weight, reps and effort."
            action="Add exercises"
            onAction={addExercises}
          />
        </Card>
      ) : (
        <DragList
          items={t.exercises}
          keyOf={(e) => e.id}
          onMove={(from, to) => updateExercises((list) => moveTo(list, from, to))}
          handleLabel={(e) => `Reorder ${nameOf(e)}`}
          renderItem={(e, i, { handle, dragging }) => {
            const ssStart = e.supersetGroup != null && t.exercises[i - 1]?.supersetGroup !== e.supersetGroup;
            return (
              <ExerciseCard
                exercise={e}
                index={i}
                total={t.exercises.length}
                info={info.get(e.exerciseId)}
                defaults={d}
                unit={u}
                last={last.get(e.id)}
                machineName={machineName(e.equipmentId)}
                supersetLabel={ssStart ? `Superset ${e.supersetGroup}` : null}
                inSuperset={e.supersetGroup != null}
                handle={handle}
                dragging={dragging}
                compact={layout.bp === 'phone'}
                onPress={() => setEditing(e.id)}
                onMove={(dir) => updateExercises((list) => moveItem(list, i, dir))}
              />
            );
          }}
        />
      )}
      {t.exercises.length > 0 && <Button title="Add exercises" icon="add" variant="tonal" onPress={addExercises} />}
    </Stack>
  );

  const movementList = (
    <MovementView
      exercises={t.exercises}
      info={info}
      unit={u}
      defaults={d}
      onOpen={setEditing}
      onSwap={setSwapping}
      onCount={(gi, n) => updateExercises((list) => setSlotGroupCount(list, gi, n, lib.equipmentOf, makeForSlot))}
      onMoveGroup={(gi, dir) => updateExercises((list) => moveSlotGroup(list, gi, dir))}
      onRemoveGroup={(gi) => {
        const before = t.exercises;
        updateExercises((list) => removeSlotGroup(list, gi));
        toast('Movement removed', { label: 'Undo', onPress: () => update((x) => ({ ...x, exercises: before })) });
      }}
      onAddMovement={() => setMovementSheet(true)}
      onMatchMovements={() => updateExercises((list) => list.map((e) => (getSlot(e.slot) ? e : { ...e, slot: slotOfExercise(e.exerciseId) })))}
    />
  );

  const main = (
    <Stack gap={space.lg}>
      <Stack gap={space.sm}>
        <TextField label="Name" value={t.name} onChangeText={(v) => patch({ name: v })} placeholder="e.g. Push A" maxLength={60} />
        {variantRow}
        {!twoPane && <SummaryStrip stats={stats} />}
      </Stack>
      {!preview && (
        <Segmented
          accessibilityLabel="Show the workout as"
          options={[
            { value: 'exercises', label: 'Exercises' },
            { value: 'movements', label: 'Movements' },
          ]}
          value={view}
          onChange={setView}
        />
      )}
      {preview ? (
        <BuilderPreview exercises={t.exercises} info={info} defaults={d} unit={u} defaultRestSec={prefs.default_rest_sec} last={last} machineName={machineName} notes={t.notes} warmupNotes={t.warmupNotes} />
      ) : view === 'movements' ? (
        movementList
      ) : (
        exerciseList
      )}
      {err && t.name.trim() ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}
      {!twoPane && <DefaultsSummary defaults={d} onEdit={() => setDefaultsSheet(true)} />}
      {!twoPane && (
        <Card padded={space.lg}>
          <MuscleSummary stats={stats} timesPerWeek={weekly} mapWidth={Math.min(320, layout.contentWidth - 4 * space.lg)} />
        </Card>
      )}
      {!preview && (
        <Stack gap={space.md}>
          <TextField label="Workout notes" value={t.notes ?? ''} onChangeText={(v) => patch({ notes: v || null })} multiline placeholder="Focus, intent, cues" />
          <TextField label="Warm-up notes" value={t.warmupNotes ?? ''} onChangeText={(v) => patch({ warmupNotes: v || null })} multiline placeholder="e.g. 5 min bike, band pull-aparts" />
        </Stack>
      )}
      <Stack gap={space.xs}>
        <Row justify="space-between">
          <Text variant="smallStrong" tone="muted">
            Collection
          </Text>
          <Button title="Manage" size="sm" variant="ghost" onPress={() => setFolderSheet(true)} accessibilityLabel="Manage workout collections" />
        </Row>
        <Row gap={space.sm} wrap>
          <Chip label="None" selected={!t.folderId} onPress={() => patch({ folderId: null })} />
          {folders.map((f) => (
            <Chip key={f.id} label={f.name} selected={t.folderId === f.id} onPress={() => patch({ folderId: f.id })} />
          ))}
          <Chip icon="add" label="New collection" onPress={() => setFolderSheet(true)} />
        </Row>
      </Stack>
    </Stack>
  );

  const side = (
    <Stack gap={space.md}>
      <Card padded={space.lg}>
        <SummaryStats stats={stats} />
      </Card>
      <Card padded={space.lg}>
        <MuscleSummary stats={stats} timesPerWeek={weekly} mapWidth={240} />
      </Card>
      <DefaultsSummary defaults={d} onEdit={() => setDefaultsSheet(true)} />
    </Stack>
  );

  const header: ReactNode = (
    <>
      {t.variantLabel ? <Badge label={`Variation ${t.variantLabel}`} style={{ alignSelf: 'center' }} /> : null}
      <IconButton name={preview ? 'create-outline' : 'eye-outline'} label={preview ? 'Back to editing' : 'Preview workout'} onPress={() => setPreview((p) => !p)} />
      {!isNew && <IconButton name="ellipsis-horizontal" label="Workout options" onPress={() => setMenu(true)} />}
    </>
  );

  const footer = (
    <Row gap={space.sm}>
      <Button title={isNew ? 'Save' : 'Save changes'} variant="secondary" onPress={() => save()} disabled={!dirty || !!err} style={{ flex: 1 }} />
      <Button
        title="Start workout"
        icon="play"
        onPress={() => (dirty ? save(true) : startTemplateFlow(id))}
        disabled={!!err || !t.exercises.length}
        accessibilityHint={dirty ? 'Saves your changes first' : undefined}
        style={{ flex: 1.4 }}
      />
    </Row>
  );

  const sheets = (
    <>
      <FolderSheet visible={folderSheet} onClose={() => setFolderSheet(false)} onCreated={(fid) => patch({ folderId: fid })} onDeleted={(fid) => t.folderId === fid && setT((x) => ({ ...x, folderId: null }))} />

      <DefaultsSheet visible={defaultsSheet} onClose={() => setDefaultsSheet(false)} defaults={d} exercises={t.exercises} onChange={changeDefaults} />

      <AddMovementSheet
        visible={movementSheet}
        onClose={() => setMovementSheet(false)}
        onAdd={(slotId, count) => {
          const before = t.exercises.length;
          const next = addSlotGroup(t.exercises, slotId, count, lib.suggestOf, makeForSlot, focus);
          if (next.length === before) return toast('No exercises in your library for that movement yet');
          updateExercises(() => next);
        }}
      />

      <SwapSheet
        exercise={swapTarget}
        name={swapTarget ? nameOf(swapTarget) : ''}
        equipmentOf={lib.equipmentOf}
        nameOf={lib.nameOf}
        inWorkout={new Set(t.exercises.map((e) => e.exerciseId))}
        onClose={() => setSwapping(null)}
        onPick={(eid) => {
          if (swapTarget) replaceWith(swapTarget.id, eid);
          setSwapping(null);
        }}
        onChooseAny={() => swapTarget && pickReplacement(swapTarget.id, swapTarget.exerciseId)}
        equipment={t.defaults?.equipment ?? null}
      />

      <VariationSheet
        visible={variationSheet}
        onClose={() => setVariationSheet(false)}
        name={t.name}
        label={t.variantLabel}
        usedLabels={siblings.map((s) => s.variant_label)}
        slotted={t.exercises.filter((e) => getSlot(e.slot ?? slotOfExercise(e.exerciseId))).length}
        total={t.exercises.length}
        unsaved={dirty}
        onCreate={makeVariation}
      />

      <ExerciseEditor
        exercise={current}
        index={curIndex}
        total={t.exercises.length}
        info={current ? info.get(current.exerciseId) : undefined}
        defaults={d}
        unit={u}
        defaultRestSec={prefs.default_rest_sec}
        last={current ? (last.get(current.id) ?? null) : null}
        machines={machines}
        gymId={prefs.active_gym_id}
        nextName={current && t.exercises[curIndex + 1] ? nameOf(t.exercises[curIndex + 1]!) : null}
        onClose={() => setEditing(null)}
        onPatch={(p) => current && patchEx(current.id, p)}
        onSwap={() => {
          if (!current) return;
          setEditing(null);
          setSwapping(current.id);
        }}
        onReplace={() => current && pickReplacement(current.id, current.exerciseId)}
        onDuplicate={() => {
          if (!current) return;
          updateExercises((list) => duplicateExerciseIn(list, current.id));
          setEditing(null);
          toast(`Duplicated ${nameOf(current)}`);
        }}
        onRemove={() => current && removeExercise(current.id)}
        onMove={(dir) => curIndex >= 0 && updateExercises((list) => moveItem(list, curIndex, dir))}
        onToggleSuperset={() => curIndex >= 0 && updateExercises((list) => toggleSupersetWithNext(list, curIndex))}
        onAddAlternative={() => current && addAlternative(current.id, current.exerciseId)}
      />

      <Sheet visible={menu} onClose={() => setMenu(false)} title="Workout options">
        <View>
          <ListRow icon="copy-outline" title="Duplicate" subtitle={dirty ? 'Saves your changes first, then makes a copy' : 'Makes an independent copy'} onPress={duplicate} />
          <ListRow
            icon="git-branch-outline"
            title="Create variation"
            subtitle={t.variantLabel ? `Adds another version of ${t.name}` : 'Turns this into an A/B pair, e.g. Push A and Push B'}
            onPress={() => {
              setMenu(false);
              setVariationSheet(true);
            }}
          />
          <ListRow
            icon="share-outline"
            title="Share"
            subtitle="As a file or text, no account needed. Target weights stay private."
            onPress={() => {
              setMenu(false);
              router.push({ pathname: '/share', params: { kind: 'template', id } });
            }}
          />
          <ListRow
            icon="trash-outline"
            title="Delete workout"
            subtitle="Workouts you already logged from it are kept."
            destructive
            onPress={async () => {
              setMenu(false);
              if (!(await confirm({ title: 'Delete this saved workout?', message: 'Your workout history is not affected.', confirm: 'Delete', destructive: true }))) return;
              deleteTemplate(id);
              toast('Workout deleted');
              if (router.canGoBack()) router.back();
              else router.replace('/training');
            }}
          />
        </View>
      </Sheet>
    </>
  );

  const title = isNew ? 'Build a workout' : 'Edit workout';
  if (!twoPane)
    return (
      <Screen back onBack={() => void leave()} title={preview ? 'Preview' : title} right={header} footer={footer} width="default">
        {main}
        {sheets}
      </Screen>
    );

  return (
    <Screen back onBack={() => void leave()} title={preview ? 'Preview' : title} right={header} footer={footer} width="wide" scroll={false}>
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap: space.xl }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.xl, paddingTop: space.xs }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {main}
        </ScrollView>
        <ScrollView
          style={{ width: SIDE_WIDTH, flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={{ paddingBottom: space.xl, paddingTop: space.xs }}
          accessibilityLabel="Workout summary"
          showsVerticalScrollIndicator={false}
        >
          {side}
        </ScrollView>
      </View>
      {sheets}
    </Screen>
  );
}
