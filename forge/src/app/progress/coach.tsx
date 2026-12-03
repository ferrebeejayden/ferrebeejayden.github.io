import { useState } from 'react';

import type { CoachCategory, Recommendation } from '@/core/coach/types';
import { CATEGORY_LABELS } from '@/core/coach/types';
import { RecommendationCard } from '@/features/coach/RecommendationCard';
import { useCoach } from '@/features/coach/useCoach';
import { EmptyState, Screen, Section } from '@/ui/layout';
import { Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

type Filter = 'all' | CoachCategory;

export default function CoachScreen() {
  const coach = useCoach();
  const [filter, setFilter] = useState<Filter>('all');
  if (!coach) {
    return (
      <Screen back title="Coach">
        <EmptyState icon="bulb-outline" title="Coach unavailable" message="Something went wrong reading your logs. Try again after your next workout." />
      </Screen>
    );
  }
  const present = [...new Set(coach.recs.map((r) => r.category))];
  const shown = coach.recs.filter((r) => filter === 'all' || r.category === filter);
  const attention = shown.filter((r) => !r.insufficient && (r.priority === 'high' || r.priority === 'medium'));
  const options = shown.filter((r) => !r.insufficient && r.priority === 'low');
  const info = shown.filter((r) => r.insufficient || r.priority === 'info');
  const group = (title: string, list: Recommendation[], hint?: string) =>
    list.length > 0 && (
      <Section title={title} hint={hint}>
        <Stack gap={space.sm}>
          {list.map((r) => (
            <RecommendationCard key={r.id} r={r} />
          ))}
        </Stack>
      </Section>
    );
  return (
    <Screen back title="Coach" subtitle="Rule-based suggestions from your own logs">
      <Card level={2}>
        <Text variant="small" tone="muted">
          Simple, transparent rules applied to what you have logged — no AI, works offline, nothing leaves your device. Everything here is an option, not an order; tap “Why?” to see the reasoning and data. Estimates are
          marked est. Not medical advice.
        </Text>
      </Card>
      {present.length > 2 && (
        <Row gap={space.xs} wrap>
          <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
          {present.map((k) => (
            <Chip key={k} label={CATEGORY_LABELS[k]} selected={filter === k} onPress={() => setFilter(k)} />
          ))}
        </Row>
      )}
      {!shown.length && <EmptyState icon="checkmark-circle-outline" title="Nothing here" message="No suggestions in this category right now." />}
      {group('Worth a look', attention)}
      {group('Options for next time', options, 'Repeating what you did last time is always fine — these are ways to progress when you feel ready.')}
      {group('For your information', info)}
      <Text variant="caption" tone="faint">
        The optional AI assistant is separate and stays off unless you turn it on in Settings.
      </Text>
    </Screen>
  );
}
