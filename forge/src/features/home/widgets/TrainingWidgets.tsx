/**
 * Training widgets: today's workout (compact tile), the week at a glance, training plan
 * progress, upcoming sessions, records and cardio this week. Each comes as a compact tile and
 * an expanded card; numbers come from the training log and the calendar only.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { addDays, dayKey, formatDay, formatMinutes, relativeDay, startOfDayMs, startOfWeek, WEEKDAY_LETTER, weekday, type DayKey } from '@/core/dates';
import { CARDIO_LABELS } from '@/core/health/cardio';
import { PR_LABELS } from '@/core/training/prs';
import { plannedCompletion, weeklyStreaks } from '@/core/training/stats';
import { estimateLabel, groupsLabel } from '@/core/training/templateStats';
import { formatDistance } from '@/core/units';
import { cardioTotals, listCardio } from '@/db/repos/health';
import { activeProgram, blockWeek, calendarRange, listScheduled, planWeekLabel, programEnd, programPosition, repeats, type ScheduledWorkout } from '@/db/repos/programs';
import { allWorkoutDates, listPrs } from '@/db/repos/sessions';
import type { WidgetSize } from '@/db/repos/settings';
import { getTemplate, listTemplateCards, statsForTemplate } from '@/db/repos/templates';
import { moreTodayText } from '@/features/training/today';
import { useTodayTraining } from '@/features/training/useTodayTraining';
import { weekProgress } from '@/features/training/weekProgress';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { prValueText } from '@/features/workout/format';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useProgression } from '@/features/progression/useProgression';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { useWorkout } from '@/state/workout';
import { IconTile } from '@/ui/components';
import { ListRow } from '@/ui/layout';
import { Button, Icon, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { upcomingDayLabel } from '../dates';
import { adherenceText } from '../summaries';
import { weekHeadline, weekOverview, type WeekDayState } from '../weekOverview';
import { CompactTile, TILE_MIN_HEIGHT, WidgetCard, WidgetEmpty } from '../WidgetCard';

type Props = { date: DayKey; size: WidgetSize; style?: StyleProp<ViewStyle> };

export const TRAINING_TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'program_blocks', 'workout_templates', 'template_exercises', 'template_sets', 'cardio_sessions', 'sets', 'personal_records'];

const STATE_LABEL: Record<WeekDayState, string> = {
  done: 'trained',
  planned: 'workout planned',
  missed: 'missed',
  rest: 'rest day',
  cardio: 'cardio',
  recovery: 'active recovery',
  none: 'nothing planned',
};

/** The comma list "Wed and Sun" / "Wed, Sat and Sun". */
const andList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// ───────────────────────── Today's workout (compact) ─────────────────────────

/**
 * Compact today's workout: what is on today and the one action for it (Start, Resume, Log).
 * Expanded uses the shared TodayWorkoutCard (Training owns it). Both read the same today model
 * (useTodayTraining), so on a day with two sessions they agree on which one is next.
 */
