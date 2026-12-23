/**
 * Phase 11.1: activating a plan from the builder, weekday consistency, repeating plans and the
 * choice about another active plan. The 1.5.0 bug was that the builder's last step only saved a
 * draft, so Training said "No workout planned" until the user found the plan and started it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, startOfWeek, weekday, WEEKDAY_SHORT, type DayKey } from '@/core/dates';
import { generatePlan, isRecoverySession } from '@/core/training/planGenerator';
import { resolvePlan } from '@/core/training/planResolve';
import type { PlanDraft } from '@/core/training/planTypes';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { getPremadePlan, PREMADE_SESSION_MAP } from '@/data/premade';
import { seedExercises } from '@/db/repos/exercises';
import { exerciseLookup, savePlanCopy } from '@/db/repos/premade';
import {
  activatePlan,
  activeProgram,
  blockWeek,
  extendRepeatingPlan,
  getProgram,
  inactivePlan,
  isDeloadWeek,
  listPrograms,
  listScheduled,
  planAnchor,
  planWeekLabel,
  programEnd,
  programPosition,
  REPEAT_HORIZON_DAYS,
  repeats,
  rollActivePlan,
  startChoices,
} from '@/db/repos/programs';
import { DEFAULT_DASHBOARD, getPreferences, updatePreferences } from '@/db/repos/settings';
import { visibleWidgets, withTodayWorkout } from '@/features/home/layout';
import { draftStart, firstDayChoices, firstWorkout, lengthText, planLength, sessionOn } from '@/features/plans/activation';
import { prefillAnswers, toGeneratorInput } from '@/features/plans/builder/answers';
import { loadBuilderEnv, saveBuilderPlan } from '@/features/plans/builder/env';

import { freshDb } from './helpers/db';

// 2026-12-16 is a Wednesday.
const WED = '2026-12-16';
const setToday = (d: DayKey) => {
  const [y, m, dd] = d.split('-').map(Number);
  vi.setSystemTime(new Date(y!, m! - 1, dd!, 12));
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setToday(WED);
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
});

afterEach(() => {
  vi.useRealTimers();
});

/** The reported plan: beginner, 5 days on Tue, Wed, Thu, Sat and Sun, upper/lower + push/pull/legs. */
function reportedDraft(): PlanDraft {
  const env = loadBuilderEnv();
  const a = { ...prefillAnswers(env.facts).answers, level: 'beginner' as const, days: 5, weekdays: [1, 2, 3, 5, 6], split: 'ul_ppl' as const };
  return generatePlan(toGeneratorInput(a, { access: env.facts.equipment_access, hidden: env.hidden }), exerciseLookup());
}

/** "Tue Upper" for each workout weekday of a draft (its cycle is Monday first). */
const draftWeek = (d: PlanDraft) =>
  d.cycle.flatMap((key, i) => {
    const s = key ? d.sessions.find((x) => x.key === key) : null;
    return s && !isRecoverySession(s) ? [`${WEEKDAY_SHORT[i]} ${s.name}`] : [];
  });

/** "Tue Upper" for each planned workout row in a range. */
const calendarWeek = (from: DayKey, to: DayKey) => listScheduled(from, to).filter((r) => r.kind === 'workout').map((r) => `${WEEKDAY_SHORT[weekday(r.date)]} ${r.template_name}`);

