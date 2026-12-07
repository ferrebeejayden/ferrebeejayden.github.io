/** A finished workout in Workout history: date, name, duration, volume, working sets and PRs. */
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { formatClock, formatDay, parseDay, WEEKDAY_SHORT, weekday } from '@/core/dates';
import type { WeightUnit } from '@/core/units';
import type { SessionSummary } from '@/db/repos/sessions';
import { haptic } from '@/services/haptics';
import { MetaRow } from '@/ui/components';
import { Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { durationText, setsText, volumeText } from '../historyModel';

/** Gold "2 PRs" pill (always with the trophy and the word, never colour alone). */
export function PrPill({ count, label }: { count: number; label?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.goldDim, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Icon name="trophy" size={12} color={c.gold} />
      <Text variant="caption" color={c.gold} weight="700">
        {label ?? `${count} PR${count === 1 ? '' : 's'}`}
      </Text>
    </View>
  );
}

/** Weekday and day number, like a calendar page. */
export function DateBlock({ date, size = 52 }: { date: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, minHeight: size, borderRadius: radius.lg, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }}>
      <Text variant="overline" tone="muted">
        {WEEKDAY_SHORT[weekday(date)]}
      </Text>
      <Text variant="h2" tabular>
        {parseDay(date).getDate()}
      </Text>
    </View>
  );
}

export const SessionCard = memo(function SessionCard({ s, workingSets, volumeKg, unit }: { s: SessionSummary; workingSets: number | null; volumeKg: number | null; unit: WeightUnit }) {
  const { c } = useTheme();
  const sets = workingSets ?? s.set_count;
  const dur = durationText(s.duration_sec);
  const vol = volumeText(volumeKg, unit);
  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        router.push({ pathname: '/history/[id]', params: { id: s.id } });
      }}
      accessibilityRole="button"
      accessibilityLabel={`${s.name}, ${formatDay(s.date, 'long')}, ${setsText(sets)}${dur ? `, ${dur}` : ''}${vol ? `, ${vol} volume` : ''}${s.pr_count ? `, ${s.pr_count} records` : ''}`}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'flex-start',
        backgroundColor: pressed ? c.surface2 : c.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: c.border,
        padding: space.md,
      })}
      {...insetFocus}
    >
      <DateBlock date={s.date} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Row gap={space.sm} align="flex-start">
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="h3" numberOfLines={1}>
              {s.name}
            </Text>
            <Text variant="caption" tone="faint" numberOfLines={1}>
              {formatClock(s.started_at)}
            </Text>
          </View>
          {s.pr_count > 0 && <PrPill count={s.pr_count} />}
        </Row>
        <MetaRow
          items={[
            dur ? { icon: 'time-outline', label: dur } : null,
            vol ? { icon: 'barbell-outline', label: vol } : null,
            { icon: 'layers-outline', label: setsText(sets) },
          ]}
        />
        {!!s.exercise_names && (
          <Text variant="small" tone="faint" numberOfLines={2}>
            {s.exercise_names}
          </Text>
        )}
      </View>
    </Pressable>
  );
});
