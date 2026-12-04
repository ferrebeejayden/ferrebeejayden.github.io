import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { dayKey, formatDay } from '@/core/dates';
import { PR_LABELS, type PrKind } from '@/core/training/prs';
import { filteredPrs, filterOptions } from '@/db/repos/analytics';
import { listPrs } from '@/db/repos/sessions';
import { activeFilterCount, dimensionFilters, filterChips, loadFilters } from '@/features/analytics/filters';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { TextField } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Chip, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const KINDS: (PrKind | 'all')[] = ['all', 'e1rm', 'weight', 'reps_at_weight', 'set_volume', 'session_volume', 'reps', 'duration', 'distance'];

export default function Records() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const [kind, setKind] = useState<PrKind | 'all'>('all');
  const [query, setQuery] = useState('');
  // Uses the Progress screen's gym / program / equipment / exercise filters (not its dates).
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

  return (
    <Screen back title="Personal records">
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
        <EmptyState icon="funnel-outline" title="No records match these filters" message="Filters come from the Progress screen." action="Show all records" onAction={() => setUseFilters(false)} />
      ) : prs.length === 0 ? (
        <EmptyState icon="trophy-outline" title="No records yet" message="Records are detected automatically when you beat a previous best — from your second session of an exercise onward." />
      ) : (
        <>
          <TextField icon="search" placeholder="Search exercises" value={query} onChangeText={setQuery} />
          <Row gap={space.xs} wrap>
            {KINDS.filter((k) => k === 'all' || present.has(k)).map((k) => (
              <Chip key={k} label={k === 'all' ? 'All' : PR_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
            ))}
          </Row>
          <Text variant="caption" tone="faint">
            Est. 1RM records are calculated estimates, not tested maxes. Records from edited or deleted workouts are recalculated automatically.
          </Text>
          <Group>
            {shown.map((p) => (
              <ListRow
                key={p.id}
                icon="trophy-outline"
                iconColor={c.accent}
                title={p.exercise_name ?? 'Exercise'}
                subtitle={`${PR_LABELS[p.kind]} · ${formatDay(dayKey(p.achieved_at), 'short')}`}
                subtitleLines={3}
                value={prValueText(p, prefs.unit_weight, prefs.unit_distance)}
                onPress={() => router.push({ pathname: '/history/[id]', params: { id: p.session_id } })}
              />
            ))}
          </Group>
          {!shown.length && (
            <Text tone="muted" center>
              No records match.
            </Text>
          )}
        </>
      )}
    </Screen>
  );
}
