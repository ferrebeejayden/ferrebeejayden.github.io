import { useState } from 'react';

import { addDays, formatDay } from '@/core/dates';
import { confidenceLevel } from '@/core/nutrition/adaptive';
import { roundKcal } from '@/core/nutrition/energy';
import { formatKcal } from '@/core/nutrition/servings';
import { displayWeight, fromKg } from '@/core/units';
import { COMPLETE_DAYS_TABLE, listCheckins, type Checkin } from '@/db/repos/nutrition';
import { KeyValue, Notice } from '@/features/nutrition/components';
import { applyCheckin, checkinStatus, previewCheckin, runCheckin, skipCheckin, type CheckinPreview } from '@/features/nutrition/checkin';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['nutrition_checkins', 'nutrition_targets', 'food_entries', 'body_measurements', 'goals', 'profile', COMPLETE_DAYS_TABLE];
const STATUS: Record<Checkin['status'], { label: string; tone: 'success' | 'muted' | 'warning' }> = {
  applied: { label: 'Applied', tone: 'success' },
  skipped: { label: 'Skipped', tone: 'muted' },
  pending: { label: 'Waiting', tone: 'warning' },
};

function Stats({ p, unit }: { p: CheckinPreview; unit: 'kg' | 'lb' }) {
  const e = p.estimate;
  return (
    <Card>
      <KeyValue label="Average logged intake" hint={`${e.loggedDays} of ${e.days} days counted`} value={e.avgIntake != null ? `${formatKcal(e.avgIntake)} kcal` : '—'} />
      <KeyValue
        label="Trend weight"
        hint={`${e.weighIns} weigh-in${e.weighIns === 1 ? '' : 's'} in this period`}
        value={e.trendStart != null && e.trendEnd != null ? `${displayWeight(e.trendStart, unit, 1)} → ${displayWeight(e.trendEnd, unit, 1)} ${unit}` : '—'}
      />
      {e.kgPerWeek != null && <KeyValue label="Rate" value={`${e.kgPerWeek >= 0 ? '+' : '−'}${Math.abs(fromKg(e.kgPerWeek, unit)).toFixed(2)} ${unit}/week`} />}
      <KeyValue
        label="Maintenance estimate"
        hint={`Confidence ${Math.round((p.result.confidenceUsed ?? e.confidence) * 100)}% (${p.confidenceLevel})`}
        value={`${formatKcal(roundKcal(p.result.newTdee))} kcal`}
      />
      <Row gap={4} justify="flex-end">
        <Text variant="caption" tone="faint">
          What confidence means
        </Text>
        <InfoButton topic="checkin_confidence" size={15} />
      </Row>
    </Card>
  );
}

/** Shown under the buttons: a check-in never changes targets on its own. */
function NothingChanges() {
  return (
    <Text variant="caption" tone="faint">
      Nothing changes until you apply it. Changes are capped at 150 kcal a week.
    </Text>
  );
}

function Recommendation({ from, to }: { from: number; to: number }) {
  const change = to - from;
  return (
    <Card level={2}>
      <Stack gap={space.xs}>
        <Text variant="small" tone="muted">
          {change === 0 ? 'Recommendation' : 'Recommended daily target'}
        </Text>
        <Text variant="metric" tabular>
          {`${formatKcal(from)} → ${formatKcal(to)} kcal`}
        </Text>
        <Text variant="smallStrong" tone={change === 0 ? 'muted' : 'default'} tabular>
          {change === 0 ? 'Keep your current target' : `${change > 0 ? '+' : '−'}${formatKcal(Math.abs(change))} kcal a day`}
        </Text>
      </Stack>
    </Card>
  );
}

