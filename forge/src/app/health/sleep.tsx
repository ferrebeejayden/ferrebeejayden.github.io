import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatClock, formatDay, formatMinutes, range, today, weekday, WEEKDAY_LETTER } from '@/core/dates';
import { consistencyLabel, sleepStats } from '@/core/health/sleep';
import { sourceDescription } from '@/core/health/source';
import { formatClockMin } from '@/core/health/time';
import { effectiveSleep, sleepNights, type SleepRecord } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { formatSleep, longDate, shortDate } from '@/features/health/format';
import { SleepSheet } from '@/features/health/SleepSheet';
import { Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, HBars } from '@/ui/charts';
import { Segmented, Stepper } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Card, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['sleep_records', 'preferences'];

export default function SleepScreen() {
  const prefs = usePrefs();
  const t = today();
  const [days, setDays] = useState<7 | 30>(7);
  const [sheet, setSheet] = useState<{ record: SleepRecord | null; nap?: boolean } | null>(null);
  const goal = prefs.sleep_goal_min;

  const data = useLive(
    () => {
      const n30 = sleepNights(addDays(t, -29), t);
      return { n30, records: effectiveSleep(addDays(t, -59), t) };
    },
    [t],
    TABLES,
  );
  const from = addDays(t, -(days - 1));
  const nights = data.n30.filter((n) => n.date >= from);
  const s7 = sleepStats(
    data.n30.filter((n) => n.date >= addDays(t, -6)),
    goal,
  );
  const s30 = sleepStats(data.n30, goal);
  const s = days === 7 ? s7 : s30;
  const consistency = consistencyLabel(s.bedtimeSdMin);
  const napCount = nights.reduce((a, n) => a + (n.naps ?? 0), 0);
  const napMin = nights.reduce((a, n) => a + (n.napMin ?? 0), 0);

  const bars = useMemo(() => {
    const by = new Map(nights.map((n) => [n.date, n.durationMin]));
    return range(from, t).map((d, i) => ({ label: days === 7 ? WEEKDAY_LETTER[weekday(d)] : i % 7 === 0 ? shortDate(d).split(' ')[1] : '', value: (by.get(d) ?? 0) / 60 }));
  }, [nights, from, t, days]);

  const staged = data.records.filter((r) => r.date >= from && (r.deep_min != null || r.rem_min != null || r.light_min != null));
  const stageAvg = (k: 'deep_min' | 'rem_min' | 'light_min' | 'awake_min') => {
    const v = staged.map((r) => r[k]).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  const latestStaged = staged[0];

  return (
    <Screen title="Sleep" back right={<IconButton name="add" label="Log sleep" onPress={() => setSheet({ record: null })} />}>
      <Segmented
        options={[
          { value: 7, label: '7 days' },
          { value: 30, label: '30 days' },
        ]}
        value={days}
        onChange={setDays}
      />
      <Card style={{ gap: space.md }}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            Time asleep · last {days} days
          </Text>
          <Text variant="caption" tone="faint" tabular>
            Line = goal {formatMinutes(goal)}
          </Text>
        </Row>
        <BarChart bars={bars} goal={goal / 60} formatValue={(v) => formatMinutes(Math.round(v * 60))} height={150} />
        {!nights.length && (
          <Text variant="small" tone="muted" center>
            No sleep logged in this period yet.
          </Text>
        )}
        <SourceNote sources={nights.flatMap((n) => n.sources ?? [])} />
      </Card>

      <Row gap={space.sm}>
        <StatTile label="7-day average" value={formatSleep(s7.avgMin == null ? null : Math.round(s7.avgMin))} sub={s7.avgMin == null ? 'No nights yet' : vsGoal(s7.avgMin, goal)} />
        <StatTile label="30-day average" value={formatSleep(s30.avgMin == null ? null : Math.round(s30.avgMin))} sub={s30.avgMin == null ? 'No nights yet' : vsGoal(s30.avgMin, goal)} />
      </Row>
      <Row gap={space.sm}>
        <StatTile label="Nights at goal" value={s.goalMetPct == null ? '—' : `${Math.round(s.goalMetPct * 100)}%`} sub={`${s.nights} night${s.nights === 1 ? '' : 's'} logged`} />
        <StatTile label="Avg shortfall" value={s.avgDebtMin == null ? '—' : formatMinutes(Math.round(s.avgDebtMin))} sub="per night vs goal" />
      </Row>

      <Section title="Schedule">
        <Group>
          <ListRow title="Average bedtime" value={s.avgBedMin == null ? '—' : formatClockMin(s.avgBedMin)} />
          <ListRow title="Average wake time" value={s.avgWakeMin == null ? '—' : formatClockMin(s.avgWakeMin)} />
          <ListRow title="Bedtime consistency" subtitle={s.bedtimeSdMin == null ? 'Needs at least 3 nights with a bedtime' : `Bedtime varies by about ±${s.bedtimeSdMin} min`} value={consistency ?? '—'} />
          {s.avgQuality != null && <ListRow title="Average quality" value={`${s.avgQuality.toFixed(1)} / 5`} />}
          <ListRow
            title="Naps"
            subtitle={napCount ? `Average ${formatMinutes(Math.round(napMin / napCount))} · not counted in nightly totals` : 'None logged · naps are kept separate from nights'}
            value={`${napCount} in ${days} days`}
            onPress={() => setSheet({ record: null, nap: true })}
            accessibilityLabel={`Naps, ${napCount} in the last ${days} days. Log a nap`}
          />
        </Group>
        <Row justify="space-between" style={{ paddingHorizontal: 2, paddingTop: space.sm }}>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Sleep goal</Text>
            <Text variant="small" tone="muted">
              Most adults do best with 7–9 hours
            </Text>
          </View>
          <Stepper value={goal} onChange={(v) => updatePreferences({ sleep_goal_min: v })} step={15} min={240} max={720} format={(v) => formatMinutes(v)} label="Sleep goal" />
        </Row>
      </Section>

      {staged.length > 0 && (
        <Section title="Sleep stages" hint={`Imported from your device · average of ${staged.length} night${staged.length === 1 ? '' : 's'}`}>
          <Card style={{ gap: space.md }}>
            <HBars
              rows={[
                { label: 'Deep', value: stageAvg('deep_min') },
                { label: 'REM', value: stageAvg('rem_min') },
                { label: 'Light/core', value: stageAvg('light_min') },
                { label: 'Awake', value: stageAvg('awake_min') },
              ]}
              formatValue={(v) => formatMinutes(Math.round(v))}
            />
            {latestStaged && (
              <Text variant="caption" tone="faint" tabular>
                Last staged night ({shortDate(latestStaged.date)}): deep {formatMinutes(latestStaged.deep_min ?? 0)}, REM {formatMinutes(latestStaged.rem_min ?? 0)}, light {formatMinutes(latestStaged.light_min ?? 0)}.
              </Text>
            )}
            <Note>Wearable sleep stages are estimates and can differ between devices.</Note>
          </Card>
        </Section>
      )}

      <Section title="History" action="Log sleep" onAction={() => setSheet({ record: null })}>
        {data.records.length ? (
          <Group>
            {data.records.map((r) => (
              <ListRow
                key={r.id}
                title={formatDay(r.date)}
                subtitle={
                  [
                    r.is_nap === 1 ? 'Nap' : null,
                    r.bed_at && r.wake_at ? `${formatClock(r.bed_at)} – ${formatClock(r.wake_at)}` : 'Duration only',
                    r.quality ? `Quality ${r.quality}/5` : null,
                    r.awakenings ? `Woke ${r.awakenings}×` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                value={formatMinutes(r.duration_min)}
                right={<SourceBadge source={r.source} />}
                onPress={() => setSheet({ record: r })}
                accessibilityLabel={`${r.is_nap === 1 ? 'Nap' : 'Night'} ending ${longDate(r.date)}, ${formatMinutes(r.duration_min)}, ${sourceDescription(r.source)}. Edit`}
              />
            ))}
          </Group>
        ) : (
          <EmptyState
            icon="moon-outline"
            title="No sleep logged"
            message="Log last night's bedtime and wake time. You can also import a CSV file, or sync Apple Health / Health Connect in the iPhone or Android app."
            action="Log sleep"
            onAction={() => setSheet({ record: null })}
          />
        )}
      </Section>

      <Note icon="medkit-outline">Forge tracks sleep habits; it can’t diagnose sleep problems. If poor sleep, loud snoring or daytime sleepiness persists, consider talking to a doctor or sleep professional.</Note>

      <SleepSheet visible={!!sheet} record={sheet?.record} nap={sheet?.nap} onClose={() => setSheet(null)} />
    </Screen>
  );
}

function vsGoal(avg: number, goal: number): string {
  const d = Math.round(avg - goal);
  if (Math.abs(d) < 5) return 'On goal';
  return `${formatMinutes(Math.abs(d))} ${d > 0 ? 'over' : 'under'} goal`;
}
