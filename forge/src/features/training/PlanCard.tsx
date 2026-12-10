/**
 * The training plan rows under "This week" on the Training tab: the active plan (week of the
 * plan and the week's completed vs planned workouts), up to three paused, draft or finished plans
 * and "See all plans" (My training plans, /programs). The library of ready-made plans and the plan
 * builder live under Training plans (/plans).
 */
import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';

import { formatDay } from '@/core/dates';
import { activeProgram, calendarRange, isDeloadWeek, listPrograms, programEnd, programPosition, type Program } from '@/db/repos/programs';
import { TileRow } from '@/features/settings/ui';
import { useLive } from '@/hooks/useLive';
import { usePrefs } from '@/hooks/usePrefs';
import { useToday } from '@/hooks/useToday';
import { ListRow } from '@/ui/layout';
import { useTheme } from '@/ui/theme';

import { CALENDAR_TABLES } from './CalendarCard';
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

/** Other plans listed under "This week" before "See all plans". */
const OTHERS_SHOWN = 3;
/** Every plan the user made, by status (My training plans). */
export const MY_PLANS_HREF = '/programs' as Href;

/** Rows for the active plan, a few of the user's other plans and "See all plans" (none when there are no plans). */
export function usePlanRows(): ReactNode[] {
  const { c } = useTheme();
  const programs = useLive(() => listPrograms({ includeArchived: true }), [], TABLES);
  const program = useLive(activeProgram, [], TABLES);
  const others = programs.filter((p) => p.status !== 'active' && !p.archivedAt);
  const rows: ReactNode[] = [program && <ActivePlanRow key={program.id} program={program} />, ...others.slice(0, OTHERS_SHOWN).map((p) => <OtherPlanRow key={p.id} p={p} />)];
  if (programs.length)
    rows.push(
      <ListRow
        key="all-plans"
        dense
        icon="list-outline"
        iconColor={c.textMuted}
        title="See all plans"
        value={String(programs.length)}
        accessibilityLabel={`See all my training plans, ${programs.length}`}
        onPress={() => router.push(MY_PLANS_HREF)}
      />,
    );
  return rows.filter(Boolean);
}

function ActivePlanRow({ program: p }: { program: Program }) {
  const { c } = useTheme();
  const t = useToday();
  const prefs = usePrefs();
  const win = stripWindow(p, t, prefs.week_start);
  const days = useLive(() => calendarRange(win.from, win.to), [win.from, win.to], TABLES);
  const model = planStrip(days, t, p);
  const pos = programPosition(p, t);
  const end = programEnd(p);
  const status = pos
    ? `Week ${pos.week} of ${p.lengthWeeks}${isDeloadWeek(p, pos.week) ? ' · deload' : ''}`
    : p.startDate && t < p.startDate
      ? `Starts ${formatDay(p.startDate, 'short')}`
      : end && t > end
        ? 'Finished · mark it complete'
        : `${p.lengthWeeks} weeks`;
  // Short enough for one line on a phone; the full sentence is in the accessibility label.
  const short = model.planned ? `${model.done} of ${model.planned} done` : null;
  const subtitle = [status, short].filter(Boolean).join(' · ');
  const progress = progressText(model);
  const scope = model.scope === 'week' ? 'this week' : 'this cycle';
  const spoken = [status, progress ? `${progress} ${scope}` : null].filter(Boolean).join(', ');
  return (
    <TileRow
      dense
      icon="calendar"
      color={c.accent}
      title={p.name}
      subtitle={subtitle}
      accessibilityLabel={`View training plan ${p.name}, ${spoken}`}
      onPress={() => router.push({ pathname: '/programs/[id]', params: { id: p.id } })}
    />
  );
}

function OtherPlanRow({ p }: { p: ReturnType<typeof listPrograms>[number] }) {
  const { c } = useTheme();
  return (
    <ListRow
      dense
      icon={p.status === 'paused' ? 'pause-circle-outline' : p.status === 'completed' ? 'checkmark-done-outline' : 'document-text-outline'}
      iconColor={p.status === 'completed' ? c.success : c.textMuted}
      title={p.name}
      subtitle={planFacts(p)}
      subtitleLines={1}
      value={STATUS_TEXT[p.status]}
      onPress={() => router.push({ pathname: '/programs/[id]', params: { id: p.id } })}
    />
  );
}
