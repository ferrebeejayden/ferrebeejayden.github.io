/**
 * Rules for bringing settings saved by earlier versions up to date without changing what
 * anybody sees (1.2 → 1.3: themes and Home; 1.3 → 1.4: Home). Shared by migration v9 (this device's own data) and `applyRows` (a 1.2 backup
 * or a synced row from a device still on 1.2), so both paths give the same result.
 * Pure: plain values in, plain values out.
 */

/**
 * Themes whose own accent changed in 1.3. Light and True Black showed lime when "Theme accent"
 * was chosen; they now default to steel blue, so existing users of them keep lime explicitly.
 * Forge Original is unchanged (still lime) and the other presets kept their accents.
 */
const ACCENT_CHANGED = ['light', 'oled', 'system'];

/** Dashboard defaults shipped by earlier versions, `[id, visible, size]` in order. */
type Entry = readonly [id: string, visible: boolean, size: 'compact' | 'full'];
const V1_0: Entry[] = [
  ['today_workout', true, 'full'],
  ['nutrition', true, 'full'],
  ['quick_stats', true, 'full'],
  ['readiness', true, 'compact'],
  ['weight_trend', true, 'full'],
  ['consistency', true, 'compact'],
  ['upcoming', true, 'full'],
  ['habits', true, 'full'],
  ['prs', true, 'compact'],
  ['week_summary', true, 'compact'],
  ['insight', false, 'full'],
];
const V1_1: Entry[] = [...V1_0.slice(0, 10), ['coach', true, 'full'], ['insight', false, 'full']];
const V1_2: Entry[] = [
  ['today_workout', true, 'full'],
  ['nutrition', true, 'full'],
  ['quick_stats', true, 'full'],
  ['readiness', true, 'compact'],
  ['consistency', true, 'compact'],
  ['weight_trend', true, 'full'],
  ['goal_progress', true, 'compact'],
  ['upcoming', true, 'full'],
  ['habits', true, 'full'],
  ['prs', true, 'compact'],
  ['week_summary', true, 'compact'],
  ['coach', true, 'full'],
  ['plan_progress', false, 'full'],
  ['supplements', false, 'full'],
  ['yesterday', false, 'compact'],
  ['steps', false, 'compact'],
  ['water', false, 'compact'],
  ['sleep', false, 'compact'],
  ['body_weight', false, 'compact'],
  ['insight', false, 'full'],
];
/** An older default as 1.2 showed and saved it: its widgets, then the ones it lacked in 1.2 order. */
const merged = (base: Entry[]): Entry[] => [...base, ...V1_2.filter(([id]) => !base.some(([b]) => b === id))];
const UNTOUCHED: Entry[][] = [V1_0, V1_1, V1_2, merged(V1_0), merged(V1_1)];

const key = (list: Entry[]) => list.map(([id, v, s]) => `${id}:${v ? 1 : 0}:${s}`).join('|');
const UNTOUCHED_KEYS = new Set(UNTOUCHED.map(key));

/**
 * True when a saved Home layout is a default an earlier version wrote and the user never
 * changed (same widgets, order, visibility and sizes), or nothing was saved. Those Homes move
 * to the new, simpler default; any layout the user arranged is kept as it is.
 */
export function isUntouchedLegacyDashboard(raw: unknown): boolean {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return false;
    }
  }
  if (v == null) return true;
  if (!Array.isArray(v)) return false;
  if (!v.length) return true;
  const list: Entry[] = [];
  for (const w of v) {
    if (!w || typeof w !== 'object') return false;
    const o = w as { id?: unknown; visible?: unknown; size?: unknown };
    if (typeof o.id !== 'string' || typeof o.visible !== 'boolean' || (o.size !== 'compact' && o.size !== 'full')) return false;
    list.push([o.id, o.visible, o.size]);
  }
  return UNTOUCHED_KEYS.has(key(list));
}

