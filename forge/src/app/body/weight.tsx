import { useMemo, useState } from 'react';

import { addDays, dayKey, formatClock, parseDay, today } from '@/core/dates';
import { goalProjection, weightSummary, type GoalProjection } from '@/core/health/weight';
import { sourceDescription } from '@/core/health/source';
import { pageWindow } from '@/core/paging';
import { displayWeight, fromKg, trimNumber } from '@/core/units';
import { BODY_FAT_METHOD_LABELS, dailyWeighIns, listMeasurements, type BodyFatMethod, type Measurement } from '@/db/repos/body';
import { getActiveGoal } from '@/db/repos/settings';
import { WeightChart } from '@/features/body/WeightChart';
import { WeightSheet } from '@/features/body/WeightSheet';
import { formatDelta, formatKg, longDate, shortDate } from '@/features/health/format';
import { Note, SourceBadge, SourceNote, withSource } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Button, Card, IconButton, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['body_measurements', 'preferences'];
const GOAL_TABLES = ['goals', 'body_measurements'];
/** History rows rendered at first and per "Show more": years of daily weigh-ins made 365 rows. */
const HISTORY_PAGE = 30;

export default function WeightScreen() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const t = today();
  const [tab, setTab] = useState<'weight' | 'body_fat'>('weight');
  const [sheet, setSheet] = useState<{ entry: Measurement | null } | null>(null);
  const [shown, setShown] = useState(HISTORY_PAGE);
  const daily = useLive(() => dailyWeighIns(undefined, t), [t], TABLES);
  const w = useMemo(() => daily.map((x) => ({ date: x.date, kg: x.kg })), [daily]);
  const latestSource = daily.length ? daily[daily.length - 1].source : null;
  const chartSources = daily.filter((x) => x.date >= addDays(t, -89)).map((x) => x.source);
  const history = useLive(() => listMeasurements(tab, { limit: 365 }), [tab], TABLES);
  const page = pageWindow(history.length, shown, HISTORY_PAGE);
  const s = useMemo(() => weightSummary(w, t), [w, t]);
  const goal = useLive(getActiveGoal, [], GOAL_TABLES);
  const startKg = goal?.start_weight_kg ?? s.points[0]?.trend ?? null;
  const projection = useMemo(() => (goal?.target_weight_kg != null && startKg != null ? goalProjection(s.points, startKg, goal.target_weight_kg, t) : null), [goal, startKg, s.points, t]);
  const fat = useMemo(() => (tab === 'body_fat' ? [...history].reverse().map((m) => ({ x: parseDay(m.date).getTime(), y: m.value, label: shortDate(m.date) })) : []), [history, tab]);

  return (
    <Screen title="Weight" back right={<IconButton name="add" label={tab === 'weight' ? 'Log weight' : 'Log body fat'} onPress={() => setSheet({ entry: null })} />}>
      <Segmented
        options={[
          { value: 'weight', label: 'Weight' },
          { value: 'body_fat', label: 'Body fat' },
        ]}
        value={tab}
        onChange={(v) => {
          setTab(v);
          setShown(HISTORY_PAGE);
        }}
      />
      {tab === 'weight' ? (
        <>
          <Row gap={space.sm}>
            <StatTile subLines={2} label="Latest" value={formatKg(s.latestKg, u)} sub={s.latestDate ? withSource([latestSource], shortDate(s.latestDate)) : 'No weigh-ins'} />
            <StatTile subLines={2} label="Trend (est.)" value={formatKg(s.trendKg, u)} sub="Smoothed weight" accent />
          </Row>
          <Row gap={space.sm}>
            <StatTile subLines={2} label="7-day average" value={formatKg(s.avg7Kg, u)} sub={s.avg7Kg != null && s.prevAvg7Kg != null ? `${formatDelta(fromKg(s.avg7Kg - s.prevAvg7Kg, u), u)} vs last week` : undefined} />
            <StatTile
              subLines={2}
              label="Weekly rate"
              value={s.rateKgPerWeek == null ? '—' : formatDelta(fromKg(s.rateKgPerWeek, u), `${u}/wk`)}
              sub={s.rateKgPerWeek == null ? 'Needs 7+ days of data' : 'From the trend, last 2 weeks'}
            />
          </Row>
          <Card style={{ gap: space.sm }}>
            <WeightChart weighIns={w} unit={u} today={t} />
            <SourceNote sources={chartSources} prefix="Weigh-ins from" />
          </Card>
          {projection && <GoalCard p={projection} u={u} />}
        </>
      ) : (
        <Card style={{ gap: space.sm }}>
          <LineChart series={[{ points: fat, name: 'Body fat' }]} formatY={(v) => `${trimNumber(v, 1)}%`} formatX={(x) => shortDate(dayKey(x))} emptyText="Log at least two readings to see a chart" />
          <Note>Readings from different methods (scale, calipers, DEXA) aren’t directly comparable.</Note>
        </Card>
      )}

      <Section title="History">
        {history.length ? (
          <>
            <Group>
              {history.slice(0, page.visible).map((m) => (
                <ListRow
                  key={m.id}
                  title={tab === 'weight' ? `${displayWeight(m.value, u, 2)} ${u}` : `${trimNumber(m.value, 1)}%`}
                  subtitle={[`${longDate(m.date)} · ${formatClock(m.measured_at)}`, m.method ? (BODY_FAT_METHOD_LABELS[m.method as BodyFatMethod] ?? m.method) : null, m.notes].filter(Boolean).join(' · ')}
                  right={<SourceBadge source={m.source} />}
                  onPress={() => setSheet({ entry: m })}
                  accessibilityLabel={`${tab === 'weight' ? `${displayWeight(m.value, u, 2)} ${u}` : `${trimNumber(m.value, 1)} percent`}, ${longDate(m.date)} at ${formatClock(m.measured_at)}, ${sourceDescription(m.source)}. Edit`}
                />
              ))}
            </Group>
            {page.remaining > 0 && <Button title={`Show ${Math.min(HISTORY_PAGE, page.remaining)} more`} variant="secondary" onPress={() => setShown(page.next)} />}
          </>
        ) : (
          <EmptyState
            icon="scale-outline"
            title={tab === 'weight' ? 'No weigh-ins yet' : 'No body-fat readings'}
            message={tab === 'weight' ? 'Log your weight a few times a week — the trend line does the rest.' : 'Log readings from a smart scale, calipers or a scan.'}
            action="Log now"
            onAction={() => setSheet({ entry: null })}
          />
        )}
      </Section>
      {tab === 'weight' && (
        <Note>
          The chart uses one weigh-in per day: the earliest from your highest-priority source (manual first unless you change it under Steps &amp; activity). All readings are listed here and can be edited or deleted.
        </Note>
      )}
      <WeightSheet visible={!!sheet} entry={sheet?.entry} kind={tab} onClose={() => setSheet(null)} />
    </Screen>
  );
}

