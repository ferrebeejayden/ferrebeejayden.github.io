/**
 * The status window on Home and the progression widgets (Forge 1.4): an arranged Home gets it
 * hidden and a one-time notice, and every progression widget follows the Settings → Progression
 * switches, on Home and in the editor's catalogue, which says why widgets are missing.
 *
 * 1.8 changed the default Home for new installs to "Daily essentials" (today's workout, nutrition,
 * steps, water, sleep, weight; the level stays in the header's line, so the status window starts
 * hidden). The 1.6–1.7 default, with the status window first, stays exactly as saved for everyone
 * who has it (no migration) and is the "Balanced" layout; the switch tests below use it so they
 * still cover a Home that shows the status window.
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import { V10_DEFAULT_HOME, V12_DEFAULT_HOME } from '@/db/migrations';
import { DEFAULT_DASHBOARD, mergeDashboard, WIDGET_LABELS, type WidgetConfig, type WidgetId } from '@/db/repos/settings';
import { addWidget, addWidgetFirst, applyLayout, isDefaultLayout, matchesLayout, removeWidget, reorderShown, restoreDefaults, visibleWidgets } from '@/features/home/layout';
import {
  attributeOfWidget,
  ATTRIBUTE_WIDGETS,
  catalogNote,
  hiddenBySwitches,
  hiddenNote,
  homeWidgets,
  PROGRESSION_WIDGET_IDS,
  removesStatus,
  showStatusNotice,
  statusNoticeText,
  whyUnavailable,
  widgetAvailable,
  type ProgressionSwitches,
} from '@/features/home/progressionWidgets';
import { catalogGroups, WIDGET_META } from '@/features/home/widgetMeta';

const ids = (l: readonly { id: WidgetId }[]) => l.map((w) => w.id);
const ON: ProgressionSwitches = DEFAULT_PROGRESSION_PREFS;
const OFF: ProgressionSwitches = { levels: false, attributes: false, mastery: false, achievements: false, showAvatar: true };
const NEW_14: WidgetId[] = [
  'status',
  'avatar',
  'attr_strength',
  'attr_endurance',
  'attr_consistency',
  'attr_mobility',
  'attr_recovery',
  'exercise_ranks',
  'achievements',
  'next_milestone',
  'xp_progress',
  'muscle_progress',
  'challenges',
];

/** A Home arranged in 1.3 (every 1.3 widget, saved before the status window existed): today's workout added on top. */
const ARRANGED_13: WidgetConfig[] = (() => {
  const l = (JSON.parse(V10_DEFAULT_HOME) as WidgetConfig[]).filter((w) => w.id !== 'status');
  const workout = l.find((w) => w.id === 'today_workout')!;
  return [{ ...workout, visible: true }, ...l.filter((w) => w.id !== 'today_workout')];
})();

/** The 1.6–1.7 default Home as saved (migration v12's frozen copy, which every 1.7 widget is in). */
const HOME_16_LIST: WidgetConfig[] = mergeDashboard(JSON.parse(V12_DEFAULT_HOME));
const HOME_16 = ['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency'];
const DAILY = ['today_workout', 'nutrition', 'steps', 'water', 'sleep', 'body_weight'];

describe('the default Home (1.8, Daily essentials)', () => {
  it('starts with today’s workout and nutrition, then steps, water, sleep and weight as tiles; the status window starts hidden', () => {
    expect(DEFAULT_DASHBOARD[0]).toEqual({ id: 'today_workout', visible: true, size: 'full' });
    expect(DEFAULT_DASHBOARD[1]).toEqual({ id: 'nutrition', visible: true, size: 'full' });
    expect(ids(visibleWidgets(DEFAULT_DASHBOARD))).toEqual(DAILY);
    expect(visibleWidgets(DEFAULT_DASHBOARD).slice(2).every((w) => w.size === 'compact')).toBe(true);
    expect(DEFAULT_DASHBOARD.find((w) => w.id === 'status')).toEqual({ id: 'status', visible: false, size: 'full' });
    expect(ids(visibleWidgets(restoreDefaults()))).toEqual(DAILY);
  });

  it('keeps the 1.6–1.7 default (migration v12’s copy) exactly as saved: it is the Balanced layout now, not the default', () => {
    const frozen = JSON.parse(V12_DEFAULT_HOME) as WidgetConfig[];
    expect(HOME_16_LIST).toEqual(frozen);
    expect(ids(visibleWidgets(HOME_16_LIST))).toEqual(HOME_16);
    expect(HOME_16_LIST[0]).toEqual({ id: 'status', visible: true, size: 'full' });
    expect(isDefaultLayout(HOME_16_LIST)).toBe(false);
    expect(matchesLayout(HOME_16_LIST, 'balanced')).toBe(true);
  });

  it('no longer treats the 1.4 default as the default (it is an older layout, moved by migration v12)', () => {
    const v14 = mergeDashboard(JSON.parse(V10_DEFAULT_HOME));
    expect(ids(visibleWidgets(v14))).toEqual(['status', 'steps', 'sleep', 'water', 'body_weight']);
    expect(isDefaultLayout(v14)).toBe(false);
  });

  it('every 1.4 widget is in the default list, hidden (the level shows in the header’s line), with a label and Progression metadata', () => {
    for (const id of NEW_14) {
      const d = DEFAULT_DASHBOARD.find((w) => w.id === id);
      expect(d, id).toBeDefined();
      expect(d!.visible).toBe(false);
      expect(WIDGET_LABELS[id].length).toBeGreaterThan(2);
      const meta = WIDGET_META[id];
      expect(meta.group).toBe('progression');
      expect(meta.icon.length).toBeGreaterThan(2);
      expect(meta.description.length).toBeGreaterThan(20);
    }
    expect(PROGRESSION_WIDGET_IDS.sort()).toEqual([...NEW_14].sort());
    // Challenges isn't hidden behind Friends: it shows its own set-up state.
    expect(WIDGET_META.challenges.requires).toBeUndefined();
  });

  it('attribute widgets map to their attribute', () => {
    for (const [a, id] of Object.entries(ATTRIBUTE_WIDGETS)) expect(attributeOfWidget(id)).toBe(a);
    expect(attributeOfWidget('steps')).toBeNull();
  });
});

