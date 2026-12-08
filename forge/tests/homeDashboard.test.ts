/**
 * Home dashboard: saved widget layouts survive upgrades (old layouts keep their order, new
 * widgets are appended with their default visibility, unknown ids are dropped), the editor's
 * list operations, the responsive arrangement, the week overview, the summaries, and swapping
 * today's planned workout without touching workout history.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, today } from '@/core/dates';
import { db } from '@/db/driver';
import { saveCustomExercise } from '@/db/repos/exercises';
import { planFor, scheduleWorkout } from '@/db/repos/programs';
import { DEFAULT_DASHBOARD, getPreferences, mergeDashboard, updatePreferences, WIDGET_LABELS, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { saveTemplate, type Template } from '@/db/repos/templates';
import { greeting, upcomingDayLabel } from '@/features/home/dates';
import {
  distributeColumns,
  hiddenWidgets,
  isDefaultLayout,
  moveWidget,
  packPhoneRows,
  reorderTarget,
  reorderVisible,
  restoreDefaults,
  setSize,
  setVisible,
  shiftFor,
  visibleWidgets,
} from '@/features/home/layout';
import { adherenceText, recapCells, recapIsEmpty, sortForPicking, type DayRecap } from '@/features/home/summaries';
import { changeToday, resolveToday } from '@/features/home/todayPlan';
import { weekHeadline, weekOverview, type WeekDayInput } from '@/features/home/weekOverview';
import { WIDGET_META } from '@/features/home/widgetMeta';

import { freshDb } from './helpers/db';

/** A layout saved by Forge 1.1 (12 widgets), customised by the user. */
const V11_LAYOUT: WidgetConfig[] = [
  { id: 'nutrition', visible: true, size: 'compact' },
  { id: 'today_workout', visible: true, size: 'full' },
  { id: 'quick_stats', visible: false, size: 'full' },
  { id: 'readiness', visible: true, size: 'full' },
  { id: 'weight_trend', visible: true, size: 'compact' },
  { id: 'consistency', visible: true, size: 'full' },
  { id: 'upcoming', visible: false, size: 'full' },
  { id: 'habits', visible: true, size: 'compact' },
  { id: 'prs', visible: true, size: 'full' },
  { id: 'week_summary', visible: false, size: 'compact' },
  { id: 'coach', visible: true, size: 'full' },
  { id: 'insight', visible: true, size: 'full' },
];

const NEW_IN_12: WidgetId[] = ['goal_progress', 'plan_progress', 'supplements', 'yesterday', 'steps', 'water', 'sleep', 'body_weight'];
const ids = (l: readonly { id: WidgetId }[]) => l.map((w) => w.id);

describe('dashboard layout merge (upgrades)', () => {
  it('keeps an old saved layout exactly and appends new widgets in default order', () => {
    const merged = mergeDashboard(V11_LAYOUT);
    expect(merged.slice(0, V11_LAYOUT.length)).toEqual(V11_LAYOUT);
    const appended = merged.slice(V11_LAYOUT.length);
    expect(ids(appended)).toEqual(ids(DEFAULT_DASHBOARD).filter((id) => NEW_IN_12.includes(id)));
    // Appended widgets take their default size; only Goal progress (shown by 1.2 when appended) is visible.
    for (const w of appended) expect(w.size).toBe(DEFAULT_DASHBOARD.find((d) => d.id === w.id)!.size);
    // An upgraded Home gains at most one visible widget, even though 1.3 shows steps, sleep,
    // water and weight to new users.
    expect(appended.filter((w) => w.visible).map((w) => w.id)).toEqual(['goal_progress']);
  });

  it('drops unknown ids, duplicates and malformed entries; fills missing fields from defaults', () => {
    const merged = mergeDashboard([
      { id: 'mystery_widget', visible: true, size: 'full' },
      null,
      'prs',
      42,
      { id: 'prs', visible: false },
      { id: 'prs', visible: true, size: 'full' },
      { id: 'habits', size: 'enormous' },
      { visible: true },
    ]);
    expect(merged.filter((w) => w.id === 'prs')).toEqual([{ id: 'prs', visible: false, size: 'compact' }]);
    expect(merged.find((w) => w.id === 'habits')).toEqual({ id: 'habits', visible: DEFAULT_DASHBOARD.find((d) => d.id === 'habits')!.visible, size: 'full' });
    expect(merged.some((w) => (w.id as string) === 'mystery_widget')).toBe(false);
    expect(new Set(ids(merged)).size).toBe(merged.length);
    expect(merged).toHaveLength(DEFAULT_DASHBOARD.length);
    expect(ids(merged).slice(0, 2)).toEqual(['prs', 'habits']);
  });

  it('treats anything that is not a list as "no layout saved"', () => {
    for (const v of [null, undefined, {}, 'oops', 3]) expect(mergeDashboard(v)).toEqual(DEFAULT_DASHBOARD);
    expect(mergeDashboard([])).toEqual(DEFAULT_DASHBOARD);
  });

  it('covers every widget id with a label and metadata', () => {
    for (const d of DEFAULT_DASHBOARD) {
      expect(WIDGET_LABELS[d.id]).toBeTruthy();
      expect(WIDGET_META[d.id].title).toBe(WIDGET_LABELS[d.id]);
      expect(WIDGET_META[d.id].description.length).toBeGreaterThan(10);
    }
    expect(Object.keys(WIDGET_LABELS).sort()).toEqual(ids(DEFAULT_DASHBOARD).sort());
  });
});