function GoalCard({ p, u }: { p: GoalProjection; u: 'kg' | 'lb' }) {
  const eta =
    p.status === 'reached'
      ? 'Goal reached. You can set a new one in Profile → Profile & goal.'
      : p.status === 'on_track' && p.etaFrom
        ? `At your current trend: ${shortDate(p.etaFrom)}${p.etaTo ? ` – ${shortDate(p.etaTo)}` : ' or later'} (est.). The range moves as your trend changes.`
        : p.status === 'wrong_way'
          ? 'The trend is moving away from the goal right now.'
          : p.status === 'not_moving'
            ? 'The trend is roughly flat, so no completion date yet.'
            : 'Log a couple of weeks of weigh-ins to see a projection.';
  return (
    <Card>
      <Stack gap={space.sm}>
        <Row justify="space-between">
          <Text variant="h3">Goal {formatKg(p.targetKg, u)}</Text>
          <Text variant="small" tone="muted" tabular>
            {Math.round(p.progress * 100)}%
          </Text>
        </Row>
        <ProgressBar value={p.progress} />
        <Text variant="small" tone="muted">
          Started {formatKg(p.startKg, u)} · {p.remainingKg > 0 ? `${formatKg(p.remainingKg, u)} to go` : 'done'}
        </Text>
        <Text variant="caption" tone="faint">
          {eta}
        </Text>
      </Stack>
    </Card>
  );
}
