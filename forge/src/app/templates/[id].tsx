import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { uuid } from '@/core/ids';
import { SET_TYPE_LABELS, type SetType } from '@/core/types';
import { fromKg, toKg, trimNumber } from '@/core/units';
import { getEffectiveExercise, getExercises } from '@/db/repos/exercises';
import { deleteTemplate, duplicateTemplate, getTemplate, listFolders, saveTemplate, validateTemplate, type Template, type TemplateExercise, type TemplateSet } from '@/db/repos/templates';
import { openExercisePicker } from '@/features/exercises/picker';
import { duplicateSet, moveItem, newTemplateSet, normalizeSupersets, setSummary, toggleSupersetWithNext } from '@/features/templates/helpers';
import { FolderSheet } from '@/features/training/FolderSheet';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { confirm, NumberField, Segmented, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { EmptyState, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

type Draft = Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string };

/** Set types offered in templates (rest-pause and myo-reps are logged live, not planned). */
const TEMPLATE_SET_TYPES: SetType[] = ['warmup', 'normal', 'drop', 'failure', 'amrap'];

function teFor(exerciseId: string): TemplateExercise | null {
  const e = getEffectiveExercise(exerciseId);
  if (!e) return null;
  const repMin = e.prefs?.rep_min ?? e.repMin;
  const repMax = e.prefs?.rep_max ?? e.repMax;
  return {
    id: uuid(),
    exerciseId,
    name: e.name,
    supersetGroup: null,
    repMin,
    repMax,
    targetRir: e.mechanic === 'compound' ? 2 : 1,
    restSec: e.prefs?.rest_sec ?? null,
    loadType: null,
    progression: e.prefs?.progression ?? 'double',
    notes: null,
    alternatives: [],
    sets: [newTemplateSet(), newTemplateSet(), newTemplateSet()],
  };
}

const fmtRest = (v: number) => (v === 0 ? 'None' : `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`);

export default function TemplateEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { c } = useTheme();
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const [missing] = useState(() => !isNew && !getTemplate(id));
  const [t, setT] = useState<Draft>(() => {
    const ex = !isNew ? getTemplate(id) : null;
    return ex ? { ...ex } : { name: '', folderId: null, notes: null, warmupNotes: null, color: null, exercises: [] };
  });
  const [dirty, setDirty] = useState(isNew);
  const [editing, setEditing] = useState<string | null>(null);
  const [openSet, setOpenSet] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [folderSheet, setFolderSheet] = useState(false);
  const folders = useLive(listFolders, [], ['template_folders']);
  const err = validateTemplate(t);
  const names = getExercises(t.exercises.map((e) => e.exerciseId));

  const patch = (p: Partial<Draft>) => {
    setT((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const setExercises = (list: TemplateExercise[]) => patch({ exercises: normalizeSupersets(list) });
  const patchEx = (teId: string, p: Partial<TemplateExercise>) => patch({ exercises: t.exercises.map((e) => (e.id === teId ? { ...e, ...p } : e)) });
  const patchSet = (ex: TemplateExercise, setId: string, p: Partial<TemplateSet>) => patchEx(ex.id, { sets: ex.sets.map((s) => (s.id === setId ? { ...s, ...p } : s)) });

  const save = (thenStart = false) => {
    if (err) return toast(err);
    const savedId = saveTemplate({ ...t, id: isNew ? undefined : id, exercises: t.exercises.map((e) => ({ ...e, name: names.get(e.exerciseId)?.name ?? e.name })) });
    setDirty(false);
    toast('Workout saved · past workouts are unchanged');
    // A new template gets its real URL first, so coming back from the workout lands on it.
    if (isNew) router.replace({ pathname: '/templates/[id]', params: { id: savedId } });
    if (thenStart) startTemplateFlow(savedId);
  };

  const leave = async () => {
    if (dirty && (t.name.trim() || t.exercises.length)) {
      const discard = await confirm({
        title: 'Discard changes?',
        message: isNew ? 'This workout hasn’t been saved yet.' : 'Your edits to this workout haven’t been saved.',
        confirm: 'Discard',
        cancel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/training');
  };

  const addExercises = () =>
    openExercisePicker({
      multi: true,
      title: 'Add to workout',
      onPick: (r) => {
        const items = r.ids.map(teFor).filter((x): x is TemplateExercise => !!x);
        setT((x) => {
          const group = r.superset && items.length > 1 ? Math.max(0, ...x.exercises.map((e) => e.supersetGroup ?? 0)) + 1 : null;
          return { ...x, exercises: normalizeSupersets([...x.exercises, ...items.map((i) => ({ ...i, supersetGroup: group }))]) };
        });
        setDirty(true);
      },
    });

  const current = t.exercises.find((e) => e.id === editing) ?? null;
  const curIndex = current ? t.exercises.indexOf(current) : -1;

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

  return (
    <Screen
      back
      onBack={() => void leave()}
      title={isNew ? 'Build a workout' : 'Edit workout'}
      right={!isNew && <IconButton name="ellipsis-horizontal" label="Workout options" onPress={() => setMenu(true)} />}
      footer={
        <Row gap={space.sm}>
          <Button title={dirty ? 'Save' : 'Saved'} variant="secondary" onPress={() => save()} disabled={!dirty || !!err} style={{ flex: 1 }} />
          <Button title="Start workout" icon="play" onPress={() => (dirty ? save(true) : startTemplateFlow(id))} disabled={!!err || !t.exercises.length} style={{ flex: 1.6 }} />
        </Row>
      }
    >
      <TextField label="Name" value={t.name} onChangeText={(v) => patch({ name: v })} placeholder="e.g. Upper A" maxLength={60} />
      <Stack gap={space.xs}>
        <Row justify="space-between">
          <Text variant="smallStrong" tone="muted">
            Folder
          </Text>
          <Button title="Manage" size="sm" variant="ghost" onPress={() => setFolderSheet(true)} accessibilityLabel="Manage collections" />
        </Row>
        <Row gap={space.sm} wrap>
          <Chip label="None" selected={!t.folderId} onPress={() => patch({ folderId: null })} />
          {folders.map((f) => (
            <Chip key={f.id} label={f.name} selected={t.folderId === f.id} onPress={() => patch({ folderId: f.id })} />
          ))}
          <Chip icon="add" label="New collection" onPress={() => setFolderSheet(true)} />
        </Row>
      </Stack>
      <TextField label="Notes" value={t.notes ?? ''} onChangeText={(v) => patch({ notes: v || null })} multiline placeholder="Focus, intent, cues" />
      <TextField label="Warm-up" value={t.warmupNotes ?? ''} onChangeText={(v) => patch({ warmupNotes: v || null })} multiline placeholder="e.g. 5 min bike, band pull-aparts" />

      <Text variant="h2" accessibilityRole="header" style={{ marginTop: space.sm }}>
        Exercises
      </Text>
      {t.exercises.length === 0 && <EmptyState icon="barbell-outline" title="No exercises" message="Add exercises, then set sets, rep ranges and rest." action="Add exercises" onAction={addExercises} />}
      {t.exercises.map((e, i) => {
        const inSs = e.supersetGroup != null;
        const ssStart = inSs && t.exercises[i - 1]?.supersetGroup !== e.supersetGroup;
        return (
          <Card
            key={e.id}
            padded={space.md}
            style={inSs ? { borderLeftWidth: 3, borderLeftColor: c.accent, marginTop: ssStart ? 0 : -space.xs } : undefined}
            onPress={() => setEditing(e.id)}
            accessibilityLabel={`${names.get(e.exerciseId)?.name ?? e.name}. ${setSummary(e)}. Edit`}
          >
            <Row justify="space-between" align="flex-start">
              <View style={{ flex: 1, gap: 4 }}>
                {ssStart && <Badge label={`Superset ${e.supersetGroup}`} />}
                <Text variant="h3">{names.get(e.exerciseId)?.name ?? e.name}</Text>
                <Text variant="small" tone="muted">
                  {setSummary(e)}
                </Text>
              </View>
              <Row gap={0}>
                <IconButton name="chevron-up" label={`Move ${e.name} up`} onPress={() => setExercises(moveItem(t.exercises, i, -1))} disabled={i === 0} box={36} />
                <IconButton name="chevron-down" label={`Move ${e.name} down`} onPress={() => setExercises(moveItem(t.exercises, i, 1))} disabled={i === t.exercises.length - 1} box={36} />
              </Row>
            </Row>
          </Card>
        );
      })}
      {t.exercises.length > 0 && <Button title="Add exercises" icon="add" variant="tonal" onPress={addExercises} />}
      {err && t.name ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}

      <FolderSheet visible={folderSheet} onClose={() => setFolderSheet(false)} onCreated={(fid) => patch({ folderId: fid })} onDeleted={(fid) => t.folderId === fid && setT((x) => ({ ...x, folderId: null }))} />

      <Sheet visible={menu} onClose={() => setMenu(false)} title="Workout options">
        <View>
          <ListRow
            icon="copy-outline"
            title="Duplicate"
            subtitle={dirty ? 'Duplicates the saved version' : undefined}
            onPress={() => {
              setMenu(false);
              const nid = duplicateTemplate(id);
              if (nid) {
                toast('Duplicated');
                router.replace({ pathname: '/templates/[id]', params: { id: nid } });
              }
            }}
          />
          <ListRow
            icon="people-outline"
            title="Share with friends"
            subtitle="Friends get a copy to import. Target weights stay private."
            onPress={() => {
              setMenu(false);
              router.push({ pathname: '/social/share', params: { kind: 'template', id } });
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

      <Sheet visible={!!current} onClose={() => (setEditing(null), setOpenSet(null))} title={current ? (names.get(current.exerciseId)?.name ?? current.name) : ''} maxHeight={0.92}>
        {current && (
          <Stack gap={space.md}>
            <Row gap={space.md}>
              <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
                <Text variant="smallStrong" tone="muted">
                  Min reps
                </Text>
                <Stepper label="Min reps" value={current.repMin ?? 8} min={1} max={100} onChange={(v) => patchEx(current.id, { repMin: v, repMax: Math.max(v, current.repMax ?? v) })} />
              </Stack>
              <Stack gap={4} style={{ flex: 1, alignItems: 'center' }}>
                <Text variant="smallStrong" tone="muted">
                  Max reps
                </Text>
                <Stepper label="Max reps" value={current.repMax ?? 12} min={1} max={100} onChange={(v) => patchEx(current.id, { repMax: v, repMin: Math.min(v, current.repMin ?? v) })} />
              </Stack>
            </Row>
            <Stepper showLabel label="Target RIR" hint="Reps in reserve: how many more you could do" value={current.targetRir ?? 2} min={0} max={5} step={0.5} onChange={(v) => patchEx(current.id, { targetRir: v })} />
            <Stepper
              showLabel
              label="Rest"
              hint={current.restSec == null ? `Your default (${fmtRest(prefs.default_rest_sec)})` : 'Between working sets'}
              value={current.restSec ?? prefs.default_rest_sec}
              min={0}
              max={900}
              step={15}
              onChange={(v) => patchEx(current.id, { restSec: v })}
              format={fmtRest}
            />
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Progression</Text>
              <Segmented
                size="sm"
                accessibilityLabel="Progression"
                options={[
                  { value: 'double', label: 'Double' },
                  { value: 'linear', label: 'Linear' },
                  { value: 'percentage', label: '% 1RM' },
                  { value: 'manual', label: 'Manual' },
                ]}
                value={(current.progression as 'double') ?? 'double'}
                onChange={(v) => patchEx(current.id, { progression: v })}
              />
              <Text variant="caption" tone="muted">
                {current.progression === 'linear'
                  ? 'Linear: add a little weight each session while you hit the target reps.'
                  : current.progression === 'percentage'
                    ? '% 1RM: targets follow a percentage of your estimated one-rep max.'
                    : current.progression === 'manual'
                      ? 'Manual: no suggestions; targets stay as you set them.'
                      : 'Double: add reps within the range, then add weight when every working set reaches the top with good form. Suggestions are never forced.'}
              </Text>
            </Stack>

            <Stack gap={space.xs}>
              <Row justify="space-between">
                <Text variant="smallStrong">Sets</Text>
                <Text variant="caption" tone="muted">
                  Targets are optional · blank uses the suggestion
                </Text>
              </Row>
              <Row gap={space.sm} style={{ paddingLeft: 52, paddingRight: 44 }}>
                <Text variant="caption" tone="faint" style={{ flex: 1 }}>
                  Reps
                </Text>
                <Text variant="caption" tone="faint" style={{ flex: 1.3 }}>
                  Weight
                </Text>
              </Row>
              {current.sets.map((s, k) => {
                const open = openSet === s.id;
                const working = current.sets.slice(0, k + 1).filter((x) => x.setType !== 'warmup').length;
                const tag = s.setType === 'warmup' ? 'W' : SET_TYPE_LABELS[s.setType].short || String(working);
                return (
                  <View key={s.id} style={{ gap: space.xs }}>
                    <Row gap={space.sm}>
                      <Pressable
                        onPress={() => setOpenSet(open ? null : s.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Set ${k + 1}, ${SET_TYPE_LABELS[s.setType].long}. Change type or move`}
                        aria-expanded={open}
                        style={({ pressed }) => ({
                          width: 44,
                          height: 44,
                          borderRadius: radius.md,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: s.setType === 'normal' ? c.surface2 : c.accentDim,
                          opacity: pressed ? 0.7 : 1,
                        })}
                      >
                        <Text variant="smallStrong" tone={s.setType === 'normal' ? 'default' : 'accent'}>
                          {tag}
                        </Text>
                      </Pressable>
                      <NumberField
                        containerStyle={{ flex: 1 }}
                        value={s.targetReps}
                        onChangeValue={(v) => patchSet(current, s.id, { targetReps: v == null ? null : Math.max(0, Math.round(v)) })}
                        decimals={0}
                        keyboardType="number-pad"
                        placeholder={current.repMin != null ? `${current.repMin}–${current.repMax ?? current.repMin}` : 'reps'}
                        accessibilityLabel={`Set ${k + 1} target reps`}
                      />
                      <NumberField
                        containerStyle={{ flex: 1.3 }}
                        value={s.targetWeightKg == null ? null : Number(trimNumber(fromKg(s.targetWeightKg, u), 2))}
                        onChangeValue={(v) => patchSet(current, s.id, { targetWeightKg: v == null || v < 0 ? null : toKg(v, u) })}
                        decimals={2}
                        suffix={u}
                        placeholder="auto"
                        accessibilityLabel={`Set ${k + 1} target weight in ${u}`}
                      />
                      <IconButton name={open ? 'chevron-up' : 'ellipsis-horizontal'} label={open ? 'Close set options' : `Set ${k + 1} options`} onPress={() => setOpenSet(open ? null : s.id)} size={20} />
                    </Row>
                    {open && (
                      <View style={{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: space.sm, gap: space.sm }}>
                        <Row gap={space.xs} wrap>
                          {TEMPLATE_SET_TYPES.map((st) => (
                            <Chip key={st} label={SET_TYPE_LABELS[st].long} selected={s.setType === st} onPress={() => patchSet(current, s.id, { setType: st })} />
                          ))}
                        </Row>
                        <Row gap={space.xs} wrap>
                          <Button
                            title="Up"
                            icon="arrow-up"
                            size="sm"
                            variant="secondary"
                            disabled={k === 0}
                            onPress={() => patchEx(current.id, { sets: moveItem(current.sets, k, -1) })}
                            accessibilityLabel={`Move set ${k + 1} up`}
                          />
                          <Button
                            title="Down"
                            icon="arrow-down"
                            size="sm"
                            variant="secondary"
                            disabled={k === current.sets.length - 1}
                            onPress={() => patchEx(current.id, { sets: moveItem(current.sets, k, 1) })}
                            accessibilityLabel={`Move set ${k + 1} down`}
                          />
                          <Button title="Duplicate" icon="copy-outline" size="sm" variant="secondary" onPress={() => patchEx(current.id, { sets: duplicateSet(current.sets, s.id) })} />
                          <Button
                            title="Remove"
                            icon="trash-outline"
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              patchEx(current.id, { sets: current.sets.filter((x) => x.id !== s.id) });
                              setOpenSet(null);
                            }}
                            accessibilityLabel={`Remove set ${k + 1}`}
                          />
                        </Row>
                      </View>
                    )}
                  </View>
                );
              })}
              {current.sets.length === 0 && (
                <Text variant="small" tone="muted">
                  No sets yet.
                </Text>
              )}
              <Row gap={space.sm}>
                <Button
                  title="Add set"
                  icon="add"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const last = [...current.sets].reverse().find((x) => x.setType !== 'warmup');
                    patchEx(current.id, { sets: [...current.sets, newTemplateSet(last?.setType ?? 'normal', last?.targetReps ?? null, last?.targetWeightKg ?? null)] });
                  }}
                  style={{ flex: 1 }}
                />
                <Button title="Add warm-up" icon="add" size="sm" variant="ghost" onPress={() => patchEx(current.id, { sets: [newTemplateSet('warmup'), ...current.sets] })} />
              </Row>
            </Stack>
            <TextField label="Notes" value={current.notes ?? ''} onChangeText={(v) => patchEx(current.id, { notes: v || null })} multiline placeholder="Setup, cues, machine settings" />
            <View style={{ marginHorizontal: -space.lg }}>
              {(curIndex < t.exercises.length - 1 || current.supersetGroup != null) && (
                <ListRow
                  icon="link"
                  title={current.supersetGroup != null ? 'Remove from superset' : 'Superset with next'}
                  subtitle={current.supersetGroup == null ? `With ${names.get(t.exercises[curIndex + 1]?.exerciseId ?? '')?.name ?? t.exercises[curIndex + 1]?.name ?? ''}` : undefined}
                  onPress={() => setExercises(toggleSupersetWithNext(t.exercises, curIndex))}
                />
              )}
              <ListRow
                icon="swap-horizontal"
                title="Replace exercise"
                subtitle="Keeps the sets and targets"
                onPress={() => {
                  setEditing(null);
                  openExercisePicker({
                    title: 'Replace exercise',
                    replacing: current.exerciseId,
                    onPick: (r) => r.ids[0] && patchEx(current.id, { exerciseId: r.ids[0], name: getEffectiveExercise(r.ids[0])?.name ?? '' }),
                  });
                }}
              />
              <ListRow
                icon="trash-outline"
                title="Remove from workout"
                destructive
                onPress={() => {
                  const removed = current;
                  const at = curIndex;
                  setExercises(t.exercises.filter((e) => e.id !== removed.id));
                  setEditing(null);
                  toast(`Removed ${names.get(removed.exerciseId)?.name ?? removed.name}`, {
                    label: 'Undo',
                    onPress: () =>
                      setT((x) => {
                        const list = [...x.exercises];
                        list.splice(Math.min(at, list.length), 0, removed);
                        return { ...x, exercises: normalizeSupersets(list) };
                      }),
                  });
                }}
              />
            </View>
            <Row gap={space.xs} justify="center">
              <Icon name="information-circle-outline" size={14} color={c.textFaint} />
              <Text variant="caption" tone="faint">
                Changes apply to future workouts only.
              </Text>
            </Row>
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
