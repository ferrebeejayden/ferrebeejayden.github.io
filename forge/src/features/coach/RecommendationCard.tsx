import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { CATEGORY_LABELS, type CoachDestination, type CoachPriority, type Recommendation } from '@/core/coach/types';
import { Badge, Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { inlineTarget, space, type as typography } from '@/ui/tokens';

const PRIORITY: Record<CoachPriority, { label: string; tone: 'danger' | 'warning' | 'accent' | 'muted' }> = {
  high: { label: 'Look at this', tone: 'danger' },
  medium: { label: 'Suggestion', tone: 'warning' },
  low: { label: 'Option', tone: 'accent' },
  info: { label: 'Info', tone: 'muted' },
};

const ICON: Record<Recommendation['category'], IconName> = {
  overload: 'trending-up-outline',
  rep_range: 'repeat-outline',
  rest: 'timer-outline',
  weekly: 'calendar-outline',
  volume: 'bar-chart-outline',
  substitution: 'swap-horizontal-outline',
  recovery: 'bed-outline',
  plateau: 'pause-circle-outline',
  struggle: 'barbell-outline',
  schedule: 'calendar-clear-outline',
  goal: 'flag-outline',
  nutrition: 'restaurant-outline',
};

const DEST_ICON: Record<CoachDestination['kind'], IconName> = {
  exercise: 'barbell-outline',
  plan: 'create-outline',
  muscle: 'body-outline',
  training: 'calendar-outline',
};

/** Opens the screen a suggestion points to. Nothing is changed until the user does it there. */
export function openCoachDestination(to: CoachDestination) {
  switch (to.kind) {
    case 'exercise':
      return router.push({ pathname: '/exercises/[id]', params: { id: to.id } });
    case 'plan':
      return router.push({ pathname: '/programs/edit', params: { id: to.id } });
    case 'muscle':
      return router.push({ pathname: '/progress/muscles', params: { muscle: to.muscle } });
    case 'training':
      return router.push('/training');
  }
}

function Bullet({ children, tone = 'default' }: { children: string; tone?: 'default' | 'muted' }) {
  return (
    <Row gap={6} align="flex-start">
      <Text variant="small" tone="muted">
        •
      </Text>
      <Text variant="small" tone={tone} style={{ flex: 1 }}>
        {children}
      </Text>
    </Row>
  );
}

/** One coaching suggestion: what to consider, the options, and (expandable) why + the data used. */
export function RecommendationCard({ r, defaultOpen = false }: { r: Recommendation; defaultOpen?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const p = PRIORITY[r.priority];
  return (
    <Card padded={space.md}>
      <Stack gap={space.sm}>
        <Row justify="space-between" align="flex-start" gap={space.sm}>
          <Row gap={6} style={{ flex: 1 }}>
            <Icon name={ICON[r.category]} size={16} color={c.textMuted} />
            <Text variant="overline" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {CATEGORY_LABELS[r.category]}
            </Text>
          </Row>
          {r.insufficient ? <Badge label="Not enough data" tone="muted" /> : <Badge label={p.label} tone={p.tone} />}
        </Row>
        <Text variant="bodyStrong">{r.title}</Text>
        <Text variant="small">{r.detail}</Text>
        {r.options && r.options.length > 0 && (
          <Stack gap={4}>
            <Text variant="smallStrong" tone="muted">
              Options
            </Text>
            {r.options.map((o) => (
              <Bullet key={o}>{o}</Bullet>
            ))}
          </Stack>
        )}
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" aria-expanded={open} style={inlineTarget(typography.smallStrong.lineHeight)}>
          <Row gap={4}>
            <Text variant="smallStrong" tone="accent">
              {open ? 'Hide reasoning' : `Why? ${r.inputs.length ? `Reasoning & ${r.inputs.length} input${r.inputs.length > 1 ? 's' : ''}` : 'Reasoning'}`}
            </Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} color={c.accent} />
          </Row>
        </Pressable>
        {open && (
          <Stack gap={space.sm}>
            <Stack gap={4}>
              {r.reasoning.map((x) => (
                <Bullet key={x} tone="muted">
                  {x}
                </Bullet>
              ))}
            </Stack>
            {r.inputs.length > 0 && (
              <View style={{ backgroundColor: c.surface2, borderRadius: 12, padding: space.sm, gap: 4 }}>
                <Text variant="caption" tone="faint">
                  Data used ({r.confidence} confidence)
                </Text>
                {r.inputs.map((i) => (
                  <Row key={i.label + i.value} gap={space.sm} align="flex-start">
                    <Text variant="caption" tone="muted" style={{ width: 120 }}>
                      {i.label}
                    </Text>
                    <Text variant="caption" style={{ flex: 1 }} tabular>
                      {i.value}
                    </Text>
                  </Row>
                ))}
              </View>
            )}
          </Stack>
        )}
        {r.action && (
          <Button
            title={r.action.label}
            icon={DEST_ICON[r.action.to.kind]}
            size="sm"
            variant="tonal"
            accessibilityHint="Opens the screen. Nothing changes until you change it there."
            onPress={() => openCoachDestination(r.action!.to)}
            style={{ alignSelf: 'flex-start' }}
          />
        )}
        {r.exerciseId && r.action?.to.kind !== 'exercise' && (
          <Pressable onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: r.exerciseId! } })} accessibilityRole="link" style={inlineTarget(typography.caption.lineHeight)}>
            <Text variant="caption" tone="accent">
              Open exercise history
            </Text>
          </Pressable>
        )}
      </Stack>
    </Card>
  );
}