export function TodayWorkoutTile({ date, style }: { date: DayKey; style?: StyleProp<ViewStyle> }) {
  const prefs = usePrefs();
  const today = useTodayTraining(date);
  const plan = today.current;
  const sessions = today.sessions;
  const next = useLive(() => listScheduled(addDays(date, 1), addDays(date, 7)).find((s) => s.kind === 'workout' && s.status === 'planned') ?? null, [date], TRAINING_TABLES);
  const draft = useWorkout((s) => s.draft);
  const resolved = today.kind;
  const more = moreTodayText(today.more);
  const templateId = resolved === 'planned' ? (plan?.template_id ?? null) : null;
  const template = useLive(() => (templateId ? getTemplate(templateId) : null), [templateId], TRAINING_TABLES);
  const kind = resolved === 'planned' && !template ? 'none' : resolved;
  const stats = useMemo(() => (template ? statsForTemplate(template, prefs.default_rest_sec) : null), [template, prefs.default_rest_sec]);
  const nextText = next ? `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, date)}` : null;

  const [title, sub, action, onAction, icon]: [string, string, string | null, (() => void) | null, IconName] =
    kind === 'in_progress'
      ? [draft!.name, 'In progress', 'Resume', () => router.push('/workout'), 'play']
      : kind === 'done'
        ? [sessions[0]?.name ?? 'Workout done', sessions[0]?.duration_sec ? `Done · ${formatMinutes(sessions[0].duration_sec / 60)}` : 'Done today', null, null, 'checkmark']
        : kind === 'planned'
          ? [template?.name ?? plan?.template_name ?? 'Workout', more ?? (stats?.minutes ? estimateLabel(stats) : 'Planned today'), 'Start', () => plan?.template_id && startTemplateFlow(plan.template_id, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload }), 'play']
          : kind === 'rest'
            ? ['Rest day', nextText ?? 'Recovery is part of the plan', null, null, 'moon']
            : kind === 'cardio' || kind === 'recovery'
              ? [kind === 'cardio' ? 'Cardio day' : 'Active recovery', plan?.title ?? 'Planned today', 'Log', () => router.push('/health/cardio'), 'add']
              : ['Nothing planned', nextText ?? 'Start a freestyle workout', 'Start', startEmptyFlow, 'play'];
  return (
    <WidgetCard
      id="today_workout"
      title="Today"
      small
      gap={space.xs}
      style={[{ minHeight: TILE_MIN_HEIGHT }, style]}
      onPress={() => router.push(kind === 'done' ? '/history' : '/training')}
      accessibilityLabel={`Today’s workout: ${title}. ${sub}. Open training`}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {sub}
        </Text>
      </View>
      {action && onAction && <Button title={action} icon={icon} size="sm" onPress={onAction} accessibilityLabel={`${action}: ${title}`} style={{ marginTop: space.xs }} />}
    </WidgetCard>
  );
}

// ───────────────────────── This week ─────────────────────────

function useWeek(date: DayKey) {
  const prefs = usePrefs();
  const profile = useProfile();
  const from = startOfWeek(date, prefs.week_start);
  const days = useLive(() => calendarRange(from, addDays(from, 6)), [from], TRAINING_TABLES);
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const w = useMemo(() => weekOverview(days, date, profile.training_days.length), [days, date, profile.training_days.length]);
  // The numbers count workouts the same way as the Training tab's "2 of 4 this week" (two sessions
  // on one day are two; skipped and light recovery sessions don't count); the dots stay per day.
  const count = useMemo(() => {
    const p = weekProgress(days);
    const target = p.planned || Math.max(0, Math.round(profile.training_days.length));
    return { planned: p.planned, plannedDone: p.done, extra: p.extra, done: p.logged, target };
  }, [days, profile.training_days.length]);
  // One streak across Forge: the progression engine's (weeks reaching your weekly target, recovery
  // breaks respected), the same number the status window shows. Until it is computed (just after
  // Home first paints), the same rule from workout dates alone.
  const state = useProgression();
  const fallback = useMemo(() => weeklyStreaks(dates, date, prefs.week_start, () => Math.max(1, w.target)), [dates, date, prefs.week_start, w.target]);
  const streak = state ? { current: state.streak.weeks, longest: state.streak.best } : fallback;
  return { w, count, streak };
}

/** "3-week streak"; between streaks the best one ("Best: 4 weeks"), so a past streak doesn't read as never. */
function streakText(s: { current: number; longest: number }): string {
  if (s.current > 0) return `${s.current}-week streak`;
  return s.longest > 0 ? `Best: ${s.longest} ${s.longest === 1 ? 'week' : 'weeks'}` : 'No streak yet';
}

