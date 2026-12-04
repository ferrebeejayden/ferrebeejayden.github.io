import { useState } from 'react';

import { formatMinutes } from '@/core/dates';
import { MUSCLE_LABELS } from '@/core/types';
import { countOf, formatFluid, fromKg, trimNumber } from '@/core/units';
import { buildReport, periodBounds, reportCsv, reportText, shiftAnchor, type ReportPeriod } from '@/features/reports/report';
import { prValueText } from '@/features/workout/format';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { saveAndShare } from '@/services/files';
import { shareMessage, shareText as shareTextOut } from '@/services/share';
import { Segmented, toast } from '@/ui/inputs';
import { Screen, Section, StatTile } from '@/ui/layout';
import { Button, Card, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = [
  'workout_sessions',
  'sets',
  'personal_records',
  'scheduled_workouts',
  'food_entries',
  'nutrition_targets',
  'body_measurements',
  'sleep_records',
  'activity_days',
  'hydration_logs',
  'cardio_sessions',
  'habits',
  'habit_logs',
];

export default function ReportScreen() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const du = prefs.unit_distance;
  const day = useToday();
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [anchor, setAnchor] = useState(day);
  const r = useLive(() => buildReport(period, anchor, prefs.week_start), [period, anchor, prefs.week_start], TABLES);
  const isCurrent = periodBounds(period, day, prefs.week_start).from === r.from;
  const n = r.nutrition;
  const t = r.training;
  const [busy, setBusy] = useState(false);

  const shareText = async () => {
    const msg = shareMessage(await shareTextOut({ message: reportText(r, u, du, prefs.unit_fluid), title: `Forge report · ${r.label}`, filename: `forge-report-${r.from}.txt` }));
    if (msg) toast(msg);
  };
  const exportCsv = async () => {
    setBusy(true);
    try {
      const how = await saveAndShare(`forge-report-${r.from}.csv`, reportCsv(r, u), 'text/csv');
      if (how === 'downloaded') toast(`Downloaded forge-report-${r.from}.csv`);
      else if (how === 'saved') toast('Saved the CSV to the app folder');
    } catch {
      toast('Could not export the CSV. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title="Reports" subtitle="Everything you logged, in one place">
      <Segmented
        options={[
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' },
        ]}
        value={period}
        onChange={(v) => (setPeriod(v), setAnchor(day))}
      />
      <Row justify="space-between">
        <IconButton name="chevron-back" label="Previous period" onPress={() => setAnchor(shiftAnchor(period, anchor, -1))} />
        <Stack gap={0} style={{ alignItems: 'center' }}>
          <Text variant="h3">{r.label}</Text>
          {isCurrent && (
            <Text variant="caption" tone="faint">
              In progress · through today
            </Text>
          )}
        </Stack>
        <IconButton name="chevron-forward" label="Next period" disabled={isCurrent} onPress={() => setAnchor(shiftAnchor(period, anchor, 1))} />
      </Row>

      <Section title="Training">
        <Row gap={space.sm}>
          <StatTile style={{ flex: 1 }} label="Workouts" value={String(t.workouts)} sub={t.planned ? `of ${t.planned} planned` : undefined} />
          <StatTile style={{ flex: 1 }} label="Time" value={formatMinutes(t.minutes)} />
          <StatTile style={{ flex: 1 }} label="Hard sets" value={String(t.hardSets)} />
        </Row>
        <Card>
          <Stack gap={space.xs}>
            <Text variant="small" tone="muted">
              Volume {Math.round(fromKg(t.volumeKg, u)).toLocaleString()} {u}
              {t.cardio.sessions ? ` · Cardio ${t.cardio.sessions}× ${formatMinutes(t.cardio.minutes)}` : ''}
            </Text>
            {t.topMuscles.length ? (
              <Text variant="small" tone="muted">
                Most trained: {t.topMuscles.map((m) => `${MUSCLE_LABELS[m.muscle] ?? m.muscle} (${trimNumber(m.sets, 1)})`).join(', ')}
              </Text>
            ) : null}
            <Text variant="smallStrong">{t.prs.length ? `${t.prs.length} personal records` : 'No personal records this period'}</Text>
            {t.prs.slice(0, 8).map((p, i) => (
              <Text key={i} variant="small" tone="muted">
                {p.exercise} · {prValueText(p as never, u, du)}
              </Text>
            ))}
          </Stack>
        </Card>
      </Section>

      <Section title="Nutrition">
        {n.avg ? (
          <>
            <Row gap={space.sm}>
              <StatTile style={{ flex: 1 }} label="Avg calories" value={Math.round(n.avg.kcal).toLocaleString()} sub={n.target ? `target ${n.target.kcal.toLocaleString()}` : 'kcal'} />
              <StatTile style={{ flex: 1 }} label="Avg protein" value={`${Math.round(n.avg.protein)} g`} sub={n.target ? `target ${n.target.protein} g` : undefined} />
            </Row>
            <Text variant="small" tone="muted">
              Logged {n.loggedDays} of {n.days} days{n.target ? ` · within 10% of target on ${n.daysNearTarget}` : ''}. Carbs {Math.round(n.avg.carbs)} g · fat {Math.round(n.avg.fat)} g · fiber {Math.round(n.avg.fiber)}{' '}
              g on average.
            </Text>
          </>
        ) : (
          <Text variant="small" tone="muted">
            Nothing logged this period.
          </Text>
        )}
      </Section>

      <Section title="Body">
        {r.body.weighIns ? (
          <Row gap={space.sm}>
            <StatTile style={{ flex: 1 }} label="Trend weight (est.)" value={r.body.endTrendKg == null ? '—' : trimNumber(fromKg(r.body.endTrendKg, u), 1)} sub={u} />
            <StatTile
              style={{ flex: 1 }}
              label="Change"
              value={r.body.changeKg == null ? '—' : `${r.body.changeKg >= 0 ? '+' : ''}${trimNumber(fromKg(r.body.changeKg, u), 1)}`}
              sub={`${u} · ${countOf(r.body.weighIns, 'weigh-in')}`}
            />
          </Row>
        ) : (
          <Text variant="small" tone="muted">
            No weigh-ins this period.
          </Text>
        )}
      </Section>

      <Section title="Recovery & activity">
        <Row gap={space.sm}>
          <StatTile style={{ flex: 1 }} label="Avg sleep" value={r.sleep.avgMin == null ? '—' : formatMinutes(Math.round(r.sleep.avgMin))} sub={r.sleep.nights ? countOf(r.sleep.nights, 'night') : 'not logged'} />
          <StatTile
            style={{ flex: 1 }}
            label="Avg steps"
            value={r.activity.avgSteps == null ? '—' : Math.round(r.activity.avgSteps).toLocaleString()}
            sub={r.activity.daysWithSteps ? countOf(r.activity.daysWithSteps, 'day') : 'not logged'}
          />
          <StatTile
            style={{ flex: 1 }}
            label="Avg water"
            value={r.activity.avgWaterMl == null ? '—' : formatFluid(r.activity.avgWaterMl, prefs.unit_fluid)}
            sub={r.activity.waterDays ? countOf(r.activity.waterDays, 'day') : 'not logged'}
          />
        </Row>
        {r.sleep.shortNights > 0 && (
          <Text variant="caption" tone="faint">
            {r.sleep.shortNights} night{r.sleep.shortNights > 1 ? 's' : ''} under 6 hours.
          </Text>
        )}
      </Section>

      {r.habits.length > 0 && (
        <Section title="Habits">
          <Card>
            <Stack gap={space.xs}>
              {r.habits.map((h) => (
                <Row key={h.name} justify="space-between">
                  <Text variant="small">{h.name}</Text>
                  <Text variant="small" tone="muted" tabular>
                    {h.done}
                    {h.scheduled ? ` / ${h.scheduled}` : ''}
                  </Text>
                </Row>
              ))}
            </Stack>
          </Card>
        </Section>
      )}

      <Row gap={space.sm}>
        <Button title="Share summary" icon="share-outline" onPress={shareText} style={{ flex: 1 }} />
        <Button title="CSV" icon="document-text-outline" variant="secondary" loading={busy} onPress={() => void exportCsv()} accessibilityLabel="Export this report as CSV" />
      </Row>
      <Text variant="caption" tone="faint">
        Days with nothing logged count as not logged, not as zero. Trend weight and calorie burn are estimates.
      </Text>
    </Screen>
  );
}
