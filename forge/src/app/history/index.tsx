import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays } from '@/core/dates';
import { countHistory, historyTemplates, listHistory, type HistoryFilter } from '@/db/repos/history';
import type { SessionSummary } from '@/db/repos/sessions';
import { historyItems, setCount } from '@/features/training/historyModel';
import { SessionCard } from '@/features/training/history/SessionCard';
import { useSessionStats } from '@/features/training/history/useSessionStats';
import { useLive, useTables } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { InfoButton } from '@/ui/components';
import { OptionList, Sheet, TextField } from '@/ui/inputs';
import { EmptyState, ScreenHeader } from '@/ui/layout';
import { Chip, Row, Text } from '@/ui/primitives';
import { CONTENT_WIDTHS, useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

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

export default function History() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const prefs = usePrefs();
  const { wide } = useBreakpoint();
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
  const stats = useSessionStats(rows.map((r) => r.id));
  const total = useLive(() => countHistory(filter), [key], TABLES);
  const templates = useLive(historyTemplates, [], ['workout_sessions', 'workout_templates']);
  const tplName = templateId ? (templates.find((t) => t.id === templateId)?.name ?? 'Saved workout') : null;
  const filtered = !!(q.trim() || from || prsOnly || templateId);
  // Two sessions side by side on tablets and desktop; one per row on phones.
  const items = historyItems(rows, wide ? 2 : 1);
  const sidePad = wide ? space.xl : space.lg;
  // Changing a filter starts again from the first page.
  const change = (fn: () => void) => {
    fn();
    setLimit(PAGE);
  };
  const clear = () => change(() => (setQ(''), setPeriod('all'), setPrsOnly(false), setTemplateId(null)));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FlatList
        data={items}
        keyExtractor={(it) => it.key}
        contentContainerStyle={[{ paddingHorizontal: sidePad, paddingBottom: insets.bottom + 40, gap: space.sm }, { width: '100%', maxWidth: CONTENT_WIDTHS.default, alignSelf: 'center' }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        ListHeaderComponent={
          <View style={{ gap: space.sm }}>
            <ScreenHeader
              back
              title="Workout history"
              subtitle={total ? `${total.toLocaleString()} workout${total === 1 ? '' : 's'}${filtered ? ' match' : ''}` : undefined}
              right={
                // A 44 pt slot like the header's icon buttons, so the info button's touch area
                // stays on screen next to the edge.
                <View style={{ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' }}>
                  <InfoButton topic="training_history" size={22} label="About workout history" />
                </View>
              }
            />
            <TextField
              icon="search"
              placeholder="Search workouts or exercises"
              value={q}
              onChangeText={(v) => change(() => setQ(v))}
              returnKeyType="search"
              accessibilityLabel="Search history"
              clearButtonMode="while-editing"
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 4 }} style={{ marginHorizontal: -sidePad }}>
              <View style={{ width: sidePad - space.xs }} />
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
              <View style={{ width: sidePad - space.xs }} />
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          filtered ? (
            <EmptyState icon="search-outline" title="No matching workouts" message="Try a different search or clear the filters." action="Clear filters" onAction={clear} />
          ) : (
            <EmptyState
              icon="time-outline"
              title="No workouts yet"
              message="Finished workouts appear here, newest first, with their duration, volume and records."
              action="Go to Training"
              onAction={() => router.push('/training')}
            />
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
        renderItem={({ item }) => (
          <View style={{ gap: space.sm }}>
            {item.header && (
              <Text variant="overline" tone="muted" style={{ marginTop: space.md, paddingHorizontal: 2 }} accessibilityRole="header">
                {item.header}
              </Text>
            )}
            <Row gap={space.sm} align="stretch">
              {item.rows.map((s) => {
                const st = stats.get(s.id);
                return <SessionCard key={s.id} s={s} workingSets={st ? setCount(st.sets) : null} volumeKg={st?.volumeKg ?? null} unit={prefs.unit_weight} />;
              })}
              {/* A lone last card in a two-column row keeps its half width. */}
              {wide && item.rows.length === 1 && <View style={{ flex: 1 }} />}
            </Row>
          </View>
        )}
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