/** The Homes 1.3 wrote without the user changing them: migration v9's default and the 1.3 default. */
const V1_3_MIGRATED: Entry[] = [
  ['steps', true, 'compact'],
  ['sleep', true, 'compact'],
  ['water', true, 'compact'],
  ['body_weight', true, 'compact'],
  ['today_workout', false, 'full'],
  ['nutrition', false, 'full'],
  ['quick_stats', false, 'full'],
  ['readiness', false, 'compact'],
  ['consistency', false, 'compact'],
  ['weight_trend', false, 'full'],
  ['goal_progress', false, 'compact'],
  ['upcoming', false, 'full'],
  ['habits', false, 'full'],
  ['prs', false, 'compact'],
  ['week_summary', false, 'compact'],
  ['coach', false, 'full'],
  ['plan_progress', false, 'full'],
  ['supplements', false, 'full'],
  ['yesterday', false, 'compact'],
  ['insight', false, 'full'],
];
const V1_3: Entry[] = [...V1_3_MIGRATED, ['cardio', false, 'compact'], ['friends', false, 'full']];
const UNTOUCHED_13_KEYS = new Set([V1_3_MIGRATED, V1_3].map(key));

function entries(raw: unknown): Entry[] | null {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (v == null) return [];
  if (!Array.isArray(v)) return null;
  const list: Entry[] = [];
  for (const w of v) {
    if (!w || typeof w !== 'object') return null;
    const o = w as { id?: unknown; visible?: unknown; size?: unknown };
    if (typeof o.id !== 'string' || typeof o.visible !== 'boolean' || (o.size !== 'compact' && o.size !== 'full')) return null;
    list.push([o.id, o.visible, o.size]);
  }
  return list;
}

/**
 * True when a saved Home is the 1.3 default the user never changed (or nothing was saved). Those
 * Homes move to the 1.4 default (personal status window on top); arranged Homes are kept.
 */
export function isUntouched13Dashboard(raw: unknown): boolean {
  const list = entries(raw);
  if (!list) return false;
  return !list.length || UNTOUCHED_13_KEYS.has(key(list));
}

export interface LegacyPrefsPatch {
  accent?: string;
  appearance_json?: string;
  dashboard_json?: string;
}

/**
 * Changes that keep a 1.2 preferences row looking as it did:
 * - Light, True Black and "Match device" with the theme's own accent pin the accent to lime.
 * - "Match device" keeps Forge Original as its dark theme (1.3 otherwise uses Graphite).
 * - An untouched default Home moves to `newDashboard` (the 1.3 default) when it is given.
 * `appearance_json` is only written when the row has none.
 */
export function legacyPrefsPatch(row: { theme?: unknown; accent?: unknown; appearance_json?: unknown; dashboard_json?: unknown }, newDashboard?: string): LegacyPrefsPatch {
  const out: LegacyPrefsPatch = {};
  const theme = typeof row.theme === 'string' ? row.theme : '';
  const accent = typeof row.accent === 'string' && row.accent ? row.accent : 'lime';
  if (ACCENT_CHANGED.includes(theme) && accent === 'theme') out.accent = 'lime';
  if (theme === 'system' && (row.appearance_json == null || row.appearance_json === '')) out.appearance_json = JSON.stringify({ systemDark: 'original', systemLight: 'light' });
  if (newDashboard && isUntouchedLegacyDashboard(row.dashboard_json)) out.dashboard_json = newDashboard;
  return out;
}

/** The visible widgets of the 1.4/1.5 default Home, in order. */
const V1_4_VISIBLE: Entry[] = [
  ['status', true, 'full'],
  ['steps', true, 'compact'],
  ['sleep', true, 'compact'],
  ['water', true, 'compact'],
  ['body_weight', true, 'compact'],
];
/** The same with "Today's workout" second: what activating a plan adds to an untouched Home (withTodayWorkout). */
const V1_4_WITH_TODAY: Entry[] = [V1_4_VISIBLE[0], ['today_workout', true, 'full'], ...V1_4_VISIBLE.slice(1)];
const UNTOUCHED_14_VISIBLE = new Set([V1_4_VISIBLE, V1_4_WITH_TODAY].map(key));

/**
 * True when a saved Home is the 1.4/1.5 default the user never arranged: exactly the default's
 * visible widgets in its order and sizes (or that with "Today's workout" second, which Forge
 * adds itself when a plan is activated), everything else hidden. The order of hidden widgets
 * never matters. Those Homes move to the 1.6 default (migration v12); arranged Homes are kept.
 */
export function isUntouched14Dashboard(raw: unknown): boolean {
  const list = entries(raw);
  if (!list || !list.length) return false;
  return UNTOUCHED_14_VISIBLE.has(key(list.filter(([, visible]) => visible)));
}
