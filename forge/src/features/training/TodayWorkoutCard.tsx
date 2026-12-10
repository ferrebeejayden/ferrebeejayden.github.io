import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { addDays, formatClock, formatDay, formatMinutes, relativeDay } from '@/core/dates';
import { durationLabel, groupsLabel } from '@/core/training/templateStats';
import { activeProgram, listScheduled, programPosition } from '@/db/repos/programs';
import { listSessions } from '@/db/repos/sessions';
import { getTemplate, statsForTemplate, type TemplateExercise } from '@/db/repos/templates';
import { ChooseWorkoutSheet } from '@/features/home/ChooseWorkoutSheet';
import { resolveToday, todayPlans } from '@/features/home/todayPlan';
import { upcomingDayLabel } from '@/features/home/dates';
import { WorkoutPreviewSheet } from '@/features/training/WorkoutPreviewSheet';
import { startEmptyFlow, startTemplateFlow } from '@/features/workout/start';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { useWorkout } from '@/state/workout';
import { HeroCard, IconTile, MetaRow, MuscleChip } from '@/ui/components';
import { confirm } from '@/ui/inputs';
import { TextAction } from '@/ui/layout';
import { useBreakpoint } from '@/ui/responsive';
import { Badge, Button, Card, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

const TABLES = ['workout_sessions', 'scheduled_workouts', 'programs', 'program_days', 'workout_templates', 'template_exercises', 'template_sets'];

/** Repeat a past session with targets from the latest numbers (asks first if a workout is open). */
export function repeatSessionFlow(sessionId: string) {
  const w = useWorkout.getState();
  if (w.draft) {
    void confirm({ title: 'Workout in progress', message: `Finish or discard “${w.draft.name}” before starting another. Open it now?`, confirm: 'Open workout' }).then((ok) => ok && router.push('/workout'));
    return;
  }
  if (w.startRepeat(sessionId)) router.push('/workout');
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
 * Preview, Change), a cardio or recovery day, a rest day (with "Train anyway"), or, when nothing
 * is planned, a freestyle workout, a saved workout or the training plans.
 *
 * `compact` shows one line with the main action; `detail` adds the exercise list beside the
 * summary (the desktop hero row).
 */
export function TodayWorkoutCard({
  readinessHint,
  showDate = true,
  compact = false,
  detail = false,
  hideShortcuts = false,
  style,
}: {
  readinessHint?: string | null;
  showDate?: boolean;
  compact?: boolean;
  /** Adds the exercise list beside the summary (desktop hero row). */
  detail?: boolean;
  /** Leaves out the Freestyle / My workouts / Training plans tiles when nothing is planned (the Training tab has its own). */
  hideShortcuts?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const prefs = usePrefs();
  const { wide } = useBreakpoint();
  const t = useToday();
  const plans = useLive(() => todayPlans(t), [t], TABLES);
  const plan = plans.current;
  const program = useLive(activeProgram, [], TABLES);
  const sessionsToday = useLive(() => listSessions({ from: t, to: t, limit: 5 }), [t], TABLES);
  const last = useLive(() => listSessions({ limit: 1 })[0] ?? null, [], TABLES);
  const next = useLive(() => listScheduled(addDays(t, 1), addDays(t, 7)).find((s) => s.kind === 'workout' && s.status === 'planned') ?? null, [t], TABLES);
  const draft = useWorkout((s) => s.draft);
  const resolved = resolveToday({ hasDraft: !!draft, plan, sessionsToday: sessionsToday.length, doneEarlier: plans.doneEarlier });
  const templateId = resolved === 'planned' ? (plan?.template_id ?? null) : null;
  const template = useLive(() => (templateId ? getTemplate(templateId) : null), [templateId], TABLES);
  // A plan pointing at a deleted saved workout reads as "nothing planned".
  const kind = resolved === 'planned' && !template ? 'none' : resolved;
  const stats = useMemo(() => (template ? statsForTemplate(template, prefs.default_rest_sec) : null), [template, prefs.default_rest_sec]);
  const pos = program ? programPosition(program, t) : null;
  const [sheet, setSheet] = useState<'change' | 'choose' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const overline = showDate ? `Today · ${formatDay(t, 'long')}` : 'Today’s workout';
  const planContext = plan?.program_id && program && pos && plan.program_id === program.id ? `${program.name} · Week ${pos.week} of ${program.lengthWeeks}` : null;
  const startPlanned = () => plan?.template_id && startTemplateFlow(plan.template_id, { scheduledId: plan.id, programId: plan.program_id, deload: !!plan.is_deload });
  const name = template?.name ?? plan?.template_name ?? plan?.title ?? 'Workout';
  // Several workouts today: "+1 more today: Pull".
  const moreToday = plans.more.length ? `+${plans.more.length} more today: ${plans.more.map((s) => s.template_name ?? s.title ?? 'Workout').join(', ')}` : null;

  const sheets = (
    <>
      <ChooseWorkoutSheet
        visible={sheet != null}
        mode={sheet ?? 'choose'}
        date={t}
        currentTemplateId={kind === 'planned' ? templateId : null}
        isRest={kind === 'rest'}
        onClose={() => setSheet(null)}
        onPreview={setPreview}
      />
      <WorkoutPreviewSheet templateId={preview} visible={!!preview} onClose={() => setPreview(null)} onStart={preview && preview === templateId ? startPlanned : undefined} />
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
                moreToday ?? ([stats ? groupsLabel(stats.groups) : null, stats?.minutes ? `≈ ${durationLabel(stats.minutes)}` : null].filter(Boolean).join(' · ') || 'Planned today'),
                'Start',
                () => void startPlanned(),
                'play',
              ]
            : kind === 'rest'
              ? ['moon-outline', 'Rest day', next ? `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` : 'Recovery is part of the plan', 'Train', () => setSheet('choose'), 'add']
              : kind === 'cardio' || kind === 'recovery'
                ? ['walk-outline', kind === 'cardio' ? 'Cardio day' : 'Active recovery', plan?.title ?? 'Planned today', 'Log', () => router.push('/health/cardio'), 'add']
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
            accessibilityLabel={action === 'Repeat' && last ? `Repeat last workout, ${last.name}, ${relativeDay(last.date, t)}` : `${action}: ${title}`}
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
    const summary = (
      <Stack gap={space.md} style={{ flex: 1, minWidth: 0 }}>
        <Stack gap={4}>
          <Row gap={space.sm} align="flex-start">
            <Text variant={detail ? 'title' : 'h1'} style={{ flex: 1 }} numberOfLines={2}>
              {name}
            </Text>
            {!!plan.is_deload && <Badge label="Deload" tone="info" />}
          </Row>
          {planContext && (
            <Text variant="small" tone="muted" numberOfLines={2}>
              {planContext}
            </Text>
          )}
          {moreToday && (
            <Text variant="small" tone="muted" numberOfLines={2}>
              {moreToday}
            </Text>
          )}
        </Stack>
        {stats && stats.groups.length > 0 && (
          <Row gap={6} wrap>
            {stats.groups.slice(0, 4).map((g) => (
              <MuscleChip key={g.group} group={g.group} sets={g.sets} />
            ))}
          </Row>
        )}
        {stats && (
          <MetaRow
            items={[
              { icon: 'barbell-outline', label: `${stats.exercises} exercise${stats.exercises === 1 ? '' : 's'}` },
              { icon: 'layers-outline', label: `${stats.workingSets} working set${stats.workingSets === 1 ? '' : 's'}` },
              stats.minutes > 0 && { icon: 'time-outline', label: `≈ ${durationLabel(stats.minutes)}` },
            ]}
          />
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
        <Row gap={space.sm}>
          <Button title="Start workout" icon="play" onPress={() => void startPlanned()} style={{ flex: 1 }} />
          <Button title="Preview" icon="eye-outline" variant="secondary" onPress={() => setPreview(plan.template_id)} accessibilityLabel={`Preview ${name}`} />
        </Row>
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
          {next && <MetaRow items={[{ icon: 'calendar-outline', label: `Next: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` }]} />}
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
    const color = rest ? c.category.recovery : c.category.cardio;
    return (
      <Card style={style}>
        <Stack gap={space.md}>
          <Row justify="space-between">
            <Text variant="overline" tone="muted">
              {overline}
            </Text>
            {!rest && <TextAction label="Change" onPress={() => setSheet('change')} accessibilityLabel="Change today’s workout" />}
          </Row>
          <Row gap={space.md} align="flex-start">
            <IconTile icon={rest ? 'moon-outline' : 'walk-outline'} color={color} size={44} />
            <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
              <Text variant="h2">{rest ? 'Rest day' : kind === 'cardio' ? (plan?.title ?? 'Cardio day') : (plan?.title ?? 'Active recovery')}</Text>
              <Text variant="small" tone="muted">
                {rest
                  ? 'Muscles adapt between sessions. A walk or light mobility work is a good option.'
                  : kind === 'cardio'
                    ? 'Log it when you’re done, or change the day.'
                    : 'Easy movement today: a walk, mobility or light cardio.'}
              </Text>
            </Stack>
          </Row>
          {next && <MetaRow items={[{ icon: 'calendar-outline', label: `Next workout: ${next.template_name ?? next.title ?? 'Workout'} · ${upcomingDayLabel(next.date, t)}` }]} />}
          <Row gap={space.sm} wrap>
            {rest ? (
              <Button title="Train anyway" icon="barbell-outline" variant="secondary" onPress={() => setSheet('choose')} />
            ) : (
              <>
                <Button title="Log cardio" icon="add" variant="secondary" onPress={() => router.push('/health/cardio')} />
                <Button title="Train instead" variant="ghost" onPress={() => setSheet('choose')} />
              </>
            )}
          </Row>
        </Stack>
        {sheets}
      </Card>
    );
  }

  // ───────────── Nothing planned ─────────────
  return (
    <Card style={style}>
      <Stack gap={space.md}>
        <Text variant="overline" tone="muted">
          {overline}
        </Text>
        <Stack gap={2}>
          <Text variant="h2">No workout planned</Text>
          <Text variant="small" tone="muted">
            {hideShortcuts ? 'Start a freestyle or saved workout, or follow a training plan.' : 'Start something now, or follow a training plan to fill your week.'}
          </Text>
        </Stack>
        {last && <Button title={`Repeat ${last.name}`} icon="repeat" onPress={() => repeatSessionFlow(last.id)} accessibilityLabel={`Repeat last workout, ${last.name}, ${relativeDay(last.date, t)}`} />}
        {!hideShortcuts && (
          <Row gap={space.sm} align="stretch">
            <QuickAction icon="flash-outline" label="Freestyle workout" a11y="Start a freestyle workout" color={c.accent} onPress={startEmptyFlow} />
            <QuickAction icon="albums-outline" label="My workouts" a11y="Choose a saved workout" color={c.category.strength} onPress={() => setSheet('choose')} />
            <QuickAction icon="map-outline" label="Training plans" a11y="Explore training plans" color={c.category.mobility} onPress={() => router.push('/plans')} />
          </Row>
        )}
        {last && (
          <Text variant="caption" tone="muted">
            Last workout: {last.name} · {relativeDay(last.date, t)}
          </Text>
        )}
      </Stack>
      {sheets}
    </Card>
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
