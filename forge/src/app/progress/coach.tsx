import { router } from 'expo-router';
import { useState } from 'react';

import type { CoachCategory, Recommendation } from '@/core/coach/types';
import { CATEGORY_LABELS } from '@/core/coach/types';
import { RecommendationCard } from '@/features/coach/RecommendationCard';
import { useCoach } from '@/features/coach/useCoach';
import { InfoSection, tileIconColor } from '@/features/settings/ui';
import { IconTile } from '@/ui/components';
import { EmptyState, Screen } from '@/ui/layout';
import { Card, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

type Filter = 'all' | CoachCategory;

export default function CoachScreen() {
  const { c } = useTheme();
  const coach = useCoach();
  const [filter, setFilter] = useState<Filter>('all');
  if (!coach) {
    return (
      <Screen back title="Coach" width="default">
        <Card padded={false}>
          <EmptyState icon="bulb-outline" title="Coach unavailable" message="Something went wrong reading your logs. Try again after your next workout." />
        </Card>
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
      <InfoSection title={title} hint={hint}>
        <Stack gap={space.sm}>
          {list.map((r) => (
            <RecommendationCard key={r.id} r={r} />
          ))}
        </Stack>
      </InfoSection>
    );
  return (
    <Screen back title="Coach" subtitle="Suggestions from your own logs" width="default">
      <Card>
        <Row gap={space.md} align="flex-start">
          <IconTile icon="bulb-outline" color={tileIconColor(c, c.info)} size={36} iconSize={19} />
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            Simple, open rules applied to what you have logged. No AI, works offline, and nothing leaves your device. Everything here is an option, not an order; tap “Why?” to see the reasoning and the data. Estimates
            are marked est. Not medical advice.
          </Text>
        </Row>
      </Card>
      {present.length > 2 && (
        <Row gap={space.xs} wrap>
          <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
          {present.map((k) => (
            <Chip key={k} label={CATEGORY_LABELS[k]} selected={filter === k} onPress={() => setFilter(k)} />
          ))}
        </Row>
      )}
      {!shown.length && (
        <Card padded={false}>
          <EmptyState
            icon="checkmark-circle-outline"
            title={coach.recs.length ? 'Nothing in this category' : 'No suggestions yet'}
            message={coach.recs.length ? 'No suggestions in this category right now.' : 'Log a few workouts and suggestions based on your own progress appear here.'}
            action={coach.recs.length ? 'Show all' : 'Go to training'}
            onAction={() => (coach.recs.length ? setFilter('all') : router.push('/training'))}
          />
        </Card>
      )}
      {group('Worth a look', attention)}
      {group('Options for next time', options, 'Repeating what you did last time is always fine. These are ways to progress when you feel ready.')}
      {group('For your information', info)}
      <Text variant="caption" tone="faint">
        The optional AI assistant is separate and stays off unless you turn it on in Profile.
      </Text>
    </Screen>
  );
}
