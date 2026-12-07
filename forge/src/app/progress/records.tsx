import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { dayKey, formatDay } from '@/core/dates';
import { PR_LABELS, type PrKind } from '@/core/training/prs';
import { filteredPrs, filterOptions } from '@/db/repos/analytics';
import { listPrs } from '@/db/repos/sessions';
import { activeFilterCount, dimensionFilters, filterChips, loadFilters } from '@/features/analytics/filters';
import { recordsOverview } from '@/features/analytics/summary';
import { FactRow, tileIconColor, TileRow } from '@/features/settings/ui';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { FadeIn, HeroCard, IconTile, InfoButton } from '@/ui/components';
import { TextField } from '@/ui/inputs';
import { EmptyState, Group, Screen } from '@/ui/layout';
import { Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KINDS: (PrKind | 'all')[] = ['all', 'e1rm', 'weight', 'reps_at_weight', 'set_volume', 'session_volume', 'reps', 'duration', 'distance'];

export default function Records() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [kind, setKind] = useState<PrKind | 'all'>('all');
  const [query, setQuery] = useState('');
  // Uses the Progress screen's gym / training plan / equipment / exercise filters (not its dates).
  const saved = useLive(() => loadFilters(), [], ['kv:progress.filters']);
  const [useFilters, setUseFilters] = useState(true);
  const filtered = useFilters && activeFilterCount(saved) > 0;
  const chips = useLive(() => (activeFilterCount(saved) ? filterChips(saved, filterOptions()).filter((x) => x.value) : []), [saved], ['gyms', 'programs']);
  const prs = useLive(() => (filtered ? filteredPrs(dimensionFilters(saved), 500) : listPrs({ limit: 500 })), [filtered, saved], ['personal_records', 'workout_sessions']);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return prs.filter((p) => (kind === 'all' || p.kind === kind) && (!q || (p.exercise_name ?? '').toLowerCase().includes(q)));
  }, [prs, kind, query]);
  const present = new Set(prs.map((p) => p.kind));
  const overview = useMemo(() => recordsOverview(prs, Date.now()), [prs]);
  const latest = overview.latest as (typeof prs)[number] | null;

  return (
    <Screen back title="Personal records" subtitle="Your best lifts, sets and sessions" width="default">
      {chips.length > 0 && (
        <Row gap={space.xs} wrap>
          <Text variant="caption" tone="muted">
            {filtered ? 'Filtered:' : 'Filters off:'}
          </Text>
          {chips.map((ch) => (
            <Text key={ch.key} variant="caption" tone={filtered ? 'default' : 'faint'}>
              {ch.value}
            </Text>
          ))}
          <Chip label={filtered ? 'Show all' : 'Apply filters'} onPress={() => setUseFilters(!useFilters)} />
        </Row>
      )}
      {prs.length === 0 && filtered ? (
        <Card padded={false}>
          <EmptyState icon="funnel-outline" title="No records match these filters" message="Filters come from the Progress screen." action="Show all records" onAction={() => setUseFilters(false)} />
        </Card>
      ) : prs.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon="trophy-outline"
            title="No records yet"
            message="Records are found automatically when you beat a previous best, from your second session of an exercise onward."
            action="Go to training"
            onAction={() => router.push('/training')}
          />
        </Card>
      ) : (
        <>
          <FadeIn>
            <HeroCard color={c.gold}>
              <Row justify="space-between">
                <Row gap={space.sm} style={{ flexShrink: 1 }}>
                  <IconTile icon="trophy" color={tileIconColor(c, c.gold)} size={36} iconSize={19} />
                  <Text variant="overline" tone="muted">
                    Records
                  </Text>
                </Row>
                <InfoButton topic="progress_records" />
              </Row>
              <FactRow
                items={[
                  { label: 'records in total', value: overview.total.toLocaleString() },
                  { label: 'in the last 30 days', value: overview.recent.toLocaleString() },
                  { label: overview.exercises === 1 ? 'exercise' : 'exercises', value: overview.exercises.toLocaleString() },
                ]}
              />
              {latest && (
                <View style={{ gap: 2 }}>
                  <Text variant="caption" tone="muted">
                    Latest · {formatDay(dayKey(latest.achieved_at), 'short')}
                  </Text>
                  <Text variant="bodyStrong">
                    {latest.exercise_name ?? 'Exercise'} · {PR_LABELS[latest.kind]} {prValueText(latest, prefs.unit_weight, prefs.unit_distance)}
                  </Text>
                </View>
              )}
            </HeroCard>
          </FadeIn>
          <Stack gap={space.sm}>
            <TextField icon="search" placeholder="Search exercises" value={query} onChangeText={setQuery} accessibilityLabel="Search records by exercise" />
            <Row gap={space.xs} wrap>
              {KINDS.filter((k) => k === 'all' || present.has(k)).map((k) => (
                <Chip key={k} label={k === 'all' ? 'All' : PR_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
              ))}
            </Row>
          </Stack>
          {shown.length ? (
            <Group>
              {shown.map((p) => (
                <TileRow
                  key={p.id}
                  icon="trophy-outline"
                  color={c.gold}
                  title={p.exercise_name ?? 'Exercise'}
                  subtitle={`${PR_LABELS[p.kind]} · ${formatDay(dayKey(p.achieved_at), 'short')}`}
                  subtitleLines={3}
                  value={prValueText(p, prefs.unit_weight, prefs.unit_distance)}
                  onPress={() => router.push({ pathname: '/history/[id]', params: { id: p.session_id } })}
                />
              ))}
            </Group>
          ) : (
            <Card padded={false}>
              <EmptyState compact icon="search-outline" title="No records match" message="Try another exercise name or record type." action="Show all" onAction={() => (setQuery(''), setKind('all'))} />
            </Card>
          )}
          <Text variant="caption" tone="faint">
            Estimated 1-rep max records are calculated, not tested maxes. Records from edited or deleted workouts are recalculated automatically.
          </Text>
        </>
      )}
    </Screen>
  );
}
