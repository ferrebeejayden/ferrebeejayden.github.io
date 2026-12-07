import { useState } from 'react';
import { View } from 'react-native';

import { deleteFolder, listFolders, listTemplates, saveFolder } from '@/db/repos/templates';
import { useLive } from '@/hooks/useLive';
import { confirm, Sheet, TextField, toast } from '@/ui/inputs';
import { Button, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

/** Create, rename and delete workout collections. Deleting a collection keeps its workouts. */
export function FolderSheet({ visible, onClose, onCreated, onDeleted }: { visible: boolean; onClose: () => void; onCreated?: (id: string) => void; onDeleted?: (id: string) => void }) {
  const folders = useLive(listFolders, [], ['template_folders']);
  const templates = useLive(listTemplates, [], ['workout_templates']);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const create = () => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    if (folders.some((f) => f.name.toLowerCase() === n.toLowerCase())) return toast('A collection with that name already exists');
    const id = saveFolder(n);
    setName('');
    onCreated?.(id);
    toast(`Collection “${n}” created`);
  };
  return (
    <Sheet visible={visible} onClose={() => (setRenaming(null), onClose())} title="Workout collections">
      <Stack gap={space.sm}>
        <Row gap={space.sm} align="flex-end">
          <TextField containerStyle={{ flex: 1 }} label="New collection" placeholder="e.g. Hypertrophy block" value={name} onChangeText={setName} maxLength={40} onSubmitEditing={create} returnKeyType="done" />
          <Button title="Create" disabled={!name.trim()} onPress={create} />
        </Row>
        {folders.length === 0 && (
          <Text variant="small" tone="muted">
            No collections yet. Collections group your saved workouts on the Training tab, for example by training block or gym.
          </Text>
        )}
        {folders.map((f) => {
          const count = templates.filter((t) => t.folder_id === f.id).length;
          return renaming?.id === f.id ? (
            <Row key={f.id} gap={space.sm} align="flex-end">
              <TextField containerStyle={{ flex: 1 }} label="Rename" value={renaming.name} onChangeText={(v) => setRenaming({ id: f.id, name: v })} maxLength={40} autoFocus />
              <Button
                title="Save"
                disabled={!renaming.name.trim()}
                onPress={() => {
                  saveFolder(renaming.name.trim().slice(0, 40), f.id);
                  setRenaming(null);
                }}
              />
            </Row>
          ) : (
            <Row key={f.id} gap={space.xs} style={{ minHeight: 48 }}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{f.name}</Text>
                <Text variant="caption" tone="muted">
                  {count} workout{count === 1 ? '' : 's'}
                </Text>
              </View>
              <IconButton name="create-outline" label={`Rename ${f.name}`} onPress={() => setRenaming({ id: f.id, name: f.name })} />
              <IconButton
                name="trash-outline"
                label={`Delete ${f.name}`}
                onPress={async () => {
                  if (
                    !(await confirm({
                      title: `Delete “${f.name}”?`,
                      message: count ? `Its ${count} workout${count === 1 ? '' : 's'} move to “No collection”. No workouts are deleted.` : undefined,
                      confirm: 'Delete collection',
                      destructive: true,
                    }))
                  )
                    return;
                  deleteFolder(f.id);
                  onDeleted?.(f.id);
                }}
              />
            </Row>
          );
        })}
      </Stack>
    </Sheet>
  );
}
