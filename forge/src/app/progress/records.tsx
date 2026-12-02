import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { dayKey, formatDay } from '@/core/dates';
import { PR_LABELS, type PrKind } from '@/core/training/prs';
import { listPrs } from '@/db/repos/sessions';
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
  const prs = useLive(() => listPrs({ limit: 500 }), [], ['personal_records']);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return prs.filter((p) => (kind === 'all' || p.kind === kind) && (!q || (p.exercise_name ?? '').toLowerCase().includes(q)));
  }, [prs, kind, query]);
  const present = new Set(prs.map((p) => p.kind));

  return (
    <Screen back title="Personal records">
      {prs.length === 0 ? (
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
