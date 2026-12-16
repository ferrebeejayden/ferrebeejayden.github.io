import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { addDays, formatClock, formatDay, formatMinutes, relativeDay } from '@/core/dates';
import { estimateLabel, groupsLabel } from '@/core/training/templateStats';
import { activeProgram, calendarRange, getProgram, inactivePlan, listScheduled, planWeekLabel, programPosition, type ScheduledWorkout } from '@/db/repos/programs';
import { listSessions } from '@/db/repos/sessions';
import { getTemplate, listTemplates, statsForTemplate, type TemplateExercise } from '@/db/repos/templates';
import { ChooseWorkoutSheet } from '@/features/home/ChooseWorkoutSheet';
import { upcomingDayLabel } from '@/features/home/dates';
import { CALENDAR_TABLES } from '@/features/training/CalendarCard';
import { ChangeTodaySheet } from '@/features/training/ChangeTodaySheet';
import { BUILD_PLAN_HREF } from '@/features/training/PlanCard';
import { DaySheet } from '@/features/training/DaySheet';
import { StartPlanSheet } from '@/features/training/planManage';
import { moreTodayText, TODAY_TABLES } from '@/features/training/today';
import { useTodayTraining } from '@/features/training/useTodayTraining';
import { WorkoutFigure, WorkoutNumbers } from '@/features/training/WorkoutFigure';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { useWorkout } from '@/state/workout';
import { HeroCard, IconTile, MetaRow } from '@/ui/components';
import { confirm } from '@/ui/inputs';
import { TextAction } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Badge, Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { heroSkin } from '@/ui/panels';
import { insetFocus } from '@/ui/web';

const TABLES = TODAY_TABLES;

/** Repeat a past session with targets from the latest numbers (asks first if a workout is open). */
export function repeatSessionFlow(sessionId: string) {
  const w = useWorkout.getState();
  if (w.draft) {
    void confirm({ title: 'Workout in progress', message: `Finish or discard “${w.draft.name}” before starting another. Open it now?`, confirm: 'Open workout' }).then((ok) => ok && router.push('/workout'));
    return;
  }
  if (w.startRepeat(sessionId)) router.push('/workout');
}

/** Today's day sheet, opened on the planned workout's "Move to" days. */
function RescheduleSheet({ scheduledId, onClose }: { scheduledId: string | null; onClose: () => void }) {
  const t = useToday();
  const open = !!scheduledId;
  const templates = useLive(() => (open ? listTemplates() : []), [open], ['workout_templates']);
  const day = useLive(() => (open ? (calendarRange(t, t)[0] ?? null) : null), [open, t], CALENDAR_TABLES);
  return <DaySheet day={open ? day : null} onClose={onClose} templates={templates} moveFirst={scheduledId} />;
}

/** "4 × 6–8" for the exercise list on wide screens. */
function shortSets(e: Pick<TemplateExercise, 'sets' | 'repMin' | 'repMax'>): string {
  const work = e.sets.filter((s) => s.setType !== 'warmup');
  const lo = e.repMin ?? work[0]?.repMin ?? work[0]?.targetReps ?? null;
  const hi = e.repMax ?? work[0]?.repMax ?? lo;
  const reps = lo == null ? '' : hi != null && hi !== lo ? ` × ${lo}–${hi}` : ` × ${lo}`;
  return `${work.length}${reps || (work.length === 1 ? ' set' : ' sets')}`;
}

/**
 * Today's training, used on Home and the Training tab. Shows, most specific first: a workout in
 * progress, today's completed workout, the planned workout (muscles, sets, time; Start,
 * Preview, Change), a cardio or recovery day (a recovery day with a light session can start
 * it), a rest day (with an optional freestyle workout), or, when nothing is planned, a
 * freestyle workout, a saved workout or the training plans (on the Training tab with no plan
 * and no saved workouts: build a plan first, premade second, and no weekly count yet). On a day with two sessions it says
 * which one this is and what is left; Home's compact tile reads the same model (today.ts).
 *
 * `compact` shows one line with the main action; `detail` adds the exercise list beside the
 * summary (the desktop hero row). `variant="training"` is the Training tab's version: the
 * emphasis as one line instead of muscle chips, the week's progress (`progress`) and an Edit
 * button for the saved workout.
 */
