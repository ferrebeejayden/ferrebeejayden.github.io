import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatDay, formatDuration, MONTHS } from '@/core/dates';
import { listSessions, type SessionSummary } from '@/db/repos/sessions';
import { useLive } from '@/hooks/useLive';
import { TextField } from '@/ui/inputs';
import { EmptyState, ScreenHeader } from '@/ui/layout';
import { Card, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function History() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(50);
  const rows = useLive(() => listSessions({ limit, query: q.trim() || undefined }), [limit, q], ['workout_sessions', 'exercise_logs', 'personal_records']);

  const header = (s: SessionSummary, i: number) => {
    const m = s.date.slice(0, 7);
    return i === 0 || rows[i - 1].date.slice(0, 7) !== m ? `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : null;
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FlatList
        data={rows}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + 40, gap: space.sm }}
        ListHeaderComponent={
          <View style={{ gap: space.sm }}>
            <ScreenHeader back title="History" />
            <TextField icon="search" placeholder="Search workouts or exercises" value={q} onChangeText={setQ} />
          </View>
        }
        ListEmptyComponent={<EmptyState icon="time-outline" title={q ? 'No matches' : 'No workouts yet'} message={q ? 'Try a different search.' : 'Finished workouts appear here.'} />}
        onEndReached={() => rows.length >= limit && setLimit(limit + 50)}
        renderItem={({ item: s, index }) => {
          const h = header(s, index);
          return (
            <View style={{ gap: space.sm }}>
              {h && (
                <Text variant="overline" tone="muted" style={{ marginTop: space.md }}>
                  {h}
                </Text>
              )}
              <Card onPress={() => router.push({ pathname: '/history/[id]', params: { id: s.id } })}>
                <Row justify="space-between">
                  <Text variant="h3" style={{ flex: 1 }} numberOfLines={1}>
                    {s.name}
                  </Text>
                  {s.pr_count > 0 && (
                    <Row gap={4}>
                      <Icon name="trophy" size={14} color={c.accent} />
                      <Text variant="caption" tone="accent">
                        {s.pr_count}
                      </Text>
                    </Row>
                  )}
                </Row>
                <Text variant="caption" tone="muted">
                  {formatDay(s.date, 'long')} · {formatDuration(s.duration_sec ?? 0)} · {s.set_count} sets
                </Text>
                <Text variant="small" tone="muted" numberOfLines={2} style={{ marginTop: 4 }}>
                  {s.exercise_names}
                </Text>
              </Card>
            </View>
          );
        }}
      />
    </View>
  );
}

