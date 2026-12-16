import { router } from 'expo-router';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import type { ExplanationKey } from '@/core/explanations';
import type { DayEquipment } from '@/core/training/dayEquipment';
import { equipmentKeyLabel } from '@/core/training/equipmentItems';
import { likeForLikeNote, TIER_LABELS, type Substitute } from '@/core/training/substitutes';
import { EQUIPMENT, EQUIPMENT_LABELS, EXERCISE_CATEGORIES, MUSCLE_GROUPS, MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { exerciseIndex, getExercise, searchExercises, setExerciseHidden, substituteEquipment, substitutesFor, toggleFavorite, type ExerciseIndexItem } from '@/db/repos/exercises';
import { listGyms, setEquipmentUnavailable } from '@/db/repos/gyms';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useSettled } from '@/hooks/useSettled';
import { haptic } from '@/services/haptics';
import { InfoButton } from '@/ui/components';
import { OptionList, Segmented, Sheet, SwitchRow, toast } from '@/ui/inputs';
import { EmptyState, ListRow } from '@/ui/layout';
import { Badge, Button, Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

import { EquipmentGlyph, ExerciseThumb } from './ExerciseVisuals';
import { activeFilterCount, applyScope, CATEGORY_LABELS, EMPTY_FILTERS, filtersForMuscle, groupOf, LEVEL_LABELS, LEVELS, MUSCLE_SECTIONS, PATTERN_OPTIONS, sheetChips, SORT_LABELS, toExerciseFilter, toggle, type BrowserFilters, type BrowserSort, type Scope } from './filters';
import { gymEquipment } from './gymEquipment';
import { exercisePhotos } from './photos';

/** Filter chips meet the 44 pt minimum touch target. */

export interface ExerciseBrowserProps {
  /** Selection mode: tap toggles selection instead of opening. */
  selectable?: boolean;
  multi?: boolean;
  selected?: string[];
  onToggle?: (id: string) => void;
  onOpen?: (id: string) => void;
  /** Exercise being replaced: its substitutes are listed first, by tier, with reasons. */
  replacing?: string | null;
  /** Exercises to offer first when replacing ("From your workout"), e.g. a plan's own alternatives. */
  preferred?: readonly string[] | null;
  /** Gym whose "not available" equipment is left out of substitutes (default: your main gym). */
  gymId?: string | null;
  /** 1.5.1: the saved workout being swapped in: its own place, if it has one, wins over the gym. */
  templateId?: string | null;
  /** 1.5.1: a plan workout's own place (undefined: none given). */
  equipment?: DayEquipment | null;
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
/** The list's side padding; chip rows use it as a negative margin so they scroll to the edge. */
const LIST_PAD = space.lg;
/** While typing goes on, search waits for a pause this long (see useSettled). */
const SEARCH_DELAY_MS = 150;
const EDGE_ROW = { marginHorizontal: -LIST_PAD };
/** Tables whose changes can change substitutes (favourites, hidden, recent use, gym equipment, avoid list and level, a workout's place). */
const SUB_TABLES = ['exercises', 'exercise_favorites', 'exercise_logs', 'exercise_prefs', 'gyms', 'equipment', 'profile', 'workout_templates'];

/** The reason line under a suggested exercise: the main reason and the next one. */
const reasonLine = (s: Substitute | null) => (s ? s.reasons.slice(0, 2).join(' · ') : undefined);

interface Suggestion {
  item: ExerciseIndexItem;
  sub: Substitute | null;
}

export function ExerciseBrowser({ selectable, multi, selected = NONE, onToggle, onOpen, replacing, preferred, gymId: subGymParam, templateId = null, equipment, header, footerPad = 120, initialMuscle }: ExerciseBrowserProps) {
  const { c } = useTheme();
  const { wide } = useBreakpoint();
  const activeGymId = usePrefs().active_gym_id;
  const [query, setQuery] = useState('');
  // Every filter in one value (see filters.ts); the search text is separate.
  const [f, setF] = useState<BrowserFilters>(() => filtersForMuscle(initialMuscle));
  const { group, scope, showArchived } = f;
  const set = (patch: Partial<BrowserFilters>) => setF((x) => ({ ...x, ...patch }));
  const [filters, setFilters] = useState(false);
  const [gymId, setGymId] = useState<string | null>(null);
  const list = useRef<FlatList<ExerciseIndexItem | null>>(null);
  // The text field updates immediately. A key after a pause ranks at once; while typing goes on,
  // ranking waits for a pause (not once per letter). It runs on the deferred value, so typing
  // never waits for the list.
  const search = useDeferredValue(useSettled(query.trim(), SEARCH_DELAY_MS));

  const index = useLive(() => exerciseIndex({ includeArchived: showArchived }), [showArchived], ['exercises', 'exercise_favorites', 'exercise_logs', 'exercise_prefs']);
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
  // Replacing: "From your workout", then close matches, then same muscle with a different movement.
  const subGymId = [subGymParam, activeGymId].find((g) => g && gyms.some((x) => x.id === g)) ?? gyms[0]?.id ?? null;
  const subGym = gyms.find((g) => g.id === subGymId) ?? null;
  const target = useMemo(() => (replacing ? getExercise(replacing) : null), [replacing]);
  const preferredKey = (preferred ?? []).join(',');
  // Where the swap is for: the workout's own place (1.5.1), else the gym, else the profile's equipment.
  const placeOpts = { gymId: subGymId, templateId, ...(equipment !== undefined ? { equipment } : null) };
  const placeKey = `${subGymId}|${templateId}|${equipment ? JSON.stringify(equipment) : equipment}`;
  const subs = useLive(() => (replacing && !search ? substitutesFor(replacing, { ...placeOpts, limit: 12, limitPerTier: 6 }) : []), [replacing, search, placeKey], SUB_TABLES);
  const preferredSubs = useLive(() => (replacing && preferredKey ? substitutesFor(replacing, { ...placeOpts, only: preferredKey.split(',') }) : []), [replacing, preferredKey, placeKey], SUB_TABLES);
  const kit = useLive(() => (replacing ? substituteEquipment(placeOpts) : null), [replacing, placeKey], ['gyms', 'workout_templates', 'profile']);
  const kitGym = kit?.gym ? (gyms.find((g) => g.id === kit.gym!.id) ?? null) : null;
  const leftOut = kitGym && kit ? [...EQUIPMENT.filter((k) => kit.kinds && k !== 'bodyweight' && !kit.kinds.has(k)).map((k) => EQUIPMENT_LABELS[k]), ...kit.items.map((k) => equipmentKeyLabel(k, EQUIPMENT_LABELS))] : [];
  const byId = useMemo(() => new Map(index.map((i) => [i.id, i])), [index]);
  const fromWorkout = useMemo<Suggestion[]>(() => {
    if (search || !preferredKey) return [];
    const why = new Map(preferredSubs.map((s) => [s.id, s]));
    return [...new Set(preferredKey.split(','))]
      .filter((id) => id && id !== replacing)
      .map((id) => byId.get(id))
      .filter((it): it is ExerciseIndexItem => !!it && !it.hidden)
      .map((item) => ({ item, sub: why.get(item.id) ?? null }));
  }, [search, preferredKey, preferredSubs, byId, replacing]);
  const tiers = useMemo(() => {
    const shown = new Set(fromWorkout.map((x) => x.item.id));
    return (['close', 'same_muscle'] as const)
      .map((tier) => ({
        tier,
        rows: subs
          .filter((s) => s.tier === tier && !shown.has(s.id))
          .flatMap((s): Suggestion[] => {
            const item = byId.get(s.id);
            return item ? [{ item, sub: s }] : [];
          }),
      }))
      .filter((t) => t.rows.length > 0);
  }, [subs, fromWorkout, byId]);
  const [more, setMore] = useState<ExerciseIndexItem | null>(null);
  const openMore = useCallback((id: string) => setMore(byId.get(id) ?? null), [byId]);
  const recent = useMemo(
    () =>
      !search && !active
        ? index
            .filter((i) => i.lastUsed && !i.archived && !i.hidden)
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
  const renderSuggestion = ({ item, sub }: Suggestion) => (
    <View key={item.id}>
      <ExerciseRow item={item} media={photos.get(item.id)} sel={selected.includes(item.id)} selectable={selectable} multi={multi} onPress={press} onLongPress={longPress} reason={reasonLine(sub)} onMore={openMore} />
    </View>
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={EDGE_ROW} contentContainerStyle={{ gap: space.xs, paddingVertical: 2, paddingHorizontal: LIST_PAD }} keyboardShouldPersistTaps="handled">
        {SCOPES.map((s) => (
          <Chip key={s.value} label={s.value === 'gym' && gym && scope === 'gym' ? gym.name : s.label} icon={s.icon} selected={scope === s.value} onPress={() => set({ scope: s.value })} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={EDGE_ROW} contentContainerStyle={{ gap: space.xs, paddingVertical: 2, paddingHorizontal: LIST_PAD }} keyboardShouldPersistTaps="handled">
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
      {(fromWorkout.length > 0 || tiers.length > 0) && (
        <Stack gap={space.xs} accessibilityLabel="Suggested alternatives">
          {fromWorkout.length > 0 && (
            <Stack gap={2}>
              <SuggestionHeading title="From your workout" />
              {fromWorkout.map(renderSuggestion)}
            </Stack>
          )}
          {tiers.map((t) => (
            <Stack key={t.tier} gap={2}>
              <SuggestionHeading title={TIER_LABELS[t.tier]} info={t.tier === 'close' ? 'exercise_substitutes' : undefined} caption={t.tier === 'same_muscle' && target ? likeForLikeNote(target) : null} />
              {t.rows.map(renderSuggestion)}
            </Stack>
          ))}
          {leftOut.length > 0 && kitGym && (
            <Row gap={space.sm} style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface2 }}>
              <Icon name="close-circle-outline" size={16} color={c.textMuted} />
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                {`Leaving out equipment not at ${kitGym.name}: ${leftOut.join(', ')}.`}
              </Text>
              <Button title="Edit" size="sm" variant="ghost" accessibilityLabel={`Edit equipment at ${kitGym.name}`} onPress={() => router.push({ pathname: '/gyms/[id]', params: { id: kitGym.id } })} />
            </Row>
          )}
          {kit && !kit.gym && kit.kinds && (
            <Row gap={space.sm} style={{ padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface2 }}>
              <Icon name="home-outline" size={16} color={c.textMuted} />
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                {`Only exercises you can do with ${[...kit.kinds].filter((k) => k !== 'bodyweight').map((k) => EQUIPMENT_LABELS[k].toLowerCase()).join(', ') || 'no equipment'}${[...kit.kinds].some((k) => k !== 'bodyweight') ? ' or bodyweight' : ''}.`}
              </Text>
            </Row>
          )}
        </Stack>
      )}
      {recent.length > 0 && (
        <Stack gap={space.xs}>
          <Text variant="overline" tone="muted">
            Recently used
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={EDGE_ROW} contentContainerStyle={{ gap: space.sm, paddingVertical: 2, paddingHorizontal: LIST_PAD }}>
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
        contentContainerStyle={{ paddingHorizontal: LIST_PAD, paddingBottom: footerPad, gap: cols > 1 ? space.sm : 0 }}
      />
      <Sheet
        visible={filters}
        onClose={() => setFilters(false)}
        title={active ? `Filter exercises · ${active} active` : 'Filter exercises'}
        footer={
          <Row gap={space.sm}>
            {/* Reset takes its own width so "Show 978 results" fits on a 360 px phone. */}
            <Button title="Reset" variant="secondary" accessibilityLabel="Reset all filters (your search, favourites and gyms are kept)" onPress={() => setF(EMPTY_FILTERS)} />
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
          <FilterSection title="Movement" hint="The kind of movement, such as a squat, hip hinge or row.">
            <Row gap={space.sm} wrap>
              {PATTERN_OPTIONS.map((o) => (
                <Chip key={o.value} label={o.label} selected={f.patterns.includes(o.value)} onPress={() => set({ patterns: toggle(f.patterns, o.value) })} />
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
          <SwitchRow label="Show hidden exercises" hint="Exercises you hid are left out of search and suggestions. Their history is kept." value={f.showHidden} onChange={(v) => set({ showHidden: v })} icon="eye-off-outline" />
        </Stack>
      </Sheet>
      <SuggestionActions item={more} gym={subGym} onOpen={onOpen} onClose={() => setMore(null)} />
    </>
  );
}

function SuggestionHeading({ title, info, caption }: { title: string; info?: ExplanationKey; caption?: string | null }) {
  return (
    <Stack gap={0} style={{ paddingTop: space.xs }}>
      <Row gap={space.xs}>
        <Text variant="overline" tone="muted" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {title}
        </Text>
        {info ? <InfoButton topic={info} size={16} label="How substitutes are picked" /> : null}
      </Row>
      {caption ? (
        <Text variant="caption" tone="muted">
          {caption}
        </Text>
      ) : null}
    </Stack>
  );
}

/** "More" for a suggested exercise: open its guide, favourite it, mark its equipment as not at the gym, or hide it. */
function SuggestionActions({ item, gym, onOpen, onClose }: { item: ExerciseIndexItem | null; gym: { id: string; name: string } | null; onOpen?: (id: string) => void; onClose: () => void }) {
  const it = item;
  const kit = it ? EQUIPMENT_LABELS[it.equipment] : '';
  return (
    <Sheet visible={!!it} onClose={onClose} title={it?.name}>
      {it ? (
        <Stack gap={0}>
          {onOpen ? (
            <ListRow
              icon="book-outline"
              title="Open guide"
              subtitle="Steps, muscles, breathing and safety"
              onPress={() => {
                onClose();
                onOpen(it.id);
              }}
            />
          ) : null}
          <ListRow
            icon={it.favorite ? 'star' : 'star-outline'}
            title={it.favorite ? 'Remove from favourites' : 'Add to favourites'}
            subtitle="Favourites rank higher in suggestions"
            onPress={() => {
              haptic('selection');
              toggleFavorite(it.id);
              onClose();
            }}
          />
          {gym && it.equipment !== 'bodyweight' ? (
            <ListRow
              icon="close-circle-outline"
              title={`Not at ${gym.name}`}
              subtitle={`Stop suggesting ${kit} exercises there. Change it any time in the gym’s equipment.`}
              onPress={() => {
                setEquipmentUnavailable(gym.id, it.equipment);
                onClose();
                toast(`${kit} marked as not at ${gym.name}`, { label: 'Undo', onPress: () => setEquipmentUnavailable(gym.id, it.equipment, false) });
              }}
            />
          ) : null}
          <ListRow
            icon={it.hidden ? 'eye-outline' : 'eye-off-outline'}
            title={it.hidden ? 'Unhide exercise' : 'Hide exercise'}
            subtitle={it.hidden ? 'Show it in search and suggestions again' : 'Leave it out of search and suggestions. Its history is kept.'}
            onPress={() => {
              const hide = !it.hidden;
              setExerciseHidden(it.id, hide);
              onClose();
              toast(hide ? `${it.name} hidden` : `${it.name} unhidden`, { label: 'Undo', onPress: () => setExerciseHidden(it.id, !hide) });
            }}
          />
        </Stack>
      ) : null}
    </Sheet>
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
        // Selected looks like every other chip (a solid accent fill), not a second style.
        backgroundColor: selected ? c.accent : c.surface2,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {color ? (
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, borderWidth: selected ? 1.5 : 0, borderColor: c.onAccent }} />
      ) : (
        <Icon name="body-outline" size={14} color={selected ? c.onAccent : c.textMuted} />
      )}
      <Text variant="smallStrong" color={selected ? c.onAccent : c.text}>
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
  /** Why it is suggested (replaces the muscle line). */
  reason?: string;
  /** Shows a "More" button (instead of the star) that calls this. */
  onMore?: (id: string) => void;
}

/**
 * One exercise in the list. Memoised: a keystroke re-renders the list, and rows whose exercise,
 * selection and handlers are unchanged are skipped instead of rebuilt.
 */
const ExerciseRow = memo(function ExerciseRow({ item, media, sel, selectable, multi, card, onPress, onLongPress, reason, onMore }: ExerciseRowProps) {
  const { c } = useTheme();
  const primary = item.primary.map((m) => MUSCLE_LABELS[m]).join(', ');
  const secondary = item.secondary
    .slice(0, 3)
    .map((m) => MUSCLE_LABELS[m])
    .join(', ');
  // The row and its star (or ⋯) are siblings: a button inside a button is invalid HTML and
  // confuses screen readers.
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg, backgroundColor: sel ? c.accentDim : card ? c.surface : 'transparent', opacity: item.archived || item.hidden ? 0.7 : 1 },
        card && { flex: 1, borderWidth: 1, borderColor: sel ? c.accent : c.border },
      ]}
    >
      <Pressable
        onPress={() => onPress(item.id)}
        onLongPress={() => onLongPress(item.id)}
        accessibilityRole={selectable ? 'checkbox' : 'button'}
        aria-checked={selectable ? sel : undefined}
        accessibilityLabel={`${item.name}, ${EQUIPMENT_LABELS[item.equipment]}${reason ? `, ${reason}` : `, primary: ${primary || 'none'}${secondary ? `, secondary: ${secondary}` : ''}`}${item.favorite ? ', favourite' : ''}${item.hidden ? ', hidden' : ''}${item.archived ? ', archived' : ''}`}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: touch.large + 8,
          paddingVertical: space.sm,
          paddingLeft: space.sm,
          borderRadius: radius.lg,
          backgroundColor: pressed && !sel ? c.surface2 : 'transparent',
        })}
      >
        <ExerciseThumb pattern={item.pattern} primary={item.primary} mediaUri={media} size={48} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          {/* Two lines so "Movement (Equipment)" names are not cut off on phones. */}
          <Text variant="bodyStrong" numberOfLines={2}>
            {item.name}
          </Text>
          {reason ? (
            <Text variant="caption" weight="600" color={c.textMuted} numberOfLines={2}>
              {reason}
            </Text>
          ) : (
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
          )}
          <Row gap={4}>
            <EquipmentGlyph equipment={item.equipment} size={13} color={c.textFaint} />
            <Text variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
              {EQUIPMENT_LABELS[item.equipment]}
              {!item.isBuiltin ? ' · Custom' : ''}
              {item.hidden ? ' · Hidden' : ''}
              {item.archived ? ' · Archived' : ''}
              {item.uses ? ` · done ${item.uses}×` : ''}
            </Text>
          </Row>
        </View>
      </Pressable>
      {onMore ? (
        <Pressable
          onPress={() => onMore(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`More for ${item.name}: guide, favourite, not at my gym, hide`}
          style={({ pressed }) => ({ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: touch.min / 2, opacity: pressed ? 0.6 : 1 })}
        >
          <Icon name="ellipsis-horizontal" size={20} color={c.textMuted} />
        </Pressable>
      ) : (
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
      )}
      {selectable && (
        <Pressable onPress={() => onPress(item.id)} accessible={false} importantForAccessibility="no" style={{ paddingRight: space.sm }}>
          <Icon name={sel ? 'checkmark-circle' : multi ? 'ellipse-outline' : 'add-circle-outline'} size={24} color={sel ? c.accent : c.textFaint} />
        </Pressable>
      )}
    </View>
  );
});