describe('dashboard preferences in the database', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('a fresh install gets the default Home', () => {
    expect(getPreferences().dashboard).toEqual(DEFAULT_DASHBOARD);
  });

  it('reads a 1.1 layout (with an id from a newer version) and restores defaults', () => {
    db().run('UPDATE preferences SET dashboard_json = ? WHERE id = ?', [JSON.stringify([...V11_LAYOUT, { id: 'from_the_future', visible: true, size: 'full' }]), 'me']);
    const p = getPreferences().dashboard;
    expect(p.slice(0, V11_LAYOUT.length)).toEqual(V11_LAYOUT);
    expect(p).toHaveLength(DEFAULT_DASHBOARD.length);
    // Editing keeps working on the merged list and round-trips.
    updatePreferences({ dashboard: moveWidget(p, 'today_workout', -1) });
    expect(ids(getPreferences().dashboard)[0]).toBe('today_workout');
    updatePreferences({ dashboard: restoreDefaults() });
    expect(getPreferences().dashboard).toEqual(DEFAULT_DASHBOARD);
  });

  it('a damaged value falls back to the default Home', () => {
    db().run('UPDATE preferences SET dashboard_json = ? WHERE id = ?', ['{not json', 'me']);
    expect(getPreferences().dashboard).toEqual(DEFAULT_DASHBOARD);
  });
});

