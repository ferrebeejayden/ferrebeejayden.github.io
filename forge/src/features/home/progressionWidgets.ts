/**
 * The progression widgets on Home (Forge 1.4) and the switches they follow. Pure (no React, no
 * database), unit tested in tests/homeStatus.test.ts.
 *
 *   - Each progression widget needs a switch in Settings → Progression (`PROGRESSION_NEEDS`).
 *     When it is off, the widget is left off Home and out of the editor's catalogue; it keeps its
 *     place and size, so it comes back as it was when the switch is turned on again.
 *   - With levels, attributes, mastery and achievements all off, every widget in the Progression
 *     group is hidden (Forge without progression), and the editor says why (`catalogNote`).
 *   - An arranged Home from 1.3 gets the status window hidden; Home offers it once in a
 *     dismissible notice (`showStatusNotice`). Removing the status window in the editor counts as
 *     dismissing it (`removesStatus`), so the notice never asks for something the user just took off.
 */
import { anyProgression, type ProgressionPrefs } from '@/core/progression/prefs';
import { ATTRIBUTES, type Attribute } from '@/core/progression/rules';
import { DEFAULT_DASHBOARD, STATUS_NOTICE_KEY, WIDGET_LABELS, type WidgetConfig, type WidgetId } from '@/db/repos/settings';

/** The switch a widget needs: any part of progression, one part, or the avatar switch. */
export type ProgressionNeed = 'any' | 'levels' | 'attributes' | 'mastery' | 'achievements' | 'avatar';

export type ProgressionSwitches = Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery' | 'achievements' | 'showAvatar'>;
/** The switches plus the master switch, when the caller has it (it only changes the wording). */
type WithMaster = ProgressionSwitches & { gameFeatures?: boolean };

/** The widget for each attribute. */
export const ATTRIBUTE_WIDGETS: Record<Attribute, WidgetId> = {
  strength: 'attr_strength',
  endurance: 'attr_endurance',
  consistency: 'attr_consistency',
  mobility: 'attr_mobility',
  recovery: 'attr_recovery',
};

/** The attribute an `attr_*` widget shows, or null. */
export function attributeOfWidget(id: WidgetId): Attribute | null {
  return ATTRIBUTES.find((a) => ATTRIBUTE_WIDGETS[a] === id) ?? null;
}

/** Widgets that follow Settings → Progression, and what each needs. Muscle activity and challenges aren't levels, but they are part of the Progression group, so they go with it. */
export const PROGRESSION_NEEDS: Partial<Record<WidgetId, ProgressionNeed>> = {
  status: 'any',
  avatar: 'avatar',
  attr_strength: 'attributes',
  attr_endurance: 'attributes',
  attr_consistency: 'attributes',
  attr_mobility: 'attributes',
  attr_recovery: 'attributes',
  exercise_ranks: 'mastery',
  achievements: 'achievements',
  next_milestone: 'achievements',
  xp_progress: 'levels',
  muscle_progress: 'any',
  challenges: 'any',
};

export const PROGRESSION_WIDGET_IDS = Object.keys(PROGRESSION_NEEDS) as WidgetId[];

export function needMet(need: ProgressionNeed, p: ProgressionSwitches): boolean {
  switch (need) {
    case 'any':
      return anyProgression(p);
    case 'avatar':
      return anyProgression(p) && p.showAvatar;
    default:
      return p[need];
  }
}

/** Whether Settings → Progression lets this widget show (widgets outside progression always can). */
export function widgetAvailable(id: WidgetId, p: ProgressionSwitches): boolean {
  const need = PROGRESSION_NEEDS[id];
  return need ? needMet(need, p) : true;
}

/** Names of the switches, as Settings → Progression shows them. */
export const SWITCH_LABELS: Record<keyof ProgressionSwitches, string> = {
  levels: 'Level and XP',
  attributes: 'Attributes',
  mastery: 'Exercise mastery',
  achievements: 'Achievements',
  showAvatar: 'Show my avatar',
};

const ALL_OFF = '“Level and XP”, “Attributes”, “Exercise mastery” and “Achievements” are all off in Settings → Progression.';
const GAMES_OFF = '“Game features” is off in Settings → Progression.';
/** Why every progression widget is hidden: the master switch, or the four parts. */
const allOff = (p: WithMaster) => (p.gameFeatures === false ? GAMES_OFF : ALL_OFF);

/** Why a widget is hidden, in one sentence, or null when it can show. */
export function whyUnavailable(id: WidgetId, p: WithMaster): string | null {
  const need = PROGRESSION_NEEDS[id];
  if (!need || needMet(need, p)) return null;
  if (!anyProgression(p)) return allOff(p);
  const key: keyof ProgressionSwitches = need === 'avatar' ? 'showAvatar' : (need as keyof ProgressionSwitches);
  return `“${SWITCH_LABELS[key]}” is off in Settings → Progression.`;
}

