import { useMemo, useState } from 'react';

import { dayKey, formatClock, parseDay, today } from '@/core/dates';
import { weightSummary } from '@/core/health/weight';
import { displayWeight, fromKg, trimNumber } from '@/core/units';
import { BODY_FAT_METHOD_LABELS, listMeasurements, weighIns, type BodyFatMethod, type Measurement } from '@/db/repos/body';
import { WeightChart } from '@/features/body/WeightChart';
import { WeightSheet } from '@/features/body/WeightSheet';
import { formatDelta, formatKg, longDate, shortDate } from '@/features/health/format';
import { Note, SourceBadge } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { LineChart } from '@/ui/charts';
import { Segmented } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Card, IconButton, Row } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['body_measurements'];

export default function WeightScreen() {
  const prefs = usePrefs();
  const u = prefs.unit_weight;
  const t = today();
  const [tab, setTab] = useState<'weight' | 'body_fat'>('weight');
  const [sheet, setSheet] = useState<{ entry: Measurement | null } | null>(null);
  const w = useLive(() => weighIns(undefined, t), [t], TABLES);
  const history = useLive(() => listMeasurements(tab, { limit: 365 }), [tab], TABLES);
  const s = useMemo(() => weightSummary(w, t), [w, t]);
  const fat = useMemo(() => (tab === 'body_fat' ? [...history].reverse().map((m) => ({ x: parseDay(m.date).getTime(), y: m.value, label: shortDate(m.date) })) : []), [history, tab]);

  return (
    <Screen title="Weight" back right={<IconButton name="add" label={tab === 'weight' ? 'Log weight' : 'Log body fat'} onPress={() => setSheet({ entry: null })} />}>
      <Segmented
        options={[
          { value: 'weight', label: 'Weight' },
          { value: 'body_fat', label: 'Body fat' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'weight' ? (
        <>
          <Row gap={space.sm}>
            <StatTile label="Latest" value={formatKg(s.latestKg, u)} sub={s.latestDate ? shortDate(s.latestDate) : 'No weigh-ins'} />
            <StatTile label="Trend (est.)" value={formatKg(s.trendKg, u)} sub="Smoothed weight" accent />
          </Row>
          <Row gap={space.sm}>
            <StatTile label="7-day average" value={formatKg(s.avg7Kg, u)} sub={s.avg7Kg != null && s.prevAvg7Kg != null ? `${formatDelta(fromKg(s.avg7Kg - s.prevAvg7Kg, u), u)} vs last week` : undefined} />
            <StatTile
              label="Weekly rate"
              value={s.rateKgPerWeek == null ? '—' : formatDelta(fromKg(s.rateKgPerWeek, u), `${u}/wk`)}
              sub={s.rateKgPerWeek == null ? 'Needs 7+ days of data' : 'From the trend, last 2 weeks'}
            />
          </Row>
          <Card>
            <WeightChart weighIns={w} unit={u} today={t} />
          </Card>
        </>
      ) : (
        <Card style={{ gap: space.sm }}>
          <LineChart series={[{ points: fat, name: 'Body fat' }]} formatY={(v) => `${trimNumber(v, 1)}%`} formatX={(x) => shortDate(dayKey(x))} emptyText="Log at least two readings to see a chart" />
          <Note>Readings from different methods (scale, calipers, DEXA) aren’t directly comparable.</Note>
        </Card>
      )}

      <Section title="History">
        {history.length ? (
          <Group>
            {history.map((m) => (
              <ListRow
                key={m.id}
                title={tab === 'weight' ? `${displayWeight(m.value, u, 2)} ${u}` : `${trimNumber(m.value, 1)}%`}
                subtitle={[`${longDate(m.date)} · ${formatClock(m.measured_at)}`, m.method ? (BODY_FAT_METHOD_LABELS[m.method as BodyFatMethod] ?? m.method) : null, m.notes].filter(Boolean).join(' · ')}
                right={<SourceBadge source={m.source} />}
                onPress={() => setSheet({ entry: m })}
              />
            ))}
          </Group>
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
      {tab === 'weight' && <Note>The chart uses your first weigh-in of each day. All readings are listed here and can be edited or deleted.</Note>}
      <WeightSheet visible={!!sheet} entry={sheet?.entry} kind={tab} onClose={() => setSheet(null)} />
    </Screen>
  );
}