describe('editing the layout', () => {
  const base: WidgetConfig[] = [
    { id: 'today_workout', visible: true, size: 'full' },
    { id: 'steps', visible: false, size: 'compact' },
    { id: 'nutrition', visible: true, size: 'full' },
    { id: 'habits', visible: true, size: 'compact' },
    { id: 'water', visible: false, size: 'compact' },
  ];

  it('reorders among visible widgets; hidden ones never get in the way', () => {
    expect(ids(moveWidget(base, 'nutrition', -1))).toEqual(['nutrition', 'today_workout', 'habits', 'steps', 'water']);
    expect(ids(moveWidget(base, 'today_workout', 1))).toEqual(['nutrition', 'today_workout', 'habits', 'steps', 'water']);
    // First can't move up, last can't move down.
    expect(ids(visibleWidgets(moveWidget(base, 'today_workout', -1)))).toEqual(['today_workout', 'nutrition', 'habits']);
    expect(ids(visibleWidgets(moveWidget(base, 'habits', 1)))).toEqual(['today_workout', 'nutrition', 'habits']);
    expect(ids(reorderVisible(base, 0, 2))).toEqual(['nutrition', 'habits', 'today_workout', 'steps', 'water']);
    expect(ids(reorderVisible(base, 2, -5))).toEqual(['habits', 'today_workout', 'nutrition', 'steps', 'water']);
  });

  it('shows a widget at the end of Home and hides one without losing its size', () => {
    const shown = setVisible(base, 'water', true);
    expect(ids(visibleWidgets(shown))).toEqual(['today_workout', 'nutrition', 'habits', 'water']);
    const hidden = setVisible(shown, 'habits', false);
    expect(ids(visibleWidgets(hidden))).toEqual(['today_workout', 'nutrition', 'water']);
    expect(hiddenWidgets(hidden).find((w) => w.id === 'habits')).toEqual({ id: 'habits', visible: false, size: 'compact' });
    expect(setSize(base, 'nutrition', 'compact').find((w) => w.id === 'nutrition')?.size).toBe('compact');
    // Nothing is ever lost.
    expect(ids(hidden).sort()).toEqual(ids(base).sort());
  });

  it('knows the default layout', () => {
    expect(isDefaultLayout(restoreDefaults())).toBe(true);
    expect(isDefaultLayout(moveWidget(restoreDefaults(), 'sleep', -1))).toBe(false);
    expect(isDefaultLayout(setSize(restoreDefaults(), 'steps', 'full'))).toBe(false);
    expect(isDefaultLayout(setVisible(restoreDefaults(), 'nutrition', true))).toBe(false);
    // restoreDefaults returns a copy, not the shared constant.
    const r = restoreDefaults();
    r[0].visible = false;
    expect(DEFAULT_DASHBOARD[0].visible).toBe(true);
  });

  it('drag target follows the middle of each neighbour', () => {
    const h = [80, 60, 100, 60];
    expect(reorderTarget(h, 0, 0)).toBe(0);
    expect(reorderTarget(h, 0, 20)).toBe(0); // centre 60, next middle 110
    expect(reorderTarget(h, 0, 75)).toBe(1); // centre 115 passes 110
    expect(reorderTarget(h, 0, 500)).toBe(3);
    expect(reorderTarget(h, 3, -60)).toBe(3); // centre 210, previous middle 190: not crossed
    expect(reorderTarget(h, 3, -90)).toBe(2); // centre 180 crosses 190
    expect(reorderTarget(h, 3, -500)).toBe(0);
    expect(shiftFor(1, 0, 2, 80)).toBe(-80);
    expect(shiftFor(3, 0, 2, 80)).toBe(0);
    expect(shiftFor(1, 3, 1, 60)).toBe(60);
    expect(shiftFor(0, 3, 1, 60)).toBe(0);
  });
});

describe('responsive arrangement', () => {
  it('pairs adjacent small widgets on phones, in order', () => {
    const rows = packPhoneRows([
      { id: 'today_workout', small: false },
      { id: 'steps', small: true },
      { id: 'water', small: true },
      { id: 'sleep', small: true },
      { id: 'nutrition', small: false },
      { id: 'body_weight', small: true },
    ]);
    expect(rows).toEqual([['today_workout'], ['steps', 'water'], ['sleep'], ['nutrition'], ['body_weight']]);
  });

  it('balances columns by estimated height, keeping order within each column', () => {
    const items = [
      { id: 'a', weight: 3 },
      { id: 'b', weight: 1 },
      { id: 'c', weight: 1 },
      { id: 'd', weight: 1 },
      { id: 'e', weight: 2 },
    ];
    const cols = distributeColumns(items, 2);
    expect(cols.map((c) => c.map((x) => x.id))).toEqual([['a', 'e'], ['b', 'c', 'd']]);
    expect(distributeColumns(items, 1)[0]).toHaveLength(5);
    expect(distributeColumns([], 3)).toEqual([[], [], []]);
  });
});

