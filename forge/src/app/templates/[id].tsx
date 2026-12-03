import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { uuid } from '@/core/ids';
import { SET_TYPE_LABELS, SET_TYPES, type SetType } from '@/core/types';
import { getEffectiveExercise, getExercises } from '@/db/repos/exercises';
import { deleteTemplate, duplicateTemplate, getTemplate, listFolders, saveFolder, saveTemplate, validateTemplate, type Template, type TemplateExercise, type TemplateSet } from '@/db/repos/templates';
import { openExercisePicker } from '@/features/exercises/picker';
import { startTemplateFlow } from '@/features/workout/start';
import { confirm, Segmented, Sheet, Stepper, TextField, toast } from '@/ui/inputs';
import { useLive } from '@/hooks/useLive';
import { EmptyState, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, Chip, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Draft = Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string };

const newTplSet = (setType: SetType = 'normal', targetReps: number | null = null): TemplateSet => ({
  id: uuid(),
  setType,
  targetReps,
  targetWeightKg: null,
  targetRir: null,
  targetDurationSec: null,
  targetDistanceM: null,
});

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
    sets: [newTplSet(), newTplSet(), newTplSet()],
  };
}

export default function TemplateEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { c } = useTheme();
  const [t, setT] = useState<Draft>(() => {
    const ex = !isNew ? getTemplate(id) : null;
    return ex ? { ...ex } : { name: '', folderId: null, notes: null, warmupNotes: null, color: null, exercises: [] };
  });
  const [dirty, setDirty] = useState(isNew);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const folders = useLive(listFolders, [], ['template_folders']);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const err = validateTemplate(t);
  const names = getExercises(t.exercises.map((e) => e.exerciseId));

  const patch = (p: Partial<Draft>) => {
    setT((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const patchEx = (teId: string, p: Partial<TemplateExercise>) => patch({ exercises: t.exercises.map((e) => (e.id === teId ? { ...e, ...p } : e)) });

  const save = (thenStart = false) => {
    if (err) return toast(err);
    const savedId = saveTemplate({ ...t, id: isNew ? undefined : id, exercises: t.exercises.map((e) => ({ ...e, name: names.get(e.exerciseId)?.name ?? e.name })) });
    setDirty(false);
    toast('Template saved — past workouts are unchanged');
    if (thenStart) startTemplateFlow(savedId);
    else if (isNew) router.replace({ pathname: '/templates/[id]', params: { id: savedId } });
  };

  const addExercises = () =>
    openExercisePicker({
      multi: true,
      title: 'Add to template',
      onPick: (r) => {
        const items = r.ids.map(teFor).filter((x): x is TemplateExercise => !!x);
        const group = r.superset && items.length > 1 ? Math.max(0, ...t.exercises.map((e) => e.supersetGroup ?? 0)) + 1 : null;
        setT((x) => ({ ...x, exercises: [...x.exercises, ...items.map((i) => ({ ...i, supersetGroup: group }))] }));
        setDirty(true);
      },
    });

  const move = (i: number, d: -1 | 1) => {
    const ex = [...t.exercises];
    const j = i + d;
    if (j < 0 || j >= ex.length) return;
    [ex[i], ex[j]] = [ex[j], ex[i]];
    patch({ exercises: ex });
  };

  const current = t.exercises.find((e) => e.id === editing) ?? null;

  return (
    <Screen
      back
      title={isNew ? 'New template' : 'Template'}
      right={!isNew && <IconButton name="ellipsis-horizontal" label="Template options" onPress={() => setMenu(true)} />}
      footer={
        <Row gap={space.sm}>
          <Button title={dirty ? 'Save' : 'Saved'} variant="secondary" onPress={() => save()} disabled={!dirty || !!err} style={{ flex: 1 }} />
          <Button title="Start workout" icon="play" onPress={() => (dirty ? save(true) : startTemplateFlow(id))} disabled={!!err || !t.exercises.length} style={{ flex: 1 }} />
        </Row>
      }
    >
      <TextField label="Name" value={t.name} onChangeText={(v) => patch({ name: v })} placeholder="e.g. Upper A" />
      <Stack gap={space.xs}>
        <Text variant="smallStrong" tone="muted">
          Folder
        </Text>
        <Row gap={space.sm} wrap>
          <Chip label="None" selected={!t.folderId} onPress={() => patch({ folderId: null })} />
          {folders.map((f) => (
            <Chip key={f.id} label={f.name} selected={t.folderId === f.id} onPress={() => patch({ folderId: f.id })} />
          ))}
          <Chip icon="add" label="New folder" onPress={() => setNewFolder('')} />
        </Row>
      </Stack>
      <TextField label="Notes" value={t.notes ?? ''} onChangeText={(v) => patch({ notes: v || null })} multiline placeholder="Focus, intent, cues" />
      <TextField label="Warm-up" value={t.warmupNotes ?? ''} onChangeText={(v) => patch({ warmupNotes: v || null })} multiline placeholder="e.g. 5 min bike, band pull-aparts" />

      {t.exercises.length === 0 && <EmptyState icon="barbell-outline" title="No exercises" message="Add exercises, then set sets, rep ranges and rest." action="Add exercises" onAction={addExercises} />}
      {t.exercises.map((e, i) => (
        <Card key={e.id} padded={space.md} style={e.supersetGroup != null ? { borderLeftWidth: 3, borderLeftColor: c.accent } : undefined} onPress={() => setEditing(e.id)}>
          <Row justify="space-between" align="flex-start">
            <View style={{ flex: 1, gap: 4 }}>
              {e.supersetGroup != null && <Badge label="Superset" />}
              <Text variant="h3">{names.get(e.exerciseId)?.name ?? e.name}</Text>
              <Text variant="small" tone="muted">
                {e.sets.filter((s) => s.setType === 'warmup').length ? `${e.sets.filter((s) => s.setType === 'warmup').length} warm-up + ` : ''}
                {e.sets.filter((s) => s.setType !== 'warmup').length} sets · {e.repMin ?? '?'}–{e.repMax ?? '?'} reps{e.targetRir != null ? ` · ${e.targetRir} RIR` : ''}
                {e.restSec ? ` · ${Math.floor(e.restSec / 60)}:${String(e.restSec % 60).padStart(2, '0')} rest` : ''}
              </Text>
            </View>
            <Row gap={0}>
              <IconButton name="chevron-up" label="Move up" onPress={() => move(i, -1)} disabled={i === 0} box={36} />
              <IconButton name="chevron-down" label="Move down" onPress={() => move(i, 1)} disabled={i === t.exercises.length - 1} box={36} />
            </Row>
          </Row>
        </Card>
      ))}
      {t.exercises.length > 0 && <Button title="Add exercises" icon="add" variant="tonal" onPress={addExercises} />}
      {err && t.name ? (
        <Text variant="small" tone="warning">
          {err}
        </Text>
      ) : null}

      <Sheet
        visible={newFolder != null}
        onClose={() => setNewFolder(null)}
        title="New folder"
        footer={
          <Button
            title="Create"
            full
            disabled={!newFolder?.trim()}
            onPress={() => {
              const id = saveFolder(newFolder!.trim().slice(0, 40));
              patch({ folderId: id });
              setNewFolder(null);
            }}
          />
        }
      >
        <TextField label="Name" placeholder="e.g. Hypertrophy block" value={newFolder ?? ''} onChangeText={setNewFolder} autoFocus maxLength={40} />
      </Sheet>
      <Sheet visible={menu} onClose={() => setMenu(false)} title="Template options">
        <View>
          <ListRow
            icon="copy-outline"
            title="Duplicate"
            onPress={() => {
              setMenu(false);
              const nid = duplicateTemplate(id);
              if (nid) router.replace({ pathname: '/templates/[id]', params: { id: nid } });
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
            title="Delete template"
            subtitle="Workouts you already logged from it are kept."
            destructive
            onPress={async () => {
              setMenu(false);
              if (!(await confirm({ title: 'Delete template?', message: 'Past workouts are not affected.', confirm: 'Delete', destructive: true }))) return;
              deleteTemplate(id);
              router.back();
            }}
          />
        </View>
      </Sheet>

      <Sheet visible={!!current} onClose={() => setEditing(null)} title={current ? (names.get(current.exerciseId)?.name ?? current.name) : ''}>
        {current && (
          <Stack gap={space.md}>
            <Row gap={space.sm}>
              <View style={{ flex: 1 }}>
                <Stepper label="Min reps" value={current.repMin ?? 8} min={1} max={100} onChange={(v) => patchEx(current.id, { repMin: v })} />
              </View>
              <View style={{ flex: 1 }}>
                <Stepper label="Max reps" value={current.repMax ?? 12} min={1} max={100} onChange={(v) => patchEx(current.id, { repMax: v })} />
              </View>
            </Row>
            <Stepper label="Target RIR (reps in reserve)" value={current.targetRir ?? 2} min={0} max={5} step={0.5} onChange={(v) => patchEx(current.id, { targetRir: v })} />
            <Stepper
              label="Rest"
              value={current.restSec ?? 120}
              min={0}
              max={900}
              step={15}
              onChange={(v) => patchEx(current.id, { restSec: v })}
              format={(v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`}
            />
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Progression</Text>
              <Segmented
                size="sm"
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
                Double: add reps within the range, then add weight when every working set reaches the top with good form. Suggestions are never forced.
              </Text>
            </Stack>
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Sets</Text>
              {current.sets.map((s, k) => (
                <Row key={s.id} gap={space.xs}>
                  <Text variant="smallStrong" style={{ width: 22 }}>
                    {k + 1}
                  </Text>
                  <Row gap={4} wrap style={{ flex: 1 }}>
                    {SET_TYPES.filter((x) => ['warmup', 'normal', 'drop', 'failure', 'amrap'].includes(x)).map((st) => (
                      <Chip key={st} label={SET_TYPE_LABELS[st].long} selected={s.setType === st} onPress={() => patchEx(current.id, { sets: current.sets.map((x) => (x.id === s.id ? { ...x, setType: st } : x)) })} />
                    ))}
                  </Row>
                  <IconButton name="remove-circle-outline" label="Remove set" onPress={() => patchEx(current.id, { sets: current.sets.filter((x) => x.id !== s.id) })} box={36} />
                </Row>
              ))}
              <Row gap={space.sm}>
                <Button title="Add set" icon="add" size="sm" variant="secondary" onPress={() => patchEx(current.id, { sets: [...current.sets, newTplSet()] })} style={{ flex: 1 }} />
                <Button title="Add warm-up" size="sm" variant="ghost" onPress={() => patchEx(current.id, { sets: [newTplSet('warmup'), ...current.sets] })} />
              </Row>
            </Stack>
            <TextField label="Notes" value={current.notes ?? ''} onChangeText={(v) => patchEx(current.id, { notes: v || null })} multiline />
            <View>
              {t.exercises.indexOf(current) < t.exercises.length - 1 && (
                <ListRow
                  icon="link"
                  title={current.supersetGroup != null ? 'Remove from superset' : 'Superset with next'}
                  onPress={() => {
                    const i = t.exercises.indexOf(current);
                    const g = current.supersetGroup ?? Math.max(0, ...t.exercises.map((e) => e.supersetGroup ?? 0)) + 1;
                    patch({ exercises: t.exercises.map((e, k) => (current.supersetGroup != null ? (e.id === current.id ? { ...e, supersetGroup: null } : e) : k === i || k === i + 1 ? { ...e, supersetGroup: g } : e)) });
                  }}
                />
              )}
              <ListRow
                icon="swap-horizontal"
                title="Replace exercise"
                onPress={() => {
                  setEditing(null);
                  openExercisePicker({
                    title: 'Replace exercise',
                    replacing: current.exerciseId,
                    onPick: (r) => r.ids[0] && patchEx(current.id, { exerciseId: r.ids[0], name: getEffectiveExercise(r.ids[0])?.name ?? '' }),
                  });
                }}
              />
              <ListRow icon="trash-outline" title="Remove from template" destructive onPress={() => (patch({ exercises: t.exercises.filter((e) => e.id !== current.id) }), setEditing(null))} />
            </View>
          </Stack>
        )}
      </Sheet>
    </Screen>
  );
}
