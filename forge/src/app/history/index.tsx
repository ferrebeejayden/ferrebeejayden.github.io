import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, PixelRatio, Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, formatDay, type DayKey } from '@/core/dates';
import { fromKg } from '@/core/units';
import { exerciseSeries, trainedExercises, type ExercisePoint, type TrainedExercise } from '@/db/repos/analytics';
import { getExercise } from '@/db/repos/exercises';
import { countHistory, historyMonths, historyTemplates, listHistory, type HistoryFilter } from '@/db/repos/history';
import type { SessionSummary } from '@/db/repos/sessions';
import { DateRangeSheet } from '@/features/analytics/FilterBar';
import { setCount } from '@/features/training/historyModel';
import { CARD_GAP, historyMetrics, historyRows, MONTH_PAD, rowOffsets, type HistoryRow } from '@/features/training/history/historyLayout';
import { SessionCard } from '@/features/training/history/SessionCard';
import { useSessionStats } from '@/features/training/history/useSessionStats';
import { e1rmShown, setText } from '@/features/training/strength';
import { useLive, useTables } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { haptic } from '@/services/haptics';
import { InfoButton } from '@/ui/components';
import { OptionList, Sheet, TextField } from '@/ui/inputs';
import { EmptyState, ScreenHeader } from '@/ui/layout';
import { Chip, Icon, Row, Stack, Text } from '@/ui/primitives';
import { CONTENT_WIDTHS, useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

const TABLES = ['workout_sessions', 'exercise_logs', 'personal_records', 'sets'];
/** Rows fetched per page; the list asks for the next page as you near the end. */
const PAGE = 40;
/** Search waits this long after the last key, so typing a word runs one query, not one per letter. */
const SEARCH_DELAY_MS = 180;
const NO_EXERCISES: TrainedExercise[] = [];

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

/** `value`, once it has stopped changing for `ms` (at once when it is cleared). */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (!value) {
      setSettled('');
      return;
    }
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return value ? settled : '';
}

type RangeKey = 'all' | '30d' | '90d' | 'year' | 'lastYear' | 'custom';
interface Range {
  key: RangeKey;
  from?: DayKey;
  to?: DayKey;
}
const RANGES: { value: RangeKey; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 3 months' },
  { value: 'year', label: 'This year' },
  { value: 'lastYear', label: 'Last year' },
  { value: 'custom', label: 'Choose dates…' },
];

function resolveRange(r: Range, day: DayKey): { from?: DayKey; to?: DayKey; label: string } {
  const y = Number(day.slice(0, 4));
  switch (r.key) {
    case '30d':
      return { from: addDays(day, -29), label: 'Last 30 days' };
    case '90d':
      return { from: addDays(day, -89), label: 'Last 3 months' };
    case 'year':
      return { from: `${y}-01-01`, label: 'This year' };
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `${y - 1}` };
    case 'custom': {
      const f = r.from ?? day;
      const t = r.to ?? day;
      const short = (k: DayKey) => (k.slice(0, 4) === day.slice(0, 4) ? formatDay(k).replace(/^\w+, /, '') : `${formatDay(k).replace(/^\w+, /, '')}, ${k.slice(0, 4)}`);
      return { from: f, to: t, label: `${short(f)} – ${short(t)}` };
    }
    default:
      return { label: 'All time' };
  }
}

/** Exercises whose name matches the search: whole-word starts first, then anywhere. */
function matchExercises(list: readonly TrainedExercise[], q: string, n: number): TrainedExercise[] {
  const needle = q.toLowerCase();
  if (needle.length < 2) return [];
  const starts: TrainedExercise[] = [];
  const inside: TrainedExercise[] = [];
  for (const e of list) {
    const name = e.name.toLowerCase();
    const at = name.indexOf(needle);
    if (at < 0) continue;
    (at === 0 || name[at - 1] === ' ' || name[at - 1] === '-' ? starts : inside).push(e);
  }
  return [...starts, ...inside].slice(0, n);
}

