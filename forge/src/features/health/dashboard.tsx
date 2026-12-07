/**
 * Metric cards and hero headers for the Health dashboard and its detail screens. Each metric
 * keeps one colour (see metrics.ts) for its icon tile, progress bar and chart, always next to
 * its name; numbers stay in the text colours.
 */
import { useMemo, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import type { ExplanationKey } from '@/core/explanations';
import { HeroCard, IconTile, InfoButton } from '@/ui/components';
import { Icon, ProgressBar, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { HEALTH_METRIC_META, healthMetricColors, type HealthMetric } from './metrics';

/** Metric colours for the current theme (memoised per palette). */
export function useMetricColors(): Record<HealthMetric, string> {
  const { c } = useTheme();
  return useMemo(() => healthMetricColors(c), [c]);
}

export interface MetricCardProps {
  metric: HealthMetric;
  label?: string;
  /** Main number, or null for the empty state. */
  value: string | null;
  unit?: string;
  /** 0…1 toward a goal (bar in the metric colour). */
  progress?: number | null;
  caption?: string;
  /** Text for the empty state ("Not logged"). */
  emptyText?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** Dashboard card: icon tile and name, a strong number, a goal bar and a one-line caption. */
export function MetricCard({ metric, label, value, unit, progress, caption, emptyText = 'Not logged', onPress, accessibilityLabel, style, children }: MetricCardProps) {
  const { c } = useTheme();
  const color = useMetricColors()[metric];
  const meta = HEALTH_METRIC_META[metric];
  const body = (
    <>
      <Row justify="space-between" gap={space.sm}>
        <Row gap={space.sm} style={{ flexShrink: 1 }}>
          <IconTile icon={meta.icon} color={color} size={32} iconSize={17} />
          <Text variant="smallStrong" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {label ?? meta.label}
          </Text>
        </Row>
        {onPress && <Icon name={value == null ? 'add-circle-outline' : 'chevron-forward'} size={18} color={value == null ? color : c.textFaint} />}
      </Row>
      {value != null ? (
        <Row gap={5} align="flex-end" style={{ marginTop: space.xs }}>
          <Text variant="metric" numberOfLines={1} style={{ flexShrink: 1 }}>
            {value}
          </Text>
          {unit && (
            <Text variant="small" tone="muted" style={{ marginBottom: 3 }}>
              {unit}
            </Text>
          )}
        </Row>
      ) : (
        <Text variant="h3" tone="muted" style={{ marginTop: space.xs, minHeight: 32, textAlignVertical: 'center' }}>
          {emptyText}
        </Text>
      )}
      {progress != null && <ProgressBar value={progress} color={color} height={5} />}
      {caption && (
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {caption}
        </Text>
      )}
      {children}
    </>
  );
  const s: StyleProp<ViewStyle> = [{ flex: 1, backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border, padding: space.lg, gap: space.sm, minHeight: 148 }, style];
  if (!onPress) return <View style={s}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [s, pressed && { backgroundColor: c.surface2 }]} {...insetFocus}>
      {body}
    </Pressable>
  );
}

/**
 * The key number of a detail screen (today's steps, latest weight, average sleep) in a hero card
 * tinted with the metric's colour.
 */
export function MetricHero({
  metric,
  label,
  value,
  unit,
  caption,
  topic,
  aside,
  badge,
  children,
  accessibilityLabel,
  onPress,
}: {
  metric: HealthMetric;
  /** Overline text (defaults to the metric name). */
  label?: string;
  value: string | null;
  unit?: string;
  caption?: string;
  topic?: ExplanationKey;
  /** Ring, sparkline or button on the right of the number. */
  aside?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
  accessibilityLabel?: string;
  onPress?: () => void;
}) {
  const color = useMetricColors()[metric];
  const meta = HEALTH_METRIC_META[metric];
  return (
    <HeroCard color={color} onPress={onPress} accessibilityLabel={accessibilityLabel}>
      <Row justify="space-between">
        <Row gap={space.sm} style={{ flexShrink: 1 }}>
          <IconTile icon={meta.icon} color={color} size={36} iconSize={19} />
          <Text variant="overline" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {label ?? meta.label}
          </Text>
        </Row>
        {topic && <InfoButton topic={topic} />}
      </Row>
      <Row justify="space-between" align="center" gap={space.md}>
        <View style={{ flex: 1, gap: 2 }} accessible={!onPress} accessibilityLabel={onPress ? undefined : accessibilityLabel}>
          <Row gap={6} align="flex-end">
            <Text variant="metricLarge" numberOfLines={1} style={{ flexShrink: 1 }}>
              {value ?? '—'}
            </Text>
            {unit && value != null && (
              <Text variant="h3" tone="muted" style={{ marginBottom: 8 }}>
                {unit}
              </Text>
            )}
          </Row>
          {caption && (
            <Text variant="small" tone="muted">
              {caption}
            </Text>
          )}
          {badge}
        </View>
        {aside}
      </Row>
      {children}
    </HeroCard>
  );
}