describe('week overview', () => {
  // Monday-start week, today is Thursday 2026-12-10.
  const T = '2026-12-10';
  const W = (kind: 'workout' | 'rest', status: 'planned' | 'completed' | 'skipped' = 'planned') => [{ kind, status }];
  const days: WeekDayInput[] = [
    { date: '2026-12-07', status: 'completed', scheduled: W('workout', 'completed') },
    { date: '2026-12-08', status: 'missed', scheduled: W('workout') },
    { date: '2026-12-09', status: 'rest', scheduled: W('rest') },
    { date: '2026-12-10', status: 'planned', scheduled: W('workout') },
    { date: '2026-12-11', status: 'unplanned_workout', scheduled: [] },
    { date: '2026-12-12', status: 'planned', scheduled: W('workout') },
    { date: '2026-12-13', status: 'rest', scheduled: W('rest') },
  ];

  it('counts planned, done, missed, remaining and extra workouts and rest days', () => {
    const w = weekOverview(days, T, 3);
    expect(w.planned).toBe(4);
    expect(w.plannedDone).toBe(1);
    expect(w.done).toBe(2);
    expect(w.extra).toBe(1);
    expect(w.missed).toBe(1);
    expect(w.remaining).toBe(2);
    expect(w.restDays).toEqual(['2026-12-09', '2026-12-13']);
    expect(w.nextRest).toBe('2026-12-13');
    expect(w.target).toBe(4);
    expect(w.days.find((d) => d.isToday)?.date).toBe(T);
    expect(weekHeadline(w)).toBe('1 of 4 planned workouts done · +1 extra');
  });

  it('falls back to the weekly goal when nothing is planned', () => {
    const free: WeekDayInput[] = days.map((d) => ({ date: d.date, status: d.date === '2026-12-08' ? 'unplanned_workout' : 'none', scheduled: [] }));
    const w = weekOverview(free, T, 3);
    expect(w.hasPlan).toBe(false);
    expect(w.planned).toBe(0);
    expect(w.target).toBe(3);
    expect(weekHeadline(w)).toBe('1 of 3 workouts · weekly goal');
    expect(weekHeadline(weekOverview(free.map((d) => ({ ...d, status: 'none' })), T, 0))).toBe('No workouts yet this week');
  });
});