describe('an arranged Home after the upgrade', () => {
  it('gets the status window hidden (not appended visible) and the 1.4 widgets hidden', () => {
    const merged = mergeDashboard(ARRANGED_13);
    expect(merged.slice(0, ARRANGED_13.length)).toEqual(ARRANGED_13);
    expect(ids(visibleWidgets(merged))).toEqual(['today_workout', 'steps', 'sleep', 'water', 'body_weight']);
    for (const id of NEW_14) expect(merged.find((w) => w.id === id)?.visible, id).toBe(false);
  });

  it('is offered the status window once, while some progression is on', () => {
    const merged = mergeDashboard(ARRANGED_13);
    expect(showStatusNotice({ dashboard: merged, prefs: ON, dismissed: false })).toBe(true);
    expect(showStatusNotice({ dashboard: merged, prefs: ON, dismissed: true })).toBe(false);
    expect(showStatusNotice({ dashboard: merged, prefs: OFF, dismissed: false })).toBe(false);
    expect(showStatusNotice({ dashboard: merged, prefs: { ...OFF, mastery: true }, dismissed: false })).toBe(true);
    // The default Home leaves it off on purpose (the header shows the level line): no notice.
    expect(showStatusNotice({ dashboard: DEFAULT_DASHBOARD, prefs: ON, dismissed: false })).toBe(false);
    expect(showStatusNotice({ dashboard: restoreDefaults(), prefs: ON, dismissed: false })).toBe(false);
    // The 1.6–1.7 default already shows it.
    expect(showStatusNotice({ dashboard: HOME_16_LIST, prefs: ON, dismissed: false })).toBe(false);
    // A list without the status window at all (can't happen after a merge) asks nothing.
    expect(showStatusNotice({ dashboard: ARRANGED_13, prefs: ON, dismissed: false })).toBe(false);
  });

  it('"Add to Home" puts it first; removing it, or a layout without it, counts as answering', () => {
    const merged = mergeDashboard(ARRANGED_13);
    const added = addWidgetFirst(merged, 'status');
    expect(ids(visibleWidgets(added))).toEqual(['status', 'today_workout', 'steps', 'sleep', 'water', 'body_weight']);
    expect(removesStatus(added, removeWidget(added, 'status'))).toBe(true);
    expect(removesStatus(added, applyLayout(added, 'detailed'))).toBe(true);
    expect(removesStatus(merged, applyLayout(merged, 'minimal'))).toBe(false);
    expect(removesStatus(added, addWidget(added, 'prs'))).toBe(false);
  });

  it('says only what the switches show', () => {
    expect(statusNoticeText(ON)).toContain('your level, attributes, exercise ranks and achievements');
    const t = statusNoticeText({ ...ON, levels: false, mastery: false });
    expect(t).not.toContain('level');
    expect(t).not.toContain('ranks');
    expect(t).toContain('attributes and achievements');
  });
});