export function WeekWidget({ date, size, style }: Props) {
  const { c } = useTheme();
  const { w, count, streak } = useWeek(date);
  const shown = count.planned || count.target;
  const done = count.planned ? count.plannedDone : count.done;
  const ratio = shown ? done / shown : 0;
  if (size === 'compact')
    return (
      <CompactTile
        id="consistency"
        title="This week"
        style={style}
        value={shown ? `${done}/${shown}` : String(done)}
        unit={shown ? 'done' : done === 1 ? 'workout' : 'workouts'}
        progress={shown ? ratio : null}
        progressColor={c.category.strength}
        sub={streakText(streak)}
        onPress={() => router.push('/training')}
        accessibilityLabel={`This week: ${weekHeadline(count)}. ${streakText(streak)}. Open training`}
      >
        <Row justify="space-between" style={{ gap: 2 }}>
          {w.days.map((d) => (
            <DayDot key={d.date} date={d.date} state={d.state} isToday={d.isToday} small />
          ))}
        </Row>
      </CompactTile>
    );
  return (
    <WidgetCard id="consistency" title="This week" info="home_week" action="Calendar" onAction={() => router.push('/training')} style={style}>
      <Row justify="space-between" align="flex-end">
        <Stack gap={0} style={{ flexShrink: 1 }}>
          <Text variant="metric" tabular>
            {done}
            {shown ? (
              <Text variant="h3" tone="muted" tabular>
                {' '}
                / {shown}
              </Text>
            ) : null}
          </Text>
          <Text variant="small" tone="muted">
            {weekHeadline(count)}
          </Text>
        </Stack>
        <Row gap={4} accessibilityLabel={`${streak.current}-week streak`}>
          <Icon name="flame-outline" size={16} color={streak.current > 0 ? c.gold : c.textFaint} />
          <Text variant="smallStrong" tone={streak.current > 0 ? 'default' : 'muted'} tabular>
            {streak.current > 0 ? `${streak.current} wk` : 'No streak'}
          </Text>
        </Row>
      </Row>
      {shown > 0 && <ProgressBar value={ratio} color={c.category.strength} />}
      <Row justify="space-between">
        {w.days.map((d) => (
          <DayDot key={d.date} date={d.date} state={d.state} isToday={d.isToday} />
        ))}
      </Row>
      <Stack gap={4}>
        {w.restDays.length > 0 && (
          <Text variant="caption" tone="muted">
            Rest days: {andList(w.restDays.map((d) => formatDay(d, 'weekday')))}
            {w.nextRest && w.nextRest !== date ? ` · next ${upcomingDayLabel(w.nextRest, date).toLowerCase()}` : w.nextRest === date ? ' · today is a rest day' : ''}
          </Text>
        )}
        <Text variant="caption" tone="muted">
          {streak.current > 0 ? `${streak.current}-week streak` : 'Train this week to start a streak'}
          {streak.longest > 1 ? ` · best ${streak.longest} weeks` : ''}
          {w.missed ? ` · ${w.missed} missed` : ''}
        </Text>
      </Stack>
    </WidgetCard>
  );
}

function DayDot({ date, state, isToday, small }: { date: DayKey; state: WeekDayState; isToday: boolean; small?: boolean }) {
  const { c } = useTheme();
  const done = state === 'done';
  const icon: IconName | null = done ? 'checkmark' : state === 'rest' ? 'moon' : state === 'cardio' ? 'walk' : state === 'recovery' ? 'leaf' : state === 'missed' ? 'close' : null;
  const border = done ? 'transparent' : state === 'planned' ? c.category.strength : state === 'missed' ? c.danger : c.border;
  const color = done ? c.onAccent : state === 'missed' ? c.danger : state === 'rest' ? c.textFaint : state === 'cardio' ? c.category.cardio : state === 'recovery' ? c.category.recovery : c.textMuted;
  const d = small ? 16 : 30;
  const dot = (
    <View
      style={{
        width: d,
        height: d,
        borderRadius: d / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: done ? c.accent : state === 'rest' ? c.surface2 : 'transparent',
        borderWidth: done ? 0 : isToday || state === 'planned' ? (small ? 1.5 : 2) : 1,
        borderColor: isToday && !done && state !== 'planned' && state !== 'missed' ? c.textMuted : border,
      }}
    >
      {icon && <Icon name={icon} size={small ? 9 : done ? 16 : 13} color={color} />}
    </View>
  );
  // The compact tile reads the whole week in its own label; dots there are decoration.
  if (small) return dot;
  return (
    <Stack gap={4} style={{ alignItems: 'center' }} accessible accessibilityLabel={`${formatDay(date, 'short')}${isToday ? ' (today)' : ''}: ${STATE_LABEL[state]}`}>
      <Text variant="caption" tone={isToday ? 'default' : 'faint'} weight={isToday ? '700' : '500'}>
        {WEEKDAY_LETTER[weekday(date)]}
      </Text>
      {dot}
    </Stack>
  );
}

// ───────────────────────── Training plan ─────────────────────────

