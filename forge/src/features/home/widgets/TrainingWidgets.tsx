/** Training widgets: the week at a glance, training plan progress, upcoming sessions, records. */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { addDays, dayKey, formatDay, relativeDay, startOfDayMs, startOfWeek, WEEKDAY_LETTER, weekday, type DayKey } from '@/core/dates';
import { PR_LABELS } from '@/core/training/prs';
import { plannedCompletion, weeklyStreaks } from '@/core/training/stats';
import { durationLabel, groupsLabel } from '@/core/training/templateStats';
import { activeProgram, calendarRange, listScheduled, programEnd, programPosition, type ScheduledWorkout } from '@/db/repos/programs';
import { allWorkoutDates, listPrs } from '@/db/repos/sessions';
import { listTemplateCards } from '@/db/repos/templates';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { prValueText } from '@/features/workout/format';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs, useProfile } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { ListRow } from '@/ui/layout';
import { Icon, ProgressBar, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { upcomingDayLabel } from '../dates';
import { adherenceText } from '../summaries';
import { weekHeadline, weekOverview, type WeekDayState } from '../weekOverview';
import { WidgetCard, WidgetEmpty } from '../WidgetCard';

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

// ───────────────────────── This week ─────────────────────────

export function WeekWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const profile = useProfile();
  const from = startOfWeek(date, prefs.week_start);
  const days = useLive(() => calendarRange(from, addDays(from, 6)), [from], TRAINING_TABLES);
  const dates = useLive(allWorkoutDates, [], ['workout_sessions']);
  const w = useMemo(() => weekOverview(days, date, profile.training_days.length), [days, date, profile.training_days.length]);
  const streak = useMemo(() => weeklyStreaks(dates, date, prefs.week_start, () => Math.max(1, Math.min(w.target, 3))), [dates, date, prefs.week_start, w.target]);
  const shown = w.planned || w.target;
  const ratio = shown ? (w.planned ? w.plannedDone : w.done) / shown : 0;
  return (
    <WidgetCard id="consistency" title="This week" info="home_week" action="Calendar" onAction={() => router.push('/training')}>
      <Row justify="space-between" align="flex-end">
        <Stack gap={0} style={{ flexShrink: 1 }}>
          <Text variant="metric" tabular>
            {w.planned ? w.plannedDone : w.done}
            {shown ? (
              <Text variant="h3" tone="muted" tabular>
                {' '}
                / {shown}
              </Text>
            ) : null}
          </Text>
          <Text variant="small" tone="muted">
            {weekHeadline(w)}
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
      {!compact && (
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
      )}
    </WidgetCard>
  );
}

function DayDot({ date, state, isToday }: { date: DayKey; state: WeekDayState; isToday: boolean }) {
  const { c } = useTheme();
  const done = state === 'done';
  const icon: IconName | null = done ? 'checkmark' : state === 'rest' ? 'moon' : state === 'cardio' ? 'walk' : state === 'recovery' ? 'leaf' : state === 'missed' ? 'close' : null;
  const border = done ? 'transparent' : state === 'planned' ? c.category.strength : state === 'missed' ? c.danger : c.border;
  const color = done ? c.onAccent : state === 'missed' ? c.danger : state === 'rest' ? c.textFaint : state === 'cardio' ? c.category.cardio : state === 'recovery' ? c.category.recovery : c.textMuted;
  return (
    <Stack gap={4} style={{ alignItems: 'center' }} accessible accessibilityLabel={`${formatDay(date, 'short')}${isToday ? ' (today)' : ''}: ${STATE_LABEL[state]}`}>
      <Text variant="caption" tone={isToday ? 'default' : 'faint'} weight={isToday ? '700' : '500'}>
        {WEEKDAY_LETTER[weekday(date)]}
      </Text>
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: done ? c.accent : state === 'rest' ? c.surface2 : 'transparent',
          borderWidth: done ? 0 : isToday || state === 'planned' ? 2 : 1,
          borderColor: isToday && !done && state !== 'planned' && state !== 'missed' ? c.textMuted : border,
        }}
      >
        {icon && <Icon name={icon} size={done ? 16 : 13} color={color} />}
      </View>
    </Stack>
  );
}

// ───────────────────────── Training plan ─────────────────────────