describe('activating from the builder', () => {
  for (const weekStart of [0, 6]) {
    it(`puts the plan on the calendar from today with the weekdays chosen (week starts ${weekStart === 0 ? 'Monday' : 'Sunday'})`, () => {
      const d = reportedDraft();
      const expected = draftWeek(d);
      expect(expected.map((x) => x.slice(0, 3))).toEqual(['Tue', 'Wed', 'Thu', 'Sat', 'Sun']);
      const start = draftStart(d, WED, weekStart);
      const r = saveBuilderPlan(d, exerciseLookup(), { weekStart, activate: start });
      const p = getProgram(r.programId)!;
      expect(p.status).toBe('active');
      expect(activeProgram()?.id).toBe(p.id);
      expect(p.meta?.weekStart).toBe(weekStart);
      // Today (Wednesday) has its workout; Tuesday (before the first day) was not filled in.
      const today = listScheduled(WED, WED).filter((x) => x.kind === 'workout');
      expect(today).toHaveLength(1);
      expect(listScheduled(addDays(WED, -1), addDays(WED, -1))).toHaveLength(0);
      // The next full week matches the review step day for day.
      const next = addDays(startOfWeek(WED, weekStart), 7);
      expect(calendarWeek(next, addDays(next, 6)).sort()).toEqual([...expected].sort());
    });
  }

  it('starting tomorrow leaves today empty and plans from tomorrow', () => {
    const d = reportedDraft();
    const thu = addDays(WED, 1);
    const r = saveBuilderPlan(d, exerciseLookup(), { weekStart: 0, activate: draftStart(d, thu, 0) });
    expect(listScheduled(WED, WED)).toHaveLength(0);
    const first = listScheduled(thu, addDays(thu, 6)).find((x) => x.kind === 'workout')!;
    expect(first.date).toBe(thu);
    expect(`${WEEKDAY_SHORT[weekday(first.date)]} ${first.template_name}`).toBe(draftWeek(d).find((x) => x.startsWith('Thu')));
    expect(getProgram(r.programId)!.status).toBe('active');
  });

  it('saving as a draft still works and Training can offer to activate it', () => {
    const d = reportedDraft();
    const r = saveBuilderPlan(d, exerciseLookup(), { weekStart: 0 });
    expect(getProgram(r.programId)!.status).toBe('draft');
    expect(listScheduled(WED, addDays(WED, 14))).toHaveLength(0);
    expect(inactivePlan()).toEqual({ id: r.programId, name: getProgram(r.programId)!.name, status: 'draft' });
    activatePlan(r.programId, draftStart(d, WED, 0).startDate, { from: WED });
    expect(inactivePlan()).toBeNull();
  });

  // 1.6: the default Home already shows today's workout (1.8: first), so activating a plan
  // changes no Home at all; a Home the user arranged is never changed either.
  it('leaves Home alone: the default Home already shows today’s workout, and a customised Home keeps its layout', () => {
    const d = reportedDraft();
    const vis = visibleWidgets(getPreferences().dashboard).map((w) => w.id);
    expect(vis.indexOf('today_workout')).toBe(0);
    const before0 = JSON.stringify(getPreferences().dashboard);
    const r = saveBuilderPlan(d, exerciseLookup(), { weekStart: 0, activate: draftStart(d, WED, 0) });
    expect(r.homeAdded).toBe(false);
    expect(JSON.stringify(getPreferences().dashboard)).toBe(before0);

    // A Home the user arranged keeps its layout.
    const custom = DEFAULT_DASHBOARD.map((w) => ({ ...w })).reverse();
    updatePreferences({ dashboard: custom });
    const before = JSON.stringify(getPreferences().dashboard);
    const r2 = saveBuilderPlan(d, exerciseLookup(), { weekStart: 0, activate: { ...draftStart(d, WED, 0), other: 'replace' } });
    expect(r2.homeAdded).toBe(false);
    expect(JSON.stringify(getPreferences().dashboard)).toBe(before);
  });

  it('withTodayWorkout never changes a Home that already shows it or that the user arranged', () => {
    expect(visibleWidgets(DEFAULT_DASHBOARD).some((w) => w.id === 'today_workout')).toBe(true);
    expect(withTodayWorkout(DEFAULT_DASHBOARD)).toBeNull();
    expect(withTodayWorkout([...DEFAULT_DASHBOARD].reverse())).toBeNull();
    expect(withTodayWorkout(DEFAULT_DASHBOARD.map((w) => (w.id === 'today_workout' ? { ...w, visible: false } : w)))).toBeNull();
  });
});

