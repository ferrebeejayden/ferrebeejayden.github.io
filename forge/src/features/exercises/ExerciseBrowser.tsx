import { router } from 'expo-router';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import { EQUIPMENT, EQUIPMENT_LABELS, EXERCISE_CATEGORIES, MUSCLE_GROUPS, MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { alternativesFor, exerciseIndex, searchExercises, toggleFavorite, type ExerciseIndexItem } from '@/db/repos/exercises';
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
import { activeFilterCount, applyScope, CATEGORY_LABELS, EMPTY_FILTERS, filtersForMuscle, groupOf, LEVEL_LABELS, LEVELS, MUSCLE_SECTIONS, sheetChips, SORT_LABELS, toExerciseFilter, toggle, type BrowserFilters, type BrowserSort, type Scope } from './filters';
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
  // Every filter in one value (see filters.ts); the search text is separate.
  const [f, setF] = useState<BrowserFilters>(() => filtersForMuscle(initialMuscle));
  const { group, scope, showArchived } = f;
  const set = (patch: Partial<BrowserFilters>) => setF((x) => ({ ...x, ...patch }));
  const [filters, setFilters] = useState(false);
  const [gymId, setGymId] = useState<string | null>(null);
  const list = useRef<FlatList<ExerciseIndexItem | null>>(null);
  // The text field updates immediately; ranking runs on the deferred value so typing never waits for the list.
  const search = useDeferredValue(query.trim());

  const index = useLive(() => exerciseIndex({ includeArchived: showArchived }), [showArchived], ['exercises', 'exercise_favorites', 'exercise_logs']);
  const photos = useLive(() => exercisePhotos(), [], ['exercises']);
  const gyms = useLive(() => listGyms(), [], ['gyms']);
  const gym = gyms.find((g) => g.id === gymId) ?? gyms[0] ?? null;
  const gymKit = useLive(() => (scope === 'gym' && gym ? gymEquipment(gym.id) : null), [scope, gym?.id], ['equipment', 'exercise_logs']);

  const results = useMemo(() => applyScope(searchExercises(toExerciseFilter(f, search, gymKit), index), f.scope), [index, search, f, gymKit]);
  const active = activeFilterCount(f);

  // New results start at the top instead of wherever the previous list was scrolled to.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [search, f]);
  const alternatives = useMemo(() => (replacing && !search ? alternativesFor(replacing, 8).map((e) => e.id) : []), [replacing, search]);
  const altItems = useMemo(() => {
    const m = new Map(index.map((i) => [i.id, i]));
    return alternatives.map((id) => m.get(id)).filter((x): x is ExerciseIndexItem => !!x);
  }, [alternatives, index]);
  const recent = useMemo(
    () =>
      !search && !active
        ? index
            .filter((i) => i.lastUsed && !i.archived)
            .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0))
            .slice(0, 10)
        : [],
    [index, search, active],
  );

  const chips = sheetChips(f);
  const cols = wide ? 2 : 1;

  const press = (id: string) => (selectable ? onToggle?.(id) : onOpen?.(id));
  const longPress = (id: string) => onOpen?.(id);
  // Two columns: an odd last card gets an empty partner so it keeps the column width.
  const data = useMemo<(ExerciseIndexItem | null)[]>(() => (cols > 1 && results.length % 2 ? [...results, null] : results), [results, cols]);
  const renderCell = ({ item }: { item: ExerciseIndexItem | null }) => (item ? renderItem({ item }) : <View style={{ flex: 1 }} />);
  const renderItem = ({ item }: { item: ExerciseIndexItem }) => (
    <ExerciseRow item={item} media={photos.get(item.id)} sel={selected.includes(item.id)} selectable={selectable} multi={multi} card={cols > 1} onPress={press} onLongPress={longPress} />
  );

  const filtered = !!(search || active);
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
          accessibilityLabel={`Filters${active ? `, ${active} active` : ''}`}
          style={{ minWidth: 44, height: 44, paddingHorizontal: active ? space.sm : 0, flexDirection: 'row', gap: 4, borderRadius: radius.lg, backgroundColor: active ? c.accentDim : c.surface2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="options-outline" size={20} color={active ? c.accent : c.text} />
          {active > 0 && (
            <Text variant="caption" weight="700" color={c.accent}>
              {active}
            </Text>
          )}
        </Pressable>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 2 }} keyboardShouldPersistTaps="handled">
        {SCOPES.map((s) => (
          <Chip key={s.value} label={s.value === 'gym' && gym && scope === 'gym' ? gym.name : s.label} icon={s.icon} selected={scope === s.value} onPress={() => set({ scope: s.value })} style={CHIP} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 2 }} keyboardShouldPersistTaps="handled">
        {[null, ...GROUPS].map((g) => (
          <GroupChip key={g ?? 'all'} group={g} selected={group === g && (g ? !f.muscles.some((m) => groupOf(m) === g) : !f.muscles.length)} onPress={() => set({ group: g, muscles: [] })} />
        ))}
      </ScrollView>
      {group && (
        <Row gap={space.sm} wrap>
          {MUSCLE_GROUPS[group].map((m) => (
            <Chip key={m} label={MUSCLE_LABELS[m]} selected={f.muscles.includes(m)} onPress={() => set({ muscles: toggle(f.muscles, m) })} />
          ))}
        </Row>
      )}
      {chips.length > 0 && (
        <Row gap={space.sm} wrap accessibilityLabel="Active filters">
          {chips.map((ch) => (
            <Chip key={ch.key} label={ch.label} icon="close" selected accessibilityLabel={`Remove filter: ${ch.label}`} onPress={() => setF(ch.remove)} />
          ))}
          <Button title="Clear all" size="sm" variant="ghost" accessibilityLabel="Clear all filters" onPress={() => setF(EMPTY_FILTERS)} />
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
      <Sheet
        visible={filters}
        onClose={() => setFilters(false)}
        title={active ? `Filter exercises · ${active} active` : 'Filter exercises'}
        footer={
          <Row gap={space.sm}>
            <Button title="Reset" variant="secondary" accessibilityLabel="Reset all filters (your search, favourites and gyms are kept)" onPress={() => setF(EMPTY_FILTERS)} style={{ flex: 1 }} />
            <Button title={`Show ${results.length} ${results.length === 1 ? 'result' : 'results'}`} onPress={() => setFilters(false)} style={{ flex: 1 }} />
          </Row>
        }
      >
        <Stack gap={space.lg}>
          <FilterSection title="Sort">
            <Segmented options={(['relevance', 'recent', 'name'] as BrowserSort[]).map((v) => ({ value: v, label: SORT_LABELS[v] }))} value={f.sort} onChange={(v) => set({ sort: v })} />
          </FilterSection>
          <FilterSection title="Show">
            <Row gap={space.sm} wrap>
              {SCOPES.filter((x) => x.value !== 'all').map((x) => (
                <Chip key={x.value} label={x.label} icon={x.icon} selected={scope === x.value} onPress={() => set({ scope: scope === x.value ? 'all' : x.value })} />
              ))}
            </Row>
            {gyms.length > 1 && scope === 'gym' && (
              <OptionList options={gyms.map((g) => ({ value: g.id, label: g.name, icon: 'location-outline' as const }))} value={gym?.id ?? ''} onChange={(v) => setGymId(v)} />
            )}
            {scope === 'gym' && (
              <Text variant="caption" tone="muted">
                {gym ? `Only exercises you can do with the equipment at ${gym.name}.` : 'Add a gym and its equipment first (Training, Gyms).'}
              </Text>
            )}
          </FilterSection>
          <FilterSection title="Exercise type">
            <Row gap={space.sm} wrap>
              {EXERCISE_CATEGORIES.map((cat) => (
                <Chip key={cat} label={CATEGORY_LABELS[cat]} selected={f.categories.includes(cat)} onPress={() => set({ categories: toggle(f.categories, cat) })} />
              ))}
            </Row>
          </FilterSection>
          <FilterSection title="Difficulty">
            <Row gap={space.sm} wrap>
              {LEVELS.map((l) => (
                <Chip key={l} label={LEVEL_LABELS[l]} selected={f.levels.includes(l)} onPress={() => set({ levels: toggle(f.levels, l) })} />
              ))}
            </Row>
          </FilterSection>
          <FilterSection title="Equipment">
            <Row gap={space.sm} wrap>
              {EQUIPMENT.map((e) => (
                <Chip key={e} label={EQUIPMENT_LABELS[e]} selected={f.equipment.includes(e)} onPress={() => set({ equipment: toggle(f.equipment, e) })} />
              ))}
            </Row>
          </FilterSection>
          <FilterSection title="Muscles" hint="Shows exercises that train any picked muscle, as a main or assisting muscle.">
            {MUSCLE_SECTIONS.map((sec) => (
              <Stack key={sec.title} gap={6}>
                <Text variant="overline" tone="muted">
                  {sec.title}
                </Text>
                <Row gap={space.sm} wrap>
                  {sec.muscles.map((m) => (
                    <Chip key={m} label={MUSCLE_LABELS[m]} selected={f.muscles.includes(m)} onPress={() => set({ muscles: toggle(f.muscles, m) })} />
                  ))}
                </Row>
              </Stack>
            ))}
          </FilterSection>
          <SwitchRow label="Show archived exercises" hint="Archived custom exercises stay in your history but are hidden here." value={showArchived} onChange={(v) => set({ showArchived: v })} icon="archive-outline" />
        </Stack>
      </Sheet>
    </>
  );
}

function FilterSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong" accessibilityRole="header">
        {title}
      </Text>
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
      {children}
    </Stack>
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