export function PlanProgressWidget({ date, size, style }: Props) {
  const { c } = useTheme();
  const program = useLive(activeProgram, [], TRAINING_TABLES);
  const pos = program ? programPosition(program, date) : null;
  const totals = useLive(
    () => {
      if (!program?.startDate || size === 'compact') return null;
      const mine = (from: DayKey) => listScheduled(from, date).filter((s) => s.program_id === program.id);
      const start = program.startDate;
      const recentFrom = [addDays(date, -27), start].sort()[1];
      return { all: plannedCompletion(mine(start), date), recent: plannedCompletion(mine(recentFrom), date) };
    },
    [program?.id, program?.startDate, date, size],
    TRAINING_TABLES,
  );
  if (!program)
    return size === 'compact' ? (
      <CompactTile id="plan_progress" title="Training plan" style={style} onPress={() => router.push('/plans')} accessibilityLabel="Training plan: none active. Explore training plans" empty={{ message: 'No active plan', action: 'Explore', onAction: () => router.push('/plans'), icon: 'map-outline' }} />
    ) : (
      <WidgetCard id="plan_progress" info="home_plan" style={style}>
        <WidgetEmpty icon="map-outline" title="No active training plan" message="Follow a plan and Forge schedules your week, with deloads and rest days." action="Explore training plans" onAction={() => router.push('/plans')} />
      </WidgetCard>
    );
  const bw = pos ? blockWeek(program, pos.week) : null;
  const block = bw != null ? program.blocks.find((b) => bw >= b.startWeek && bw <= b.endWeek) : null;
  const end = programEnd(program);
  const status = !program.startDate ? 'Not started' : pos ? planWeekLabel(program, pos.week) : program.startDate > date ? `Starts ${formatDay(program.startDate)}` : `Finished ${end ? formatDay(end) : ''}`.trim();
  const repeating = repeats(program);
  const openPlan = () => router.push({ pathname: '/programs/[id]', params: { id: program.id } });
  if (size === 'compact')
    return (
      <CompactTile
        id="plan_progress"
        title="Training plan"
        style={style}
        value={pos ? `Wk ${pos.week}` : undefined}
        unit={pos && !repeating ? `of ${program.lengthWeeks}` : undefined}
        progress={bw != null ? bw / program.lengthWeeks : null}
        progressColor={c.category.strength}
        sub={pos ? [program.name, block?.kind === 'deload' ? 'Deload' : null].filter(Boolean).join(' · ') : `${program.name} · ${status}`}
        onPress={openPlan}
        accessibilityLabel={`Training plan ${program.name}: ${status}${block?.kind === 'deload' ? ', deload week' : ''}. Open plan`}
      />
    );
  const all = totals?.all;
  return (
    <WidgetCard id="plan_progress" title="Training plan" info="home_plan" action="Open" onAction={openPlan} style={style}>
      <Stack gap={2}>
        <Text variant="h3" numberOfLines={1}>
          {program.name}
        </Text>
        <Text variant="small" tone="muted">
          {[status, block?.name, block?.kind === 'deload' ? 'Deload' : null].filter(Boolean).join(' · ')}
        </Text>
      </Stack>
      {bw != null && <ProgressBar value={bw / program.lengthWeeks} color={c.category.strength} />}
      {all && all.planned > 0 ? (
        <Row gap={space.lg}>
          <Mini label="Done" value={String(all.completed)} />
          <Mini label="Missed" value={String(all.missed)} />
          <Mini label="Completed" value={all.pct == null ? '—' : `${Math.round(all.pct * 100)}%`} />
        </Row>
      ) : (
        <Text variant="small" tone="muted">
          No planned workouts have come due yet.
        </Text>
      )}
      {totals?.recent && adherenceText(totals.recent) && (
        <Text variant="caption" tone="muted">
          Last 4 weeks: {adherenceText(totals.recent)}
        </Text>
      )}
    </WidgetCard>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0}>
      <Text variant="h2" tabular>
        {value}
      </Text>
      <Text variant="caption" tone="faint">
        {label}
      </Text>
    </Stack>
  );
}

// ───────────────────────── Upcoming ─────────────────────────