export function PlanProgressWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const program = useLive(activeProgram, [], TRAINING_TABLES);
  const pos = program ? programPosition(program, date) : null;
  const totals = useLive(
    () => {
      if (!program?.startDate) return null;
      const mine = (from: DayKey) => listScheduled(from, date).filter((s) => s.program_id === program.id);
      const start = program.startDate;
      const recentFrom = [addDays(date, -27), start].sort()[1];
      return { all: plannedCompletion(mine(start), date), recent: plannedCompletion(mine(recentFrom), date) };
    },
    [program?.id, program?.startDate, date],
    TRAINING_TABLES,
  );
  if (!program)
    return (
      <WidgetCard id="plan_progress" info="home_plan">
        <WidgetEmpty icon="map-outline" title="No active training plan" message="Follow a plan and Forge schedules your week, with deloads and rest days." action="Explore training plans" onAction={() => router.push('/plans')} />
      </WidgetCard>
    );
  const block = pos ? program.blocks.find((b) => pos.week >= b.startWeek && pos.week <= b.endWeek) : null;
  const end = programEnd(program);
  const status = !program.startDate ? 'Not started' : pos ? `Week ${pos.week} of ${program.lengthWeeks}` : program.startDate > date ? `Starts ${formatDay(program.startDate)}` : `Finished ${end ? formatDay(end) : ''}`.trim();
  const all = totals?.all;
  return (
    <WidgetCard id="plan_progress" title="Training plan" info="home_plan" action="Open" onAction={() => router.push({ pathname: '/programs/[id]', params: { id: program.id } })}>
      <Stack gap={2}>
        <Text variant="h3" numberOfLines={1}>
          {program.name}
        </Text>
        <Text variant="small" tone="muted">
          {[status, block?.name, block?.kind === 'deload' ? 'Deload' : null].filter(Boolean).join(' · ')}
        </Text>
      </Stack>
      {pos && <ProgressBar value={pos.week / program.lengthWeeks} color={c.category.strength} />}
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
      {!compact && totals?.recent && adherenceText(totals.recent) && (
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

export function UpcomingWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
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
  if (!items.length)
    return (
      <WidgetCard id="upcoming" title="Coming up">
        {program ? (
          <WidgetEmpty icon="calendar-outline" title="No workouts in the next 7 days" message={`${program.name} has only rest days coming up.`} action="Open training plan" onAction={() => router.push({ pathname: '/programs/[id]', params: { id: program.id } })} />
        ) : (
          <WidgetEmpty icon="calendar-outline" title="Nothing scheduled" message="Follow a training plan, or plan a saved workout from the Training tab." action="Explore training plans" onAction={() => router.push('/plans')} />
        )}
      </WidgetCard>
    );
  return (
    <WidgetCard id="upcoming" title="Coming up" action="Calendar" onAction={() => router.push('/training')} flush>
      {items.map((s, i) => {
        const card = s.template_id ? cards.get(s.template_id) : null;
        const sub = [card ? groupsLabel(card.stats.groups) || null : null, card?.stats.minutes ? `≈ ${durationLabel(card.stats.minutes)}` : null, s.is_deload ? 'Deload' : null].filter(Boolean).join(' · ');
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
      <WorkoutPreviewSheet
        templateId={preview?.template_id ?? null}
        visible={!!preview}
        onClose={() => setPreview(null)}
        onStart={() => preview?.template_id && startTemplateFlow(preview.template_id, { scheduledId: preview.id, programId: preview.program_id, deload: !!preview.is_deload })}
      />
    </WidgetCard>
  );
}

// ───────────────────────── Records ─────────────────────────

export function PrsWidget({ date, compact }: { date: DayKey; compact?: boolean }) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const since = startOfDayMs(addDays(date, -14));
  const all = useLive(() => listPrs({ limit: 40 }).filter((p) => p.kind !== 'session_volume'), [], ['personal_records']);
  const prs = all.filter((p) => p.achieved_at >= since).slice(0, compact ? 3 : 6);
  if (!prs.length)
    return (
      <WidgetCard id="prs" action={all.length ? 'All records' : undefined} onAction={() => router.push('/progress/records')}>
        {all.length ? (
          <WidgetEmpty icon="trophy-outline" title="No new records in the last two weeks" message={`Your latest: ${all[0].exercise_name}, ${relativeDay(dayKey(all[0].achieved_at), date).toLowerCase()}.`} />
        ) : (
          <WidgetEmpty icon="trophy-outline" title="No records yet" message="Personal bests show up here as you log workouts." action="Start a freestyle workout" onAction={startEmptyFlow} />
        )}
      </WidgetCard>
    );
  return (
    <WidgetCard id="prs" action="All" onAction={() => router.push('/progress/records')} flush>
      {prs.map((p, i) => (
        <View key={p.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
          <ListRow
            dense
            left={<IconTile icon="trophy" color={c.gold} size={32} iconSize={16} />}
            title={p.exercise_name}
            subtitle={`${PR_LABELS[p.kind]} · ${relativeDay(dayKey(p.achieved_at), date)}`}
            value={prValueText(p, prefs.unit_weight, prefs.unit_distance)}
            onPress={() => router.push('/progress/records')}
            chevron={false}
          />
        </View>
      ))}
    </WidgetCard>
  );
}