export default function CheckinScreen() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const status = useLive(checkinStatus, [], TABLES);
  const preview = useLive(() => previewCheckin(), [], TABLES);
  const history = useLive(() => listCheckins(12), [], ['nutrition_checkins']);
  const [early, setEarly] = useState(false);
  const last = history[0] ?? null;

  const decide = (apply: boolean) => {
    let id = status.pending?.id ?? null;
    if (!id) {
      const r = runCheckin();
      if (!r.ok) {
        toast(r.reason);
        return;
      }
      id = r.id;
    }
    if (apply) {
      if (applyCheckin(id)) {
        haptic('success');
        toast('New targets applied');
        setEarly(false);
      } else toast('Set your targets first.');
    } else {
      skipCheckin(id);
      toast('Kept your current targets');
      setEarly(false);
    }
  };

  const pending = status.pending;
  const showPreview = !pending && preview.ok && (status.due || early);
  const nextDate = last ? addDays(last.weekEnd, 8) : null;

  return (
    <Screen back title="Weekly check-in">
      <Text variant="small" tone="muted">
        Once a week, Forge compares what you logged with how your trend weight moved, estimates what you actually burn, and suggests a small, capped change to your calories.
      </Text>

      {pending ? (
        <Stack gap={space.md}>
          <Text variant="h3">{`${formatDay(pending.weekStart)} – ${formatDay(pending.weekEnd)}`}</Text>
          {pending.previousKcal != null && pending.recommendedKcal != null && <Recommendation from={pending.previousKcal} to={pending.recommendedKcal} />}
          <Card>
            <KeyValue label="Average logged intake" hint={`${pending.loggedDays} days counted`} value={pending.avgIntake != null ? `${formatKcal(pending.avgIntake)} kcal` : '—'} />
            <KeyValue label="Trend weight" value={pending.trendStartKg != null && pending.trendEndKg != null ? `${displayWeight(pending.trendStartKg, u, 1)} → ${displayWeight(pending.trendEndKg, u, 1)} ${u}` : '—'} />
            {pending.estTdee != null && (
              <KeyValue
                label="Maintenance estimate"
                hint={pending.confidence != null ? `Confidence ${Math.round(pending.confidence * 100)}% (${confidenceLevel(pending.confidence)})` : undefined}
                value={`${formatKcal(roundKcal(pending.estTdee))} kcal`}
              />
            )}
          </Card>
          <Section title="Why">
            <Stack gap={space.xs}>
              {pending.explanation.map((l) => (
                <Text key={l} variant="small">
                  {`• ${l}`}
                </Text>
              ))}
            </Stack>
          </Section>
          <Row gap={space.sm}>
            <Button title="Keep current" variant="secondary" style={{ flex: 1 }} onPress={() => decide(false)} />
            <Button title="Apply" style={{ flex: 1 }} onPress={() => decide(true)} disabled={pending.recommendedKcal == null} />
          </Row>
          <NothingChanges />
        </Stack>
      ) : !preview.ok ? (
        <Card>
          <EmptyState icon="pulse-outline" title="Not ready yet" message={preview.reason} action={/targets/i.test(preview.reason) ? 'Set targets' : undefined} onAction={nutritionNav.targets} />
        </Card>
      ) : showPreview ? (
        <Stack gap={space.md}>
          <Text variant="h3">{`${formatDay(preview.preview.from)} – ${formatDay(preview.preview.to)}`}</Text>
          <Recommendation from={preview.preview.currentKcal} to={preview.preview.result.recommendedKcal} />
          <Stats p={preview.preview} unit={u} />
          {!preview.preview.sufficiency.sufficient && preview.preview.sufficiency.missing.length > 0 && (
            <Notice tone="info">{`Not enough data to update maintenance yet: ${preview.preview.sufficiency.missing.join(' and ')} needed. Your estimate stays at ${formatKcal(roundKcal(preview.preview.priorTdee))} kcal.`}</Notice>
          )}
          <Section title="Why">
            <Stack gap={space.xs}>
              {preview.preview.result.explanation.map((l) => (
                <Text key={l} variant="small">
                  {`• ${l}`}
                </Text>
              ))}
            </Stack>
          </Section>
          {preview.preview.warnings.map((w) => (
            <Notice key={w} tone="warning">
              {w}
            </Notice>
          ))}
          {preview.preview.projection && preview.preview.goalKg != null && (
            <Card>
              <KeyValue
                label={`Goal ${displayWeight(preview.preview.goalKg, u, 1)} ${u}`}
                hint="Estimated from your current trend"
                value={`${formatDay(preview.preview.projection.earliest)} – ${formatDay(preview.preview.projection.latest)}`}
              />
            </Card>
          )}
          <Row gap={space.sm}>
            <Button title="Keep current" variant="secondary" style={{ flex: 1 }} onPress={() => decide(false)} />
            <Button title={preview.preview.result.change === 0 ? 'Confirm' : 'Apply'} style={{ flex: 1 }} onPress={() => decide(true)} />
          </Row>
          <NothingChanges />
        </Stack>
      ) : (
        <Card>
          <Stack gap={space.sm}>
            <Text variant="h3">You’re up to date</Text>
            <Text variant="small" tone="muted">
              {nextDate ? `Your next check-in is ready on ${formatDay(nextDate)}. Keep logging and weighing in.` : 'Keep logging and weighing in.'}
            </Text>
            <Button title="Check in early" variant="ghost" size="sm" style={{ alignSelf: 'flex-start' }} onPress={() => setEarly(true)} />
          </Stack>
        </Card>
      )}

      <Notice tone="info">Better data, better estimates: log everything you eat (mark days as fully logged) and weigh in 3+ times a week, ideally in the morning.</Notice>

      {history.length > 0 && (
        <Section title="History">
          <Group>
            {history.map((h) => (
              <ListRow
                key={h.id}
                title={`${formatDay(h.weekStart)} – ${formatDay(h.weekEnd)}`}
                subtitle={
                  h.previousKcal != null && h.recommendedKcal != null
                    ? `${formatKcal(h.previousKcal)} → ${formatKcal(h.recommendedKcal)} kcal${h.estTdee != null ? ` · maintenance ≈ ${formatKcal(roundKcal(h.estTdee))}` : ''}`
                    : undefined
                }
                right={<Badge label={STATUS[h.status].label} tone={STATUS[h.status].tone} />}
              />
            ))}
          </Group>
        </Section>
      )}

      <Text variant="caption" tone="faint">
        Check-in numbers are estimates based on your own logs and weigh-ins, not medical advice. Changes are capped at 150 kcal a week and never go below your estimated resting needs.
      </Text>
    </Screen>
  );
}
