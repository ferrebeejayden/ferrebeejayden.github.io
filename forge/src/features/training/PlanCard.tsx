/**
 * "My training plan" on the Training tab: the active plan's week (schedule strip, completed vs
 * planned, what's next) with a link to the plan, or a calm invitation to explore or build one.
 * Paused and draft plans are listed compactly underneath.
 */
import { router, type Href } from 'expo-router';
import { View } from 'react-native';

import { formatDay, relativeDay } from '@/core/dates';
import { activeProgram, calendarRange, isDeloadWeek, listPrograms, programEnd, programPosition, type Program } from '@/db/repos/programs';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { HeroCard, IconTile, InfoButton } from '@/ui/components';
import { Group, ListRow } from '@/ui/layout';
import { Badge, Button, Card, ProgressBar, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { CALENDAR_TABLES } from './CalendarCard';
import { iconInk } from './ink';
import { PlanStrip } from './PlanStrip';
import { isWeekly, planStrip, progressText, stripWindow } from './planWeek';

const TABLES = [...CALENDAR_TABLES, 'program_blocks'];
/** The guided plan builder (owned by the plans screens). */
export const BUILD_PLAN_HREF = '/plans/build' as Href;

const STATUS_TEXT = { draft: 'Draft', active: 'Active', paused: 'Paused', completed: 'Completed' } as const;

/** "Upper / lower split · 4 days a week" from the plan's description fields. */
export function planFacts(p: Pick<Program, 'cycleDays' | 'scheduleMode' | 'meta'> & { workoutDays: number }): string {
  const days = p.meta?.daysPerWeek ?? p.workoutDays;
  const freq = isWeekly(p) ? `${days} day${days === 1 ? '' : 's'} a week` : `${p.workoutDays} workout${p.workoutDays === 1 ? '' : 's'} per ${p.cycleDays}-day rotation`;
  const split = p.meta?.split?.trim();
  return [split ? (/split$/i.test(split) ? split : `${split} split`) : null, freq].filter(Boolean).join(' · ');
}

export function PlanSection({ showTitles }: { showTitles?: boolean }) {
  const programs = useLive(listPrograms, [], TABLES);
  const program = useLive(activeProgram, [], TABLES);
  const others = programs.filter((p) => p.status !== 'active');
  return (
    <Stack gap={space.sm}>
      {program ? <ActivePlan program={program} showTitles={showTitles} /> : <NoPlan />}
      {others.length > 0 && <OtherPlans list={others} />}
    </Stack>
  );
}

function ActivePlan({ program: p, showTitles }: { program: Program; showTitles?: boolean }) {
  const { c } = useTheme();
  const t = useToday();
  const prefs = usePrefs();
  const win = stripWindow(p, t, prefs.week_start);
  const days = useLive(() => calendarRange(win.from, win.to), [win.from, win.to], TABLES);
  const model = planStrip(days, t, p);
  const pos = programPosition(p, t);
  const end = programEnd(p);
  const workoutDays = p.days.filter((d) => d.week == null && d.kind === 'workout').length;
  const status = pos
    ? `Week ${pos.week} of ${p.lengthWeeks}`
    : p.startDate && t < p.startDate
      ? `Starts ${formatDay(p.startDate, 'short')}`
      : end && t > end
        ? 'Finished · mark it complete'
        : `${p.lengthWeeks} weeks`;
  const deload = pos ? isDeloadWeek(p, pos.week) : false;
  const next = model.next;
  const open = () => router.push({ pathname: '/programs/[id]', params: { id: p.id } });
  const scope = model.scope === 'week' ? 'This week' : 'This cycle';
  return (
    <HeroCard>
      <Row gap={space.md} align="flex-start">
        <IconTile icon="calendar" color={c.accent} size={44} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text variant="overline" tone="muted">
            {status}
          </Text>
          <Text variant="h2" numberOfLines={2}>
            {p.name}
          </Text>
          <Text variant="small" tone="muted" numberOfLines={2}>
            {planFacts({ ...p, workoutDays })}
          </Text>
        </View>
        {deload && <Badge label="Deload week" tone="info" />}
      </Row>
      <PlanStrip model={model} showTitles={showTitles} />
      <Stack gap={6}>
        <Row justify="space-between" align="flex-end">
          <Row gap={4} style={{ flexShrink: 1 }}>
            <Text variant="smallStrong">{scope}</Text>
            <InfoButton topic="training_plan_week" size={16} label="About this week in the plan" />
          </Row>
          <Text variant="small" tone="muted" style={{ flexShrink: 1, textAlign: 'right' }}>
            {progressText(model)}
          </Text>
        </Row>
        <ProgressBar value={model.planned ? model.done / model.planned : 0} />
      </Stack>
      <Row gap={space.sm} justify="space-between" wrap>
        <View style={{ flex: 1, minWidth: 160 }}>
          {next ? (
            <Text variant="small" tone="muted" numberOfLines={2}>
              Next: <Text variant="smallStrong">{next.title}</Text> · {relativeDay(next.date, t)}
            </Text>
          ) : (
            <Text variant="small" tone="muted">
              {model.planned && model.done >= model.planned ? `${scope}'s workouts are done.` : 'Nothing else planned in this stretch.'}
            </Text>
          )}
        </View>
        <Button title="View plan" iconRight="chevron-forward" size="sm" variant="secondary" onPress={open} accessibilityLabel={`View training plan ${p.name}`} />
      </Row>
    </HeroCard>
  );
}

function NoPlan() {
  const { c } = useTheme();
  return (
    <Card>
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <IconTile icon="calendar-outline" color={iconInk(c, c.category.strength)} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="h3">No active training plan</Text>
            <Text variant="small" tone="muted">
              A training plan schedules your workouts across the weeks, so each training day has a session ready. Start one from the library or build your own.
            </Text>
          </View>
        </Row>
        <Row gap={space.sm} wrap>
          <Button title="Explore training plans" icon="compass-outline" size="sm" onPress={() => router.push('/plans')} />
          <Button title="Build a training plan" icon="add" size="sm" variant="secondary" onPress={() => router.push(BUILD_PLAN_HREF)} />
        </Row>
      </Stack>
    </Card>
  );
}

function OtherPlans({ list }: { list: ReturnType<typeof listPrograms> }) {
  const { c } = useTheme();
  return (
    <Group>
      {list.map((p) => (
        <ListRow
          key={p.id}
          dense
          icon={p.status === 'paused' ? 'pause-circle-outline' : p.status === 'completed' ? 'checkmark-done-outline' : 'document-text-outline'}
          iconColor={p.status === 'completed' ? c.success : c.textMuted}
          title={p.name}
          subtitle={planFacts(p)}
          subtitleLines={1}
          value={STATUS_TEXT[p.status]}
          onPress={() => router.push({ pathname: '/programs/[id]', params: { id: p.id } })}
        />
      ))}
    </Group>
  );
}
