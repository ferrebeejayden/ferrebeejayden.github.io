/**
 * Recent workouts on the Training tab: the last few finished workouts as compact rows (date,
 * name, duration, working sets, records), each opening the workout, and "See all" for the full
 * history. Working sets come from one query for the shown rows (useSessionStats).
 */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { formatDay, parseDay, relativeDay, WEEKDAY_SHORT, weekday } from '@/core/dates';
import { listSessions, type SessionSummary } from '@/db/repos/sessions';
import { InfoSection } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';
import { haptic } from '@/services/haptics';
import { Card, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { PrPill } from './history/SessionCard';
import { useSessionStats } from './history/useSessionStats';
import { durationText, setCount, setsText } from './historyModel';

/** Workouts shown. */
const SHOWN = 3;

export function RecentWorkouts() {
  const { c } = useTheme();
  const t = useToday();
  const list = useLive(() => listSessions({ limit: SHOWN }), [], ['workout_sessions', 'personal_records']);
  const stats = useSessionStats(list.map((s) => s.id));
  return (
    <InfoSection title="Recent workouts" action={list.length ? 'See all' : undefined} onAction={() => router.push('/history')}>
      {list.length ? (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          {list.map((s, i) => (
            <View key={s.id} style={i ? { borderTopWidth: 1, borderTopColor: c.border } : undefined}>
              <RecentRow s={s} sets={stats.get(s.id)?.sets ?? null} today={t} />
            </View>
          ))}
        </Card>
      ) : (
        <Card>
          <Text variant="small" tone="muted">
            Finished workouts show here, with their time, sets and records.
          </Text>
        </Card>
      )}
    </InfoSection>
  );
}

function RecentRow({ s, sets, today }: { s: SessionSummary; sets: number | null; today: string }) {
  const { c } = useTheme();
  const n = setCount(sets ?? s.set_count);
  const dur = durationText(s.duration_sec);
  // Each part wraps as one piece ("12 sets", not "12" then "sets").
  const line = [relativeDay(s.date, today), dur, setsText(n)]
    .filter(Boolean)
    .map((p) => p!.replace(/ /g, '\u00a0'))
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${s.name}, ${formatDay(s.date, 'long')}, ${setsText(n)}${dur ? `, ${dur}` : ''}${s.pr_count ? `, ${s.pr_count} record${s.pr_count === 1 ? '' : 's'}` : ''}`}
      onPress={() => {
        haptic('selection');
        router.push({ pathname: '/history/[id]', params: { id: s.id } });
      }}
      style={({ pressed }) => ({ minHeight: 60, paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: pressed ? c.surface2 : 'transparent', justifyContent: 'center' })}
      {...insetFocus}
    >
      <Row gap={space.md}>
        <DayChip date={s.date} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {s.name}
          </Text>
          <Text variant="small" tone="muted" numberOfLines={2}>
            {line}
          </Text>
        </View>
        {s.pr_count > 0 && <PrPill count={s.pr_count} />}
      </Row>
    </Pressable>
  );
}

/** Weekday and day number in a small tile (a compact DateBlock). */
function DayChip({ date }: { date: string }) {
  const { c } = useTheme();
  return (
    <View style={{ width: 44, paddingVertical: 4, borderRadius: radius.md, backgroundColor: c.surface2, alignItems: 'center' }}>
      <Text variant="caption" tone="muted" style={{ fontSize: 10, lineHeight: 12 }}>
        {WEEKDAY_SHORT[weekday(date)].toUpperCase()}
      </Text>
      <Text variant="bodyStrong" tabular>
        {parseDay(date).getDate()}
      </Text>
    </View>
  );
}
