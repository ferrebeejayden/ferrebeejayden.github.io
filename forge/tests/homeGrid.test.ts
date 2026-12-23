/**
 * Home grid and editor helpers: columns per width, how widgets pack into rows and where each
 * one sits, drag-to-reorder targets, ready-made layouts, sizes, the widget catalogue, widget
 * chrome for each Appearance style, and the history strips on expanded widgets.
 */
import { describe, expect, it } from 'vitest';

import { V12_DEFAULT_HOME } from '@/db/migrations';
import { DEFAULT_DASHBOARD, mergeDashboard, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { widgetChrome } from '@/features/home/chrome';
import { barHeights, lastDays, loggedDays, valuesFor } from '@/features/home/history';
import { FITNESS_GOALS, type FitnessGoal } from '@/core/types';
import {
  addWidget,
  applyLayout,
  GOAL_LAYOUTS,
  homeForGoal,
  isUntouchedLayout,
  LAYOUT_INFO,
  LAYOUT_KEYS,
  layoutForGoal,
  LEGACY_GOAL_LAYOUTS,
  moveWidget,
  withTodayWorkout,
  cellRects,
  dragTarget,
  gridCells,
  gridColumns,
  isDefaultLayout,
  LAYOUTS,
  matchesLayout,
  moveIndex,
  packRows,
  removeWidget,
  restoreDefaults,
  rowHeightsFor,
  toggleSize,
  visibleWidgets,
  type GridItem,
} from '@/features/home/layout';
import { canResize, catalogGroups, effectiveSize, GROUP_ORDER, sizesText, spanOf, supportedSizes, WIDGET_META } from '@/features/home/widgetMeta';

const ids = (l: readonly { id: WidgetId }[]) => l.map((w) => w.id);
const item = (id: WidgetId, span: number): GridItem => ({ id, span });
/** The 1.8 default Home ("Daily essentials"). */
const DAILY: WidgetId[] = ['today_workout', 'nutrition', 'steps', 'water', 'sleep', 'body_weight'];
/** A Home as an earlier version left it: these widgets shown in this order, every other one hidden. */
const savedHome = (shown: readonly Pick<WidgetConfig, 'id' | 'size'>[]): WidgetConfig[] => [
  ...shown.map((w) => ({ id: w.id, visible: true, size: w.size })),
  ...DEFAULT_DASHBOARD.filter((d) => !shown.some((w) => w.id === d.id)).map((d) => ({ ...d, visible: false })),
];

describe('default Home', () => {
  // 1.8 ("Daily essentials", for new installs): today's workout and nutrition across the width,
  // then steps, water, sleep and weight as two rows of tiles. The level sits in the header's line.
  it('shows today’s workout and nutrition, then steps, water, sleep and weight as four tiles', () => {
    const vis = visibleWidgets(DEFAULT_DASHBOARD);
    expect(ids(vis)).toEqual(DAILY);
    expect(vis.slice(0, 2).every((w) => effectiveSize(w) === 'full')).toBe(true);
    expect(vis.slice(2).every((w) => effectiveSize(w) === 'compact')).toBe(true);
    const rows = packRows(
      vis.map((w) => ({ id: w.id, span: spanOf(w) })),
      gridColumns(358),
    );
    expect(rows.map((r) => r.map((x) => x.id))).toEqual([['today_workout'], ['nutrition'], ['steps', 'water'], ['sleep', 'body_weight']]);
  });

  // The 1.6–1.7 default is not moved (no migration): it is the "Balanced" layout, kept as saved.
  it('leaves the 1.6–1.7 default as it was: a saved copy is the Balanced layout, not the default', () => {
    const saved = mergeDashboard(JSON.parse(V12_DEFAULT_HOME));
    expect(ids(visibleWidgets(saved))).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    expect(matchesLayout(saved, 'balanced')).toBe(true);
    expect(isDefaultLayout(saved)).toBe(false);
    expect(isUntouchedLayout(saved)).toBe(true);
    expect(LAYOUT_KEYS).toContain('balanced');
  });
});

describe('grid geometry', () => {
  it('uses two columns on phones, four on tablets and six on wide windows', () => {
    expect(gridColumns(343)).toBe(2); // iPhone SE content width
    expect(gridColumns(358)).toBe(2); // iPhone 13
    expect(gridColumns(599)).toBe(2);
    expect(gridColumns(600)).toBe(4);
    expect(gridColumns(720)).toBe(4); // iPad portrait
    expect(gridColumns(1079)).toBe(4);
    expect(gridColumns(1200)).toBe(6);
  });

  it('packs widgets into rows in order, starting a new row when the next one does not fit', () => {
    const rows = packRows([item('steps', 1), item('nutrition', 2), item('sleep', 1), item('water', 1), item('upcoming', 2)], 2);
    expect(rows.map((r) => r.map((x) => x.id))).toEqual([['steps'], ['nutrition'], ['sleep', 'water'], ['upcoming']]);
    // Spans are clamped to the column count and at least 1.
    expect(packRows([item('steps', 9), item('sleep', 0)], 2).map((r) => r.map((x) => x.span))).toEqual([[2], [1]]);
    expect(packRows([], 4)).toEqual([]);
    // Four columns fit an expanded widget beside two compact ones.
    expect(packRows([item('nutrition', 2), item('steps', 1), item('sleep', 1), item('water', 1)], 4).map((r) => r.length)).toEqual([3, 1]);
  });

  it('places full rows on the columns and stretches a row that is not full', () => {
    // 358 wide, 12 gap, 2 columns: 173 each.
    const cells = gridCells([[item('steps', 1), item('sleep', 1)], [item('nutrition', 2)], [item('water', 1)]], 2, 358, 12);
    expect(cells).toEqual([
      { id: 'steps', row: 0, x: 0, width: 173 },
      { id: 'sleep', row: 0, x: 185, width: 173 },
      { id: 'nutrition', row: 1, x: 0, width: 358 },
      // A lone compact widget fills its row rather than leaving a hole.
      { id: 'water', row: 2, x: 0, width: 358 },
    ]);
    // Widths are whole points and a row never exceeds the grid.
    const odd = gridCells([[item('steps', 1), item('sleep', 1), item('water', 1), item('body_weight', 1)]], 4, 701, 12);
    for (const c of odd) expect(Number.isInteger(c.width) && Number.isInteger(c.x)).toBe(true);
    const last = odd[odd.length - 1];
    expect(last.x + last.width).toBeLessThanOrEqual(701);
  });

  it('stacks rows by their measured heights, with a fallback before measuring', () => {
    const cells = gridCells([[item('steps', 1), item('sleep', 1)], [item('nutrition', 2)]], 2, 358, 12);
    const heights = new Map<WidgetId, number>([
      ['steps', 120],
      ['sleep', 140],
    ]);
    const rh = rowHeightsFor(cells, heights);
    expect(rh).toEqual([140]);
    const rects = cellRects(cells, rh, 12, 100);
    expect(rects.map((r) => [r.id, r.y, r.height])).toEqual([
      ['steps', 0, 140],
      ['sleep', 0, 140],
      ['nutrition', 152, 100],
    ]);
  });

  it('moves an item between indexes, clamped', () => {
    expect(moveIndex(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveIndex(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveIndex(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b']);
    expect(moveIndex(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });

  it('drag: over another widget takes its place; gaps and edges change nothing; below the grid goes last', () => {
    // 2 × 2 tiles, 173 × 120, gap 12.
    const cells = gridCells(
      [
        [item('steps', 1), item('sleep', 1)],
        [item('water', 1), item('body_weight', 1)],
      ],
      2,
      358,
      12,
    );
    const rects = cellRects(cells, [120, 120], 12);
    const centre = (i: number) => ({ x: rects[i].x + rects[i].width / 2, y: rects[i].y + rects[i].height / 2 });
    // Dragging steps (index 0) over water (index 2).
    expect(dragTarget(rects, 'steps', 0, centre(2))).toBe(2);
    expect(dragTarget(rects, 'steps', 0, centre(1))).toBe(1);
    // Over its own spot or in the gap between tiles: no change.
    expect(dragTarget(rects, 'steps', 0, centre(0))).toBe(0);
    expect(dragTarget(rects, 'steps', 0, { x: 179, y: 60 })).toBe(0);
    // Near the edge of another tile (inside the 15% inset): no change yet.
    expect(dragTarget(rects, 'steps', 0, { x: rects[1].x + 5, y: 60 })).toBe(0);
    // Below the grid: last; above it: first.
    expect(dragTarget(rects, 'sleep', 1, { x: 80, y: 400 })).toBe(3);
    expect(dragTarget(rects, 'water', 2, { x: 80, y: -30 })).toBe(0);
    expect(dragTarget([], 'steps', 0, { x: 0, y: 0 })).toBe(0);
  });
});

describe('layouts and sizes', () => {
  it('applies Minimal and Detailed without losing any widget', () => {
    const detailed = applyLayout(DEFAULT_DASHBOARD, 'detailed');
    expect(ids(visibleWidgets(detailed))).toEqual(ids(LAYOUTS.detailed));
    expect(matchesLayout(detailed, 'detailed')).toBe(true);
    expect(isDefaultLayout(detailed)).toBe(false);
    expect(ids(detailed).sort()).toEqual(ids(DEFAULT_DASHBOARD).sort());
    // Detailed starts with today's workout and the full nutrition card.
    expect(visibleWidgets(detailed).slice(0, 2)).toEqual([
      { id: 'today_workout', visible: true, size: 'full' },
      { id: 'nutrition', visible: true, size: 'full' },
    ]);
    const back = applyLayout(detailed, 'minimal');
    expect(isDefaultLayout(back)).toBe(true);
    expect(ids(visibleWidgets(back))).toEqual(ids(visibleWidgets(restoreDefaults())));
  });

  it('a layout keeps hidden widgets’ sizes for when they are added back', () => {
    const custom: WidgetConfig[] = DEFAULT_DASHBOARD.map((w) => (w.id === 'prs' ? { ...w, size: 'full' } : w));
    expect(applyLayout(custom, 'minimal').find((w) => w.id === 'prs')).toEqual({ id: 'prs', visible: false, size: 'full' });
  });

  it('toggles size only for widgets that come in both sizes', () => {
    const l = restoreDefaults();
    expect(toggleSize(l, 'steps').find((w) => w.id === 'steps')?.size).toBe('full');
    expect(toggleSize(toggleSize(l, 'steps'), 'steps').find((w) => w.id === 'steps')?.size).toBe('compact');
    // Quick stats is expanded only; Assistant is compact only.
    expect(canResize('quick_stats')).toBe(false);
    expect(canResize('insight')).toBe(false);
    expect(toggleSize(l, 'quick_stats')).toEqual(l);
    expect(effectiveSize({ id: 'quick_stats', size: 'compact' })).toBe('full');
    expect(effectiveSize({ id: 'insight', size: 'full' })).toBe('compact');
    expect(spanOf({ id: 'insight', size: 'full' })).toBe(1);
  });

  it('adds a widget at the end of Home, at a size it supports', () => {
    // (Steps is on the 1.8 default Home, so the widget added here is the training week.)
    const l = addWidget(restoreDefaults(), 'consistency', 'full');
    expect(ids(visibleWidgets(l)).at(-1)).toBe('consistency');
    expect(l.find((w) => w.id === 'consistency')?.size).toBe('full');
    // An unsupported size is ignored.
    expect(addWidget(restoreDefaults(), 'quick_stats', 'compact').find((w) => w.id === 'quick_stats')?.size).toBe('full');
    const removed = removeWidget(l, 'consistency');
    expect(ids(visibleWidgets(removed))).toEqual(DAILY);
  });

  it('every widget has metadata with at least one size and a description for each', () => {
    for (const d of DEFAULT_DASHBOARD) {
      const meta = WIDGET_META[d.id];
      expect(meta.id).toBe(d.id);
      expect(GROUP_ORDER).toContain(meta.group);
      expect(supportedSizes(d.id).length).toBeGreaterThan(0);
      for (const s of supportedSizes(d.id)) expect(meta.sizes[s]?.length).toBeGreaterThan(5);
      expect(sizesText(d.id).length).toBeGreaterThan(0);
    }
  });
});

describe('goal layouts (audit HH-5)', () => {
  const ALL_GOALS: readonly FitnessGoal[] = FITNESS_GOALS;

  it('every main goal has a ready-made Home, and each goal layout is listed with a title', () => {
    for (const g of ALL_GOALS) expect(GOAL_LAYOUTS).toContain(layoutForGoal(g));
    expect(new Set(ALL_GOALS.map(layoutForGoal))).toEqual(new Set(GOAL_LAYOUTS));
    for (const k of LAYOUT_KEYS) {
      expect(LAYOUT_INFO[k].title.length).toBeGreaterThan(2);
      expect(LAYOUT_INFO[k].description.length).toBeGreaterThan(10);
    }
    for (const k of GOAL_LAYOUTS) expect(LAYOUT_INFO[k].goals).toBeTruthy();
  });

  it('starts each goal with what it needs most', () => {
    const shown = (g: FitnessGoal) => ids(LAYOUTS[layoutForGoal(g)]);
    expect(shown('fat_loss')).toEqual(expect.arrayContaining(['nutrition', 'weight_trend']));
    expect(shown('muscle_building')).toEqual(expect.arrayContaining(['today_workout', 'nutrition', 'prs']));
    expect(shown('strength')).toEqual(expect.arrayContaining(['today_workout', 'prs', 'exercise_ranks']));
    expect(shown('endurance')).toEqual(expect.arrayContaining(['today_workout', 'cardio', 'steps', 'sleep']));
    expect(shown('general_health')).toEqual(expect.arrayContaining(['steps', 'sleep', 'water', 'habits']));
    // 1.8: every goal Home starts with the daily answers (as the default does) and adds one or two
    // widgets for the goal; the status window is not on them (the header shows the level line).
    for (const k of GOAL_LAYOUTS) {
      expect(ids(LAYOUTS[k]).slice(0, DAILY.length), k).toEqual(DAILY);
      expect(LAYOUTS[k].length - DAILY.length, k).toBeGreaterThanOrEqual(1);
      expect(LAYOUTS[k].length - DAILY.length, k).toBeLessThanOrEqual(2);
      expect(ids(LAYOUTS[k]), k).not.toContain('status');
    }
    // Setup gives a new install its goal's Home from the default.
    for (const g of ALL_GOALS) expect(ids(visibleWidgets(homeForGoal(DEFAULT_DASHBOARD, g)!)).slice(0, DAILY.length), g).toEqual(DAILY);
  });

  it('every layout uses sizes its widgets come in, packs into rows and loses no widget', () => {
    for (const k of LAYOUT_KEYS) {
      for (const w of LAYOUTS[k]) expect(supportedSizes(w.id)).toContain(effectiveSize(w));
      expect(new Set(ids(LAYOUTS[k])).size).toBe(LAYOUTS[k].length);
      const applied = applyLayout(DEFAULT_DASHBOARD, k);
      expect(matchesLayout(applied, k)).toBe(true);
      expect(ids(applied).sort()).toEqual(ids(DEFAULT_DASHBOARD).sort());
      // Two compact tiles always share a row on a phone (no lonely half-width tile mid-Home).
      const rows = packRows(
        visibleWidgets(applied).map((w) => ({ id: w.id, span: spanOf(w) })),
        2,
      );
      rows.slice(0, -1).forEach((r) => expect(r.reduce((n, x) => n + x.span, 0)).toBe(2));
    }
  });

  it('sets the goal’s Home only while Home is untouched', () => {
    const food = homeForGoal(DEFAULT_DASHBOARD, 'fat_loss')!;
    expect(matchesLayout(food, 'food')).toBe(true);
    // Already showing it: nothing to do.
    expect(homeForGoal(food, 'maintenance')).toBeNull();
    // Still exactly the previous goal's Home: the new goal's Home replaces it.
    expect(matchesLayout(homeForGoal(food, 'strength', 'fat_loss')!, 'strength')).toBe(true);
    // Without knowing the previous goal, a goal Home is left alone.
    expect(homeForGoal(food, 'strength')).toBeNull();
    // Arranged by hand: never changed.
    expect(homeForGoal(moveWidget(DEFAULT_DASHBOARD, 'nutrition', -1), 'fat_loss')).toBeNull();
    expect(homeForGoal(moveWidget(food, 'steps', -1), 'strength', 'fat_loss')).toBeNull();
    expect(homeForGoal(applyLayout(DEFAULT_DASHBOARD, 'detailed'), 'fat_loss')).toBeNull();
  });

  it('a goal Home counts as untouched, so a training plan adds Today’s workout to it', () => {
    // The 1.7 "Everyday health" Home (no Today's workout), kept as saved by anyone who has it.
    const health = savedHome(LEGACY_GOAL_LAYOUTS.health);
    expect(isUntouchedLayout(health)).toBe(true);
    expect(isUntouchedLayout(moveWidget(health, 'sleep', -1))).toBe(false);
    const withPlan = withTodayWorkout(health)!;
    expect(ids(visibleWidgets(withPlan)).slice(0, 2)).toEqual(['status', 'today_workout']);
    expect(withTodayWorkout(moveWidget(health, 'sleep', -1))).toBeNull();
    // A goal Home that already shows it stays as it is: every 1.8 goal Home does.
    expect(withTodayWorkout(applyLayout(DEFAULT_DASHBOARD, 'muscle'))).toBeNull();
    for (const k of GOAL_LAYOUTS) {
      expect(isUntouchedLayout(applyLayout(DEFAULT_DASHBOARD, k)), k).toBe(true);
      expect(withTodayWorkout(applyLayout(DEFAULT_DASHBOARD, k)), k).toBeNull();
    }
  });

  it('never changes a Home an earlier version set up when setup runs again (existing Homes change only when a layout is picked)', () => {
    const v16 = mergeDashboard(JSON.parse(V12_DEFAULT_HOME));
    expect(homeForGoal(v16, 'fat_loss')).toBeNull();
    expect(homeForGoal(v16, 'strength', 'muscle_building')).toBeNull();
    for (const [k, preset] of Object.entries(LEGACY_GOAL_LAYOUTS)) {
      const goal = ALL_GOALS.find((g) => layoutForGoal(g) === k)!;
      const other = ALL_GOALS.find((g) => layoutForGoal(g) !== k)!;
      expect(homeForGoal(savedHome(preset), other, goal), k).toBeNull();
    }
  });
});

describe('widget catalogue', () => {
  it('groups widgets as Training, Nutrition, Health, Progress, Progression, Social and marks those on Home', () => {
    const groups = catalogGroups(DEFAULT_DASHBOARD, { friends: true, assistant: true });
    expect(groups.map((g) => g.label)).toEqual(['Training', 'Nutrition', 'Health', 'Progress', 'Progression', 'Social']);
    const all = groups.flatMap((g) => g.entries);
    expect(all).toHaveLength(DEFAULT_DASHBOARD.length);
    expect(
      all
        .filter((e) => e.onHome)
        .map((e) => e.meta.id)
        .sort(),
    ).toEqual([...DAILY].sort());
  });

  it('hides Friends unless friends are set up, and the assistant unless it is available', () => {
    const groups = catalogGroups(DEFAULT_DASHBOARD, {});
    const shown = groups.flatMap((g) => g.entries.map((e) => e.meta.id));
    expect(shown).not.toContain('friends');
    expect(shown).not.toContain('insight');
    expect(groups.map((g) => g.group)).not.toContain('social');
    // A widget already on Home is always listed, so it can be seen and removed.
    const withFriends = addWidget(DEFAULT_DASHBOARD, 'friends');
    expect(
      catalogGroups(withFriends, {})
        .flatMap((g) => g.entries)
        .find((e) => e.meta.id === 'friends')?.onHome,
    ).toBe(true);
  });
});

describe('widget chrome', () => {
  const c = { surface: '#111', border: '#222', borderStrong: '#333' };
  const ui = { cardPad: 16, cardRadius: 14, borderWidth: 0, borderTone: 'border' as const, gap: 12 };

  it('filled widgets sit on the surface colour; outlined ones always have a border; minimal have no card', () => {
    expect(widgetChrome({ ...ui, widgets: 'filled' }, c)).toEqual({ backgroundColor: '#111', borderWidth: 0, borderColor: '#222', borderRadius: 14, padding: 16, gap: 12 });
    const outlined = widgetChrome({ ...ui, widgets: 'outlined' }, c);
    expect(outlined.backgroundColor).toBe('transparent');
    expect(outlined.borderWidth).toBe(1);
    expect(outlined.borderColor).toBe('#333');
    const minimal = widgetChrome({ ...ui, widgets: 'minimal' }, c);
    expect(minimal.backgroundColor).toBe('transparent');
    expect(minimal.borderWidth).toBe(0);
    expect(minimal.gap).toBeGreaterThan(ui.gap);
  });
});

describe('history strips', () => {
  it('lists the last days oldest first and never fills in missing days', () => {
    const days = lastDays('2026-12-08', 7);
    expect(days[0]).toBe('2026-12-02');
    expect(days[6]).toBe('2026-12-08');
    expect(lastDays('2026-12-08', 0)).toEqual([]);
    const v = valuesFor(
      days,
      new Map([
        ['2026-12-08', 9000],
        ['2026-12-05', 12000],
        ['2026-12-03', Number.NaN],
      ]),
    );
    expect(v).toEqual([null, null, null, 12000, null, null, 9000]);
    expect(loggedDays(v)).toBe(2);
  });

  it('scales bars to the goal, or the best day when that is higher', () => {
    expect(barHeights([5000, null, 10000, 0], 10000)).toEqual([0.5, 0, 1, 0]);
    expect(barHeights([5000, 20000], 10000)).toEqual([0.25, 1]);
    expect(barHeights([null, null], null)).toEqual([0, 0]);
  });
});