describe('summaries', () => {
  const empty: DayRecap = { sessions: [], kcal: null, kcalTarget: 2300, protein: null, proteinTarget: 170, steps: null, sleepMin: null, waterMl: 0, habitsDone: 0, habitsDue: 2 };

  it('only shows what was logged', () => {
    expect(recapIsEmpty(empty)).toBe(true);
    expect(recapCells(empty).map((c) => c.key)).toEqual(['training']);
    const day: DayRecap = { ...empty, sessions: [{ name: 'Upper A', duration_sec: 3120 }], kcal: 2210.4, protein: 162, sleepMin: 451, waterMl: 2000, habitsDone: 1 };
    expect(recapIsEmpty(day)).toBe(false);
    const cells = recapCells(day, { full: true });
    expect(cells.map((c) => c.key)).toEqual(['training', 'kcal', 'protein', 'sleep', 'water', 'habits']);
    expect(cells[0]).toMatchObject({ value: 'Upper A', sub: '52m' });
    expect(cells[1]).toMatchObject({ value: '2,210', sub: 'of 2,300' });
    expect(cells.find((c) => c.key === 'habits')?.value).toBe('1/2');
    expect(recapCells({ ...empty, restDay: true })[0].value).toBe('Rest day');
  });

  it('adherence text and picking order', () => {
    expect(adherenceText({ planned: 0, completed: 0 })).toBeNull();
    expect(adherenceText({ planned: 12, completed: 9 })).toBe('9 of 12 planned workouts (75%)');
    const list = [
      { id: 'a', favorite: 0, last_used_at: 5 },
      { id: 'b', favorite: 1, last_used_at: 1 },
      { id: 'c', favorite: 0, last_used_at: null },
      { id: 'd', favorite: 0, last_used_at: 9 },
    ];
    expect(sortForPicking(list).map((x) => x.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('day labels and greeting', () => {
    expect(upcomingDayLabel('2026-12-10', '2026-12-10')).toBe('Today');
    expect(upcomingDayLabel('2026-12-11', '2026-12-10')).toBe('Tomorrow');
    expect(upcomingDayLabel('2026-12-14', '2026-12-10')).toBe('Monday');
    expect(upcomingDayLabel('2026-12-20', '2026-12-10')).toBe('Sun, Dec 20');
    expect(greeting('Alex Smith', 8)).toBe('Good morning, Alex');
    expect(greeting(null, 14)).toBe('Good afternoon');
    expect(greeting('  ', 21)).toBe('Good evening');
  });
});

describe("today's workout", () => {
  it('resolves the card state, most specific first', () => {
    const plan = (kind: 'workout' | 'rest' | 'cardio' | 'active_recovery', status: 'planned' | 'completed' | 'skipped' = 'planned', template_id: string | null = 't1') => ({ kind, status, template_id });
    expect(resolveToday({ hasDraft: true, plan: plan('workout'), sessionsToday: 1 })).toBe('in_progress');
    expect(resolveToday({ hasDraft: false, plan: plan('workout'), sessionsToday: 1 })).toBe('done');
    expect(resolveToday({ hasDraft: false, plan: plan('workout', 'completed'), sessionsToday: 0 })).toBe('done');
    expect(resolveToday({ hasDraft: false, plan: plan('workout'), sessionsToday: 0 })).toBe('planned');
    expect(resolveToday({ hasDraft: false, plan: plan('workout', 'planned', null), sessionsToday: 0 })).toBe('none');
    expect(resolveToday({ hasDraft: false, plan: plan('workout', 'skipped'), sessionsToday: 0 })).toBe('none');
    expect(resolveToday({ hasDraft: false, plan: plan('rest', 'planned', null), sessionsToday: 0 })).toBe('rest');
    expect(resolveToday({ hasDraft: false, plan: plan('cardio', 'planned', null), sessionsToday: 0 })).toBe('cardio');
    expect(resolveToday({ hasDraft: false, plan: plan('active_recovery', 'planned', null), sessionsToday: 0 })).toBe('recovery');
    expect(resolveToday({ hasDraft: false, plan: null, sessionsToday: 0 })).toBe('none');
  });

  describe('changing it', () => {
    let a: string;
    let b: string;
    const tpl = (name: string, exerciseId: string): Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> => ({
      name,
      folderId: null,
      notes: null,
      warmupNotes: null,
      color: null,
      exercises: [
        {
          id: `${name}-e1`,
          exerciseId,
          name: 'Press',
          supersetGroup: null,
          repMin: 8,
          repMax: 10,
          targetRir: 2,
          restSec: 120,
          loadType: 'total',
          progression: null,
          notes: null,
          alternatives: [],
          sets: [{ id: `${name}-s1`, setType: 'normal', targetReps: 8, targetWeightKg: 50, targetRir: 2, targetDurationSec: null, targetDistanceM: null }],
        },
      ],
    });

    beforeEach(async () => {
      await freshDb();
      const ex = saveCustomExercise({ name: 'Test Press', primary: ['chest'], equipment: 'barbell' });
      a = saveTemplate(tpl('Push A', ex));
      b = saveTemplate(tpl('Push B', ex));
    });

    it('swaps a planned workout for another saved workout, and undo restores it', () => {
      const t = today();
      const id = scheduleWorkout({ date: t, templateId: a, title: 'Push' });
      const sessionsBefore = db().get<{ n: number }>('SELECT COUNT(*) AS n FROM workout_sessions')!.n;
      const undo = changeToday(t, { kind: 'template', templateId: b });
      const after = planFor(t)!;
      expect(after.id).toBe(id);
      expect(after).toMatchObject({ kind: 'workout', template_id: b, title: null, status: 'planned', template_name: 'Push B' });
      undo();
      expect(planFor(t)).toMatchObject({ id, kind: 'workout', template_id: a, title: 'Push' });
      // History and saved workouts are untouched.
      expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM workout_sessions')!.n).toBe(sessionsBefore);
      expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM workout_templates WHERE deleted_at IS NULL')!.n).toBe(2);
    });

    it('turns today into a rest day, or plans a workout on an empty day', () => {
      const t = today();
      scheduleWorkout({ date: t, templateId: a });
      const undoRest = changeToday(t, { kind: 'rest' });
      expect(planFor(t)).toMatchObject({ kind: 'rest', template_id: null });
      undoRest();
      expect(planFor(t)).toMatchObject({ kind: 'workout', template_id: a });

      const tomorrow = addDays(t, 1);
      expect(planFor(tomorrow)).toBeNull();
      const undo = changeToday(tomorrow, { kind: 'template', templateId: b });
      expect(planFor(tomorrow)).toMatchObject({ kind: 'workout', template_id: b, status: 'planned' });
      undo();
      expect(planFor(tomorrow)).toBeNull();
    });

    it('a skipped day becomes planned again when changed', () => {
      const t = today();
      const id = scheduleWorkout({ date: t, templateId: a });
      db().run(`UPDATE scheduled_workouts SET status = 'skipped' WHERE id = ?`, [id]);
      const undo = changeToday(t, { kind: 'template', templateId: b });
      expect(planFor(t)).toMatchObject({ id, status: 'planned', template_id: b });
      undo();
      expect(planFor(t)).toMatchObject({ id, status: 'skipped', template_id: a });
    });
  });
});
