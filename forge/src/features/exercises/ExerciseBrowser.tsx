import { router } from 'expo-router';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import { EQUIPMENT, EQUIPMENT_LABELS, MUSCLE_GROUPS, MUSCLE_LABELS, type EquipmentType, type MuscleId } from '@/core/types';
import { alternativesFor, exerciseIndex, searchExercises, toggleFavorite, type ExerciseFilter, type ExerciseIndexItem } from '@/db/repos/exercises';
import { listGyms } from '@/db/repos/gyms';
import { useLive } from '@/hooks/useLive';
import { haptic } from '@/services/haptics';
import { OptionList, Segmented, Sheet, SwitchRow } from '@/ui/inputs';
import { EmptyState } from '@/ui/layout';
import { Badge, Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { EquipmentGlyph, ExerciseThumb } from './ExerciseVisuals';
import { gymEquipment } from './gymEquipment';
import { exercisePhotos } from './photos';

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

type Scope = 'all' | 'favorites' | 'recent' | 'frequent' | 'custom' | 'gym';
const SCOPES: { value: Scope; label: string; icon: React.ComponentProps<typeof Chip>['icon'] }[] = [
  { value: 'all', label: 'All', icon: undefined },
  { value: 'favorites', label: 'Favourites', icon: 'star-outline' },
  { value: 'recent', label: 'Recent', icon: 'time-outline' },
  { value: 'frequent', label: 'Most used', icon: 'flame-outline' },
  { value: 'custom', label: 'My exercises', icon: 'person-outline' },
  { value: 'gym', label: 'My gym', icon: 'location-outline' },
];

const NONE: string[] = [];

export function ExerciseBrowser({ selectable, multi, selected = NONE, onToggle, onOpen, replacing, header, footerPad = 120, initialMuscle }: ExerciseBrowserProps) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<keyof typeof MUSCLE_GROUPS | null>(() =>
    initialMuscle ? ((Object.keys(MUSCLE_GROUPS) as (keyof typeof MUSCLE_GROUPS)[]).find((g) => (MUSCLE_GROUPS[g] as readonly MuscleId[]).includes(initialMuscle)) ?? null) : null,
  );
  const [muscle, setMuscle] = useState<MuscleId | null>(initialMuscle ?? null);
  const [equipment, setEquipment] = useState<EquipmentType[]>([]);
  const [scope, setScope] = useState<Scope>('all');
  const [sort, setSort] = useState<NonNullable<ExerciseFilter['sort']>>('relevance');
  const [filters, setFilters] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [gymId, setGymId] = useState<string | null>(null);
  const list = useRef<FlatList<ExerciseIndexItem | null>>(null);
  // The text field updates immediately; ranking runs on the deferred value so typing never waits for the list.
  const search = useDeferredValue(query.trim());

  const index = useLive(() => exerciseIndex({ includeArchived: showArchived }), [showArchived], ['exercises', 'exercise_favorites', 'exercise_logs']);
  const photos = useLive(() => exercisePhotos(), [], ['exercises']);
  const gyms = useLive(() => listGyms(), [], ['gyms']);
  const gym = gyms.find((g) => g.id === gymId) ?? gyms[0] ?? null;
  const gymKit = useLive(() => (scope === 'gym' && gym ? gymEquipment(gym.id) : null), [scope, gym?.id], ['equipment', 'exercise_logs']);

  const results = useMemo(() => {
    const scoped = scope === 'gym' && gymKit ? (equipment.length ? equipment.filter((e) => gymKit.includes(e)) : gymKit) : equipment;
    const r = searchExercises(
      {
        query: search,
        muscles: muscle ? [muscle] : group ? [...MUSCLE_GROUPS[group]] : undefined,
        equipment: scoped.length ? scoped : scope === 'gym' && gymKit ? ['bodyweight'] : undefined,
        favoritesOnly: scope === 'favorites',
        customOnly: scope === 'custom',
        includeArchived: showArchived,
        sort: search ? 'relevance' : scope === 'recent' ? 'recent' : scope === 'frequent' ? 'frequent' : sort === 'relevance' ? 'frequent' : sort,
      },
      index,
    );
    if (scope === 'recent') return r.filter((i) => i.lastUsed);
    if (scope === 'frequent') return r.filter((i) => i.uses > 0);
    return r;
  }, [index, search, group, muscle, equipment, scope, sort, showArchived, gymKit]);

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
            .slice(0, 10)
        : [],
    [index, search, group, muscle, equipment, scope, showArchived],
  );

  const activeFilters = equipment.length + (sort !== 'relevance' ? 1 : 0) + (showArchived ? 1 : 0);
  const cols = wide ? 2 : 1;

  const press = (id: string) => (selectable ? onToggle?.(id) : onOpen?.(id));
  const longPress = (id: string) => onOpen?.(id);
  // Two columns: an odd last card gets an empty partner so it keeps the column width.
  const data = useMemo<(ExerciseIndexItem | null)[]>(() => (cols > 1 && results.length % 2 ? [...results, null] : results), [results, cols]);
  const renderCell = ({ item }: { item: ExerciseIndexItem | null }) => (item ? renderItem({ item }) : <View style={{ flex: 1 }} />);
  const renderItem = ({ item }: { item: ExerciseIndexItem }) => (
    <ExerciseRow item={item} media={photos.get(item.id)} sel={selected.includes(item.id)} selectable={selectable} multi={multi} card={cols > 1} onPress={press} onLongPress={longPress} />
  );

  const filtered = !!(search || group || equipment.length || scope !== 'all' || showArchived);
  const head = (
    <Stack gap={space.sm} style={{ paddingBottom: space.sm }}>
      {header}
      <Row gap={space.sm}>
        <Row gap={space.xs} style={{ flex: 1, height: 44, borderRadius: radius.lg, backgroundColor: c.surface2, paddingHorizontal: space.md }}>
          <Icon name="search" size={18} color={c.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Search ${index.length} exercises · try “rdl”, “db row”`}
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
          style={{ minWidth: 44, height: 44, paddingHorizontal: activeFilters ? space.sm : 0, flexDirection: 'row', gap: 4, borderRadius: radius.lg, backgroundColor: activeFilters ? c.accentDim : c.surface2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="options-outline" size={20} color={activeFilters ? c.accent : c.text} />
          {activeFilters > 0 && (
            <Text variant="caption" weight="700" color={c.accent}>
              {activeFilters}
            </Text>
          )}
        </Pressable>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 2 }} keyboardShouldPersistTaps="handled">
        {SCOPES.map((s) => (
          <Chip key={s.value} label={s.value === 'gym' && gym && scope === 'gym' ? gym.name : s.label} icon={s.icon} selected={scope === s.value} onPress={() => setScope(s.value)} style={CHIP} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 2 }} keyboardShouldPersistTaps="handled">
        {[null, ...GROUPS].map((g) => (
          <GroupChip key={g ?? 'all'} group={g} selected={group === g && !muscle} onPress={() => (setGroup(g), setMuscle(null))} />
        ))}
      </ScrollView>
      {group && (
        <Row gap={space.xs} wrap>
          {MUSCLE_GROUPS[group].map((m) => (
            <Chip key={m} label={MUSCLE_LABELS[m]} selected={muscle === m} onPress={() => setMuscle(muscle === m ? null : m)} style={CHIP} />
          ))}
        </Row>
      )}
      {scope === 'gym' && (
        <Row gap={space.sm} style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface2 }}>
          <Icon name="location-outline" size={16} color={c.textMuted} />
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            {gym
              ? `Exercises for the equipment at ${gym.name}: ${gymKit?.map((e) => EQUIPMENT_LABELS[e]).join(', ') || 'bodyweight'}.`
              : 'Add a gym and its equipment to see only exercises you can do there.'}
          </Text>
          {gym ? (
            <Button title="Edit" size="sm" variant="ghost" onPress={() => router.push({ pathname: '/gyms/[id]', params: { id: gym.id } })} />
          ) : (
            <Button title="Add gym" size="sm" variant="ghost" onPress={() => router.push('/gyms')} />
          )}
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
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Recently used
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
            {recent.map((it) => (
              <RecentCard key={it.id} item={it} media={photos.get(it.id)} sel={selected.includes(it.id)} onPress={press} />
            ))}
          </ScrollView>
        </Stack>
      )}
      <Text variant="overline" tone="muted">
        {filtered ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'All exercises · most used first'}
      </Text>
    </Stack>
  );

  return (
    <>
      <FlatList
        ref={list}
        key={cols}
        data={data}
        numColumns={cols}
        keyExtractor={(i) => i?.id ?? 'pad'}
        renderItem={renderCell}
        ListHeaderComponent={head}
        columnWrapperStyle={cols > 1 ? { gap: space.sm } : undefined}
        ListEmptyComponent={
          <EmptyState
            icon={scope === 'favorites' ? 'star-outline' : scope === 'recent' || scope === 'frequent' ? 'time-outline' : 'search-outline'}
            title={scope === 'favorites' && !search ? 'No favourites yet' : scope === 'recent' && !search ? 'Nothing logged yet' : 'No exercises found'}
            message={
              scope === 'favorites' && !search
                ? 'Tap the star on any exercise to keep it here.'
                : 'Try a different search or clear filters. You can also create a custom exercise.'
            }
          />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={16}
        windowSize={11}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: footerPad, gap: cols > 1 ? space.sm : 0 }}
      />
      <Sheet visible={filters} onClose={() => setFilters(false)} title="Filter exercises">
        <Stack gap={space.md}>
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
          {gyms.length > 1 && (
            <Stack gap={space.xs}>
              <Text variant="smallStrong">Gym for “My gym”</Text>
              <OptionList options={gyms.map((g) => ({ value: g.id, label: g.name, icon: 'location-outline' as const }))} value={gym?.id ?? ''} onChange={(v) => (setGymId(v), setScope('gym'))} />
            </Stack>
          )}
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

/** Muscle group filter chip with the group's colour dot (the name is always shown). */
function GroupChip({ group, selected, onPress }: { group: keyof typeof MUSCLE_GROUPS | null; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const color = group ? (c.muscle[group] ?? c.accent) : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={group ? `${group} muscles` : 'All muscles'}
      aria-pressed={selected}
      style={({ pressed }) => ({
        minHeight: touch.min,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        borderRadius: radius.pill,
        backgroundColor: selected ? c.accentDim : c.surface2,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} /> : <Icon name="body-outline" size={14} color={c.textMuted} />}
      <Text variant="smallStrong" color={selected ? c.accent : c.text}>
        {group ?? 'All muscles'}
      </Text>
    </Pressable>
  );
}

export function SelectedBadge({ n }: { n: number }) {
  return n ? <Badge label={`${n} selected`} /> : null;
}

/** Compact card in the "Recently used" shelf. */
const RecentCard = memo(function RecentCard({ item, media, sel, onPress }: { item: ExerciseIndexItem; media?: string; sel: boolean; onPress: (id: string) => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, recently used`}
      style={({ pressed }) => ({
        width: 132,
        padding: space.sm,
        gap: space.xs,
        borderRadius: radius.lg,
        backgroundColor: sel ? c.accentDim : c.surface,
        borderWidth: 1,
        borderColor: sel ? c.accent : c.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <ExerciseThumb pattern={item.pattern} primary={item.primary} mediaUri={media} size={40} />
      {/* Three lines: "45-Degree Leg Press (Plate-Loaded)" needs them in a 132 pt tile. */}
      <Text variant="caption" weight="600" numberOfLines={3} style={{ minHeight: 32 }}>
        {item.name}
      </Text>
    </Pressable>
  );
});

interface ExerciseRowProps {
  item: ExerciseIndexItem;
  media?: string;
  sel: boolean;
  selectable?: boolean;
  multi?: boolean;
  /** Card style (two-column layout on tablets and desktop). */
  card?: boolean;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
}

/**
 * One exercise in the list. Memoised: a keystroke re-renders the list, and rows whose exercise,
 * selection and handlers are unchanged are skipped instead of rebuilt.
 */
const ExerciseRow = memo(function ExerciseRow({ item, media, sel, selectable, multi, card, onPress, onLongPress }: ExerciseRowProps) {
  const { c } = useTheme();
  const primary = item.primary.map((m) => MUSCLE_LABELS[m]).join(', ');
  const secondary = item.secondary
    .slice(0, 3)
    .map((m) => MUSCLE_LABELS[m])
    .join(', ');
  return (
    <Pressable
      onPress={() => onPress(item.id)}
      onLongPress={() => onLongPress(item.id)}
      accessibilityRole={selectable ? 'checkbox' : 'button'}
      aria-checked={selectable ? sel : undefined}
      accessibilityLabel={`${item.name}, ${EQUIPMENT_LABELS[item.equipment]}, primary: ${primary || 'none'}${secondary ? `, secondary: ${secondary}` : ''}${item.favorite ? ', favourite' : ''}${item.archived ? ', archived' : ''}`}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: touch.large + 8,
          paddingVertical: space.sm,
          paddingLeft: space.sm,
          borderRadius: radius.lg,
          backgroundColor: sel ? c.accentDim : pressed ? c.surface2 : card ? c.surface : 'transparent',
          opacity: item.archived ? 0.7 : 1,
        },
        card && { flex: 1, borderWidth: 1, borderColor: sel ? c.accent : c.border },
      ]}
    >
      <ExerciseThumb pattern={item.pattern} primary={item.primary} mediaUri={media} size={48} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {/* Two lines so "Movement (Equipment)" names are not cut off on phones. */}
        <Text variant="bodyStrong" numberOfLines={2}>
          {item.name}
        </Text>
        <Row gap={6} style={{ minWidth: 0 }}>
          <Text variant="caption" weight="600" color={c.textMuted} numberOfLines={1} style={{ flexShrink: 0, maxWidth: '65%' }}>
            {primary || '—'}
          </Text>
          {secondary ? (
            <Text variant="caption" tone="faint" numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
              {`+${secondary}`}
            </Text>
          ) : null}
        </Row>
        <Row gap={4}>
          <EquipmentGlyph equipment={item.equipment} size={13} color={c.textFaint} />
          <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
            {EQUIPMENT_LABELS[item.equipment]}
            {!item.isBuiltin ? ' · Custom' : ''}
            {item.archived ? ' · Archived' : ''}
            {item.uses ? ` · done ${item.uses}×` : ''}
          </Text>
        </Row>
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
