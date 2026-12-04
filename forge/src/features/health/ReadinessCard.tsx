import { router, type Href } from 'expo-router';
import { View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { CONFIDENCE_TEXT, GAP_TEXT, type ReadinessGap } from '@/core/health/readiness';
import { sourcesSummary } from '@/core/health/source';
import { readinessFor, type ReadinessReport } from '@/db/repos/health';
import { useLive } from '@/hooks/useLive';
import { Ring } from '@/ui/charts';
import { Badge, Button, Card, Row, Text } from '@/ui/primitives';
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

const NOTE = 'An estimate to guide training, not medical advice.';

/** Where to add each missing input. */
export const GAP_ROUTE: Partial<Record<ReadinessGap, { label: string; href: Href }>> = {
  checkin: { label: 'Check in', href: '/health/recovery' },
  sleep: { label: 'Log sleep', href: '/health/sleep' },
  sleep_history: { label: 'Log sleep', href: '/health/sleep' },
  heart: { label: 'Add heart rate', href: '/health/recovery' },
};

/** Inputs that went into the estimate, grouped, with where each came from. */
export function readinessInputsUsed(r: ReadinessReport): { label: string; detail: string }[] {
  const keys = new Set(r.components.map((c) => c.key));
  const s = r.signals;
  const out: { label: string; detail: string }[] = [];
  if (keys.has('sleep')) out.push({ label: 'Sleep', detail: sourcesSummary(s.sleepSources).join(' · ') || 'Logged' });
  const checkin = (['soreness', 'stress', 'energy', 'motivation'] as const).filter((k) => keys.has(k));
  if (s.hasCheckin && (checkin.length || keys.has('sleep_quality'))) out.push({ label: 'Check-in', detail: 'Manual' });
  else if (keys.has('sleep_quality')) out.push({ label: 'Sleep quality', detail: sourcesSummary(s.sleepSources).join(' · ') || 'Logged' });
  if (keys.has('rhr')) out.push({ label: 'Resting HR', detail: sourcesSummary([s.restingHrSource]).join('') || 'Logged' });
  if (keys.has('hrv')) out.push({ label: 'HRV', detail: sourcesSummary([s.hrvSource]).join('') || 'Logged' });
  if (keys.has('load')) out.push({ label: 'Training load', detail: 'Your workouts' });
  return out;
}

function BasedOn({ r }: { r: ReadinessReport }) {
  const used = readinessInputsUsed(r);
  if (!used.length) return null;
  const text = used.map((u) => `${u.label} (${u.detail})`).join(', ');
  return (
    <Text variant="caption" tone="muted" accessibilityLabel={`Based on: ${text}`}>
      Based on: {text}
    </Text>
  );
}

function Gaps({ gaps, showCta, max }: { gaps: ReadinessGap[]; showCta: boolean; max: number }) {
  const shown = gaps.slice(0, max);
  if (!shown.length) return null;
  const actions = [
    ...new Map(
      shown
        .map((g) => GAP_ROUTE[g])
        .filter((x): x is NonNullable<typeof x> => !!x)
        .map((a) => [a.label, a]),
    ).values(),
  ].slice(0, 2);
  return (
    <View style={{ gap: space.sm }}>
      {shown.map((g) => (
        <View key={g} style={{ gap: 1 }}>
          <Text variant="smallStrong">{GAP_TEXT[g].title}</Text>
          <Text variant="small" tone="muted">
            {GAP_TEXT[g].how}
          </Text>
        </View>
      ))}
      {showCta && actions.length > 0 && (
        <Row gap={space.sm} wrap>
          {actions.map((a, i) => (
            <Button key={a.label} title={a.label} variant={i === 0 ? 'primary' : 'secondary'} style={{ flexGrow: 1 }} onPress={() => router.push(a.href)} />
          ))}
        </Row>
      )}
    </View>
  );
}

/**
 * Readiness in three states: nothing logged yet; some inputs but not enough for a fair estimate
 * ("Not enough data yet", with what is missing and how to add it); and a score with its
 * confidence, the inputs it used and where they came from.
 */
export function ReadinessCard({ date = today(), showCta = true, maxReasons = 3 }: { date?: DayKey; showCta?: boolean; maxReasons?: number }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  // Key inputs that are absent from a score (the full list with how-to is on the Recovery screen).
  const missing = r.gaps.filter((g) => g === 'sleep' || g === 'checkin').map((g) => GAP_TEXT[g].title.charAt(0).toLowerCase() + GAP_TEXT[g].title.slice(1));
  if (r.score == null) {
    const nothing = r.components.length === 0;
    return (
      <Card style={{ gap: space.md }}>
        <Text variant="overline" tone="muted">
          Readiness
        </Text>
        <Text variant="h3">{nothing ? 'How are you feeling today?' : 'Not enough data yet'}</Text>
        <Text variant="small" tone="muted">
          {nothing ? 'A 20-second check-in (sleep, soreness, stress, energy) gives a readiness estimate and a training suggestion.' : 'Forge only shows a readiness number when it has enough to go on. Add one of these:'}
        </Text>
        {!nothing && <BasedOn r={r} />}
        {nothing ? showCta && <Button title="Check in" icon="pulse-outline" onPress={() => router.push('/health/recovery')} /> : <Gaps gaps={r.gaps} showCta={showCta} max={showCta ? 2 : 4} />}
        <Text variant="caption" tone="faint">
          {NOTE}
        </Text>
      </Card>
    );
  }
  const band = readinessBand(r.score, c);
  const conf = r.confidence ? CONFIDENCE_TEXT[r.confidence] : null;
  return (
    <Card
      onPress={showCta ? () => router.push('/health/recovery') : undefined}
      accessibilityLabel={`Readiness ${r.score} out of 100, ${band.label}. ${r.adviceText ?? ''}. ${conf ?? ''}. Open recovery details.`}
      style={{ gap: space.md }}
    >
      <Row gap={space.lg} align="center">
        <Ring value={r.score / 100} size={84} stroke={9} color={band.color} accessibilityLabel={`Readiness ${r.score} of 100`}>
          <Text variant="h1" tabular>
            {r.score}
          </Text>
        </Ring>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="overline" tone="muted">
            Readiness · {band.label}
          </Text>
          <Text variant="h3">{r.adviceText}</Text>
          {r.confidence && <Badge label={r.confidence === 'high' ? 'High confidence' : r.confidence === 'medium' ? 'Medium confidence' : 'Low confidence'} tone={r.confidence === 'low' ? 'warning' : 'muted'} />}
        </View>
      </Row>
      <BasedOn r={r} />
      {showCta && missing.length > 0 && (
        <Text variant="caption" tone="muted">
          Not included yet: {missing.join(', ')}
        </Text>
      )}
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
      {!showCta && r.gaps.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text variant="smallStrong" tone="muted">
            To improve the estimate
          </Text>
          <Gaps gaps={r.gaps} showCta={false} max={3} />
        </View>
      )}
      {showCta && !r.signals.hasCheckin && <Button title="Check in" icon="pulse-outline" variant="secondary" onPress={() => router.push('/health/recovery')} />}
      <Text variant="caption" tone="faint">
        {NOTE}
      </Text>
    </Card>
  );
}
