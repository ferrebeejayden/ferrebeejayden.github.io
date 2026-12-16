import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView } from 'react-native';

import { contextForPlan, resolveStandalone, sessionStats } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, LEVEL_LABELS, SESSION_TAG_LABELS, SPLIT_LABELS, type PlanEquipment, type PlanGoal, type PlanLevel, type SessionKind, type SessionTag } from '@/core/training/planTypes';
import { CUSTOM_PLAN, filtersForCategory, LIBRARY_SECTIONS, LIBRARY_TAGS, matchesFilters, PREMADE_PLANS, PREMADE_SESSIONS, sessionsInSection, type PlanFilterKey, type PlanFilters } from '@/data/premade';
import { favoriteIds } from '@/db/repos/bookmarks';
import { savedSources } from '@/db/repos/premade';
import { usePlanLookup, useUserEquipment } from '@/features/plans/hooks';
import type { SessionMeta } from '@/features/plans/format';
import { PlanRow, SessionRow } from '@/features/plans/PlanCard';
import { COMPARE_KINDS } from '@/features/plans/variations';
import { useLive } from '@/hooks/useLive';
import { FadeIn, InfoButton } from '@/ui/components';
import { OptionList, Segmented, Sheet } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, useSidePad } from '@/ui/layout';
import { Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type FilterKey = Exclude<PlanFilterKey, 'split'>;
type Tab = 'plans' | 'workouts';

const DAY_OPTIONS = [...new Set(PREMADE_PLANS.map((p) => p.daysPerWeek))].sort((a, b) => a - b);
const FILTER_OPTIONS: Record<FilterKey, { title: string; options: { value: string; label: string }[] }> = {
  days: { title: 'Days a week', options: DAY_OPTIONS.map((d) => ({ value: String(d), label: `${d} day${d === 1 ? '' : 's'} a week` })) },
  level: { title: 'Experience', options: (Object.keys(LEVEL_LABELS) as PlanLevel[]).map((l) => ({ value: l, label: LEVEL_LABELS[l] })) },
  equipment: { title: 'Equipment', options: (Object.keys(EQUIPMENT_PLAN_LABELS) as PlanEquipment[]).map((e) => ({ value: e, label: EQUIPMENT_PLAN_LABELS[e] })) },
  goal: { title: 'Goal', options: (Object.keys(GOAL_LABELS) as PlanGoal[]).map((g) => ({ value: g, label: GOAL_LABELS[g] })) },
};
const FILTER_KEYS = Object.keys(FILTER_OPTIONS) as FilterKey[];
/** The workouts tab's "Favourites" chip, beside the kinds of workout. */
const FAVOURITES = 'favourites';

function filterLabel(k: FilterKey, f: PlanFilters): string | null {
  const v = f[k];
  if (v == null) return null;
  if (k === 'days') return `${v} day${v === 1 ? '' : 's'}`;
  return FILTER_OPTIONS[k].options.find((o) => o.value === String(v))?.label ?? null;
}

/** A horizontal row of chips that scrolls on narrow screens. */
function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  // Runs to the screen edge, so a chip past the gutter is visibly cut there rather than at the padding.
  const pad = useSidePad();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -pad }} contentContainerStyle={{ gap: space.sm, paddingVertical: 4, paddingHorizontal: pad }} accessibilityLabel={label}>
      {children}
    </ScrollView>
  );
}

/**
 * Training plan library: the guided builder, premade plans with filters, and the premade
 * workout library browsable by kind (Push, Pull, Legs…) with tag filters. "Favourites" (1.6)
 * narrows either list to the plans and workouts the user starred.
 */
