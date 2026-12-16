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
import { answerCheckin, applyCheckin, checkinStatus, lastAutoAdjust, previewCheckin, runCheckin, skipCheckin, undoAutoAdjust, type CheckinPreview } from '@/features/nutrition/checkin';
import { nutritionNav } from '@/features/nutrition/nav';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { InfoButton } from '@/ui/components';
import { toast } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['nutrition_checkins', 'nutrition_targets', 'food_entries', 'body_measurements', 'goals', 'profile', 'preferences', ...DAY_STATUS_TABLES];
const STATUS: Record<Checkin['status'], { label: string; tone: 'success' | 'muted' | 'warning' }> = {
  applied: { label: 'Applied', tone: 'success' },
  skipped: { label: 'Kept', tone: 'muted' },
  pending: { label: 'Waiting', tone: 'warning' },
};

const k10 = (v: number) => formatKcal(roundKcal(v));

function Estimate({ p, unit }: { p: CheckinPreview; unit: 'kg' | 'lb' }) {
  const a = p.adaptive;
  return (
    <Card>
      <KeyValue label="Starting estimate" hint="From the formula (your profile)" value={`${k10(a.initial)} kcal`} />
      <KeyValue
        label="Adaptive estimate"
        hint={`80% range ${k10(a.interval80.low)}–${k10(a.interval80.high)} · confidence ${CONFIDENCE_LABEL[a.confidence].toLowerCase()}`}
        value={`${k10(a.estimate)} kcal`}
        strong
      />
      <KeyValue
        label="Average intake"
        hint={`${a.completeDays} complete days · ${Math.round(a.completeShare * 100)}% of the last ${WINDOW_DAYS} days`}
        value={a.avgIntake != null ? `${formatKcal(a.avgIntake)} kcal` : '—'}
      />
      <KeyValue
        label="Weight trend"
        hint={`${a.weighIns} weigh-in${a.weighIns === 1 ? '' : 's'}`}
        value={a.trendKgPerWeek != null ? `${a.trendKgPerWeek >= 0 ? '+' : '−'}${Math.abs(fromKg(a.trendKgPerWeek, unit)).toFixed(2)} ${unit}/week` : '—'}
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

function Recommendation({ from, to, held }: { from: number; to: number; held: boolean }) {
  const change = to - from;
  return (
    <Card level={2}>
      <Stack gap={space.xs}>
        <Text variant="small" tone="muted">
          {change === 0 ? 'Suggestion' : 'Suggested daily target'}
        </Text>
        <Text variant="metric" tabular accessibilityLabel={`${formatKcal(from)} to ${formatKcal(to)} kilocalories`}>
          {`${formatKcal(from)} → ${formatKcal(to)} kcal`}
        </Text>
        <Text variant="smallStrong" tone={change === 0 ? 'muted' : 'default'} tabular>
          {change === 0 ? (held ? 'Hold your current target' : 'Keep your current target') : `${change > 0 ? '+' : '−'}${formatKcal(Math.abs(change))} kcal a day`}
        </Text>
      </Stack>
    </Card>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <Stack gap={space.xs}>
      {lines.map((l) => (
        <Text key={l} variant="small">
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
      if (applyCheckin(id)) {
        haptic('success');
        toast('New targets applied');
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

  return (
    <Screen back title="Weekly check-in">
      <Text variant="small" tone="muted">
        Once a week, Forge compares the days you fully logged with how your weight trend moved, estimates what you actually burn, and suggests a small change. Nothing changes unless you choose.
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
          <Text variant="h3">{`${formatDay(p.from)} – ${formatDay(p.to)}`}</Text>
          <CheckinQuestions value={answers} onChange={setDraft} />
          <Recommendation from={p.currentKcal} to={p.decision.recommendedKcal} held={p.decision.heldByAnswers || p.decision.action === 'hold'} />
          {p.adaptive.missing.length > 0 && (
            <Notice tone="info">{`Not enough data to update your estimate yet. Still needed: ${p.adaptive.missing.join('; ')}. The estimate needs ${MIN_COMPLETE_DAYS} complete days and ${MIN_WEIGH_INS} weigh-ins in ${WINDOW_DAYS} days.`}</Notice>
          )}
          <Estimate p={p} unit={u} />
          <Section title="Why">
            <Lines lines={[...p.decision.reasons, ...p.adaptive.explanation]} />
          </Section>
          {p.warnings.map((w) => (
            <Notice key={w} tone="warning">
              {w}
            </Notice>
          ))}
          {p.projection && p.goalKg != null && (
            <Card>
              <KeyValue
                label="Goal weight"
                hint="From your adaptive estimate and this target; the further out, the less certain"
                value={p.projection.latest ? `${formatDay(p.projection.earliest)} – ${formatDay(p.projection.latest)}` : `${formatDay(p.projection.earliest)} or later`}
              />
            </Card>
          )}
          <Row gap={space.sm}>
            <Button title="Keep current" variant="secondary" style={{ flex: 1 }} onPress={() => decide(false)} accessibilityLabel="Keep your current targets" />
            <Button
              title={p.decision.change === 0 ? 'Confirm' : 'Apply'}
              style={{ flex: 1 }}
              onPress={() => decide(true)}
              accessibilityLabel={p.decision.change === 0 ? 'Confirm and keep your target' : `Apply ${formatKcal(p.decision.recommendedKcal)} kilocalories`}
            />
          </Row>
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

      <Notice tone="info">Better data, better estimates: answer “Was this day fully logged?” on your diary, and weigh in 3+ times a week, ideally in the morning.</Notice>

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
                right={<Badge label={(h.details?.autoAdjust as { applied?: boolean } | undefined)?.applied ? 'Auto' : STATUS[h.status].label} tone={STATUS[h.status].tone} />}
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
