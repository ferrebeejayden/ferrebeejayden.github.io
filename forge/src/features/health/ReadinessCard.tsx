import { router } from 'expo-router';
import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { readinessFor, type ReadinessReport } from '@/db/repos/health';
import { useLive } from '@/hooks/useLive';
import { Ring } from '@/ui/charts';
import { Button, Card, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export const READINESS_TABLES = ['recovery_checkins', 'sleep_records', 'activity_days', 'sets', 'workout_sessions', 'preferences'];

export function useReadiness(date: DayKey): ReadinessReport {
  return useLive(() => readinessFor(date), [date], READINESS_TABLES);
}

/** Band label + colour; the label always accompanies the colour. */
export function readinessBand(score: number, c: ReturnType<typeof useTheme>['c']): { label: string; color: string } {
  if (score >= 75) return { label: 'Ready', color: c.accent };
  if (score >= 60) return { label: 'Good', color: c.accent };
  if (score >= 45) return { label: 'Moderate', color: c.warning };
  return { label: 'Low', color: c.danger };
}

export function ReadinessCard({ date = today(), showCta = true, maxReasons = 3 }: { date?: DayKey; showCta?: boolean; maxReasons?: number }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  if (r.score == null) {
    return (
      <Card style={{ gap: space.md }}>
        <Text variant="overline" tone="muted">
          Readiness
        </Text>
        <Text variant="h3">How are you feeling today?</Text>
        <Text variant="small" tone="muted">
          A 20-second check-in (sleep, soreness, stress, energy) gives a readiness estimate and a training suggestion.
        </Text>
        {showCta && <Button title="Check in" icon="pulse-outline" onPress={() => router.push('/health/recovery')} />}
      </Card>
    );
  }
  const band = readinessBand(r.score, c);
  return (
    <Card onPress={showCta ? () => router.push('/health/recovery') : undefined} accessibilityLabel={`Readiness ${r.score} out of 100, ${band.label}. ${r.adviceText ?? ''}`} style={{ gap: space.md }}>
      <Row gap={space.lg} align="center">
        <Ring value={r.score / 100} size={84} stroke={9} color={band.color} accessibilityLabel={`Readiness ${r.score} of 100`}>
          <Text variant="h1" tabular>
            {r.score}
          </Text>
        </Ring>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="overline" tone="muted">
            Readiness · {band.label}
          </Text>
          <Text variant="h3">{r.adviceText}</Text>
          {!r.signals.hasCheckin && (
            <Text variant="caption" tone="faint">
              From sleep and device data only — check in for a fuller picture.
            </Text>
          )}
        </View>
      </Row>
      {r.reasons.slice(0, maxReasons).map((x) => (
        <Row key={x} gap={space.sm} align="flex-start">
          <Text variant="small" tone="muted">
            •
          </Text>
          <Text variant="small" tone="muted" style={{ flex: 1 }}>
            {x}
          </Text>
        </Row>
      ))}
      {showCta && !r.signals.hasCheckin && <Button title="Check in" icon="pulse-outline" variant="secondary" onPress={() => router.push('/health/recovery')} />}
      <Text variant="caption" tone="faint">
        An estimate to guide training, not medical advice.
      </Text>
    </Card>
  );
}
