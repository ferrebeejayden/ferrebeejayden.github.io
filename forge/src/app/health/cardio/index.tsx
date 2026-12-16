import { router } from 'expo-router';
import { useMemo } from 'react';

import { addDays, formatDay, formatMinutes, startOfWeek, today } from '@/core/dates';
import { CARDIO_LABELS } from '@/core/health/cardio';
import { sourceDescription } from '@/core/health/source';
import { cardioTotals, listCardio } from '@/db/repos/health';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { formatDist, paceOrSpeed, shortDate } from '@/features/health/format';
import { Note, SourceBadge } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { formatDistance } from '@/core/units';
import { BarChart } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Button, Card, IconButton } from '@/ui/primitives';

const TABLES = ['cardio_sessions', 'preferences', 'body_measurements'];
const WEEKS = 8;

const noBreak = (part: string) => part.replace(/ /g, '\u00a0');

export default function CardioList() {
  const color = useMetricColors().cardio;
  const prefs = usePrefs();
  const t = today();
  const u = prefs.unit_distance;
  const wk = startOfWeek(t, prefs.week_start);
  const week = useLive(() => cardioTotals(wk, t), [wk, t], TABLES);
  const month = useLive(() => cardioTotals(addDays(t, -29), t), [t], TABLES);
  const sessions = useLive(() => listCardio({ from: addDays(t, -365), to: t, limit: 200 }), [t], TABLES);

  const bars = useMemo(() => {
    const out: { label: string; value: number }[] = [];
    for (let i = WEEKS - 1; i >= 0; i--) {
      const from = addDays(wk, -7 * i);
      const to = addDays(from, 6);
      const min = sessions.filter((s) => s.date >= from && s.date <= to).reduce((a, s) => a + s.duration_sec / 60, 0);
      out.push({ label: i === 0 ? 'Now' : shortDate(from).split(' ')[1], value: Math.round(min) });
    }
    return out;
  }, [sessions, wk]);

  const kcalText = (k: number, est: boolean) => `${Math.round(k).toLocaleString()} kcal${est ? ' (est.)' : ''}`;

  const main = (
    <>
      <MetricHero
        metric="cardio"
        label="This week"
        value={formatMinutes(week.minutes)}
        caption={`${week.sessions} session${week.sessions === 1 ? '' : 's'}${week.distanceM ? ` · ${formatDistance(week.distanceM, u, 1)}` : ''}`}
        accessibilityLabel={`Cardio this week, ${formatMinutes(week.minutes)}, ${week.sessions} session${week.sessions === 1 ? '' : 's'}`}
      >
        <FactRow
          items={[
            { label: 'Last 30 days', value: formatMinutes(month.minutes) },
            { label: 'Sessions, 30 days', value: String(month.sessions) },
            month.kcal ? { label: month.anyEstimated ? 'Calories (est.)' : 'Calories', value: `${Math.round(month.kcal).toLocaleString()} kcal` } : null,
          ]}
        />
        <Button title="Log cardio" icon="add" onPress={() => router.push('/health/cardio/new')} style={{ alignSelf: 'flex-start' }} />
      </MetricHero>

      <PanelCard title="Minutes per week" icon="bar-chart-outline" iconColor={color} hint={`Last ${WEEKS} weeks`}>
        <BarChart bars={bars.map((b) => ({ ...b, color }))} formatValue={(v) => `${v}m`} />
      </PanelCard>
    </>
  );

  const side = (
    <>
      <InfoSection title="History">
        {sessions.length ? (
          <Group>
            {sessions.map((s) => {
              const ps = paceOrSpeed(s.activity, s.distance_m, s.duration_sec, s.avg_speed_kmh, u);
              const sub = [formatDay(s.date), formatDist(s.distance_m, u), ps, s.avg_hr ? `${Math.round(s.avg_hr)} bpm avg` : null, s.kcal != null ? kcalText(s.kcal, s.kcal_estimated === 1) : null]
                .filter(Boolean)
                .join(' · ');
              return (
                <ListRow
                  key={s.id}
                  title={CARDIO_LABELS[s.activity] ?? s.activity}
                  // Wrap only between items, never inside one ("11:32 /km" stays on one line).
                  subtitle={sub.split(' · ').map(noBreak).join(' · ')}
                  subtitleLines={4}
                  value={formatMinutes(s.duration_sec / 60)}
                  right={<SourceBadge hideManual source={s.source} />}
                  onPress={() => router.push(`/health/cardio/${s.id}`)}
                  accessibilityLabel={`${CARDIO_LABELS[s.activity] ?? s.activity}, ${formatMinutes(s.duration_sec / 60)}, ${sub}, ${sourceDescription(s.source)}`}
                />
              );
            })}
          </Group>
        ) : (
          <Card padded={false}>
            <EmptyState
              compact
              icon="bicycle-outline"
              title="No cardio yet"
              message="Log a walk, run, ride or any session. Workouts from Apple Health or Health Connect appear here too."
              action="Log cardio"
              onAction={() => router.push('/health/cardio/new')}
            />
          </Card>
        )}
      </InfoSection>
      <Note>Calories marked “est.” are estimates from activity, duration, pace, incline and your latest body weight. Actual burn varies from person to person.</Note>
    </>
  );

  return (
    <Screen title="Cardio" subtitle="Walks, runs, rides and other sessions" back width="default" right={<IconButton name="add" label="Log cardio" onPress={() => router.push('/health/cardio/new')} />}>
      <DetailSplit main={main} side={side} />
    </Screen>
  );
}