describe('another active plan is never changed silently', () => {
  const premade = (id: string, weekStart = 0) => savePlanCopy(resolvePlan(getPremadePlan(id)!, PREMADE_SESSION_MAP, {}, exerciseLookup()), exerciseLookup(), { weekStart }).programId;

  it('pauses or replaces the other plan only as chosen', () => {
    const a = premade('ppl-3');
    const b = premade('ppl-6');
    activatePlan(a, startOfWeek(WED, 0), { from: WED });
    expect(getProgram(a)!.status).toBe('active');

    activatePlan(b, startOfWeek(WED, 0), { from: WED, other: 'pause' });
    expect(getProgram(a)!.status).toBe('paused');
    expect(getProgram(b)!.status).toBe('active');
    expect(listPrograms().filter((p) => p.status === 'active')).toHaveLength(1);
    // Only the new plan's workouts are planned from today.
    expect(new Set(listScheduled(WED, addDays(WED, 13)).map((r) => r.program_id))).toEqual(new Set([b]));

    activatePlan(a, startOfWeek(WED, 0), { from: WED, other: 'replace' });
    expect(getProgram(a)!.status).toBe('active');
    expect(listPrograms().some((p) => p.id === b)).toBe(false);
    expect(listPrograms({ includeArchived: true }).find((p) => p.id === b)!.archivedAt).not.toBeNull();
  });
});

describe('weekday consistency', () => {
  it('a saved plan keeps its weekdays when the week start changes later', () => {
    const d = reportedDraft();
    const r = saveBuilderPlan(d, exerciseLookup(), { weekStart: 0, activate: draftStart(d, WED, 0) });
    const p = getProgram(r.programId)!;
    // Changing "Week starts on" to Sunday does not move the plan's day 0 off Monday.
    expect(planAnchor(p, 6)).toBe(0);
    const choices = startChoices(p, 6, WED);
    expect(weekday(choices[0]!.startDate)).toBe(0);
    updatePreferences({ week_start: 6 });
    rollActivePlan(WED);
    const next = addDays(startOfWeek(WED, 0), 7);
    expect(calendarWeek(next, addDays(next, 6)).sort()).toEqual([...draftWeek(d)].sort());
  });

  it('plans saved before 1.5.1 (no stored week start) anchor on their start date', () => {
    expect(planAnchor({ meta: {}, startDate: '2026-12-13' }, 0)).toBe(6); // a Sunday start
    expect(planAnchor({ meta: {}, startDate: null }, 6)).toBe(6); // a draft follows the setting
    expect(planAnchor({ meta: { weekStart: 2 }, startDate: '2026-12-13' }, 0)).toBe(2);
  });

  it('the draft’s session on each day matches the saved calendar in every time zone', () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ['Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
        process.env.TZ = zone;
        setToday(WED);
        const d = reportedDraft();
        const start = draftStart(d, WED, 6);
        expect(weekday(start.startDate)).toBe(6);
        for (let i = 0; i < 7; i++) {
          const date = addDays(WED, i);
          const key = sessionOn(d, start.startDate, date);
          expect(key ? d.cycle[weekday(date)] : null).toBe(d.cycle[weekday(date)] ?? null);
        }
      }
    } finally {
      process.env.TZ = tz;
    }
  });
});

