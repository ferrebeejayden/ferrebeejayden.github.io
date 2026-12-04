import { router } from 'expo-router';
import { useMemo } from 'react';

import { addDays, formatDay, formatMinutes, startOfWeek, today } from '@/core/dates';
import { CARDIO_LABELS } from '@/core/health/cardio';
import { sourceDescription } from '@/core/health/source';
import { cardioTotals, listCardio } from '@/db/repos/health';
import { formatDist, paceOrSpeed, shortDate } from '@/features/health/format';
import { Note, SourceBadge } from '@/features/health/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { formatDistance } from '@/core/units';
import { BarChart } from '@/ui/charts';
import { EmptyState, Group, ListRow, Screen, Section, StatTile } from '@/ui/layout';
import { Card, IconButton, Row, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const TABLES = ['cardio_sessions', 'preferences', 'body_measurements'];
const WEEKS = 8;

const noBreak = (part: string) => part.replace(/ /g, '\u00a0');

export default function CardioList() {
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

  return (
    <Screen title="Cardio" back right={<IconButton name="add" label="Log cardio" onPress={() => router.push('/health/cardio/new')} />}>
      <Row gap={space.sm}>
        <StatTile
          subLines={2}
          label="This week"
          value={formatMinutes(week.minutes)}
          sub={`${week.sessions} session${week.sessions === 1 ? '' : 's'}${week.distanceM ? ` · ${formatDistance(week.distanceM, u, 1)}` : ''}`}
        />
        <StatTile subLines={2} label="Last 30 days" value={formatMinutes(month.minutes)} sub={month.kcal ? kcalText(month.kcal, month.anyEstimated) : `${month.sessions} sessions`} />
      </Row>

      <Card style={{ gap: space.sm }}>
        <Text variant="overline" tone="muted">
          Minutes per week
        </Text>
        <BarChart bars={bars} formatValue={(v) => `${v}m`} />
      </Card>

      <Section title="History" action="Log cardio" onAction={() => router.push('/health/cardio/new')}>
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
                  subtitleLines={3}
                  value={formatMinutes(s.duration_sec / 60)}
                  right={<SourceBadge source={s.source} />}
                  onPress={() => router.push(`/health/cardio/${s.id}`)}
                  accessibilityLabel={`${CARDIO_LABELS[s.activity] ?? s.activity}, ${formatMinutes(s.duration_sec / 60)}, ${sub}, ${sourceDescription(s.source)}`}
                />
              );
            })}
          </Group>
        ) : (
          <EmptyState
            icon="bicycle-outline"
            title="No cardio yet"
            message="Log a walk, run, ride or any session. Workouts from Apple Health or Health Connect appear here too."
            action="Log cardio"
            onAction={() => router.push('/health/cardio/new')}
          />
        )}
      </Section>
      <Note>Calories marked “est.” are estimates from activity, duration, pace, incline and your latest body weight. Actual burn varies from person to person.</Note>
    </Screen>
  );
}