export default function History() {
  const { c, textScale } = useTheme();
  const insets = useSafeAreaInsets();
  const prefs = usePrefs();
  const unit = prefs.unit_weight;
  const { wide } = useBreakpoint();
  const day = useToday();
  const [text, setTextValue] = useState('');
  const query = useSettled(text.trim(), SEARCH_DELAY_MS);
  const [range, setRange] = useState<Range>({ key: 'all' });
  const [prsOnly, setPrsOnly] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'dates' | 'custom' | 'exercise' | 'workout'>(null);

  const r = resolveRange(range, day);
  const filter: HistoryFilter = useMemo(
    () => ({ query: query || undefined, from: r.from, to: r.to, prsOnly, templateId, exerciseId }),
    [query, r.from, r.to, prsOnly, templateId, exerciseId],
  );
  const key = JSON.stringify(filter);
  // Paging restarts whenever the filter changes.
  const [paging, setPaging] = useState({ key, limit: PAGE });
  const limit = paging.key === key ? paging.limit : PAGE;
  const rows = usePagedHistory(filter, key, limit);
  const stats = useSessionStats(rows.map((s) => s.id));
  const total = useLive(() => countHistory(filter), [key], TABLES);
  const months = useLive(() => historyMonths(filter), [key], TABLES);
  const templates = useLive(historyTemplates, [], ['workout_sessions', 'workout_templates']);
  // The exercise list is only read when it is needed: for search suggestions or the picker.
  const needExercises = query.length >= 2 || sheet === 'exercise';
  const exercises = useLive(() => (needExercises ? trainedExercises({}, 400) : NO_EXERCISES), [needExercises], ['exercise_logs', 'sets', 'workout_sessions', 'exercises']);
  const exercise = useLive(() => (exerciseId ? getExercise(exerciseId) : null), [exerciseId], ['exercises']);
  const tplName = templateId ? (templates.find((t) => t.id === templateId)?.name ?? 'Saved workout') : null;
  const filtered = !!(query || r.from || r.to || prsOnly || templateId || exerciseId);

  // With one exercise chosen, each card says how that exercise went.
  const span = exerciseId && rows.length ? { from: rows[rows.length - 1].date, to: rows[0].date } : null;
  const points = useLive(() => (exerciseId && span ? exerciseSeries(exerciseId, span) : []), [exerciseId, span?.from, span?.to], TABLES);
  const focus = useMemo(() => {
    if (!exerciseId) return null;
    const unilateral = !!exercise?.unilateral;
    const m = new Map<string, string>();
    for (const p of points as ExercisePoint[]) {
      const top = setText(p.topWeightKg, p.topReps, p.loadType, unit, unilateral);
      const est = e1rmShown(p.bestE1rm, p.loadType, unilateral);
      m.set(p.sessionId, [`${p.sets} set${p.sets === 1 ? '' : 's'}`, top ? `top ${top}` : null, est ? `est. 1RM ${Math.round(fromKg(est.kg, unit))} ${unit}${est.qualifier ? ` ${est.qualifier}` : ''}` : null].filter(Boolean).join(' · '));
    }
    return m;
  }, [exerciseId, exercise, points, unit]);

  // Fixed row heights (see historyLayout): the list never measures a row.
  const cols = wide ? 2 : 1;
  const metrics = useMemo(() => historyMetrics(textScale * Math.min(PixelRatio.getFontScale(), 1.6)), [textScale]);
  const items = useMemo(() => historyRows(rows, cols), [rows, cols]);
  const header = useRef(0);
  const offsets = useMemo(() => rowOffsets(items, metrics, 0), [items, metrics]);
  const getItemLayout = useCallback(
    (_: ArrayLike<HistoryRow<SessionSummary>> | null | undefined, index: number) => ({
      length: items[index]?.kind === 'month' ? metrics.month : metrics.cardRow,
      offset: header.current + (offsets[index] ?? 0),
      index,
    }),
    [items, metrics, offsets],
  );
  const onHeaderLayout = useCallback((e: LayoutChangeEvent) => {
    header.current = e.nativeEvent.layout.height;
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: HistoryRow<SessionSummary> }) =>
      item.kind === 'month' ? (
        <MonthHeading label={item.label} count={months.get(item.month) ?? null} height={metrics.month} />
      ) : (
        <Row gap={space.sm} align="stretch" style={{ height: metrics.cardRow, paddingBottom: CARD_GAP }}>
          {item.rows.map((s) => {
            const st = stats.get(s.id);
            return <SessionCard key={s.id} s={s} workingSets={st ? setCount(st.sets) : null} volumeKg={st?.volumeKg ?? null} unit={unit} focus={focus?.get(s.id) ?? null} height={metrics.card} />;
          })}
          {/* A lone last card in a two-column row keeps its half width. */}
          {cols === 2 && item.rows.length === 1 && <View style={{ flex: 1 }} />}
        </Row>
      ),
    [months, metrics, stats, unit, focus, cols],
  );

  const sidePad = wide ? space.xl : space.lg;
  const more = (n: number) => setPaging({ key, limit: n });
  const clear = () => {
    setTextValue('');
    setRange({ key: 'all' });
    setPrsOnly(false);
    setTemplateId(null);
    setExerciseId(null);
  };
  // Search suggestions: an exercise or saved workout that matches, applied as an exact filter.
  const suggestExercises = exerciseId ? [] : matchExercises(exercises, query, 3);
  const suggestTemplates = templateId || query.length < 2 ? [] : templates.filter((t) => t.name.toLowerCase().includes(query.toLowerCase())).slice(0, 2);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FlatList
        data={items}
        keyExtractor={(it) => it.key}
        extraData={renderItem}
        getItemLayout={getItemLayout}
        contentContainerStyle={[{ paddingHorizontal: sidePad, paddingBottom: insets.bottom + 40 }, { width: '100%', maxWidth: CONTENT_WIDTHS.default, alignSelf: 'center' }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={10}
        maxToRenderPerBatch={12}
        windowSize={9}
        ListHeaderComponent={
          <View onLayout={onHeaderLayout} style={{ gap: space.sm, paddingBottom: space.xs }}>
            <ScreenHeader
              back
              title="Workout history"
              subtitle={total ? `${total.toLocaleString()} workout${total === 1 ? '' : 's'}${filtered ? ' match' : ''}` : filtered ? 'No matches' : undefined}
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
              value={text}
              onChangeText={setTextValue}
              returnKeyType="search"
              accessibilityLabel="Search history"
              clearButtonMode="while-editing"
            />
            {(suggestExercises.length > 0 || suggestTemplates.length > 0) && (
              <Stack gap={space.xs}>
                {suggestExercises.map((e) => (
                  <Suggestion
                    key={e.exerciseId}
                    icon="barbell-outline"
                    label={e.name}
                    hint={`Exercise · ${e.sessions} workout${e.sessions === 1 ? '' : 's'}`}
                    onPress={() => {
                      setExerciseId(e.exerciseId);
                      setTextValue('');
                    }}
                  />
                ))}
                {suggestTemplates.map((t) => (
                  <Suggestion
                    key={t.id}
                    icon="albums-outline"
                    label={t.name}
                    hint={`Saved workout · ${t.count} workout${t.count === 1 ? '' : 's'}`}
                    onPress={() => {
                      setTemplateId(t.id);
                      setTextValue('');
                    }}
                  />
                ))}
              </Stack>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 4 }} style={{ marginHorizontal: -sidePad }}>
              <View style={{ width: sidePad - space.xs }} />
              <Chip label={r.label} icon="calendar-outline" selected={range.key !== 'all'} onPress={() => setSheet('dates')} accessibilityLabel={`Dates: ${r.label}. Change`} />
              <Chip
                label={exerciseId ? (exercise?.name ?? 'Exercise') : 'Exercise'}
                icon="barbell-outline"
                selected={!!exerciseId}
                onPress={() => setSheet('exercise')}
                accessibilityLabel={exerciseId ? `Exercise: ${exercise?.name ?? ''}. Change` : 'Filter by exercise'}
              />
              {templates.length > 0 && (
                <Chip
                  label={tplName ?? 'Saved workout'}
                  icon="albums-outline"
                  selected={!!templateId}
                  onPress={() => setSheet('workout')}
                  accessibilityLabel={tplName ? `Saved workout: ${tplName}. Change` : 'Filter by saved workout'}
                />
              )}
              <Chip label="Records" icon="trophy-outline" selected={prsOnly} onPress={() => setPrsOnly(!prsOnly)} accessibilityLabel="Only workouts with personal records" />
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
        onEndReachedThreshold={2}
        onEndReached={() => rows.length >= limit && limit < total && more(limit + PAGE)}
        renderItem={renderItem}
      />
      <Sheet visible={sheet === 'dates'} onClose={() => setSheet(null)} title="Dates">
        <OptionList
          options={RANGES}
          value={range.key}
          onChange={(v) => {
            if (v === 'custom') setSheet('custom');
            else {
              setRange({ key: v });
              setSheet(null);
            }
          }}
        />
      </Sheet>
      <DateRangeSheet
        visible={sheet === 'custom'}
        onClose={() => setSheet(null)}
        initial={{ from: r.from ?? null, to: r.to ?? null }}
        firstDay={null}
        onApply={(from, to) => {
          setRange({ key: 'custom', from, to });
          setSheet(null);
        }}
      />
      {sheet === 'exercise' && (
        <ExercisePicker
          exercises={exercises}
          value={exerciseId}
          onClose={() => setSheet(null)}
          onPick={(id) => {
            setExerciseId(id);
            setSheet(null);
          }}
        />
      )}
      <Sheet visible={sheet === 'workout'} onClose={() => setSheet(null)} title="Saved workout">
        <OptionList
          options={[{ value: '', label: 'Any workout' }, ...templates.map((t) => ({ value: t.id, label: t.name, hint: `${t.count} workout${t.count === 1 ? '' : 's'}` }))]}
          value={templateId ?? ''}
          onChange={(v) => {
            setTemplateId(v || null);
            setSheet(null);
          }}
        />
      </Sheet>
    </View>
  );
}

function MonthHeading({ label, count, height }: { label: string; count: number | null; height: number }) {
  return (
    <Row justify="space-between" align="flex-end" style={{ height, paddingTop: MONTH_PAD.top, paddingBottom: MONTH_PAD.bottom, paddingHorizontal: 2 }}>
      <Text variant="overline" tone="muted" accessibilityRole="header">
        {label}
      </Text>
      {count != null && (
        <Text variant="caption" tone="faint" tabular>
          {count} workout{count === 1 ? '' : 's'}
        </Text>
      )}
    </Row>
  );
}

function Suggestion({ icon, label, hint, onPress }: { icon: 'barbell-outline' | 'albums-outline'; label: string; hint: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Show workouts with ${label}`}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch.min, paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.lg, backgroundColor: pressed ? c.surface2 : c.surface, borderWidth: 1, borderColor: c.border })}
    >
      <Icon name={icon} size={18} color={c.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {hint}
        </Text>
      </View>
      <Icon name="filter-outline" size={16} color={c.textFaint} />
    </Pressable>
  );
}

/** Exercises in the history, most trained first, with a search for long lists. */
function ExercisePicker({ exercises, value, onClose, onPick }: { exercises: readonly TrainedExercise[]; value: string | null; onClose: () => void; onPick: (id: string | null) => void }) {
  const [q, setQ] = useState('');
  const shown = q.trim() ? matchExercises(exercises, q.trim(), 40) : exercises.slice(0, 40);
  return (
    <Sheet visible onClose={onClose} title="Exercise">
      <TextField icon="search" placeholder="Search exercises" value={q} onChangeText={setQ} autoCorrect={false} accessibilityLabel="Search exercises" />
      <OptionList
        options={[
          ...(q.trim() ? [] : [{ value: '', label: 'Any exercise' }]),
          ...shown.map((e) => ({ value: e.exerciseId, label: e.name, hint: `${e.sessions} workout${e.sessions === 1 ? '' : 's'}` })),
        ]}
        value={value ?? ''}
        onChange={(v) => onPick(v || null)}
      />
      {!shown.length && <Text tone="muted">No logged exercise matches “{q.trim()}”.</Text>}
      {!q.trim() && exercises.length > 40 && (
        <Text variant="caption" tone="faint">
          Showing your 40 most trained exercises. Search to find the others.
        </Text>
      )}
    </Sheet>
  );
}
