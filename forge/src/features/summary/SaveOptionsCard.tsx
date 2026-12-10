/**
 * "Use this workout again" options on the summary: save it for later in one tap, create a new
 * saved workout (name, collection, favourite), or update an existing saved workout's targets.
 * Every option writes saved workouts only; the finished workout in history is never touched.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { listFolders } from '@/db/repos/templates';
import { haptic } from '@/services/haptics';
import { InfoButton } from '@/ui/components';
import { OptionList, Sheet, SwitchRow, TextField, toast } from '@/ui/inputs';
import { Group, ListRow } from '@/ui/layout';
import { Badge, Button, Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { createWorkoutFromSession, listUpdateTargets, previewWorkoutUpdate, updateWorkoutFromSession, type UpdateTarget } from './saveOptions';

const openWorkout = (id: string) => router.push({ pathname: '/templates/[id]', params: { id } });

export function SaveOptionsCard({ sessionId, sessionName, sourceTemplateId }: { sessionId: string; sessionName: string; sourceTemplateId: string | null }) {
  const { c } = useTheme();
  const [saved, setSaved] = useState<{ id: string; verb: 'Saved' | 'Updated'; name: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);

  const quickSave = () => {
    const name = sourceTemplateId ? `${sessionName} (as done)` : sessionName;
    const id = createWorkoutFromSession(sessionId, { name });
    if (!id) return toast('Nothing to save: no exercises were completed.');
    setSaved({ id, verb: 'Saved', name });
    toast('Saved to My workouts', { label: 'Open', onPress: () => openWorkout(id) });
  };

  return (
    <Card style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <Stack gap={2} style={{ flex: 1 }}>
          <Text variant="h3">Use this workout again</Text>
          <Text variant="small" tone="muted">
            Saved workouts only change here. Your workout history stays exactly as logged.
          </Text>
        </Stack>
        <InfoButton topic="summary_update_workout" />
      </Row>
      {saved && (
        <Row gap={space.sm}>
          <Icon name="checkmark-circle" size={18} color={c.success} />
          <Text variant="smallStrong" style={{ flex: 1 }} numberOfLines={2}>
            {saved.verb} “{saved.name}” in My workouts
          </Text>
          <Button title="Open" size="sm" variant="tonal" onPress={() => openWorkout(saved.id)} />
        </Row>
      )}
      <Group>
        <ListRow icon="bookmark-outline" title="Save workout for later" subtitle="Adds it to My workouts with today’s exercises and sets" onPress={quickSave} />
        <ListRow icon="add-circle-outline" title="Create workout" subtitle="Choose a name, collection and favourite" onPress={() => setCreateOpen(true)} />
        <ListRow icon="sync-outline" title="Update a saved workout" subtitle="Copy today’s targets into one of My workouts" onPress={() => setUpdateOpen(true)} />
      </Group>
      <CreateWorkoutSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        sessionId={sessionId}
        defaultName={sessionName}
        onDone={(id, name) => {
          setSaved({ id, verb: 'Saved', name });
          toast('Created in My workouts', { label: 'Open', onPress: () => openWorkout(id) });
        }}
      />
      <UpdateWorkoutSheet
        visible={updateOpen}
        onClose={() => setUpdateOpen(false)}
        sessionId={sessionId}
        onDone={(id, name) => {
          setSaved({ id, verb: 'Updated', name });
          toast(`Updated “${name}”`, { label: 'Open', onPress: () => openWorkout(id) });
        }}
      />
    </Card>
  );
}

function CreateWorkoutSheet({ visible, onClose, sessionId, defaultName, onDone }: { visible: boolean; onClose: () => void; sessionId: string; defaultName: string; onDone: (id: string, name: string) => void }) {
  const [name, setName] = useState(defaultName);
  const [folder, setFolder] = useState<string>('');
  const [favorite, setFavorite] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setName(defaultName);
    setFolder('');
    setFavorite(false);
  }, [visible, defaultName]);
  const folders = useMemo(() => (visible ? listFolders() : []), [visible]);
  const create = () => {
    const n = name.trim() || defaultName;
    const id = createWorkoutFromSession(sessionId, { name: n, folderId: folder || null, favorite });
    if (!id) return toast('Nothing to save: no exercises were completed.');
    haptic('success');
    onClose();
    onDone(id, n);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Create workout" footer={<Button title="Create workout" icon="add" onPress={create} full />}>
      <Stack gap={space.md}>
        <TextField label="Name" value={name} onChangeText={setName} maxLength={80} placeholder={defaultName} returnKeyType="done" />
        {folders.length > 0 && (
          <Stack gap={space.xs}>
            <Text variant="smallStrong" tone="muted">
              Workout collection
            </Text>
            <OptionList options={[{ value: '', label: 'No collection' }, ...folders.map((f) => ({ value: f.id, label: f.name, icon: 'folder-open-outline' as const }))]} value={folder} onChange={setFolder} />
          </Stack>
        )}
        <SwitchRow label="Add to favourites" icon="star-outline" value={favorite} onChange={setFavorite} />
        <Text variant="small" tone="muted">
          Copies the exercises, sets, weights and reps you completed. Warm-ups are kept as warm-ups. Notes from today aren’t copied.
        </Text>
      </Stack>
    </Sheet>
  );
}

function UpdateWorkoutSheet({ visible, onClose, sessionId, onDone }: { visible: boolean; onClose: () => void; sessionId: string; onDone: (id: string, name: string) => void }) {
  const { c } = useTheme();
  const targets = useMemo<UpdateTarget[]>(() => (visible ? listUpdateTargets(sessionId) : []), [visible, sessionId]);
  const [picked, setPicked] = useState<string | null>(null);
  const [removeSkipped, setRemoveSkipped] = useState(false);
  const target = targets.find((t) => t.id === picked) ?? null;
  const preview = useMemo(() => (picked ? previewWorkoutUpdate(picked, sessionId, { keepSkipped: !removeSkipped }) : null), [picked, sessionId, removeSkipped]);
  const close = () => {
    setPicked(null);
    setRemoveSkipped(false);
    onClose();
  };
  const apply = () => {
    if (!target) return;
    if (!updateWorkoutFromSession(target.id, sessionId, { keepSkipped: !removeSkipped })) return toast('Could not update that workout.');
    haptic('success');
    close();
    onDone(target.id, target.name);
  };
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={target ? `Update “${target.name}”` : 'Update a saved workout'}
      footer={
        target ? (
          <Row gap={space.sm}>
            <Button title="Back" variant="secondary" onPress={() => setPicked(null)} />
            <Button title="Update workout" icon="sync-outline" onPress={apply} style={{ flex: 1 }} />
          </Row>
        ) : undefined
      }
    >
      {!target ? (
        targets.length ? (
          <Stack gap={space.sm}>
            <Text variant="small" tone="muted">
              Pick the saved workout to update. Its targets become what you did today.
            </Text>
            {targets.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityLabel={`${t.name}${t.isSource ? ', started from this workout' : ''}, ${Math.round(t.overlap * 100)} percent of today’s exercises`}
                onPress={() => setPicked(t.id)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 56, borderRadius: radius.lg, backgroundColor: c.surface2, opacity: pressed ? 0.85 : 1 })}
              >
                <Icon name="barbell-outline" size={20} color={c.textMuted} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row gap={space.xs} wrap>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {t.name}
                    </Text>
                    {t.isSource && <Badge label="Started from" tone="accent" />}
                  </Row>
                  <Text variant="caption" tone="muted">
                    {t.overlap > 0 ? `${Math.round(t.overlap * 100)}% of today’s exercises` : 'No exercises in common'}
                    {t.folderName ? ` · ${t.folderName}` : ''}
                  </Text>
                </View>
                <Icon name="chevron-forward" size={18} color={c.textFaint} />
              </Pressable>
            ))}
          </Stack>
        ) : (
          <Text variant="small" tone="muted">
            You don’t have any saved workouts yet. Use “Save workout for later” or “Create workout” instead.
          </Text>
        )
      ) : (
        preview && (
          <Stack gap={space.md}>
            <PreviewList icon="sync-outline" title="Targets updated" items={preview.updated} />
            <PreviewList icon="swap-horizontal" title="Swapped in their place" items={preview.swapped} />
            <PreviewList icon="add-circle-outline" title="Exercises added" items={preview.added} />
            <PreviewList icon={removeSkipped ? 'remove-circle-outline' : 'pause-circle-outline'} title={removeSkipped ? 'Removed (not done today)' : 'Kept as they are (not done today)'} items={preview.skipped} />
            {preview.skipped.length > 0 && (
              <SwitchRow label="Remove exercises I skipped" value={removeSkipped} onChange={setRemoveSkipped} hint="Off keeps them in the saved workout, unchanged." />
            )}
            <Text variant="small" tone="muted">
              Sets in the saved workout: {preview.setsBefore} → {preview.setsAfter}. Rest times, rep ranges and exercise notes stay. Your workout history isn’t changed.
            </Text>
          </Stack>
        )
      )}
    </Sheet>
  );
}

function PreviewList({ icon, title, items }: { icon: 'sync-outline' | 'add-circle-outline' | 'remove-circle-outline' | 'pause-circle-outline' | 'swap-horizontal'; title: string; items: string[] }) {
  const { c } = useTheme();
  if (!items.length) return null;
  return (
    <Stack gap={4}>
      <Row gap={space.xs}>
        <Icon name={icon} size={16} color={c.textMuted} />
        <Text variant="smallStrong">
          {title} ({items.length})
        </Text>
      </Row>
      <Text variant="small" tone="muted">
        {items.join(', ')}
      </Text>
    </Stack>
  );
}
