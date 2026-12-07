import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { contextForPlan, resolveStandalone, sessionStats } from '@/core/training/planResolve';
import { EQUIPMENT_PLAN_LABELS, GOAL_LABELS, LEVEL_LABELS, SPLIT_LABELS, type PlanEquipment, type PlanGoal, type PlanLevel } from '@/core/training/planTypes';
import { CUSTOM_PLAN, FEATURED_SESSIONS, filtersForCategory, matchesFilters, PREMADE_PLANS, type PlanFilterKey, type PlanFilters } from '@/data/premade';
import { savedSources } from '@/db/repos/premade';
import { usePlanLookup, useUserEquipment } from '@/features/plans/hooks';
import { CustomPlanCard, PlanCard, SessionCard } from '@/features/plans/PlanCard';
import { useLive } from '@/hooks/useLive';
import { FadeIn, HeroCard, IconTile } from '@/ui/components';
import { OptionList, Sheet } from '@/ui/inputs';
import { Columns, EmptyState, Screen, Section } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type FilterKey = Exclude<PlanFilterKey, 'split'>;

const DAY_OPTIONS = [...new Set(PREMADE_PLANS.map((p) => p.daysPerWeek))].sort((a, b) => a - b);
const FILTER_OPTIONS: Record<FilterKey, { title: string; options: { value: string; label: string }[] }> = {
  days: { title: 'Days a week', options: DAY_OPTIONS.map((d) => ({ value: String(d), label: `${d} days a week` })) },
  level: { title: 'Experience', options: (Object.keys(LEVEL_LABELS) as PlanLevel[]).map((l) => ({ value: l, label: LEVEL_LABELS[l] })) },
  equipment: { title: 'Equipment', options: (Object.keys(EQUIPMENT_PLAN_LABELS) as PlanEquipment[]).map((e) => ({ value: e, label: EQUIPMENT_PLAN_LABELS[e] })) },
  goal: { title: 'Goal', options: (Object.keys(GOAL_LABELS) as PlanGoal[]).map((g) => ({ value: g, label: GOAL_LABELS[g] })) },
};
const FILTER_KEYS = Object.keys(FILTER_OPTIONS) as FilterKey[];

function filterLabel(k: FilterKey, f: PlanFilters): string | null {
  const v = f[k];
  if (v == null) return null;
  if (k === 'days') return `${v} days`;
  return FILTER_OPTIONS[k].options.find((o) => o.value === String(v))?.label ?? null;
}

/** Training plan library: the guided builder, premade plans with filters, and premade workouts. */
export default function PlansScreen() {
  const { category } = useLocalSearchParams<{ category?: string }>();
  const [filters, setFilters] = useState<PlanFilters>(() => filtersForCategory(category));
  const [editing, setEditing] = useState<FilterKey | null>(null);
  const lookup = usePlanLookup();
  const user = useUserEquipment();
  const saved = useLive(savedSources, [], ['programs', 'workout_templates']);

  const plans = PREMADE_PLANS.filter((p) => matchesFilters(p, filters));
  const active = Object.values(filters).some((v) => v != null);
  const sessions = useMemo(
    () =>
      FEATURED_SESSIONS.map((s) => {
        const st = sessionStats(resolveStandalone(s, contextForPlan(s.equipment, user), lookup), lookup);
        return { s, meta: { exercises: st.exercises, minutes: st.minutes } };
      }),
    [lookup, user],
  );
  const setFilter = (k: PlanFilterKey, v: string | null) => setFilters((f) => ({ ...f, [k]: v == null ? null : k === 'days' ? Number(v) : v }));

  return (
    <Screen title="Explore training plans" subtitle="Premade plans and workouts, or one built around your week." back width="wide">
      <FadeIn>
        <HeroCard>
          <Row gap={space.md} align="flex-start">
            <IconTile icon="construct-outline" size={48} />
            <Stack gap={4} style={{ flex: 1 }}>
              <Text variant="h2">Build a training plan</Text>
              <Text variant="small" tone="muted">
                Tell Forge your days, time, goal and equipment. It picks the split, exercises and weekly sets, and you can change anything before saving.
              </Text>
            </Stack>
          </Row>
          <Row>
            <Button title="Start building" icon="arrow-forward" onPress={() => router.push('/plans/build')} />
          </Row>
        </HeroCard>
      </FadeIn>

      <Section title="Premade training plans" hint="Every plan adapts its exercises to your equipment. Save a copy to make it yours.">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 4 }} accessibilityLabel="Filters">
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
          {active && <Chip label="Clear" icon="refresh" onPress={() => setFilters({})} accessibilityLabel="Clear all filters" />}
        </ScrollView>
        <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
          {plans.length === PREMADE_PLANS.length ? `${plans.length} plans` : `${plans.length} of ${PREMADE_PLANS.length} plans`}
        </Text>
        {plans.length ? (
          <Columns max={3}>
            {[
              ...plans.map((p) => (
                <FadeIn key={p.id} style={{ flex: 1 }}>
                  <PlanCard plan={p} saved={saved.plans.has(p.id)} onPress={() => router.push({ pathname: '/plans/[id]', params: { id: p.id } })} />
                </FadeIn>
              )),
              <CustomPlanCard key="custom" description={CUSTOM_PLAN.description} onPress={() => router.push('/plans/build')} />,
            ]}
          </Columns>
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
      </Section>

      <Section title="Premade workouts" hint="Single workouts to start right away or save to My workouts.">
        <Columns max={3}>
          {sessions.map(({ s, meta }) => (
            <SessionCard key={s.id} session={s} meta={meta} onPress={() => router.push({ pathname: '/plans/session/[id]', params: { id: s.id } })} />
          ))}
        </Columns>
      </Section>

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
