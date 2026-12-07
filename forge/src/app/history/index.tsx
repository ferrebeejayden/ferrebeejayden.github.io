import { router } from 'expo-router';
import { memo, useRef, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, formatDay, formatDuration, MONTHS } from '@/core/dates';
import { countHistory, historyTemplates, listHistory, type HistoryFilter } from '@/db/repos/history';
import type { SessionSummary } from '@/db/repos/sessions';
import { useLive, useTables } from '@/hooks/useLive';
import { useToday } from '@/hooks/useToday';
import { OptionList, Sheet, TextField } from '@/ui/inputs';
import { contentColumn, EmptyState, ScreenHeader } from '@/ui/layout';
import { Card, Chip, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'exercise_logs', 'personal_records', 'sets'];
/** Rows fetched per page; the list asks for the next page as you near the end. */
const PAGE = 40;

/**
 * The first `limit` workouts for a filter. Loading the next page queries only that page and
 * appends it; any change to the filter or to the workout tables reloads from the start, so edits
 * and deletes still show at once. (Re-querying every loaded row on each page made scrolling to
 * the end of a long history do quadratic work.)
 */
function usePagedHistory(filter: HistoryFilter, key: string, limit: number): SessionSummary[] {
  'use no memo';
  const version = useTables(TABLES);
  const cache = useRef<{ key: string; version: number; limit: number; rows: SessionSummary[] } | null>(null);
  const c = cache.current;
  if (c && c.key === key && c.version === version && c.limit === limit) return c.rows;
  let rows: SessionSummary[];
  if (c && c.key === key && c.version === version && limit > c.limit) rows = c.rows.length < c.limit ? c.rows : [...c.rows, ...listHistory(filter, limit - c.limit, c.limit)];
  else rows = listHistory(filter, limit);
  cache.current = { key, version, limit, rows };
  return rows;
}

type Period = 'all' | '30d' | '90d' | 'year';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '3 months' },
  { value: 'year', label: 'This year' },
];

const SessionCard = memo(function SessionCard({ s }: { s: SessionSummary }) {
  const { c } = useTheme();
  return (
    <Card
      onPress={() => router.push({ pathname: '/history/[id]', params: { id: s.id } })}
      accessibilityLabel={`${s.name}, ${formatDay(s.date, 'long')}, ${s.set_count} sets${s.pr_count ? `, ${s.pr_count} records` : ''}`}
    >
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
      {!!s.exercise_names && (
        <Text variant="small" tone="muted" numberOfLines={2} style={{ marginTop: 4 }}>
          {s.exercise_names}
        </Text>
      )}
    </Card>
  );
});

export default function History() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const day = useToday();
  const [q, setQ] = useState('');
  const [period, setPeriod] = useState<Period>('all');
  const [prsOnly, setPrsOnly] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [pickTemplate, setPickTemplate] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const from = period === '30d' ? addDays(day, -29) : period === '90d' ? addDays(day, -89) : period === 'year' ? `${day.slice(0, 4)}-01-01` : undefined;
  const filter: HistoryFilter = { query: q.trim() || undefined, from, prsOnly, templateId };
  const key = JSON.stringify(filter);
  const rows = usePagedHistory(filter, key, limit);
  const total = useLive(() => countHistory(filter), [key], TABLES);
  const templates = useLive(historyTemplates, [], ['workout_sessions', 'workout_templates']);
  const tplName = templateId ? (templates.find((t) => t.id === templateId)?.name ?? 'Saved workout') : null;
  const filtered = !!(q.trim() || from || prsOnly || templateId);
  // Changing a filter starts again from the first page.
  const change = (fn: () => void) => {
    fn();
    setLimit(PAGE);
  };
  const clear = () => change(() => (setQ(''), setPeriod('all'), setPrsOnly(false), setTemplateId(null)));

  const header = (s: SessionSummary, i: number) => {
    const m = s.date.slice(0, 7);
    return i === 0 || rows[i - 1].date.slice(0, 7) !== m ? `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : null;
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FlatList
        data={rows}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + 40, gap: space.sm }, contentColumn]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        ListHeaderComponent={
          <View style={{ gap: space.sm }}>
            <ScreenHeader back title="Workout history" subtitle={total ? `${total.toLocaleString()} workout${total === 1 ? '' : 's'}${filtered ? ' match' : ''}` : undefined} />
            <TextField
              icon="search"
              placeholder="Search workouts or exercises"
              value={q}
              onChangeText={(v) => change(() => setQ(v))}
              returnKeyType="search"
              accessibilityLabel="Search history"
              clearButtonMode="while-editing"
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 4 }} style={{ marginHorizontal: -space.lg }}>
              <View style={{ width: space.lg - space.xs }} />
              {PERIODS.map((p) => (
                <Chip key={p.value} label={p.label} selected={period === p.value} onPress={() => change(() => setPeriod(p.value))} />
              ))}
              <View style={{ width: 1, marginHorizontal: space.xs, backgroundColor: c.border }} />
              <Chip label="Records" icon="trophy-outline" selected={prsOnly} onPress={() => change(() => setPrsOnly(!prsOnly))} accessibilityLabel="Only workouts with personal records" />
              {templates.length > 0 && (
                <Chip
                  label={tplName ?? 'Saved workout'}
                  icon="albums-outline"
                  selected={!!templateId}
                  onPress={() => setPickTemplate(true)}
                  accessibilityLabel={tplName ? `Saved workout: ${tplName}. Change` : 'Filter by saved workout'}
                />
              )}
              {filtered && <Chip label="Clear" icon="close" onPress={clear} accessibilityLabel="Clear search and filters" />}
              <View style={{ width: space.lg - space.xs }} />
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          filtered ? (
            <EmptyState icon="search-outline" title="No matching workouts" message="Try a different search or clear the filters." action="Clear filters" onAction={clear} />
          ) : (
            <EmptyState icon="time-outline" title="No workouts yet" message="Finished workouts appear here, newest first." action="Go to Training" onAction={() => router.push('/training')} />
          )
        }
        ListFooterComponent={
          rows.length > 0 && rows.length >= total ? (
            <Text variant="caption" tone="faint" center style={{ paddingVertical: space.lg }}>
              That’s everything · {total.toLocaleString()} workout{total === 1 ? '' : 's'}
            </Text>
          ) : undefined
        }
        // Keep the default render window (21 screens): rows vary in height (month headers, notes),
        // and a smaller window let the height estimate drift past the viewport after a long
        // fling, leaving a blank screen that stopped loading pages.
        onEndReachedThreshold={2}
        onEndReached={() => rows.length >= limit && limit < total && setLimit(limit + PAGE)}
        renderItem={({ item: s, index }) => {
          const h = header(s, index);
          return (
            <View style={{ gap: space.sm }}>
              {h && (
                <Text variant="overline" tone="muted" style={{ marginTop: space.md }} accessibilityRole="header">
                  {h}
                </Text>
              )}
              <SessionCard s={s} />
            </View>
          );
        }}
      />
      <Sheet visible={pickTemplate} onClose={() => setPickTemplate(false)} title="Filter by saved workout">
        <OptionList
          options={[{ value: '', label: 'Any workout' }, ...templates.map((t) => ({ value: t.id, label: t.name, hint: `${t.count} workout${t.count === 1 ? '' : 's'}` }))]}
          value={templateId ?? ''}
          onChange={(v) => {
            change(() => setTemplateId(v || null));
            setPickTemplate(false);
          }}
        />
      </Sheet>
    </View>
  );
}