describe('progression switches', () => {
  it('with everything on, every widget can show', () => {
    for (const d of DEFAULT_DASHBOARD) expect(widgetAvailable(d.id, ON), d.id).toBe(true);
    expect(catalogNote(ON)).toBeNull();
    expect(hiddenNote(DEFAULT_DASHBOARD, ON)).toBeNull();
  });

  it('each widget follows its own switch', () => {
    expect(widgetAvailable('xp_progress', { ...ON, levels: false })).toBe(false);
    expect(widgetAvailable('status', { ...ON, levels: false })).toBe(true);
    for (const id of Object.values(ATTRIBUTE_WIDGETS)) expect(widgetAvailable(id, { ...ON, attributes: false })).toBe(false);
    expect(widgetAvailable('exercise_ranks', { ...ON, mastery: false })).toBe(false);
    expect(widgetAvailable('achievements', { ...ON, achievements: false })).toBe(false);
    expect(widgetAvailable('next_milestone', { ...ON, achievements: false })).toBe(false);
    expect(widgetAvailable('avatar', { ...ON, showAvatar: false })).toBe(false);
    expect(whyUnavailable('exercise_ranks', { ...ON, mastery: false })).toBe('“Exercise mastery” is off in Settings → Progression.');
    expect(whyUnavailable('avatar', { ...ON, showAvatar: false })).toBe('“Show my avatar” is off in Settings → Progression.');
    expect(whyUnavailable('steps', OFF)).toBeNull();
  });

  it('with all four parts off, the status window and every progression widget are hidden, on Home and in the catalogue', () => {
    for (const id of PROGRESSION_WIDGET_IDS) expect(widgetAvailable(id, OFF), id).toBe(false);
    // Daily quests stay (as "Today's goals", without XP): they are goals first, not a progression widget.
    expect(ids(homeWidgets(HOME_16_LIST, OFF))).toEqual(['today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    expect(ids(hiddenBySwitches(HOME_16_LIST, OFF))).toEqual(['status']);
    // The default Home has no progression widget on it: the switches hide nothing there.
    expect(ids(homeWidgets(DEFAULT_DASHBOARD, OFF))).toEqual(DAILY);
    expect(hiddenBySwitches(DEFAULT_DASHBOARD, OFF)).toEqual([]);
    expect(hiddenNote(DEFAULT_DASHBOARD, OFF)).toBeNull();
    const groups = catalogGroups(DEFAULT_DASHBOARD, { friends: true, assistant: true }, OFF);
    expect(groups.map((g) => g.group)).not.toContain('progression');
    const listed = groups.flatMap((g) => g.entries.map((e) => e.meta.id));
    for (const id of PROGRESSION_WIDGET_IDS) expect(listed).not.toContain(id);
    expect(listed).toContain('steps');
    // The editor explains it.
    expect(catalogNote(OFF)).toBe(
      'The status window and the progression widgets are hidden because “Level and XP”, “Attributes”, “Exercise mastery” and “Achievements” are all off in Settings → Progression. Switch any of them back on and they return as they were.',
    );
    expect(hiddenNote(HOME_16_LIST, OFF)).toBe(
      'Status window is on your Home but hidden: “Level and XP”, “Attributes”, “Exercise mastery” and “Achievements” are all off in Settings → Progression. It comes back as before when switched on.',
    );
  });

  it('with one part off, only its widgets leave the catalogue, and the note names it', () => {
    const p = { ...ON, attributes: false };
    const listed = catalogGroups(DEFAULT_DASHBOARD, {}, p).flatMap((g) => g.entries.map((e) => e.meta.id));
    for (const id of Object.values(ATTRIBUTE_WIDGETS)) expect(listed).not.toContain(id);
    expect(listed).toContain('status');
    expect(listed).toContain('exercise_ranks');
    expect(catalogNote(p)).toBe('Some progression widgets are hidden because “Attributes” is off in Settings → Progression.');
    expect(catalogNote({ ...p, mastery: false })).toBe('Some progression widgets are hidden because “Attributes” and “Exercise mastery” are off in Settings → Progression.');
    const home = addWidget(addWidget(DEFAULT_DASHBOARD, 'attr_strength'), 'exercise_ranks');
    expect(hiddenNote(home, { ...p, mastery: false })).toBe(
      'Strength and Exercise ranks are on your Home but hidden: “Attributes” and “Exercise mastery” are off in Settings → Progression. They come back as before when switched on.',
    );
  });

  it('a switched-off widget keeps its place when others move around it', () => {
    const home = addWidget(HOME_16_LIST, 'xp_progress');
    const p = { ...ON, levels: false };
    const shown = ids(homeWidgets(home, p));
    expect(shown).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    // Move Weight (index 4 of what is shown) to the top.
    const moved = reorderShown(home, shown, 4, 0);
    expect(ids(visibleWidgets(moved))).toEqual(['body_weight', 'status', 'today_workout', 'quests', 'nutrition', 'consistency', 'xp_progress']);
    // With nothing switched off it behaves like the plain reorder.
    expect(ids(visibleWidgets(reorderShown(HOME_16_LIST, ids(visibleWidgets(HOME_16_LIST)), 0, 2)))).toEqual(['today_workout', 'quests', 'status', 'nutrition', 'body_weight', 'consistency']);
    expect(reorderShown(home, shown, 9, 0)).toEqual(home);
  });
});