export function UpcomingWidget({ date, size, style }: Props) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const compact = size === 'compact';
  const items = useLive(
    () =>
      listScheduled(addDays(date, 1), addDays(date, 7))
        .filter((s) => s.status === 'planned' && s.kind === 'workout')
        .slice(0, compact ? 1 : 3),
    [date, compact],
    TRAINING_TABLES,
  );
  const program = useLive(activeProgram, [], TRAINING_TABLES);
  const cards = useLive(() => (items.length ? new Map(listTemplateCards(prefs.default_rest_sec).map((t) => [t.id, t])) : new Map()), [items.length, prefs.default_rest_sec], TRAINING_TABLES);
  const [preview, setPreview] = useState<ScheduledWorkout | null>(null);
  const sheet = (
    <WorkoutPreviewSheet
      templateId={preview?.template_id ?? null}
      visible={!!preview}
      onClose={() => setPreview(null)}
      onStart={() => preview?.template_id && startTemplateFlow(preview.template_id, { scheduledId: preview.id, programId: preview.program_id, deload: !!preview.is_deload })}
    />
  );
  if (compact) {
    const s = items[0];
    if (!s) return <CompactTile id="upcoming" title="Next workout" style={style} onPress={() => router.push('/training')} accessibilityLabel="Next workout: nothing planned in the next 7 days. Open training" empty={{ message: 'Nothing planned this week' }} />;
    const label = upcomingDayLabel(s.date, date);
    const name = s.template_name ?? s.title ?? 'Workout';
    return (
      <>
        <WidgetCard
          id="upcoming"
          title="Next workout"
          small
          gap={space.xs}
          style={[{ minHeight: TILE_MIN_HEIGHT }, style]}
          onPress={() => (s.template_id ? setPreview(s) : router.push('/training'))}
          accessibilityLabel={`Next workout: ${name}, ${label}. Preview`}
        >
          <View style={{ flex: 1, justifyContent: 'flex-end', gap: 2 }}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {name}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {label}
              {s.is_deload ? ' · Deload' : ''}
            </Text>
          </View>
        </WidgetCard>
        {sheet}
      </>
    );
  }
  if (!items.length)
    return (
      <WidgetCard id="upcoming" title="Coming up" style={style}>
        {program ? (
          <WidgetEmpty icon="calendar-outline" title="No workouts in the next 7 days" message={`${program.name} has only rest days coming up.`} action="Open training plan" onAction={() => router.push({ pathname: '/programs/[id]', params: { id: program.id } })} />
        ) : (
          <WidgetEmpty icon="calendar-outline" title="Nothing scheduled" message="Follow a training plan, or plan a saved workout from the Training tab." action="Explore training plans" onAction={() => router.push('/plans')} />
        )}
      </WidgetCard>
    );
  return (
    <WidgetCard id="upcoming" title="Coming up" action="Calendar" onAction={() => router.push('/training')} flush style={style}>
      {items.map((s, i) => {
        const card = s.template_id ? cards.get(s.template_id) : null;
        const sub = [card ? groupsLabel(card.stats.groups) || null : null, card?.stats.minutes ? estimateLabel(card.stats) : null, s.is_deload ? 'Deload' : null].filter(Boolean).join(' · ');
        const label = upcomingDayLabel(s.date, date);
        return (
          <View key={s.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
            <ListRow
              left={
                <View style={{ width: 48, height: 40, borderRadius: radius.md, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="caption" weight="700" tone={label === 'Tomorrow' ? 'accent' : 'muted'}>
                    {label === 'Tomorrow' ? 'TMRW' : formatDay(s.date, 'weekday').toUpperCase()}
                  </Text>
                  <Text variant="caption" tone="faint" tabular>
                    {Number(s.date.slice(8))}
                  </Text>
                </View>
              }
              title={s.template_name ?? s.title ?? 'Workout'}
              subtitle={sub || label}
              accessibilityLabel={`${label}: ${s.template_name ?? s.title ?? 'Workout'}${sub ? `, ${sub}` : ''}. Preview`}
              onPress={() => (s.template_id ? setPreview(s) : router.push('/training'))}
            />
          </View>
        );
      })}
      {sheet}
    </WidgetCard>
  );
}

// ───────────────────────── Records ─────────────────────────

export function PrsWidget({ date, size, style }: Props) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const since = startOfDayMs(addDays(date, -14));
  const all = useLive(() => listPrs({ limit: 40 }).filter((p) => p.kind !== 'session_volume'), [], ['personal_records']);
  const recent = all.filter((p) => p.achieved_at >= since);
  const open = () => router.push('/progress/records');
  if (size === 'compact') {
    const p = recent[0];
    if (!p) return <CompactTile id="prs" title="Records" style={style} onPress={open} accessibilityLabel={all.length ? 'Records: none new in the last two weeks. Open records' : 'Records: none yet'} empty={{ message: all.length ? 'None new in two weeks' : 'No records yet' }} />;
    const value = prValueText(p, prefs.unit_weight, prefs.unit_distance);
    return (
      <CompactTile
        id="prs"
        title="Records"
        style={style}
        value={String(recent.length)}
        unit="new"
        sub={`${p.exercise_name} · ${value}`}
        onPress={open}
        accessibilityLabel={`Records: ${recent.length} new in the last two weeks. Latest: ${p.exercise_name}, ${PR_LABELS[p.kind]} ${value}. Open records`}
      />
    );
  }
  const prs = recent.slice(0, 6);
  if (!prs.length)
    return (
      <WidgetCard id="prs" action={all.length ? 'All records' : undefined} onAction={open} style={style}>
        {all.length ? (
          <WidgetEmpty icon="trophy-outline" title="No new records in the last two weeks" message={`Your latest: ${all[0].exercise_name}, ${relativeDay(dayKey(all[0].achieved_at), date).toLowerCase()}.`} />
        ) : (
          <WidgetEmpty icon="trophy-outline" title="No records yet" message="Personal bests show up here as you log workouts." action="Start a freestyle workout" onAction={startEmptyFlow} />
        )}
      </WidgetCard>
    );
  return (
    <WidgetCard id="prs" action="All" onAction={open} flush style={style}>
      {prs.map((p, i) => (
        <View key={p.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <ListRow
            dense
            left={<IconTile icon="trophy" color={c.gold} size={32} iconSize={16} />}
            title={p.exercise_name}
            subtitle={`${PR_LABELS[p.kind]} · ${relativeDay(dayKey(p.achieved_at), date)}`}
            value={prValueText(p, prefs.unit_weight, prefs.unit_distance)}
            onPress={open}
            chevron={false}
          />
        </View>
      ))}
    </WidgetCard>
  );
}

// ───────────────────────── Cardio this week ─────────────────────────

const CARDIO_TABLES = ['cardio_sessions', 'preferences'];

export function CardioWidget({ date, size, style }: Props) {
  const prefs = usePrefs();
  const from = startOfWeek(date, prefs.week_start);
  const t = useLive(() => cardioTotals(from, date), [from, date], CARDIO_TABLES);
  const last = useLive(() => (size === 'full' ? (listCardio({ from: addDays(date, -30), to: date, limit: 1 })[0] ?? null) : null), [date, size], CARDIO_TABLES);
  const open = () => router.push('/health/cardio');
  const sessions = `${t.sessions} session${t.sessions === 1 ? '' : 's'} this week`;
  if (size === 'compact')
    return t.sessions ? (
      <CompactTile id="cardio" title="Cardio" style={style} value={String(t.minutes)} unit="min" sub={sessions} onPress={open} accessibilityLabel={`Cardio this week: ${t.minutes} minutes in ${sessions.replace(' this week', '')}. Open cardio`} />
    ) : (
      <CompactTile id="cardio" title="Cardio" style={style} onPress={open} accessibilityLabel="Cardio: none logged this week. Log cardio" empty={{ message: 'None this week', action: 'Log', onAction: open }} />
    );
  return (
    <WidgetCard id="cardio" title="Cardio this week" action="All" onAction={open} style={style}>
      {t.sessions ? (
        <>
          <Row gap={space.lg} wrap>
            <Mini label={t.sessions === 1 ? 'Session' : 'Sessions'} value={String(t.sessions)} />
            <Mini label="Minutes" value={String(t.minutes)} />
            {t.distanceM > 0 && <Mini label="Distance" value={formatDistance(t.distanceM, prefs.unit_distance, 1)} />}
          </Row>
          {t.kcal > 0 && (
            <Text variant="caption" tone="muted">
              {Math.round(t.kcal).toLocaleString()} kcal{t.anyEstimated ? ' (partly estimated from duration and body weight)' : ''}
            </Text>
          )}
        </>
      ) : (
        <WidgetEmpty icon="walk-outline" title="No cardio this week" message="Log a run, ride or walk, or import it from a tracker." action="Log cardio" onAction={open} />
      )}
      {last && (
        <Text variant="caption" tone="faint">
          Last: {CARDIO_LABELS[last.activity] ?? last.activity} · {formatMinutes(Math.round(last.duration_sec / 60))} · {relativeDay(last.date, date)}
        </Text>
      )}
    </WidgetCard>
  );
}
