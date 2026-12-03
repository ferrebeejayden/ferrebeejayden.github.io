import { router } from 'expo-router';

import { Card, Icon, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { summarize, useCoach } from './useCoach';

/** Home dashboard card: the top coaching suggestions, linking to the Coach screen. */
export function CoachWidget() {
  const { c } = useTheme();
  const coach = useCoach();
  if (!coach) return null;
  const s = summarize(coach.recs);
  const weekly = coach.recs.find((r) => r.category === 'weekly');
  return (
    <Card onPress={() => router.push('/progress/coach')} accessibilityLabel={`Coach: ${s.count} suggestion${s.count === 1 ? '' : 's'}. Open coach`}>
      <Stack gap={space.sm}>
        <Row justify="space-between">
          <Row gap={6}>
            <Icon name="bulb-outline" size={18} color={c.accent} />
            <Text variant="overline" tone="muted">
              Coach
            </Text>
          </Row>
          <Row gap={2}>
            <Text variant="caption" tone="accent">
              {s.count ? `${s.count} suggestion${s.count === 1 ? '' : 's'}` : 'Open'}
            </Text>
            <Icon name="chevron-forward" size={14} color={c.accent} />
          </Row>
        </Row>
        {s.top.length ? (
          s.top.slice(0, 2).map((r) => (
            <Stack key={r.id} gap={2}>
              <Text variant="smallStrong" numberOfLines={2}>
                {r.title}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {r.detail}
              </Text>
            </Stack>
          ))
        ) : (
          <Stack gap={2}>
            <Text variant="smallStrong">No changes suggested — keep going</Text>
            {weekly && (
              <Text variant="caption" tone="muted" numberOfLines={2}>
                {weekly.title}
              </Text>
            )}
          </Stack>
        )}
        <Text variant="caption" tone="faint">
          Rule-based, from your own logs · works offline
        </Text>
      </Stack>
    </Card>
  );
}
