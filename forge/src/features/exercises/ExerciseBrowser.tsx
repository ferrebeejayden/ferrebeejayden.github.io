import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, TextInput, View } from 'react-native';

import { EQUIPMENT, EQUIPMENT_LABELS, MUSCLE_GROUPS, MUSCLE_LABELS, type EquipmentType, type MuscleId } from '@/core/types';
import { alternativesFor, exerciseIndex, searchExercises, toggleFavorite, type ExerciseFilter, type ExerciseIndexItem } from '@/db/repos/exercises';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { Segmented, Sheet, SwitchRow } from '@/ui/inputs';
import { EmptyState } from '@/ui/layout';
import { Badge, Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

/** Filter chips meet the 44 pt minimum touch target. */
const CHIP = { minHeight: touch.min } as const;

export interface ExerciseBrowserProps {
  /** Selection mode: tap toggles selection instead of opening. */
  selectable?: boolean;
  multi?: boolean;
  selected?: string[];
  onToggle?: (id: string) => void;
  onOpen?: (id: string) => void;
  replacing?: string | null;
  header?: React.ReactNode;
  footerPad?: number;
  /** Pre-select a muscle filter (e.g. tapped on a muscle map). */
  initialMuscle?: MuscleId | null;
}

const GROUPS = Object.keys(MUSCLE_GROUPS) as (keyof typeof MUSCLE_GROUPS)[];

const NONE: string[] = [];

export function ExerciseBrowser({ selectable, multi, selected = NONE, onToggle, onOpen, replacing, header, footerPad = 120, initialMuscle }: ExerciseBrowserProps) {
  const { c } = useTheme();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<keyof typeof MUSCLE_GROUPS | null>(() =>
    initialMuscle ? ((Object.keys(MUSCLE_GROUPS) as (keyof typeof MUSCLE_GROUPS)[]).find((g) => (MUSCLE_GROUPS[g] as readonly MuscleId[]).includes(initialMuscle)) ?? null) : null,
  );
  const [muscle, setMuscle] = useState<MuscleId | null>(initialMuscle ?? null);
  const [equipment, setEquipment] = useState<EquipmentType[]>([]);
  const [scope, setScope] = useState<'all' | 'favorites' | 'custom'>('all');
  const [sort, setSort] = useState<NonNullable<ExerciseFilter['sort']>>('relevance');
  const [filters, setFilters] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const list = useRef<FlatList<ExerciseIndexItem>>(null);
  // The text field updates immediately; ranking runs on the deferred value so typing never waits for the list.
  const search = useDeferredValue(query.trim());

  const index = useLive(() => exerciseIndex({ includeArchived: showArchived }), [showArchived], ['exercises', 'exercise_favorites', 'exercise_logs']);
  const results = useMemo(
    () =>
      searchExercises(
        {
          query: search,
          muscles: muscle ? [muscle] : group ? [...MUSCLE_GROUPS[group]] : undefined,
          equipment: equipment.length ? equipment : undefined,
          favoritesOnly: scope === 'favorites',
          customOnly: scope === 'custom',
          includeArchived: showArchived,
          sort: search ? 'relevance' : sort === 'relevance' ? 'frequent' : sort,
        },
        index,
      ),
    [index, search, group, muscle, equipment, scope, sort, showArchived],
  );
  // New results start at the top instead of wherever the previous list was scrolled to.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [search, group, muscle, equipment, scope, sort, showArchived]);
  const alternatives = useMemo(() => (replacing && !search ? alternativesFor(replacing, 8).map((e) => e.id) : []), [replacing, search]);
  const altItems = useMemo(() => {
    const m = new Map(index.map((i) => [i.id, i]));
    return alternatives.map((id) => m.get(id)).filter((x): x is ExerciseIndexItem => !!x);
  }, [alternatives, index]);
  const recent = useMemo(
    () =>
      !search && !group && !muscle && !equipment.length && scope === 'all' && !showArchived
        ? index
            .filter((i) => i.lastUsed && !i.archived)
            .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0))
            .slice(0, 6)
        : [],
    [index, search, group, muscle, equipment, scope, showArchived],
  );

  const activeFilters = equipment.length + (scope !== 'all' ? 1 : 0) + (sort !== 'relevance' ? 1 : 0) + (showArchived ? 1 : 0);

  const press = (id: string) => (selectable ? onToggle?.(id) : onOpen?.(id));
  const longPress = (id: string) => onOpen?.(id);
  const renderItem = ({ item }: { item: ExerciseIndexItem }) => <ExerciseRow item={item} sel={selected.includes(item.id)} selectable={selectable} multi={multi} onPress={press} onLongPress={longPress} />;

  const head = (
    <Stack gap={space.sm} style={{ paddingBottom: space.sm }}>
      {header}
      <Row gap={space.sm}>
        <Row gap={space.xs} style={{ flex: 1, height: 44, borderRadius: radius.lg, backgroundColor: c.surface2, paddingHorizontal: space.md }}>
          <Icon name="search" size={18} color={c.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${index.length} exercises`}
            placeholderTextColor={c.textFaint}
            // Fill the 44 pt bar so a tap anywhere on it focuses the field.
            style={{ flex: 1, alignSelf: 'stretch', minWidth: 0, color: c.text, fontSize: 16 }}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search exercises"
          />
          {!!query && (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={{ width: touch.min, height: touch.min, marginRight: -space.md, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="close-circle" size={18} color={c.textFaint} />
            </Pressable>
          )}
        </Row>
        <Pressable
          onPress={() => setFilters(true)}
          accessibilityRole="button"
          accessibilityLabel={`Filters${activeFilters ? `, ${activeFilters} active` : ''}`}
          style={{ width: 44, height: 44, borderRadius: radius.lg, backgroundColor: activeFilters ? c.accentDim : c.surface2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="options-outline" size={20} color={activeFilters ? c.accent : c.text} />
        </Pressable>
      </Row>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={[null, ...GROUPS]}
        keyExtractor={(g) => g ?? 'all'}
        contentContainerStyle={{ gap: space.xs }}
        renderItem={({ item: g }) => <Chip label={g ?? 'All'} selected={group === g && !muscle} onPress={() => (setGroup(g), setMuscle(null))} style={CHIP} />}
      />
      {group && (
        <Row gap={space.xs} wrap>
          {MUSCLE_GROUPS[group].map((m) => (
            <Chip key={m} label={MUSCLE_LABELS[m]} selected={muscle === m} onPress={() => setMuscle(muscle === m ? null : m)} style={CHIP} />
          ))}
        </Row>
      )}
      {altItems.length > 0 && (
        <Stack gap={2}>
          <Text variant="overline" tone="muted">
            Suggested alternatives
          </Text>
          {altItems.map((it) => (
            <View key={it.id}>{renderItem({ item: it })}</View>
          ))}
        </Stack>
      )}
      {recent.length > 0 && (
        <Stack gap={2}>
          <Text variant="overline" tone="muted">
            Recent
          </Text>
          {recent.map((it) => (
            <View key={it.id}>{renderItem({ item: it })}</View>
          ))}
        </Stack>
      )}
      <Text variant="overline" tone="muted">
        {search || group || equipment.length || scope !== 'all' || showArchived ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'All exercises'}
      </Text>
    </Stack>
  );

  return (
    <>
      <FlatList
        ref={list}
        data={results}
        keyExtractor={(i) => i.id}
        renderItem={renderItem}
        ListHeaderComponent={head}
        ListEmptyComponent={<EmptyState icon="search-outline" title="No exercises found" message="Try a different search or clear filters. You can also create a custom exercise." />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={20}
        windowSize={11}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: footerPad }}
      />
      <Sheet visible={filters} onClose={() => setFilters(false)} title="Filter exercises">
        <Stack gap={space.md}>
          <Segmented
            options={[
              { value: 'all', label: 'All' },
              { value: 'favorites', label: 'Favourites' },
              { value: 'custom', label: 'My exercises' },
            ]}
            value={scope}
            onChange={setScope}
          />
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Sort</Text>
            <Segmented
              options={[
                { value: 'relevance', label: 'Most used' },
                { value: 'recent', label: 'Recent' },
                { value: 'name', label: 'A–Z' },
              ]}
              value={sort}
              onChange={setSort}
            />
          </Stack>
          <Stack gap={space.xs}>
            <Text variant="smallStrong">Equipment</Text>
            <Row gap={space.xs} wrap>
              {EQUIPMENT.map((e) => (
                <Chip key={e} label={EQUIPMENT_LABELS[e]} selected={equipment.includes(e)} onPress={() => setEquipment(equipment.includes(e) ? equipment.filter((x) => x !== e) : [...equipment, e])} style={CHIP} />
              ))}
            </Row>
          </Stack>
          <SwitchRow label="Show archived exercises" hint="Archived custom exercises stay in your history but are hidden here." value={showArchived} onChange={setShowArchived} icon="archive-outline" />
          <Row gap={space.sm}>
            <Button title="Reset" variant="secondary" onPress={() => (setEquipment([]), setScope('all'), setSort('relevance'), setShowArchived(false))} style={{ flex: 1 }} />
            <Button title="Done" onPress={() => setFilters(false)} style={{ flex: 1 }} />
          </Row>
        </Stack>
      </Sheet>
    </>
  );
}

export function SelectedBadge({ n }: { n: number }) {
  return n ? <Badge label={`${n} selected`} /> : null;
}

interface ExerciseRowProps {
  item: ExerciseIndexItem;
  sel: boolean;
  selectable?: boolean;
  multi?: boolean;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
}

/**
 * One exercise in the list. Memoised: a keystroke re-renders the list, and rows whose exercise,
 * selection and handlers are unchanged are skipped instead of rebuilt.
 */
const ExerciseRow = memo(function ExerciseRow({ item, sel, selectable, multi, onPress, onLongPress }: ExerciseRowProps) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      onLongPress={() => onLongPress(item.id)}
      accessibilityRole={selectable ? 'checkbox' : 'button'}
      aria-checked={selectable ? sel : undefined}
      accessibilityLabel={`${item.name}, ${EQUIPMENT_LABELS[item.equipment]}, ${item.primary.map((m) => MUSCLE_LABELS[m]).join(', ')}${item.archived ? ', archived' : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: touch.large,
        paddingVertical: space.sm,
        paddingLeft: space.sm,
        borderRadius: radius.md,
        backgroundColor: sel ? c.accentDim : pressed ? c.surface2 : 'transparent',
        opacity: item.archived ? 0.7 : 1,
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="smallStrong" tone="muted">
          {item.name
            .replace(/[^A-Za-z ]/g, '')
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0])
            .join('')
            .toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        {/* Two lines so "Movement (Equipment)" names are not cut off on phones. */}
        <Text variant="bodyStrong" numberOfLines={2}>
          {item.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {item.primary.map((m) => MUSCLE_LABELS[m]).join(', ')} · {EQUIPMENT_LABELS[item.equipment]}
          {!item.isBuiltin ? ' · Custom' : ''}
          {item.archived ? ' · Archived' : ''}
          {item.uses ? ` · ${item.uses}×` : ''}
        </Text>
      </View>
      <Pressable
        onPress={() => {
          haptic('selection');
          toggleFavorite(item.id);
        }}
        accessibilityRole="button"
        accessibilityLabel={item.favorite ? `Unfavourite ${item.name}` : `Favourite ${item.name}`}
        style={({ pressed }) => ({ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: touch.min / 2, opacity: pressed ? 0.6 : 1 })}
      >
        <Icon name={item.favorite ? 'star' : 'star-outline'} size={20} color={item.favorite ? c.accent : c.textFaint} />
      </Pressable>
      {selectable && <Icon name={sel ? 'checkmark-circle' : multi ? 'ellipse-outline' : 'add-circle-outline'} size={24} color={sel ? c.accent : c.textFaint} style={{ marginRight: space.sm }} />}
    </Pressable>
  );
});