describe('repeating plans', () => {
  it('repeat indefinitely keeps the block, its deload, and a bounded calendar', () => {
    const lookup = exerciseLookup();
    const draft = resolvePlan(getPremadePlan('ppl-6')!, PREMADE_SESSION_MAP, {}, lookup);
    const len = planLength('repeat', null, draft);
    expect(len).toEqual({ weeks: draft.lengthWeeks, repeat: true });
    const r = savePlanCopy(draft, lookup, { weekStart: 0, length: len });
    const start = startOfWeek(WED, 0);
    activatePlan(r.programId, start, { from: WED });
    const p = getProgram(r.programId)!;
    expect(repeats(p)).toBe(true);
    expect(programEnd(p)).toBeNull();
    // Long after the first block it is still on the plan.
    const later = addDays(start, 7 * (p.lengthWeeks * 3) + 2);
    const pos = programPosition(p, later)!;
    expect(pos.week).toBe(p.lengthWeeks * 3 + 1);
    expect(blockWeek(p, pos.week)).toBe(1);
    expect(planWeekLabel(p, pos.week)).toBe(`Week ${pos.week}`);
    // Each block keeps its lighter last week when the plan has one.
    const deloads = Array.from({ length: p.lengthWeeks }, (_, i) => isDeloadWeek(p, i + 1));
    for (let w = 1; w <= p.lengthWeeks; w++) expect(isDeloadWeek(p, w + p.lengthWeeks)).toBe(deloads[w - 1]);

    // Rows are planned only a few weeks ahead, never without end.
    const rows = listScheduled(start, addDays(start, 400));
    const last = rows[rows.length - 1]!.date;
    expect(last <= addDays(WED, REPEAT_HORIZON_DAYS + 7)).toBe(true);
    // Rolling forward extends the calendar as time passes.
    const on = addDays(WED, 45);
    setToday(on);
    expect(extendRepeatingPlan(getProgram(r.programId)!, on)).toBe(true);
    const after = listScheduled(start, addDays(start, 400));
    expect(after[after.length - 1]!.date > last).toBe(true);
    expect(after[after.length - 1]!.date <= addDays(on, REPEAT_HORIZON_DAYS + 7)).toBe(true);
    // Nothing more to do until the horizon draws near again.
    expect(extendRepeatingPlan(getProgram(r.programId)!, on)).toBe(false);
    expect(rollActivePlan(on)).toBe(false);
  });

  it('a fixed length ends when it says', () => {
    const lookup = exerciseLookup();
    const draft = resolvePlan(getPremadePlan('ppl-3')!, PREMADE_SESSION_MAP, {}, lookup);
    const r = savePlanCopy(draft, lookup, { weekStart: 0, length: planLength(6, null, draft) });
    const start = startOfWeek(WED, 0);
    activatePlan(r.programId, start, { from: WED });
    const p = getProgram(r.programId)!;
    expect(p.lengthWeeks).toBe(6);
    expect(repeats(p)).toBe(false);
    expect(programEnd(p)).toBe(addDays(start, 41));
    expect(listScheduled(addDays(start, 42), addDays(start, 100))).toHaveLength(0);
    expect(planWeekLabel(p, 3)).toBe('Week 3 of 6');
  });

  it('length choices and their captions', () => {
    const d = { lengthWeeks: 8 };
    expect(planLength(4, null, d)).toEqual({ weeks: 4, repeat: false });
    expect(planLength('custom', 99, d)).toEqual({ weeks: 52, repeat: false });
    expect(planLength('custom', 0, d)).toEqual({ weeks: 1, repeat: false });
    expect(planLength('custom', null, d)).toEqual({ weeks: 8, repeat: false });
    expect(lengthText({ weeks: 8, repeat: true }, true)).toMatch(/^Repeats until you stop it, in 8-week blocks; the last week of each block is lighter\.$/);
    expect(lengthText({ weeks: 8, repeat: true }, false)).toBe('Repeats until you stop it.');
    expect(lengthText({ weeks: 1, repeat: false }, true)).toBe('Ends after 1 week. You can restart or extend it then.');
  });
});

describe('first day choices', () => {
  it('offers today, tomorrow and next week, then two more weeks', () => {
    const c = firstDayChoices(WED, 0);
    expect(c.quick).toEqual([WED, addDays(WED, 1), '2026-12-21']);
    expect(c.more).toHaveLength(13);
    expect(c.more).not.toContain('2026-12-21');
    // On the last day of the week, tomorrow is the next week's start: listed once.
    expect(firstDayChoices('2026-12-20', 0).quick).toEqual(['2026-12-20', '2026-12-21']);
  });

  it('finds the first workout from the first day', () => {
    const d = reportedDraft();
    const fri = '2026-12-18';
    const start = draftStart(d, fri, 0);
    const first = firstWorkout(d, start, (k) => { const s = d.sessions.find((x) => x.key === k); return !!s && !isRecoverySession(s); })!;
    expect(first.date).toBe('2026-12-19'); // Saturday: Friday is a rest day
  });
});