export default function PlansScreen() {
  const params = useLocalSearchParams<{ category?: string; tab?: string; kind?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'workouts' || params.kind ? 'workouts' : 'plans');
  const [filters, setFilters] = useState<PlanFilters>(() => filtersForCategory(params.category));
  const [editing, setEditing] = useState<FilterKey | null>(null);
  const [sectionId, setSectionId] = useState<string>(() => (params.kind === FAVOURITES ? FAVOURITES : (LIBRARY_SECTIONS.find((s) => s.id === params.kind)?.id ?? LIBRARY_SECTIONS[0]!.id)));
  const [favPlans, setFavPlans] = useState(false);
  const [tags, setTags] = useState<SessionTag[]>([]);
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const saved = useLive(savedSources, [], ['programs', 'workout_templates']);
  const fav = useLive(() => ({ plans: new Set(favoriteIds('premade_plan')), sessions: favoriteIds('premade_session') }), [], ['bookmarks']);

  const plans = PREMADE_PLANS.filter((p) => matchesFilters(p, filters) && (!favPlans || fav.plans.has(p.id)));
  const active = Object.values(filters).some((v) => v != null) || favPlans;
  const setFilter = (k: PlanFilterKey, v: string | null) => setFilters((f) => ({ ...f, [k]: v == null ? null : k === 'days' ? Number(v) : v }));

  // Time and size of every workout for the user's equipment (cheap: a few dozen small sessions).
  const meta = useMemo(() => {
    const m = new Map<string, SessionMeta>();
    for (const s of PREMADE_SESSIONS) {
      const st = sessionStats(resolveStandalone(s, contextForPlan(s.equipment, user), lookup), lookup);
      m.set(s.id, { exercises: st.exercises, minutes: st.minutes, minutesLow: st.minutesLow, minutesHigh: st.minutesHigh });
    }
    return m;
  }, [lookup, user]);
  const favSessions = sectionId === FAVOURITES;
  const section = LIBRARY_SECTIONS.find((s) => s.id === sectionId) ?? LIBRARY_SECTIONS[0]!;
  const sessions = favSessions
    ? fav.sessions.map((id) => PREMADE_SESSIONS.find((s) => s.id === id)).filter((s): s is (typeof PREMADE_SESSIONS)[number] => !!s && tags.every((t) => (s.tags ?? []).includes(t)))
    : sessionsInSection(section, tags);
  const toggleTag = (t: SessionTag) => setTags((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]));

  const plansTab = (
    <Stack gap={space.sm}>
      <ChipRow label="Plan filters">
        <Chip
          label={fav.plans.size ? `Favourites (${fav.plans.size})` : 'Favourites'}
          icon={favPlans ? 'star' : 'star-outline'}
          selected={favPlans}
          onPress={() => setFavPlans(!favPlans)}
          accessibilityLabel={`Favourite plans only${fav.plans.size ? `, ${fav.plans.size}` : ''}`}
        />
        {filters.split && <Chip label={SPLIT_LABELS[filters.split]} selected icon="close" accessibilityLabel={`Remove filter ${SPLIT_LABELS[filters.split]}`} onPress={() => setFilter('split', null)} />}
        {FILTER_KEYS.map((k) => {
          const label = filterLabel(k, filters);
          return (
            <Chip
              key={k}
              label={label ?? FILTER_OPTIONS[k].title}
              selected={!!label}
              icon="chevron-down"
              accessibilityLabel={`${FILTER_OPTIONS[k].title}: ${label ?? 'any'}. Change filter`}
              onPress={() => setEditing(k)}
            />
          );
        })}
        {active && (
          <Chip
            label="Clear"
            icon="refresh"
            onPress={() => {
              setFilters({});
              setFavPlans(false);
            }}
            accessibilityLabel="Clear all filters"
          />
        )}
      </ChipRow>
      <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
        {plans.length === PREMADE_PLANS.length ? `${plans.length} plans · each adapts to your equipment` : `${plans.length} of ${PREMADE_PLANS.length} plans`}
      </Text>
      {plans.length ? (
        <Group>
          {plans.map((p) => (
            <PlanRow key={p.id} plan={p} saved={saved.plans.has(p.id)} favorite={fav.plans.has(p.id)} onPress={() => router.push({ pathname: '/plans/[id]', params: { id: p.id } })} />
          ))}
        </Group>
      ) : favPlans && !fav.plans.size ? (
        <EmptyState icon="star-outline" title="No favourite plans yet" message="Tap the star on a plan to keep it here, without saving a copy." action="Show all plans" onAction={() => setFavPlans(false)} />
      ) : (
        <EmptyState
          icon="search-outline"
          title="No plans match these filters"
          message="Try fewer filters, or build a plan around exactly what you have."
          action="Clear filters"
          onAction={() => setFilters({})}
          secondary="Build a training plan"
          onSecondary={() => router.push('/plans/build')}
        />
      )}
    </Stack>
  );

  const workoutsTab = (
    <Stack gap={space.sm}>
      <ChipRow label="Kind of workout">
        <Chip
          label={fav.sessions.length ? `Favourites (${fav.sessions.length})` : 'Favourites'}
          icon={favSessions ? 'star' : 'star-outline'}
          selected={favSessions}
          onPress={() => setSectionId(favSessions ? LIBRARY_SECTIONS[0]!.id : FAVOURITES)}
          accessibilityLabel={`Favourite workouts${fav.sessions.length ? `, ${fav.sessions.length}` : ''}`}
        />
        {LIBRARY_SECTIONS.map((s) => (
          <Chip key={s.id} label={s.label} selected={!favSessions && s.id === section.id} onPress={() => setSectionId(s.id)} accessibilityLabel={`${s.label} workouts`} />
        ))}
      </ChipRow>
      <Row gap={space.xs} align="center">
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          Filter by style
        </Text>
        <InfoButton topic="premade_tags" size={16} label="About workout tags" />
      </Row>
      <ChipRow label="Workout tags">
        {LIBRARY_TAGS.map((t) => (
          <Chip key={t} label={SESSION_TAG_LABELS[t]} selected={tags.includes(t)} icon={tags.includes(t) ? 'checkmark' : undefined} onPress={() => toggleTag(t)} />
        ))}
        {tags.length > 0 && <Chip label="Clear" icon="refresh" onPress={() => setTags([])} accessibilityLabel="Clear workout tags" />}
      </ChipRow>
      <Row gap={space.xs} align="center">
        <Text variant="caption" tone="muted" style={{ flex: 1 }} accessibilityLiveRegion="polite">
          {favSessions ? 'Workouts you starred, of every kind.' : section.hint} {sessions.length} workout{sessions.length === 1 ? '' : 's'}.
        </Text>
        <InfoButton topic="premade_versions" size={16} label="About workout versions" />
      </Row>
      {!favSessions && COMPARE_KINDS.includes(section.id as SessionKind) && (
        <Group>
          <ListRow
            icon="git-compare-outline"
            title={`Compare ${section.label.toLowerCase()} versions`}
            subtitle="Focus, muscles, time, sets and equipment side by side."
            onPress={() => router.push({ pathname: '/plans/compare', params: { kind: section.id } })}
          />
        </Group>
      )}
      {sessions.length ? (
        <Group>
          {sessions.map((s) => (
            <SessionRow
              key={s.id}
              session={s}
              meta={meta.get(s.id) ?? { exercises: s.exercises.length, minutes: 0 }}
              saved={saved.sessions.has(s.id)}
              favorite={fav.sessions.includes(s.id)}
              onPress={() => router.push({ pathname: '/plans/session/[id]', params: { id: s.id } })}
            />
          ))}
        </Group>
      ) : favSessions && !fav.sessions.length ? (
        <EmptyState icon="star-outline" title="No favourite workouts yet" message="Tap the star on a workout to keep it here, without saving a copy." action="Browse workouts" onAction={() => setSectionId(LIBRARY_SECTIONS[0]!.id)} />
      ) : (
        <EmptyState icon="search-outline" title={favSessions ? 'No favourite workouts with these tags' : `No ${section.label.toLowerCase()} workouts with these tags`} message="Try fewer tags, or another kind of workout." action="Clear tags" onAction={() => setTags([])} />
      )}
    </Stack>
  );

  return (
    <Screen title="Explore training plans" subtitle="Premade plans and workouts, or a plan built around your week." back width="default">
      <FadeIn>
        <Group>
          <ListRow
            icon="construct-outline"
            title="Build a training plan"
            subtitle="Tell Forge your days, time, goal and equipment."
            onPress={() => router.push('/plans/build')}
            accessibilityLabel={`Build a training plan. ${CUSTOM_PLAN.description}`}
          />
        </Group>
      </FadeIn>
      <Segmented
        accessibilityLabel="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'plans', label: `Plans (${PREMADE_PLANS.length})` },
          { value: 'workouts', label: `Workouts (${PREMADE_SESSIONS.length})` },
        ]}
      />
      {tab === 'plans' ? plansTab : workoutsTab}

      <Sheet visible={editing != null} onClose={() => setEditing(null)} title={editing ? FILTER_OPTIONS[editing].title : ''}>
        {editing && (
          <OptionList
            options={[{ value: '', label: 'Any' }, ...FILTER_OPTIONS[editing].options]}
            value={filters[editing] == null ? '' : String(filters[editing])}
            onChange={(v) => {
              setFilter(editing, v === '' ? null : v);
              setEditing(null);
            }}
          />
        )}
      </Sheet>
    </Screen>
  );
}