export function TodayWorkoutCard({
  readinessHint,
  showDate = true,
  compact = false,
  detail = false,
  hideShortcuts = false,
  variant = 'home',
  progress,
  style,
}: {
  readinessHint?: string | null;
  showDate?: boolean;
  compact?: boolean;
  /** Adds the exercise list beside the summary (desktop hero row). */
  detail?: boolean;
  /** Leaves out the Freestyle / My workouts / Training plans tiles when nothing is planned (the Training tab has its own). */
  hideShortcuts?: boolean;
  variant?: 'home' | 'training';
  /** "2 of 4 this week" (Training). */
  progress?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, ui } = useTheme();
  const heroBg = heroSkin(c, ui, c.accent).backgroundColor;
  const prefs = usePrefs();
  const { wide } = useBreakpoint();
  const t = useToday();
  const training = variant === 'training';
  const plans = useTodayTraining(t);
  const plan = plans.current;
  const program = useLive(activeProgram, [], TABLES);
  const sessionsToday = plans.sessions;
  const last = useLive(() => listSessions({ limit: 1 })[0] ?? null, [], TABLES);
  const hasSaved = useLive(() => listTemplates().length > 0, [], ['workout_templates']);
  const next = useLive(() => listScheduled(addDays(t, 1), addDays(t, 7)).find((s) => s.kind === 'workout' && s.status === 'planned') ?? null, [t], TABLES);
  const draft = useWorkout((s) => s.draft);
  const resolved = plans.kind;
  const templateId = resolved === 'planned' ? (plan?.template_id ?? null) : null;
  const template = useLive(() => (templateId ? getTemplate(templateId) : null), [templateId], TABLES);
  // A plan pointing at a deleted saved workout reads as "nothing planned".
  const kind = resolved === 'planned' && !template ? 'none' : resolved;
  const stats = useMemo(() => (template ? statsForTemplate(template, prefs.default_rest_sec) : null), [template, prefs.default_rest_sec]);
  const pos = program ? programPosition(program, t) : null;
  const [sheet, setSheet] = useState<'change' | 'choose' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  // Nothing active but a draft or paused plan exists: offer to activate it (not "No workout planned").
  const waiting = useLive(() => (program ? null : inactivePlan()), [program?.id], ['programs']);
  const [activating, setActivating] = useState(false);
  const waitingPlan = useLive(() => (activating && waiting ? getProgram(waiting.id) : null), [activating, waiting?.id], ['programs', 'program_days', 'program_blocks']);
  const nextText = next ? `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` : null;

  const overline = showDate ? `Today · ${formatDay(t, 'long')}` : 'Today’s workout';
  // "Week 6 of 8" stays on one line (no-break spaces) and the dot stays with the plan's name, so
  // a narrow card breaks as "Upper / Lower — 4 day ·" then "Week 6 of 8".
  const planContext = plan?.program_id && program && pos && plan.program_id === program.id ? `${program.name}\u00a0· ${planWeekLabel(program, pos.week).replace(/ /g, '\u00a0')}` : null;
  const startPlanned = () => plan?.template_id && startTemplateFlow(plan.template_id, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload });
  const name = template?.name ?? plan?.template_name ?? plan?.title ?? 'Workout';
  // Several workouts today: "+1 more today: Pull", and which session this is ("2 of 2").
  const moreToday = moreTodayText(plans.more);
  const todays = plans.all.filter((s) => s.kind === 'workout' && s.status !== 'skipped');
  const session = plan && todays.length > 1 ? `Session ${todays.findIndex((s) => s.id === plan.id) + 1} of ${todays.length}` : null;
  // A recovery day's light session (from a plan) can be started like a workout.
  const recoverySession = resolved === 'recovery' && plan?.template_id ? plan.template_id : null;
  const startRecovery = () => recoverySession && plan && startTemplateFlow(recoverySession, { scheduledId: plan.id, programId: plan.program_id });

  // A planned day of the active plan: "Change" can also give this weekday another workout from now on.
  const planDay = plan?.program_id && plan.program_day_id && program && plan.program_id === program.id ? { programId: program.id, dayId: plan.program_day_id } : null;
  const sheets = (
    <>
      {planDay && (
        <ChangeTodaySheet
          visible={sheet === 'change'}
          onClose={() => setSheet(null)}
          date={t}
          programId={planDay.programId}
          programDayId={planDay.dayId}
          currentTemplateId={kind === 'planned' ? templateId : null}
        />
      )}
      <ChooseWorkoutSheet
        visible={sheet === 'choose' || (sheet === 'change' && !planDay)}
        mode={sheet ?? 'choose'}
        date={t}
        currentTemplateId={kind === 'planned' ? templateId : null}
        isRest={kind === 'rest'}
        onClose={() => setSheet(null)}
        onPreview={setPreview}
      />
      <WorkoutPreviewSheet templateId={preview} visible={!!preview} onClose={() => setPreview(null)} onStart={preview && preview === templateId ? startPlanned : undefined} programId={plan?.program_id ?? undefined} />
      <RescheduleSheet scheduledId={moving} onClose={() => setMoving(null)} />
      <StartPlanSheet program={waitingPlan} visible={activating && !!waitingPlan} onClose={() => setActivating(false)} />
    </>
  );

  // ───────────── Compact: one line with the main action ─────────────
  if (compact) {
    const doneSession = sessionsToday[0];
    const [icon, title, sub, action, onPress, actionIcon]: [IconName, string, string, string, () => void, IconName] =
      kind === 'in_progress'
        ? ['play-circle-outline', draft!.name, 'In progress', 'Resume', () => router.push('/workout'), 'play']
        : kind === 'done'
          ? [
              'checkmark-circle-outline',
              'Workout complete',
              doneSession ? `${doneSession.name}${doneSession.duration_sec ? ` · ${formatMinutes(doneSession.duration_sec / 60)}` : ''}` : 'Done for today',
              'Another',
              () => setSheet('choose'),
              'add',
            ]
          : kind === 'planned'
            ? [
                'barbell-outline',
                name,
                moreToday ?? ([stats ? groupsLabel(stats.groups) : null, stats?.minutes ? estimateLabel(stats) : null].filter(Boolean).join(' · ') || 'Planned today'),
                'Start',
                () => void startPlanned(),
                'play',
              ]
            : kind === 'rest'
              ? ['moon-outline', 'Rest day', next ? `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` : 'Recovery is part of the plan', 'Train', () => setSheet('choose'), 'add']
              : kind === 'recovery' && recoverySession
                ? ['leaf-outline', 'Active recovery', plan?.template_name ?? plan?.title ?? 'Light session', 'Start', () => void startRecovery(), 'play']
                : kind === 'cardio' || kind === 'recovery'
                  ? ['walk-outline', kind === 'cardio' ? 'Cardio day' : 'Active recovery', plan?.title ?? 'Planned today', 'Log', () => router.push('/health/cardio'), 'add']
                  : waiting
                    ? ['map-outline', waiting.name, waiting.status === 'draft' ? 'Plan not active yet' : 'Plan paused', waiting.status === 'draft' ? 'Activate' : 'Resume', () => setActivating(true), 'play']
                  : program && nextText
                    ? ['calendar-outline', 'Nothing planned today', nextText, 'Train', () => setSheet('choose'), 'add']
                  : last
                    ? ['barbell-outline', 'No workout planned', `Last: ${last.name} · ${relativeDay(last.date, t)}`, 'Repeat', () => repeatSessionFlow(last.id), 'repeat']
                    : ['barbell-outline', 'No workout planned', 'Start a freestyle workout', 'Start', startEmptyFlow, 'play'];
    return (
      <Card padded={space.md} style={style}>
        <Row gap={space.md}>
          <IconTile icon={icon} color={kind === 'rest' ? c.category.recovery : kind === 'done' ? c.success : c.accent} size={40} />
          <Stack gap={1} style={{ flex: 1, minWidth: 0 }}>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {overline}
            </Text>
            <Text variant="h3" numberOfLines={1}>
              {title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {sub}
            </Text>
          </Stack>
          <Button
            title={action}
            icon={actionIcon}
            size="sm"
            onPress={onPress}
            accessibilityLabel={
              action === 'Repeat' && last ? `Repeat last workout, ${last.name}, ${relativeDay(last.date, t)}` : waiting && title === waiting.name ? `${action} training plan, ${waiting.name}` : `${action}: ${title}`
            }
          />
        </Row>
        {sheets}
      </Card>
    );
  }

  // ───────────── In progress ─────────────
  if (kind === 'in_progress' && draft) {
    const total = draft.exercises.reduce((a, e) => a + e.sets.length, 0);
    const done = draft.exercises.reduce((a, e) => a + e.sets.filter((s) => s.completed).length, 0);
    return (
      <HeroCard style={style}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            {overline}
          </Text>
          <Badge label="In progress" tone="accent" />
        </Row>
        <Text variant="h1" numberOfLines={2}>
          {draft.name}
        </Text>
        <MetaRow
          items={[
            { icon: 'barbell-outline', label: `${draft.exercises.length} exercise${draft.exercises.length === 1 ? '' : 's'}` },
            total > 0 && { icon: 'checkmark-done-outline', label: `${done} of ${total} sets done` },
            { icon: 'time-outline', label: `Started ${formatClock(draft.startedAt)}` },
          ]}
        />
        <Button title="Resume workout" icon="play" size="lg" onPress={() => router.push('/workout')} />
      </HeroCard>
    );
  }

  // ───────────── Planned workout ─────────────
  if (kind === 'planned' && plan) {
    const list = detail && template ? template.exercises.slice(0, 6) : [];
    const figureW = wide ? 120 : 92;
    const summary = (
      <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
        <Row gap={space.md} align="flex-start">
          <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
            <Text variant={detail ? 'title' : 'h1'} numberOfLines={2}>
              {name}
            </Text>
            {(!!plan.is_deload || !!session) && (
              <Row gap={6} wrap>
                {!!plan.is_deload && <Badge label="Deload" tone="info" />}
                {session && <Badge label={session} tone="muted" />}
              </Row>
            )}
            {stats && stats.groups.length > 0 && (
              <Text variant="body" tone="muted" numberOfLines={2} accessibilityLabel={`Emphasis: ${groupsLabel(stats.groups, 3)}`}>
                {groupsLabel(stats.groups, 3)}
              </Text>
            )}
            {!!planContext && (
              <Text variant="small" tone="faint" numberOfLines={2}>
                {planContext}
              </Text>
            )}
            {training && !!progress && (
              <Row gap={6}>
                <Icon name="checkmark-circle-outline" size={16} color={c.accent} />
                <Text variant="small" weight="600" style={{ flex: 1 }} numberOfLines={1}>
                  {progress}
                </Text>
              </Row>
            )}
            {moreToday && (
              <Text variant="small" tone="muted" numberOfLines={2}>
                {moreToday}
              </Text>
            )}
          </Stack>
          {stats && stats.primaryMuscles.length > 0 && <WorkoutFigure stats={stats} width={figureW} surface={heroBg} />}
        </Row>
        {stats && <WorkoutNumbers stats={stats} />}
        {!!nextText && !moreToday && (
          <Row gap={6}>
            <Icon name="calendar-outline" size={16} color={c.textMuted} />
            <Text variant="small" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
              {nextText}
            </Text>
          </Row>
        )}
        {!!readinessHint && (
          <Row gap={space.sm} align="flex-start">
            <Icon name="pulse-outline" size={16} color={c.warning} />
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {readinessHint}
            </Text>
          </Row>
        )}
      </Stack>
    );
    const exerciseList = list.length > 0 && (
      <View style={{ flex: 1.3, minWidth: 0, gap: 2, paddingLeft: wide ? space.lg : 0, borderLeftWidth: wide ? 1 : 0, borderLeftColor: c.border }}>
        {list.map((e, i) => (
          <Row key={e.id} gap={space.md} style={{ minHeight: 32 }}>
            <Text variant="caption" tone="faint" tabular style={{ width: 16 }}>
              {i + 1}
            </Text>
            <Text variant="small" numberOfLines={2} style={{ flex: 1 }}>
              {e.name}
            </Text>
            <Text variant="small" tone="muted" tabular>
              {shortSets(e)}
            </Text>
          </Row>
        ))}
        {template && template.exercises.length > list.length && (
          <Text variant="caption" tone="faint" style={{ paddingLeft: 16 + space.md }}>
            +{template.exercises.length - list.length} more
          </Text>
        )}
      </View>
    );
    return (
      <HeroCard style={style}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            {overline}
          </Text>
          <TextAction label="Change" onPress={() => setSheet('change')} accessibilityLabel="Change today’s workout" />
        </Row>
        {exerciseList && wide ? (
          <Row gap={space.lg} align="flex-start">
            {summary}
            {exerciseList}
          </Row>
        ) : (
          <>
            {summary}
            {exerciseList}
          </>
        )}
        {training && !detail ? (
          // Phones and the tablet column: Start on its own row, so "Start workout" is never cut
          // short (beside three icon buttons it was "Start wor…" at 390 pt), then Preview, Edit and
          // Reschedule as small buttons with their words, which fit a 320 pt phone.
          <Stack gap={space.sm}>
            <Button title="Start workout" icon="play" onPress={() => void startPlanned()} full />
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              <Button title="Preview" size="sm" variant="secondary" onPress={() => setPreview(plan.template_id)} accessibilityLabel={`Preview ${name}`} style={{ flexGrow: 1 }} />
              {plan.template_id && (
                <Button
                  title="Edit"
                  size="sm"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/templates/[id]', params: { id: plan.template_id! } })}
                  accessibilityLabel={`Edit ${name}`}
                  accessibilityHint="Changes the saved workout, for today and every day it is planned"
                  style={{ flexGrow: 1 }}
                />
              )}
              <Button
                title="Reschedule"
                size="sm"
                variant="secondary"
                onPress={() => setMoving(plan.id)}
                accessibilityLabel={`Reschedule ${name}`}
                accessibilityHint="Move today’s workout to another day"
                style={{ flexGrow: 1 }}
              />
            </Row>
          </Stack>
        ) : (
          // Wide cards and Home: one row. On Training, Start keeps at least 200 pt, so in a narrower
          // card (tablet landscape) Preview, Edit and Reschedule move to a second line together
          // instead of squeezing Start down to "Start…". Home has only Preview beside it.
          <Row gap={space.sm} wrap>
            <Button title="Start workout" icon="play" onPress={() => void startPlanned()} style={{ flexGrow: 1, flexBasis: 0, minWidth: training ? 200 : 0 }} />
            <Row gap={space.sm}>
              <Button title="Preview" icon="eye-outline" variant="secondary" onPress={() => setPreview(plan.template_id)} accessibilityLabel={`Preview ${name}`} />
              {training && plan.template_id && (
                <Button
                  title="Edit"
                  icon="create-outline"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/templates/[id]', params: { id: plan.template_id! } })}
                  accessibilityLabel={`Edit ${name}`}
                  accessibilityHint="Changes the saved workout, for today and every day it is planned"
                />
              )}
              {training && (
                <Button title="Reschedule" icon="calendar-outline" variant="secondary" onPress={() => setMoving(plan.id)} accessibilityLabel={`Reschedule ${name}`} accessibilityHint="Move today’s workout to another day" />
              )}
            </Row>
          </Row>
        )}
        {sheets}
      </HeroCard>
    );
  }

  // ───────────── Done for today ─────────────
  if (kind === 'done') {
    const s = sessionsToday[0];
    return (
      <Card style={style}>
        <Stack gap={space.md}>
          <Text variant="overline" tone="muted">
            {overline}
          </Text>
          <Row gap={space.md}>
            <IconTile icon="checkmark-circle" color={c.success} size={44} />
            <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
              <Text variant="h2">Workout complete</Text>
              {s && (
                <Text variant="small" tone="muted" numberOfLines={2}>
                  {[s.name, s.duration_sec ? formatMinutes(s.duration_sec / 60) : null, s.set_count ? `${s.set_count} sets` : null, s.pr_count ? `${s.pr_count} record${s.pr_count === 1 ? '' : 's'}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                  {sessionsToday.length > 1 ? ` · +${sessionsToday.length - 1} more` : ''}
                </Text>
              )}
            </Stack>
          </Row>
          <MetaRow
            items={[
              next && { icon: 'calendar-outline', label: `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` },
              training && !!progress && { icon: 'checkmark-circle-outline', label: progress },
            ]}
          />
          <Row gap={space.sm}>
            {s && <Button title="View workout" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/history/[id]', params: { id: s.id } })} />}
            <Button title="Start another" icon="add" variant="ghost" onPress={() => setSheet('choose')} />
          </Row>
        </Stack>
        {sheets}
      </Card>
    );
  }

  // ───────────── Rest, cardio and recovery days ─────────────
  if (kind === 'rest' || kind === 'cardio' || kind === 'recovery') {
    const rest = kind === 'rest';
    const color = rest || kind === 'recovery' ? c.category.recovery : c.category.cardio;
    return (
      <HeroCard color={color} style={style}>
        <Row justify="space-between">
          <Text variant="overline" tone="muted">
            {overline}
          </Text>
          {!rest && <TextAction label="Change" onPress={() => setSheet('change')} accessibilityLabel="Change today’s workout" />}
        </Row>
        <Row gap={space.md} align="center">
          <IconTile icon={rest ? 'moon-outline' : kind === 'recovery' ? 'leaf-outline' : 'walk-outline'} color={color} size={52} iconSize={26} />
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            <Text variant="h1" numberOfLines={2}>
              {rest ? 'Rest day' : kind === 'cardio' ? (plan?.title ?? 'Cardio day') : (plan?.template_name ?? plan?.title ?? 'Active recovery')}
            </Text>
            <Text variant="small" tone="muted">
              {rest
                ? 'Recovery is part of the plan. A walk or light mobility is a good option.'
                : kind === 'cardio'
                  ? 'Log it when you’re done, or change the day.'
                  : recoverySession
                    ? 'Easy movement today: the light session from your plan, a walk or light cardio.'
                    : 'Easy movement today: a walk, mobility or light cardio.'}
            </Text>
          </Stack>
        </Row>
        {next && <UpNext next={next} today={t} restSec={prefs.default_rest_sec} onPreview={setPreview} />}
        {training && !!progress && <MetaRow items={[{ icon: 'checkmark-circle-outline', label: progress }]} />}
        <Row gap={space.sm} wrap>
          {rest ? (
            <>
              <Button title="Log an activity" icon="walk-outline" size="sm" variant="secondary" onPress={() => router.push('/health/cardio')} accessibilityHint="A walk, a ride or mobility work" />
              <Button title="Choose a workout" size="sm" variant="ghost" onPress={() => setSheet('choose')} accessibilityHint="Optional: train today anyway, freestyle or a saved workout" />
            </>
          ) : recoverySession ? (
            <>
              <Button title="Start session" icon="play" onPress={() => void startRecovery()} accessibilityLabel={`Start ${plan?.template_name ?? 'recovery session'}`} style={{ flexGrow: 1 }} />
              <Button title="Log an activity" icon="add" variant="secondary" onPress={() => router.push('/health/cardio')} style={{ flexGrow: 1 }} />
            </>
          ) : (
            <>
              <Button title={kind === 'cardio' ? 'Log cardio' : 'Log an activity'} icon="add" variant="secondary" onPress={() => router.push('/health/cardio')} />
              <Button title="Train instead" variant="ghost" onPress={() => setSheet('choose')} />
            </>
          )}
        </Row>
        {sheets}
      </HeroCard>
    );
  }

  // ───────────── Nothing planned ─────────────
  // The Training tab with no plan and no saved workouts: a plan is the way in (premade second).
  // "Choose a saved workout" would open an empty list, and "0 of 4 this week" counts against a
  // goal nothing has been planned for yet, so the week's count waits for a plan or a workout.
  const noPlanYet = hideShortcuts && !waiting && !program && !hasSaved;
  const fresh = noPlanYet && !last;
  const showProgress = training && !!progress && (!!program || !!last);
  return (
    <Card style={style}>
      <Stack gap={space.md}>
        <Text variant="overline" tone="muted">
          {overline}
        </Text>
        {waiting ? (
          <Stack gap={2}>
            <Text variant="h2" numberOfLines={2}>
              {waiting.status === 'draft' ? `${waiting.name} isn’t active yet` : `${waiting.name} is paused`}
            </Text>
            <Text variant="small" tone="muted">
              {waiting.status === 'draft'
                ? 'Activate it to put its workouts on your calendar and show today’s here.'
                : 'Resume it to put its workouts back on your calendar.'}
            </Text>
          </Stack>
        ) : program ? (
          // Following a plan, but nothing on today (a workout moved away, or a plan with no rest rows).
          <Stack gap={2}>
            <Text variant="h2">Nothing planned today</Text>
            <Text variant="small" tone="muted">
              {nextText ? `${nextText.replace(/^Next: /, 'Next workout: ')}. Train today if you like.` : `${program.name} has nothing planned this week. Train today if you like.`}
            </Text>
          </Stack>
        ) : fresh ? (
          <Stack gap={2}>
            <Text variant="h2">Start with a training plan</Text>
            <Text variant="small" tone="muted">
              Pick your days, equipment and goal. Forge puts a workout on each training day and moves your weights on as you get stronger.
            </Text>
          </Stack>
        ) : (
          <Stack gap={2}>
            <Text variant="h2">No workout planned</Text>
            <Text variant="small" tone="muted">
              {hideShortcuts ? (noPlanYet ? 'Repeat your last workout, or let a training plan fill your week.' : 'Start a freestyle or saved workout, or follow a training plan.') : 'Start something now, or follow a training plan to fill your week.'}
            </Text>
          </Stack>
        )}
        {waiting && (
          <Button
            title={waiting.status === 'draft' ? 'Activate training plan' : 'Resume training plan'}
            icon="play"
            onPress={() => setActivating(true)}
            accessibilityLabel={`${waiting.status === 'draft' ? 'Activate' : 'Resume'} training plan, ${waiting.name}`}
          />
        )}
        {last && (
          <Button
            title={`Repeat ${last.name}`}
            icon="repeat"
            variant={waiting ? 'secondary' : 'primary'}
            onPress={() => repeatSessionFlow(last.id)}
            accessibilityLabel={`Repeat last workout, ${last.name}, ${relativeDay(last.date, t)}`}
          />
        )}
        {noPlanYet ? (
          <>
            <Button title="Build a training plan" icon="git-network-outline" variant={last ? 'secondary' : 'primary'} onPress={() => router.push(BUILD_PLAN_HREF)} accessibilityHint="Your days, equipment and goal; about a minute" />
            {fresh && <Button title="Browse premade plans" icon="map-outline" variant="secondary" onPress={() => router.push('/plans')} accessibilityHint="Ready-made plans to follow or change" />}
          </>
        ) : (
          hideShortcuts && <Button title="Choose a saved workout" icon="albums-outline" variant={last || waiting ? 'secondary' : 'primary'} onPress={() => setSheet('choose')} />
        )}
        {!hideShortcuts && (
          <Row gap={space.sm} align="stretch">
            <QuickAction icon="flash-outline" label="Freestyle workout" a11y="Start a freestyle workout" color={c.accent} onPress={startEmptyFlow} />
            <QuickAction icon="albums-outline" label="My workouts" a11y="Choose a saved workout" color={c.category.strength} onPress={() => setSheet('choose')} />
            <QuickAction icon="map-outline" label="Training plans" a11y="Explore training plans" color={c.category.mobility} onPress={() => router.push('/plans')} />
          </Row>
        )}
        {(last || showProgress) && (
          <Text variant="caption" tone="muted">
            {[last ? `Last workout: ${last.name} · ${relativeDay(last.date, t)}` : null, showProgress ? progress : null].filter(Boolean).join(' · ')}
          </Text>
        )}
      </Stack>
      {sheets}
    </Card>
  );
}

/** The next planned workout as a small tappable preview: day, name, emphasis, time and a figure. */
function UpNext({ next, today, restSec, onPreview }: { next: ScheduledWorkout; today: string; restSec: number; onPreview: (id: string) => void }): ReactNode {
  const { c } = useTheme();
  const template = useLive(() => (next.template_id ? getTemplate(next.template_id) : null), [next.template_id], TABLES);
  const stats = useMemo(() => (template ? statsForTemplate(template, restSec) : null), [template, restSec]);
  const name = template?.name ?? next.template_name ?? next.title ?? 'Workout';
  const day = upcomingDayLabel(next.date, today);
  const sub = [stats && stats.groups.length ? groupsLabel(stats.groups, 2) : null, stats?.minutes ? estimateLabel(stats) : null].filter(Boolean).join(' · ');
  const body = (
    <Row gap={space.md}>
      <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
        <Text variant="overline" tone="accent" numberOfLines={1}>
          Up next · {day}
        </Text>
        <Text variant="h3" numberOfLines={1}>
          {name}
        </Text>
        {!!sub && (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {sub}
          </Text>
        )}
      </Stack>
      {stats && stats.primaryMuscles.length > 0 && <WorkoutFigure stats={stats} width={58} surface={c.surface2} />}
      {template && <Icon name="chevron-forward" size={18} color={c.textFaint} />}
    </Row>
  );
  const box = { padding: space.md, borderRadius: radius.lg, backgroundColor: c.surface2 };
  if (!template) return <View style={box}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Next workout: ${name}, ${day}${sub ? `, ${sub}` : ''}`}
      accessibilityHint="Shows the exercises"
      onPress={() => onPreview(template.id)}
      style={({ pressed }) => [box, pressed && { backgroundColor: c.surface3 }]}
      {...insetFocus}
    >
      {body}
    </Pressable>
  );
}

function QuickAction({ icon, label, a11y, color, onPress }: { icon: IconName; label: string; a11y: string; color: string; onPress: () => void }): ReactNode {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: 84,
        padding: space.sm,
        gap: space.sm,
        borderRadius: radius.lg,
        backgroundColor: pressed ? c.surface3 : c.surface2,
        alignItems: 'center',
        justifyContent: 'center',
      })}
      {...insetFocus}
    >
      <IconTile icon={icon} color={color} size={36} iconSize={18} />
      <Text variant="caption" weight="600" center numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}
