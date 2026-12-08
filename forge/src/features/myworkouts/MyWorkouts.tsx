/**
 * "My workouts" on the Training tab: saved workouts as cards (favourites first), filtered or
 * grouped by workout collection, with start, edit, duplicate, favourite, preview, move to
 * collection and share.
 */
import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';

import { duplicateTemplate, listFolders, moveTemplateToFolder, setTemplateFavorite } from '@/db/repos/templates';
import { FolderSheet } from '@/features/training/FolderSheet';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { InfoButton, TitleWithInfo } from '@/ui/components';
import { OptionList, Sheet, toast } from '@/ui/inputs';
import { Columns, EmptyState, ListRow, TextAction } from '@/ui/layout';
import { Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { listMyWorkouts, MY_WORKOUT_TABLES, type MyWorkout } from './data';
import { collectionChips, filterWorkouts, groupWorkouts, validFilter, type CollectionFilter } from './model';
import { WorkoutCard, type WorkoutCardActions } from './WorkoutCard';

const newWorkout = () => router.push({ pathname: '/templates/[id]', params: { id: 'new' } });

/** Opens the next sheet once the current one has closed (native modals can't overlap). */
const afterSheet = (fn: () => void) => (Platform.OS === 'web' ? fn() : setTimeout(fn, 350));

/** `header={false}` leaves out the title row and intro (the My workouts screen has its own title). */
export function MyWorkouts({ cols, wrapChips, header = true }: { cols: number; wrapChips?: boolean; header?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const today = useToday();
  const list = useLive(() => listMyWorkouts(prefs.default_rest_sec), [prefs.default_rest_sec], MY_WORKOUT_TABLES);
  const folders = useLive(listFolders, [], ['template_folders']);
  const [chosen, setFilter] = useState<CollectionFilter>('all');
  const filter = validFilter(chosen, list, folders);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<MyWorkout | null>(null);
  const [moving, setMoving] = useState<MyWorkout | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [folderSheet, setFolderSheet] = useState(false);
  const [moveAfterCreate, setMoveAfterCreate] = useState<MyWorkout | null>(null);
  const folderName = (id: string | null) => (id ? (folders.find((f) => f.id === id)?.name ?? null) : null);

  const actions = useMemo<WorkoutCardActions>(
    () => ({
      onStart: (w) => startTemplateFlow(w.id),
      onEdit: (w) => router.push({ pathname: '/templates/[id]', params: { id: w.id } }),
      onDuplicate: (w) => {
        const nid = duplicateTemplate(w.id);
        if (nid) toast(`Duplicated as “${w.name} (copy)”`, { label: 'Edit', onPress: () => router.push({ pathname: '/templates/[id]', params: { id: nid } }) });
      },
      onFavorite: (w) => {
        setTemplateFavorite(w.id, !w.favorite);
        toast(w.favorite ? `Removed “${w.name}” from favourites` : `Added “${w.name}” to favourites`);
      },
      onMore: setMenu,
    }),
    [],
  );

  const grid = (items: MyWorkout[], showCollection: boolean) => (
    <Columns cols={cols} gap={space.md}>
      {items.map((w) => (
        <WorkoutCard key={w.id} w={w} today={today} collection={showCollection ? folderName(w.folder_id) : null} actions={actions} />
      ))}
    </Columns>
  );

  const chips = collectionChips(list, folders);
  const showChips = list.length > 0 && (chips.length > 1 || folders.length > 0);
  const chipRow = (
    <>
      {chips.map((ch) => (
        <Chip
          key={ch.key}
          label={ch.key === 'all' ? `All · ${ch.count}` : `${ch.label} · ${ch.count}`}
          icon={ch.key === 'favorites' ? 'star' : ch.key.startsWith('folder:') ? 'folder-outline' : undefined}
          selected={filter === ch.key}
          onPress={() => setFilter(ch.key)}
          accessibilityLabel={`${ch.label}, ${ch.count} workout${ch.count === 1 ? '' : 's'}`}
        />
      ))}
      <Chip label={folders.length ? 'Collections' : 'New collection'} icon={folders.length ? 'options-outline' : 'add'} onPress={() => setFolderSheet(true)} accessibilityLabel="Manage workout collections" />
      <InfoButton topic="training_collections" size={18} label="About workout collections" />
    </>
  );

  let body: ReactNode;
  if (!list.length)
    body = (
      <EmptyState
        icon="barbell-outline"
        title="No saved workouts yet"
        message="Build a workout once and start it in a tap. You can also save any finished workout for later from your workout history."
        action="Build a workout"
        onAction={newWorkout}
      />
    );
  else if (filter === 'all') {
    const groups = groupWorkouts(list, folders);
    body = (
      <Stack gap={space.lg}>
        {groups.map((g) => {
          const isClosed = !!closed[g.key];
          return (
            <Stack key={g.key} gap={space.sm}>
              {g.title && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${g.title}, ${g.list.length} workout${g.list.length === 1 ? '' : 's'}`}
                  aria-expanded={!isClosed}
                  onPress={() => setClosed((x) => ({ ...x, [g.key]: !x[g.key] }))}
                  style={({ pressed }) => ({ minHeight: touch.min, justifyContent: 'center', opacity: pressed ? 0.7 : 1, alignSelf: 'flex-start', paddingRight: space.md })}
                  {...insetFocus}
                >
                  <Row gap={6}>
                    <Icon name={isClosed ? 'chevron-forward' : 'chevron-down'} size={16} color={c.textMuted} />
                    <Icon name={g.key === 'favorites' ? 'star' : g.folderId ? 'folder-outline' : 'albums-outline'} size={15} color={g.key === 'favorites' ? c.gold : c.textMuted} />
                    <Text variant="smallStrong" tone="muted">
                      {g.title} · {g.list.length}
                    </Text>
                  </Row>
                </Pressable>
              )}
              {!isClosed && grid(g.list, g.key === 'favorites')}
            </Stack>
          );
        })}
      </Stack>
    );
  } else {
    const items = filterWorkouts(list, filter, folders);
    body = items.length ? (
      grid(items, filter === 'favorites')
    ) : (
      <EmptyState compact icon="folder-open-outline" title="Nothing in this collection yet" message="Use “Move to collection” in a workout’s menu (•••) to add it here." />
    );
  }

  return (
    <Stack gap={space.sm}>
      {header && (
        <Row justify="space-between" style={{ paddingHorizontal: 2 }}>
          <TitleWithInfo title="My workouts" />
          <TextAction label="New" onPress={newWorkout} accessibilityLabel="New · My workouts" />
        </Row>
      )}
      {header && list.length > 0 && (
        <Text variant="small" tone="muted" style={{ paddingHorizontal: 2, marginTop: -6 }}>
          Saved workouts you can start any time, on their own or as part of a training plan.
        </Text>
      )}
      {showChips &&
        (wrapChips ? (
          <Row gap={space.xs} wrap style={{ paddingVertical: 4 }}>
            {chipRow}
          </Row>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -space.lg }}
            contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.xs, paddingVertical: 4, alignItems: 'center' }}
          >
            {chipRow}
          </ScrollView>
        ))}
      {body}

      {/* Workout menu */}
      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.name}>
        {menu && (
          <View>
            <ListRow icon="eye-outline" title="Preview" subtitle="Exercises, sets and targets" onPress={() => (setMenu(null), afterSheet(() => setPreview(menu.id)))} />
            <ListRow icon="create-outline" title="Edit workout" onPress={() => (setMenu(null), actions.onEdit(menu))} />
            <ListRow icon="copy-outline" title="Duplicate" onPress={() => (setMenu(null), actions.onDuplicate(menu))} />
            <ListRow
              icon="folder-outline"
              title="Move to collection"
              subtitle={folderName(menu.folder_id) ? `In “${folderName(menu.folder_id)}”` : 'Not in a collection'}
              onPress={() => (setMenu(null), afterSheet(() => setMoving(menu)))}
            />
            <ListRow
              icon="people-outline"
              title="Share with friends"
              subtitle="Friends get a copy to import. Target weights stay private."
              onPress={() => (setMenu(null), router.push({ pathname: '/social/share', params: { kind: 'template', id: menu.id } }))}
            />
          </View>
        )}
      </Sheet>

      {/* Move to collection */}
      <Sheet
        visible={!!moving}
        onClose={() => setMoving(null)}
        title="Move to collection"
        footer={
          moving && (
            <Button
              title="New collection"
              icon="add"
              variant="secondary"
              onPress={() => {
                const w = moving;
                setMoving(null);
                setMoveAfterCreate(w);
                afterSheet(() => setFolderSheet(true));
              }}
            />
          )
        }
      >
        {moving && (
          <OptionList
            options={[
              { value: '', label: 'No collection', icon: 'albums-outline' as const },
              ...folders.map((f) => {
                const n = list.filter((w) => w.folder_id === f.id).length;
                return { value: f.id, label: f.name, hint: `${n} workout${n === 1 ? '' : 's'}`, icon: 'folder-outline' as const };
              }),
            ]}
            value={moving.folder_id && folders.some((f) => f.id === moving.folder_id) ? moving.folder_id : ''}
            onChange={(v) => {
              moveTemplateToFolder(moving.id, v || null);
              toast(v ? `Moved to “${folderName(v)}”` : 'Removed from its collection');
              setMoving(null);
            }}
          />
        )}
      </Sheet>

      <FolderSheet
        visible={folderSheet}
        onClose={() => {
          setFolderSheet(false);
          setMoveAfterCreate(null);
        }}
        onCreated={(fid) => {
          if (!moveAfterCreate) return;
          moveTemplateToFolder(moveAfterCreate.id, fid);
          toast(`Moved “${moveAfterCreate.name}” to the new collection`);
          setMoveAfterCreate(null);
          setFolderSheet(false);
        }}
        onDeleted={(fid) => filter === `folder:${fid}` && setFilter('all')}
      />
      <WorkoutPreviewSheet templateId={preview} visible={!!preview} onClose={() => setPreview(null)} />
    </Stack>
  );
}
