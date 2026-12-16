import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, formatClock, formatDay, formatMinutes, range, today, weekday, WEEKDAY_LETTER } from '@/core/dates';
import { consistencyLabel, sleepStats } from '@/core/health/sleep';
import { sourceDescription, sourceLabel } from '@/core/health/source';
import { formatClockMin } from '@/core/health/time';
import { effectiveSleep, sleepHistory, sleepNights, type SleepRecord, type SleepRecordStatus } from '@/db/repos/health';
import { updatePreferences } from '@/db/repos/settings';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { formatSleep, longDate, shortDate } from '@/features/health/format';
import { SleepSheet } from '@/features/health/SleepSheet';
import { Note, SourceBadge, SourceNote } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart, HBars } from '@/ui/charts';
import { Segmented, Stepper } from '@/ui/inputs';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Card, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['sleep_records', 'preferences'];
/** History rows shown before "Show all" (two weeks of nights). */
const HISTORY_SHOWN = 14;

export default function SleepScreen() {
  const color = useMetricColors().sleep;
  const prefs = usePrefs();
  const t = today();
  const [days, setDays] = useState<7 | 30>(7);
  // The Health tab's empty "Log last night" tile opens the log sheet straight away (?enter=1).
  const { enter } = useLocalSearchParams<{ enter?: string }>();
  const [sheet, setSheet] = useState<{ record: SleepRecord | null; nap?: boolean } | null>(enter === '1' ? { record: null } : null);
  const [allHistory, setAllHistory] = useState(false);
  const goal = prefs.sleep_goal_min;

  const data = useLive(
    () => {
      const n30 = sleepNights(addDays(t, -29), t);
      // Stages and averages use the counted records; History lists every record (nothing hidden).
      return { n30, records: effectiveSleep(addDays(t, -59), t), history: sleepHistory(addDays(t, -59), t) };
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
  const lastNight = data.n30.find((n) => n.date === t) ?? null;
  const avgText = formatSleep(s.avgMin == null ? null : Math.round(s.avgMin));

  const main = (
    <>
      <MetricHero
        metric="sleep"
        label={`Average · last ${days} days`}
        value={s.avgMin == null ? null : avgText}
        caption={s.avgMin == null ? 'No nights logged in this period yet' : `${vsGoal(s.avgMin, goal)} · goal ${formatMinutes(goal)}`}
        topic="health_sleep"
        accessibilityLabel={`Average sleep, last ${days} days, ${s.avgMin == null ? 'no nights logged' : `${avgText}, ${vsGoal(s.avgMin, goal)}`}`}
      >
        <FactRow
          items={[
            { label: 'Last night', value: lastNight ? formatSleep(lastNight.durationMin) : '—' },
            days === 7
              ? { label: '30-day average', value: formatSleep(s30.avgMin == null ? null : Math.round(s30.avgMin)) }
              : { label: '7-day average', value: formatSleep(s7.avgMin == null ? null : Math.round(s7.avgMin)) },
            // A count, not a percentage ring: "2 of 7" reads at a glance (the average's gap to the goal is in the caption).
            { label: 'Nights at goal', value: s.goalMetPct == null ? '—' : `${Math.round(s.goalMetPct * s.nights)} of ${s.nights}` },
          ]}
        />
      </MetricHero>

      <PanelCard title="Sleep per night" icon="bar-chart-outline" iconColor={color} hint={`Last ${days} days · line = goal ${formatMinutes(goal)} · ${s.nights} night${s.nights === 1 ? '' : 's'} logged`}>
        <BarChart bars={bars.map((b) => ({ ...b, color }))} goal={goal / 60} formatValue={(v) => formatMinutes(Math.round(v * 60))} height={150} />
        {!nights.length && (
          <Text variant="small" tone="muted" center>
            No sleep logged in this period yet.
          </Text>
        )}
        <SourceNote hideManual sources={nights.flatMap((n) => n.sources ?? [])} />
      </PanelCard>

      <InfoSection title="Schedule">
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
        <Card>
          <Row justify="space-between" gap={space.md}>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">Sleep goal</Text>
              <Text variant="small" tone="muted">
                Most adults do best with 7–9 hours
              </Text>
            </View>
            <Stepper value={goal} onChange={(v) => updatePreferences({ sleep_goal_min: v })} step={15} min={240} max={720} format={(v) => formatMinutes(v)} label="Sleep goal" />
          </Row>
        </Card>
      </InfoSection>

      {staged.length > 0 && (
        <PanelCard title="Sleep stages" icon="layers-outline" iconColor={color} hint={`Imported from your device · average of ${staged.length} night${staged.length === 1 ? '' : 's'}`}>
          <HBars
            color={color}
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
        </PanelCard>
      )}
    </>
  );

  const side = (
    <>
      <InfoSection title="History" action="Log sleep" onAction={() => setSheet({ record: null })}>
        {data.history.length ? (
          <Group>
            {(allHistory ? data.history : data.history.slice(0, HISTORY_SHOWN)).map(({ record: r, status }) => (
              <ListRow
                key={r.id}
                title={formatDay(r.date)}
                subtitle={
                  [
                    r.is_nap === 1 ? 'Nap' : null,
                    r.bed_at && r.wake_at ? `${formatClock(r.bed_at)} – ${formatClock(r.wake_at)}` : 'Duration only',
                    r.quality ? `Quality ${r.quality}/5` : null,
                    r.awakenings ? `Woke ${r.awakenings}×` : null,
                    overlapText(status),
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                value={formatMinutes(r.duration_min)}
                right={
                  <Row gap={4}>
                    {!status.counted && <Badge label="Not counted" tone="warning" />}
                    <SourceBadge hideManual source={r.source} />
                  </Row>
                }
                onPress={() => setSheet({ record: r })}
                accessibilityLabel={`${r.is_nap === 1 ? 'Nap' : 'Night'} ending ${longDate(r.date)}, ${formatMinutes(r.duration_min)}, ${sourceDescription(r.source)}${overlapText(status) ? `, ${overlapText(status)}` : ''}. Edit`}
              />
            ))}
            {!allHistory && data.history.length > HISTORY_SHOWN && <ListRow title={`Show all ${data.history.length}`} subtitle="Last 60 days" icon="chevron-down" onPress={() => setAllHistory(true)} chevron={false} />}
          </Group>
        ) : (
          <Card padded={false}>
            <EmptyState
              compact
              icon="moon-outline"
              title="No sleep logged"
              message="Log last night's bedtime and wake time, or import a file (a CSV or an Apple Health export)."
              action="Log sleep"
              onAction={() => setSheet({ record: null })}
            />
          </Card>
        )}
      </InfoSection>
      <Note icon="medkit-outline">Forge tracks sleep habits; it can’t diagnose sleep problems. If poor sleep, loud snoring or daytime sleepiness persists, consider talking to a doctor or sleep professional.</Note>
    </>
  );

  return (
    <Screen title="Sleep" subtitle="Nights, naps, schedule and consistency" back width="default" right={<IconButton name="add" label="Log sleep" onPress={() => setSheet({ record: null })} />}>
      <Segmented
        options={[
          { value: 7, label: '7 days' },
          { value: 30, label: '30 days' },
        ]}
        value={days}
        onChange={setDays}
      />
      <DetailSplit main={main} side={side} />
      <SleepSheet visible={!!sheet} record={sheet?.record} nap={sheet?.nap} onClose={() => setSheet(null)} />
    </Screen>
  );
}

function vsGoal(avg: number, goal: number): string {
  const d = Math.round(avg - goal);
  if (Math.abs(d) < 5) return 'On goal';
  return `${formatMinutes(Math.abs(d))} ${d > 0 ? 'over' : 'under'} goal`;
}

/** Why a History entry is or isn't counted, in words (never colour alone). */
function overlapText(status: SleepRecordStatus): string | null {
  if (!status.counted && status.replacedBy) return `${sourceLabel(status.replacedBy.source)} entry used instead`;
  if (!status.counted) return 'Overlaps another entry';
  const o = status.overlaps.find((x) => x.counted);
  if (o) return `Overlaps ${o.record.bed_at && o.record.wake_at ? `${formatClock(o.record.bed_at)} – ${formatClock(o.record.wake_at)}` : 'another entry'} (${formatMinutes(o.minutes)} shared, counted once)`;
  const replaced = status.overlaps[0];
  return replaced ? `Used instead of the ${sourceLabel(replaced.record.source)} entry` : null;
}
