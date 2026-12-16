import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { today, type DayKey } from '@/core/dates';
import { CONFIDENCE_TEXT, GAP_TEXT, readinessWorkoutText, type ReadinessGap } from '@/core/health/readiness';
import { sourcesSummary } from '@/core/health/source';
import { readinessFor, type ReadinessReport } from '@/db/repos/health';
import { useHealthPrefs } from '@/features/health/healthPrefs';
import { useLive } from '@/hooks/useLive';
import { Ring } from '@/ui/charts';
import { HeroCard, IconTile, InfoButton } from '@/ui/components';
import { Badge, Button, Card, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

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

/** Card, or a hero tinted with the readiness band colour. */
function Frame({ hero, color, onPress, accessibilityLabel, children }: { hero: boolean; color?: string; onPress?: () => void; accessibilityLabel?: string; children: ReactNode }) {
  if (hero)
    return (
      <HeroCard color={color} onPress={onPress} accessibilityLabel={accessibilityLabel}>
        {children}
      </HeroCard>
    );
  return (
    <Card onPress={onPress} accessibilityLabel={accessibilityLabel} style={{ gap: space.md }}>
      {children}
    </Card>
  );
}

/** Hero header: icon tile, "Readiness · Good" and the explanation button. */
function HeroHeader({ label, color }: { label: string; color: string }) {
  return (
    <Row justify="space-between">
      <Row gap={space.sm} style={{ flexShrink: 1 }}>
        <IconTile icon="pulse-outline" color={color} size={36} iconSize={19} />
        <Text variant="overline" tone="muted" style={{ flexShrink: 1 }}>
          {label}
        </Text>
      </Row>
      <InfoButton topic="health_readiness" />
    </Row>
  );
}

/**
 * Readiness in three states: nothing logged yet; some inputs but not enough for a fair estimate
 * ("Not enough data yet", with what is missing and how to add it); and a score with its
 * confidence, the inputs it used and where they came from. `hero` shows it as a screen's key
 * card (Health, Recovery) with an explanation button.
 */
export function ReadinessCard({ date = today(), showCta = true, maxReasons = 3, hero = false }: { date?: DayKey; showCta?: boolean; maxReasons?: number; hero?: boolean }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  const holds = useHealthPrefs().display.readinessHoldsProgression;
  // Key inputs that are absent from a score (the full list with how-to is on the Recovery screen).
  const missing = r.gaps.filter((g) => g === 'sleep' || g === 'checkin').map((g) => GAP_TEXT[g].title.charAt(0).toLowerCase() + GAP_TEXT[g].title.slice(1));
  const ctaStyle = hero ? { alignSelf: 'flex-start' as const } : undefined;
  if (r.score == null) {
    const nothing = r.components.length === 0;
    return (
      <Frame hero={hero}>
        {hero ? (
          <HeroHeader label="Readiness" color={c.accent} />
        ) : (
          <Text variant="overline" tone="muted">
            Readiness
          </Text>
        )}
        <Text variant={hero ? 'h2' : 'h3'}>{nothing ? 'How are you feeling today?' : 'Not enough data yet'}</Text>
        <Text variant="small" tone="muted">
          {nothing ? 'A 20-second check-in (sleep, soreness, stress, energy) gives a readiness estimate and a training suggestion.' : 'Forge only shows a readiness number when it has enough to go on. Add one of these:'}
        </Text>
        {!nothing && <BasedOn r={r} />}
        {nothing ? showCta && <Button title="Check in" icon="pulse-outline" onPress={() => router.push('/health/recovery')} style={ctaStyle} /> : <Gaps gaps={r.gaps} showCta={showCta} max={showCta ? 2 : 4} />}
        <Text variant="caption" tone="faint">
          {NOTE}
        </Text>
      </Frame>
    );
  }
  const band = readinessBand(r.score, c);
  const conf = r.confidence ? CONFIDENCE_TEXT[r.confidence] : null;
  const workoutText = readinessWorkoutText(r.score, holds);
  return (
    <Frame
      hero={hero}
      color={band.color}
      onPress={showCta ? () => router.push('/health/recovery') : undefined}
      accessibilityLabel={`Readiness ${r.score} out of 100, ${band.label}. ${r.adviceText ?? ''}. ${conf ?? ''}. Open recovery details.`}
    >
      {hero && <HeroHeader label={`Readiness · ${band.label}`} color={band.color} />}
      <Row gap={space.lg} align="center">
        <Ring value={r.score / 100} size={hero ? 96 : 84} stroke={hero ? 10 : 9} color={band.color} accessibilityLabel={`Readiness ${r.score} of 100`}>
          <Text variant={hero ? 'title' : 'h1'} tabular>
            {r.score}
          </Text>
        </Ring>
        <View style={{ flex: 1, gap: 4 }}>
          {!hero && (
            <Text variant="overline" tone="muted">
              Readiness · {band.label}
            </Text>
          )}
          <Text variant={hero ? 'h2' : 'h3'}>{r.adviceText}</Text>
          {r.confidence && <Badge label={r.confidence === 'high' ? 'High confidence' : r.confidence === 'medium' ? 'Medium confidence' : 'Low confidence'} tone={r.confidence === 'low' ? 'warning' : 'muted'} />}
        </View>
      </Row>
      <BasedOn r={r} />
      {workoutText && (
        <Text variant="small" tone="muted">
          {workoutText}
        </Text>
      )}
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
      {showCta && !r.signals.hasCheckin && <Button title="Check in" icon="pulse-outline" variant="secondary" onPress={() => router.push('/health/recovery')} style={ctaStyle} />}
      <Text variant="caption" tone="faint">
        {NOTE}
      </Text>
    </Frame>
  );
}

/**
 * Readiness as the top row of the Health tab's Today card: the score ring, the advice and the
 * band, opening the Recovery screen (inputs used, what is missing, the check-in). With no score
 * yet it asks for a check-in. The explanation and the medical note live on that screen.
 */
export function ReadinessRow({ date = today() }: { date?: DayKey }) {
  const { c } = useTheme();
  const r = useReadiness(date);
  const band = r.score != null ? readinessBand(r.score, c) : null;
  const conf = r.confidence === 'high' ? 'High confidence' : r.confidence === 'medium' ? 'Medium confidence' : r.confidence === 'low' ? 'Low confidence' : null;
  const title = r.score == null ? (r.components.length ? 'Not enough data yet' : 'How are you feeling today?') : (r.adviceText ?? band!.label);
  const sub = r.score == null ? (r.components.length ? 'Add a check-in or last night’s sleep' : 'Check in for an estimate') : [band!.label, conf].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={r.score != null ? `Readiness ${r.score} out of 100, ${band!.label}. ${r.adviceText ?? ''}. ${conf ?? ''}. Open recovery details.` : `Readiness: ${title} ${sub}. Open recovery and check in.`}
      onPress={() => router.push('/health/recovery')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: pressed ? c.surface2 : 'transparent' })}
      {...insetFocus}
    >
      <Ring value={(r.score ?? 0) / 100} size={52} stroke={6} color={band?.color ?? c.accent}>
        {r.score != null ? (
          <Text variant="h3" tabular>
            {r.score}
          </Text>
        ) : (
          <Icon name="pulse-outline" size={20} color={c.accent} />
        )}
      </Ring>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text variant="overline" tone="muted" numberOfLines={1}>
          Readiness
        </Text>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {sub}
        </Text>
      </View>
      <Icon name="chevron-forward" size={18} color={c.textFaint} />
    </Pressable>
  );
}
