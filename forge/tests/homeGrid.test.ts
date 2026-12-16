/**
 * Home grid and editor helpers: columns per width, how widgets pack into rows and where each
 * one sits, drag-to-reorder targets, ready-made layouts, sizes, the widget catalogue, widget
 * chrome for each Appearance style, and the history strips on expanded widgets.
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_DASHBOARD, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { widgetChrome } from '@/features/home/chrome';
import { barHeights, lastDays, loggedDays, valuesFor } from '@/features/home/history';
import {
  addWidget,
  applyLayout,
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

describe('default Home', () => {
  // 1.6: the player card, today's workout, daily quests and nutrition across the width, then
  // weight and the training week side by side.
  it('shows the player card, today’s workout, daily quests and nutrition, then weight and the week as two tiles', () => {
    const vis = visibleWidgets(DEFAULT_DASHBOARD);
    expect(ids(vis)).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    expect(vis.slice(0, 4).every((w) => effectiveSize(w) === 'full')).toBe(true);
    expect(vis.slice(4).every((w) => effectiveSize(w) === 'compact')).toBe(true);
    const rows = packRows(
      vis.map((w) => ({ id: w.id, span: spanOf(w) })),
      gridColumns(358),
    );
    expect(rows.map((r) => r.map((x) => x.id))).toEqual([['status'], ['today_workout'], ['quests'], ['nutrition'], ['body_weight', 'consistency']]);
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
    const l = addWidget(restoreDefaults(), 'steps', 'full');
    expect(ids(visibleWidgets(l)).at(-1)).toBe('steps');
    expect(l.find((w) => w.id === 'steps')?.size).toBe('full');
    // An unsupported size is ignored.
    expect(addWidget(restoreDefaults(), 'quick_stats', 'compact').find((w) => w.id === 'quick_stats')?.size).toBe('full');
    const removed = removeWidget(l, 'steps');
    expect(ids(visibleWidgets(removed))).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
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
    ).toEqual(['body_weight', 'consistency', 'nutrition', 'quests', 'status', 'today_workout']);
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
