import { useState } from 'react';

import { addDays, formatDay } from '@/core/dates';
import { parseAnswers, type CheckinAnswers } from '@/core/nutrition/checkinDecision';
import { roundKcal } from '@/core/nutrition/energy';
import { CONFIDENCE_LABEL, MIN_COMPLETE_DAYS, MIN_WEIGH_INS, WINDOW_DAYS } from '@/core/nutrition/expenditure';
import { formatKcal } from '@/core/nutrition/servings';
import { COVERAGE_NOTE } from '@/core/nutrition/safety';
import { fromKg } from '@/core/units';
import { DAY_STATUS_TABLES, listCheckins, type Checkin } from '@/db/repos/nutrition';
import { CheckinQuestions } from '@/features/nutrition/checkinUi';
import { KeyValue, Notice } from '@/features/nutrition/components';
import { RangeBar } from '@/features/nutrition/editor';
import { Disclosure } from '@/features/nutrition/forgeUi';
import { answerCheckin, applyCheckin, CHECKIN_WINDOW_DAYS, checkinStatus, lastAutoAdjust, previewCheckin, runCheckin, skipCheckin, undoAutoAdjust, type CheckinPreview } from '@/features/nutrition/checkin';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { HeroCard, InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Divider, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['nutrition_checkins', 'nutrition_targets', 'food_entries', 'body_measurements', 'goals', 'profile', 'preferences', ...DAY_STATUS_TABLES];
const STATUS: Record<Checkin['status'], { label: string; tone: 'success' | 'muted' | 'warning' }> = {
  applied: { label: 'Applied', tone: 'success' },
  skipped: { label: 'Kept', tone: 'muted' },
  pending: { label: 'Waiting', tone: 'warning' },
};

const k10 = (v: number) => formatKcal(roundKcal(v));
const CONFIDENCE_TONE = { high: 'success', moderate: 'info', low: 'muted' } as const;

function Stat({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub: string }) {
  return (
    <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Row gap={4} align="flex-end">
        <Text variant="h2" tabular>
          {value}
        </Text>
        {unit ? (
          <Text variant="caption" tone="muted" style={{ marginBottom: 3 }}>
            {unit}
          </Text>
        ) : null}
      </Row>
      <Text variant="caption" tone="faint">
        {sub}
      </Text>
    </Stack>
  );
}

/** What you really burn, from your own logs: the estimate, its 80 % range and the two inputs behind it. */
function Expenditure({ p, unit }: { p: CheckinPreview; unit: 'kg' | 'lb' }) {
  const a = p.adaptive;
  const range = { low: roundKcal(a.interval80.low), mid: roundKcal(a.estimate), high: roundKcal(a.interval80.high), spread: a.estimate > 0 ? a.halfWidth80 / a.estimate : 0 };
  const trend = a.trendKgPerWeek;
  return (
    <HeroCard>
      <Stack gap={space.xs}>
        <Row gap={space.sm}>
          <Text variant="overline" tone="muted" style={{ flex: 1 }}>
            Your maintenance
          </Text>
          <Badge label={`${CONFIDENCE_LABEL[a.confidence]} confidence`} tone={CONFIDENCE_TONE[a.confidence]} />
        </Row>
        <Row gap={6} align="flex-end">
          <Text variant="metricLarge" tabular accessibilityLabel={`About ${k10(a.estimate)} kilocalories a day`}>
            {k10(a.estimate)}
          </Text>
          <Text variant="small" tone="muted" style={{ marginBottom: 8 }}>
            kcal a day
          </Text>
        </Row>
        <Row gap={4}>
          <Text variant="small" tone="muted" style={{ flex: 1 }} tabular>
            {`Likely ${k10(a.interval80.low)}–${k10(a.interval80.high)} kcal`}
          </Text>
          <InfoButton topic="checkin_confidence" size={16} />
        </Row>
        <RangeBar range={range} />
      </Stack>
      <Divider />
      <Row gap={space.md} align="flex-start">
        {/* Both counts use one base: the days behind the average, or the whole window while the estimate waits. */}
        <Stat
          label="Average intake"
          value={a.avgIntake != null ? k10(a.avgIntake) : '—'}
          unit={a.avgIntake != null ? 'kcal' : undefined}
          sub={a.observation ? `${a.observation.completeDays} of ${a.observation.spanDays} days complete` : `${Math.round(a.completeShare * CHECKIN_WINDOW_DAYS)} of ${CHECKIN_WINDOW_DAYS} days complete`}
        />
        <Stat
          label="Weight trend"
          value={trend != null ? `${trend >= 0 ? '+' : '−'}${Math.abs(fromKg(trend, unit)).toFixed(2)}` : '—'}
          unit={trend != null ? `${unit}/week` : undefined}
          sub={`${a.weighIns} weigh-in${a.weighIns === 1 ? '' : 's'}${a.observation ? '' : ' counted so far'}`}
        />
      </Row>
      <Text variant="caption" tone="faint" tabular>
        {a.used ? `Started from your profile estimate of ${k10(a.initial)} kcal and moved with your data.` : `Your profile estimate was ${k10(a.initial)} kcal.`}
      </Text>
    </HeroCard>
  );
}

function Recommendation({ from, to, held, reasons }: { from: number; to: number; held: boolean; reasons: string[] }) {
  const change = to - from;
  return (
    <Card>
      <Stack gap={space.xs}>
        <Text variant="overline" tone="muted">
          {change === 0 ? 'This week' : 'Suggested daily target'}
        </Text>
        {change === 0 ? (
          <Text variant="metric" tabular>{`${formatKcal(from)} kcal`}</Text>
        ) : (
          <Row gap={space.sm} align="flex-end" wrap accessible accessibilityLabel={`${formatKcal(from)} to ${formatKcal(to)} kilocalories`}>
            <Text variant="h2" tone="muted" tabular style={{ marginBottom: 2 }}>
              {formatKcal(from)}
            </Text>
            <Text variant="h2" tone="muted" style={{ marginBottom: 2 }}>
              →
            </Text>
            <Text variant="metric" tabular>
              {formatKcal(to)}
            </Text>
            <Text variant="small" tone="muted" style={{ marginBottom: 4 }}>
              kcal
            </Text>
          </Row>
        )}
        <Text variant="smallStrong" tone={change === 0 ? 'muted' : 'default'} tabular>
          {change === 0 ? (held ? 'Hold your current target' : 'Keep your current target') : `${change > 0 ? '+' : '−'}${formatKcal(Math.abs(change))} kcal a day`}
        </Text>
        {reasons.map((r) => (
          <Text key={r} variant="small" tone="muted">
            {r}
          </Text>
        ))}
      </Stack>
    </Card>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <Stack gap={space.xs}>
      {lines.map((l) => (
        <Text key={l} variant="small" tone="muted">
          {`• ${l}`}
        </Text>
      ))}
    </Stack>
  );
}

export default function CheckinScreen() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const status = useLive(checkinStatus, [], TABLES);
  const pending = status.pending;
  const [draft, setDraft] = useState<CheckinAnswers>({});
  const answers: CheckinAnswers = pending ? { ...parseAnswers(pending.answers ?? null), ...draft } : draft;
  const preview = useLive(() => previewCheckin(pending?.weekEnd, answers), [pending?.weekEnd, JSON.stringify(answers)], TABLES);
  const history = useLive(() => listCheckins(12), [], ['nutrition_checkins']);
  const auto = useLive(lastAutoAdjust, [], ['nutrition_checkins']);
  const [early, setEarly] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const last = history[0] ?? null;

  const decide = (apply: boolean) => {
    let id = pending?.id ?? null;
    const r = id ? answerCheckin(id, answers) : runCheckin(undefined, answers);
    if (!r.ok) {
      toast(r.reason);
      return;
    }
    id = r.id;
    if (apply) {
      const unchanged = preview.ok && preview.preview.decision.change === 0;
      if (applyCheckin(id)) {
        haptic('success');
        toast(unchanged ? 'Check-in done. Your target stays the same' : 'New targets applied');
      } else toast('Set your targets first.');
    } else {
      skipCheckin(id);
      toast('Kept your current targets');
    }
    setEarly(false);
    setDraft({});
  };

  const showPreview = preview.ok && (!!pending || status.due || early);
  const nextDate = last ? addDays(last.weekEnd, 8) : null;
  const p = preview.ok ? preview.preview : null;

  const actions =
    showPreview && p ? (
      <Row gap={space.sm}>
        <Button title="Keep current" variant="secondary" style={{ flex: 1 }} onPress={() => decide(false)} accessibilityLabel="Keep your current targets" />
        <Button
          title={p.decision.change === 0 ? 'Confirm' : 'Apply'}
          style={{ flex: 1 }}
          onPress={() => decide(true)}
          accessibilityLabel={p.decision.change === 0 ? 'Confirm and keep your target' : `Apply ${formatKcal(p.decision.recommendedKcal)} kilocalories`}
        />
      </Row>
    ) : undefined;

  return (
    <Screen back title="Weekly check-in" footer={actions}>
      <Text variant="small" tone="muted">
        Forge compares the days you fully logged with your weight trend to see what you really burn. Nothing changes unless you choose.
      </Text>

      {auto && (
        <Notice tone="info">{`Auto-adjust changed your target by ${auto.change > 0 ? '+' : '−'}${formatKcal(Math.abs(auto.change))} kcal to ${formatKcal(auto.kcal)} (${formatDay(auto.checkin.weekEnd)}).`}</Notice>
      )}
      {auto && (
        <Button
          title="Undo automatic change"
          variant="secondary"
          size="sm"
          style={{ alignSelf: 'flex-start' }}
          accessibilityLabel="Undo the automatic calorie change"
          onPress={() => {
            if (undoAutoAdjust(auto.checkin.id)) toast('Automatic change undone; your earlier targets are back');
          }}
        />
      )}

      {!preview.ok ? (
        <Card>
          <EmptyState icon="pulse-outline" title="Not ready yet" message={preview.reason} action={/targets/i.test(preview.reason) ? 'Set targets' : undefined} onAction={nutritionNav.targets} />
        </Card>
      ) : showPreview && p ? (
        <Stack gap={space.md}>
          <Text variant="overline" tone="muted">{`${formatDay(p.from)} – ${formatDay(p.to)}`}</Text>
          <Expenditure p={p} unit={u} />
          {p.adaptive.missing.length > 0 && (
            <Notice tone="info">{`Not enough data to update your estimate yet. Still needed: ${p.adaptive.missing.join('; ')}. The estimate needs ${MIN_COMPLETE_DAYS} complete days and ${MIN_WEIGH_INS} weigh-ins in ${WINDOW_DAYS} days.`}</Notice>
          )}
          <Recommendation from={p.currentKcal} to={p.decision.recommendedKcal} held={p.decision.heldByAnswers || p.decision.action === 'hold'} reasons={p.decision.reasons} />
          {p.warnings.map((w) => (
            <Notice key={w} tone="warning">
              {w}
            </Notice>
          ))}
          <CheckinQuestions value={answers} onChange={setDraft} />
          {p.projection && p.goalKg != null && (
            <Card>
              <KeyValue
                label="Goal weight"
                hint="From your adaptive estimate and this target; the further out, the less certain"
                value={p.projection.latest ? `${formatDay(p.projection.earliest)} – ${formatDay(p.projection.latest)}` : `${formatDay(p.projection.earliest)} or later`}
              />
            </Card>
          )}
          <Stack gap={space.xs}>
            <Disclosure title={howOpen ? 'Hide how this was worked out' : 'How this was worked out'} open={howOpen} onToggle={() => setHowOpen((o) => !o)} />
            {howOpen && <Lines lines={p.adaptive.explanation} />}
          </Stack>
          <Text variant="caption" tone="faint">
            Nothing changes until you apply it. A check-in moves calories by at most 150 kcal and never below the lowest target Forge suggests for you.
          </Text>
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

      <Text variant="caption" tone="faint">
        Better data, better estimates: answer “Was this day fully logged?” on your diary, and weigh in 3+ times a week, ideally in the morning.
      </Text>

      {history.length > 0 && (
        <Section title="History">
          <Group>
            {history.map((h) => (
              <ListRow
                key={h.id}
                title={`${formatDay(h.weekStart)} – ${formatDay(h.weekEnd)}`}
                subtitle={
                  h.previousKcal != null && h.recommendedKcal != null
                    ? `${formatKcal(h.previousKcal)} → ${formatKcal(h.recommendedKcal)} kcal${h.estTdee != null ? ` · maintenance ≈ ${k10(h.estTdee)}` : ''}`
                    : undefined
                }
                right={
                  <Badge
                    label={(h.details?.autoAdjust as { applied?: boolean } | undefined)?.applied ? 'Auto' : h.status === 'applied' && h.previousKcal === h.recommendedKcal ? 'Kept' : STATUS[h.status].label}
                    tone={h.status === 'applied' && h.previousKcal === h.recommendedKcal ? 'muted' : STATUS[h.status].tone}
                  />
                }
              />
            ))}
          </Group>
        </Section>
      )}

      <Text variant="caption" tone="faint">
        {`Check-in numbers are estimates from your own logs and weigh-ins, not medical advice. ${COVERAGE_NOTE}`}
      </Text>
    </Screen>
  );
}
