import { useState } from 'react';

import { addDays, formatDay, formatMinutes, startOfWeek, today } from '@/core/dates';
import { MOBILITY_LABELS, mobilityWeeks, type MobilityActivity } from '@/core/health/mobility';
import { sourceDescription } from '@/core/health/source';
import { listMobility, type CardioSession } from '@/db/repos/health';
import { MetricHero, useMetricColors } from '@/features/health/dashboard';
import { MobilitySheet } from '@/features/health/MobilitySheet';
import { shortDate } from '@/features/health/format';
import { Note, SourceBadge } from '@/features/health/ui';
import { DetailSplit, FactRow, InfoSection, PanelCard } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { BarChart } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen } from '@/ui/layout';
import { Card, IconButton } from '@/ui/primitives';

const TABLES = ['cardio_sessions', 'preferences'];
const WEEKS = 8;

/** Mobility, stretching and yoga sessions (HH-17): kept apart from cardio. */
export default function MobilityScreen() {
  const color = useMetricColors().mobility;
  const prefs = usePrefs();
  const t = today();
  const wk = startOfWeek(t, prefs.week_start);
  const sessions = useLive(() => listMobility({ from: addDays(t, -365), to: t, limit: 300 }), [t], TABLES);
  const [sheet, setSheet] = useState<{ entry: CardioSession | null } | null>(null);
  const [all, setAll] = useState(false);
  const weeks = mobilityWeeks(sessions, t, prefs.week_start, WEEKS);
  const week = weeks[weeks.length - 1];
  const month = sessions.filter((s) => s.date > addDays(t, -30));
  const label = (a: string) => MOBILITY_LABELS[a as MobilityActivity] ?? a;
  const log = () => setSheet({ entry: null });

  const main = (
    <>
      <MetricHero
        metric="mobility"
        label="This week"
        value={formatMinutes(week.minutes)}
        caption={`${week.sessions} session${week.sessions === 1 ? '' : 's'} on ${week.days} day${week.days === 1 ? '' : 's'}`}
        accessibilityLabel={`Mobility this week, ${formatMinutes(week.minutes)}, ${week.sessions} sessions on ${week.days} days`}
      >
        <FactRow
          items={[
            { label: 'Last 30 days', value: formatMinutes(Math.round(month.reduce((a, s) => a + s.duration_sec, 0) / 60)) },
            { label: 'Sessions, 30 days', value: String(month.length) },
          ]}
        />
      </MetricHero>
      <PanelCard title="Minutes per week" icon="bar-chart-outline" iconColor={color} hint={`Last ${WEEKS} weeks, from ${formatDay(weeks[0].from)}`}>
        <BarChart bars={weeks.map((w) => ({ label: w.from === wk ? 'Now' : shortDate(w.from).split(' ')[1], value: w.minutes, color }))} formatValue={(v) => `${v}m`} />
      </PanelCard>
    </>
  );

  const side = (
    <>
      <InfoSection title="History">
        {sessions.length ? (
          <Group>
            {(all ? sessions : sessions.slice(0, 10)).map((s) => (
              <ListRow
                key={s.id}
                title={label(s.activity)}
                subtitle={[formatDay(s.date), s.notes].filter(Boolean).join(' · ')}
                value={formatMinutes(s.duration_sec / 60)}
                right={<SourceBadge hideManual source={s.source} />}
                onPress={() => setSheet({ entry: s })}
                accessibilityLabel={`${label(s.activity)}, ${formatMinutes(s.duration_sec / 60)}, ${formatDay(s.date)}, ${sourceDescription(s.source)}. Edit`}
              />
            ))}
            {!all && sessions.length > 10 && <ListRow title={`Show all ${sessions.length}`} icon="chevron-down" chevron={false} onPress={() => setAll(true)} />}
          </Group>
        ) : (
          <Card padded={false}>
            <EmptyState compact icon="leaf-outline" title="No sessions yet" message="Log stretching, yoga or a mobility routine: what you did and for how long." action="Log a session" onAction={log} />
          </Card>
        )}
      </InfoSection>
      <Note>Mobility sessions are kept apart from cardio: they don’t count toward cardio minutes, calories or workout days. Exercises like hip openers inside a workout are logged with the workout as usual.</Note>
    </>
  );

  return (
    <Screen title="Mobility" subtitle="Stretching, yoga and mobility sessions" back width="default" right={<IconButton name="add" label="Log a mobility session" onPress={log} />}>
      <DetailSplit main={main} side={side} />
      <MobilitySheet visible={!!sheet} entry={sheet?.entry} onClose={() => setSheet(null)} />
    </Screen>
  );
}