/** The widgets Home draws: visible and allowed by the progression switches, in order. */
export function homeWidgets(list: readonly WidgetConfig[], p: ProgressionSwitches): WidgetConfig[] {
  return list.filter((w) => w.visible && widgetAvailable(w.id, p));
}

/** Widgets on Home that the progression switches are hiding (for the editor's note). */
export function hiddenBySwitches(list: readonly WidgetConfig[], p: ProgressionSwitches): WidgetConfig[] {
  return list.filter((w) => w.visible && !widgetAvailable(w.id, p));
}

const joinAnd = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * The editor's explanation when progression widgets are hidden, or null when none are: every one
 * (all four parts off) or the ones whose switch is off.
 */
export function catalogNote(p: WithMaster): string | null {
  if (p.gameFeatures === false) return `The status window and the progression widgets are hidden because ${GAMES_OFF} Switch it back on and they return as they were.`;
  if (!anyProgression(p)) return `The status window and the progression widgets are hidden because ${ALL_OFF} Switch any of them back on and they return as they were.`;
  // Each of these switches hides at least one widget (Level and XP: XP this week; Show my avatar: Avatar…).
  const off = (['levels', 'attributes', 'mastery', 'achievements', 'showAvatar'] as const).filter((k) => !p[k]);
  if (!off.length) return null;
  const names = off.map((k) => `“${SWITCH_LABELS[k]}”`);
  return `Some progression widgets are hidden because ${joinAnd(names)} ${off.length > 1 ? 'are' : 'is'} off in Settings → Progression.`;
}

/** "Status window and Strength", for the editor's note about widgets on Home that are hidden. */
export const widgetNames = (list: readonly WidgetConfig[]) => joinAnd(list.map((w) => WIDGET_LABELS[w.id]));

const needSwitch = (need: ProgressionNeed): keyof ProgressionSwitches | null => (need === 'any' ? null : need === 'avatar' ? 'showAvatar' : need);

/**
 * The editor's note about widgets on Home that the switches are hiding ("Status window is on your
 * Home but hidden: …"), or null when none are.
 */
export function hiddenNote(list: readonly WidgetConfig[], p: WithMaster): string | null {
  const hidden = hiddenBySwitches(list, p);
  if (!hidden.length) return null;
  let why = allOff(p);
  if (anyProgression(p)) {
    const off = new Set<keyof ProgressionSwitches>();
    for (const w of hidden) {
      const k = needSwitch(PROGRESSION_NEEDS[w.id] ?? 'any');
      if (k && !p[k]) off.add(k);
    }
    const names = [...off].map((k) => `“${SWITCH_LABELS[k]}”`);
    why = `${joinAnd(names)} ${names.length > 1 ? 'are' : 'is'} off in Settings → Progression.`;
  }
  return `${widgetNames(hidden)} ${hidden.length === 1 ? 'is' : 'are'} on your Home but hidden: ${why} ${hidden.length === 1 ? 'It comes' : 'They come'} back as before when switched on.`;
}

// ───────────────────────── The status window notice ─────────────────────────

/** kv key: the user answered the "status window is available" notice (Add to Home or Not now). New installs start with it answered (db/repos/settings → ensureSingletons). */
export { STATUS_NOTICE_KEY };

const statusVisible = (list: readonly WidgetConfig[]) => list.some((w) => w.id === 'status' && w.visible);

/** Home shows exactly the default's visible widgets (the 1.8 default leaves the status window off on purpose). */
function isDefaultHome(list: readonly WidgetConfig[]): boolean {
  const a = list.filter((w) => w.visible);
  const b = DEFAULT_DASHBOARD.filter((w) => w.visible);
  return a.length === b.length && a.every((w, i) => w.id === b[i].id && w.size === b[i].size);
}

/**
 * Home's one-time notice that the status window is available: for a Home that has it hidden (an
 * arranged 1.3 Home: upgrades add new widgets hidden), while some part of progression is on, until
 * the user answers it. A Home without a status entry at all can't add it and gets no notice, and
 * neither does the default Home, which shows the level line in the header instead.
 */
export function showStatusNotice(o: { dashboard: readonly WidgetConfig[]; prefs: ProgressionSwitches; dismissed: boolean }): boolean {
  return !o.dismissed && anyProgression(o.prefs) && o.dashboard.some((w) => w.id === 'status') && !statusVisible(o.dashboard) && !isDefaultHome(o.dashboard);
}

/** The notice's text, naming only what the switches show. */
export function statusNoticeText(p: ProgressionSwitches): string {
  const parts = [p.levels && 'your level', p.attributes && 'attributes', p.mastery && 'exercise ranks', p.achievements && 'achievements'].filter((x): x is string => !!x);
  return `A panel with ${joinAnd(parts)}, worked out from what you log. Add it to the top of Home, or later from Edit Home → Progression.`;
}

/** An edit that takes the status window off Home (remove, a layout without it). */
export const removesStatus = (before: readonly WidgetConfig[], after: readonly WidgetConfig[]) => statusVisible(before) && !statusVisible(after);
