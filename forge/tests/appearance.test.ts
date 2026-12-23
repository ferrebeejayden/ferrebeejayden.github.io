/**
 * Phase 9.1 appearance system and the 1.3 upgrade rules:
 * - the stored appearance parses safely and maps to the sizes the core components use;
 * - every custom colour combination keeps readable text (adjusted where needed, and reported);
 * - secondary accents and the solid navigation bar are always readable / opaque;
 * - new installs start on Graphite with a steel-blue accent;
 * - existing users keep exactly the colours they had (migration v9 and 1.2 backups / sync rows),
 *   and only an untouched default Home moves to the new, simpler default.
 */
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { setDb } from '@/db/driver';
import { isUntouchedLegacyDashboard, legacyPrefsPatch } from '@/db/legacy';
import { MIGRATIONS, migrate } from '@/db/migrations';
import { applyRows } from '@/db/repos/backup';
import { DEFAULT_DASHBOARD, ensureSingletons, getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';
import { contrastRatio } from '@/ui/color';
import { ACCENTS, customSurfaces, DEFAULT_APPEARANCE, palette, parseAppearance, resolvePalette, THEME_IDS, uiMetrics, type AccentKey, type ThemeMode } from '@/ui/tokens';

import { freshDb } from './helpers/db';

const AA = 4.5;
const ACCENT_KEYS = Object.keys(ACCENTS) as AccentKey[];

describe('stored appearance', () => {
  it('fills defaults for missing, invalid or foreign values', () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('nonsense')).toEqual(DEFAULT_APPEARANCE);
    const a = parseAppearance({ density: 'huge', radius: 'round', borders: 'none', background: 'red', surface: '#123456', secondary: 'teal', systemDark: 'nope', motion: 'reduced', future: 1 });
    expect(a.density).toBe('comfortable');
    expect(a.radius).toBe('round');
    expect(a.borders).toBe('none');
    expect(a.background).toBeNull();
    expect(a.surface).toBe('#123456');
    expect(a.secondary).toBe('teal');
    expect(a.systemDark).toBe(DEFAULT_APPEARANCE.systemDark);
    expect(a.motion).toBe('reduced');
    expect('future' in a).toBe(false);
  });

  it('takes the motion level from the older reduce-motion switch when none is saved', () => {
    expect(parseAppearance(null, true).motion).toBe('off');
    expect(parseAppearance({ motion: 'full' }, true).motion).toBe('full');
  });

  it('maps density, corners and borders to component sizes', () => {
    const compact = uiMetrics({ ...DEFAULT_APPEARANCE, density: 'compact', radius: 'sharp', borders: 'none' });
    const spacious = uiMetrics({ ...DEFAULT_APPEARANCE, density: 'spacious', radius: 'round', borders: 'strong' });
    expect(compact.cardPad).toBeLessThan(uiMetrics(DEFAULT_APPEARANCE).cardPad);
    expect(spacious.cardPad).toBeGreaterThan(uiMetrics(DEFAULT_APPEARANCE).cardPad);
    expect(compact.cardRadius).toBeLessThan(spacious.cardRadius);
    expect(compact.borderWidth).toBe(0);
    expect(spacious.borderTone).toBe('borderStrong');
    // Touch targets don't depend on density: padding never drops below 12.
    expect(compact.cardPad).toBeGreaterThanOrEqual(12);
  });
});

/** Every text tone on every surface it is used on, for one palette. */
function textProblems(label: string, c: ReturnType<typeof palette>): string[] {
  const out: string[] = [];
  for (const [name, fg, min] of [
    ['text', c.text, 7],
    ['textMuted', c.textMuted, AA],
    ['textFaint', c.textFaint, AA],
    ['accent', c.accent, AA],
    ['accent2', c.accent2, AA],
  ] as const)
    for (const [sname, bg] of [
      ['bg', c.bg],
      ['surface', c.surface],
    ] as const) {
      const r = contrastRatio(fg, bg);
      if (r < (name === 'text' ? AA + 2 : min)) out.push(`${label} ${name} on ${sname}: ${r.toFixed(2)}`);
    }
  for (const [name, fg, bg] of [
    ['onAccent', c.onAccent, c.accent],
    ['onAccent2', c.onAccent2, c.accent2],
  ] as const) {
    const r = contrastRatio(fg, bg);
    if (r < AA) out.push(`${label} ${name}: ${r.toFixed(2)}`);
  }
  return out;
}

describe('custom colours stay readable', () => {
  const probes = ['#000000', '#FFFFFF', '#808080', '#3A3A3A', '#C8C8C8', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#5A2D82', '#0B3D2E', '#F5E6C8', '#7A7A7A', '#1E1E1E', '#EDEDED'];
  const modes: ThemeMode[] = ['dark', 'light', 'oled'];

  it('every background × card colour × mode keeps text, accents and secondary accents at AA', () => {
    const problems: string[] = [];
    for (const mode of modes)
      for (const bg of probes)
        for (const card of [null, ...probes.slice(0, 8)]) {
          const r = resolvePalette({ pref: 'custom', accent: 'theme', appearance: { ...DEFAULT_APPEARANCE, mode, background: bg, surface: card } });
          problems.push(...textProblems(`${mode} bg ${bg} card ${card}`, r.c));
        }
    expect(problems).toEqual([]);
  });

  it('says which colours it adjusted, and leaves good ones alone', () => {
    const fine = customSurfaces('dark', '#101418', '#1A2028');
    expect(fine.adjusted).toEqual([]);
    expect(fine.surfaces.bg).toBe('#101418'.toLowerCase());
    expect(fine.surfaces.surface).toBe('#1a2028');
    const bright = customSurfaces('dark', '#C0C0C0', null);
    expect(bright.adjusted).toContain('background');
    const darkInLight = customSurfaces('light', '#222222', '#333333');
    expect(darkInLight.adjusted).toEqual(['background', 'surface']);
  });

  it('every custom accent and secondary on custom surfaces is fitted to AA', () => {
    const problems: string[] = [];
    for (const mode of modes)
      for (const acc of ['#FFFF00', '#0000FF', '#777777', '#FF00AA', '#00FFAA', '#FFFFFF', '#000000'])
        for (const sec of [null, 'teal', '#FFFF00', '#000080']) {
          const r = resolvePalette({ pref: 'custom', accent: 'custom', customAccent: acc, appearance: { ...DEFAULT_APPEARANCE, mode, secondary: sec } });
          problems.push(...textProblems(`${mode} accent ${acc} secondary ${sec}`, r.c));
        }
    expect(problems).toEqual([]);
  });
});

describe('preset themes', () => {
  it('every preset × accent × secondary keeps text and accents at AA', () => {
    const problems: string[] = [];
    for (const id of THEME_IDS) for (const acc of [...ACCENT_KEYS, 'theme' as const]) for (const sec of [null, ...ACCENT_KEYS]) problems.push(...textProblems(`${id}/${acc}/${sec}`, palette(id, acc, null, sec)));
    expect(problems).toEqual([]);
  });

  it('solid navigation is opaque; translucent keeps the see-through bar', () => {
    for (const id of THEME_IDS) {
      const solid = resolvePalette({ pref: id, accent: 'theme', appearance: DEFAULT_APPEARANCE }).c.tabBar;
      expect(solid.startsWith('#'), `${id}: ${solid}`).toBe(true);
    }
    const t = resolvePalette({ pref: 'original', accent: 'theme', appearance: { ...DEFAULT_APPEARANCE, navStyle: 'translucent' } }).c.tabBar;
    expect(t).toBe(palette('original').tabBar);
  });

  it('Graphite is neutral with a restrained blue accent', () => {
    const c = palette('graphite');
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.bg.slice(i, i + 2), 16));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(4);
    const [ar, , ab] = [1, 3, 5].map((i) => parseInt(c.accent.slice(i, i + 2), 16));
    expect(ab).toBeGreaterThan(ar);
  });

  it('themes that existed before keep their exact look with their own accent', () => {
    // Forge Original still uses the hand-tuned lime; True Black with lime matches 1.2.
    expect(palette('original').accent).toBe(ACCENTS.lime.base);
    expect(palette('oled', 'lime').accent).toBe(ACCENTS.lime.base);
  });
});

describe('new installs', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('start on Graphite with the theme accent, the default appearance and the 1.8 Home (Daily essentials)', () => {
    const p = getPreferences();
    expect(p.theme).toBe('graphite');
    expect(p.accent).toBe('theme');
    expect(p.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(p.dashboard.filter((w) => w.visible).map((w) => w.id)).toEqual(['today_workout', 'nutrition', 'steps', 'water', 'sleep', 'body_weight']);
    const pr = getProfile();
    expect(pr.tdee_method).toBeNull();
    expect(pr.avatar).toBeNull();
  });

  it('saves appearance and keeps the older reduce-motion switch in step', () => {
    updatePreferences({ appearance: { ...DEFAULT_APPEARANCE, density: 'compact', motion: 'off' } });
    let p = getPreferences();
    expect(p.appearance.density).toBe('compact');
    expect(p.reduce_motion).toBe(true);
    updatePreferences({ appearance: { ...p.appearance, motion: 'full' } });
    p = getPreferences();
    expect(p.reduce_motion).toBe(false);
  });

  it('saves the avatar and maintenance-method fields', () => {
    updateProfile({ avatar: { kind: 'initials', color: 'violet', initials: 'JS' }, tdee_method: 'advanced', standard_activity: 'moderately', training_intensity: 'hard', occupation: 'desk' });
    const pr = getProfile();
    expect(pr.avatar).toEqual({ kind: 'initials', color: 'violet', initials: 'JS' });
    expect(pr.tdee_method).toBe('advanced');
    expect(pr.standard_activity).toBe('moderately');
    expect(pr.training_intensity).toBe('hard');
    expect(pr.occupation).toBe('desk');
    updateProfile({ avatar: null });
    expect(getProfile().avatar).toBeNull();
  });
});

/** A database as Forge 1.2 left it (schema v8) with one preferences row. */
async function v8Db(row: Record<string, string | number | null>) {
  const SQL = await initSqlJs();
  const db = createSqlJsDb(SQL);
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version).filter((m) => m.version <= 8)) {
    m.up(db);
    db.exec(`PRAGMA user_version = ${m.version}`);
  }
  const cols = { id: 'me', updated_at: 1000, ...row };
  db.run(
    `INSERT INTO preferences (${Object.keys(cols).join(',')}) VALUES (${Object.keys(cols)
      .map(() => '?')
      .join(',')})`,
    Object.values(cols),
  );
  db.run('INSERT INTO profile (id, updated_at) VALUES (?, ?)', ['me', 1000]);
  setDb(db);
  migrate(db);
  ensureSingletons();
  return db;
}

const V12_DEFAULT = JSON.stringify(
  [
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
  ].map(([id, visible, size]) => ({ id, visible, size })),
);

describe('upgrading from 1.2 (migration v9)', () => {
  it('Light with the theme accent keeps lime', async () => {
    await v8Db({ theme: 'light', accent: 'theme' });
    const p = getPreferences();
    expect(p.theme).toBe('light');
    expect(p.accent).toBe('lime');
    expect(resolvePalette({ pref: p.theme, accent: p.accent, appearance: p.appearance }).c.accent).toBe(palette('light', 'lime').accent);
  });

  it('True Black keeps lime; Forge Original and other presets are untouched', async () => {
    await v8Db({ theme: 'oled', accent: 'theme' });
    expect(getPreferences().accent).toBe('lime');
    await v8Db({ theme: 'dark', accent: 'lime' });
    expect(getPreferences()).toMatchObject({ theme: 'dark', accent: 'lime' });
    await v8Db({ theme: 'midnight', accent: 'theme' });
    expect(getPreferences()).toMatchObject({ theme: 'midnight', accent: 'theme' });
    await v8Db({ theme: 'light', accent: 'violet' });
    expect(getPreferences()).toMatchObject({ theme: 'light', accent: 'violet' });
  });

  it('Match device keeps Forge Original for dark and Light for light, with lime', async () => {
    await v8Db({ theme: 'system', accent: 'theme' });
    const p = getPreferences();
    expect(p.accent).toBe('lime');
    expect(p.appearance.systemDark).toBe('original');
    expect(p.appearance.systemLight).toBe('light');
    expect(resolvePalette({ pref: 'system', accent: p.accent, appearance: p.appearance, systemScheme: 'dark' }).id).toBe('original');
  });

  it('moves an untouched default Home to the current default (v9 to the 1.3 one, v10 to 1.4, v12 to 1.6) and keeps a customised one', async () => {
    await v8Db({ theme: 'dark', accent: 'lime', dashboard_json: V12_DEFAULT });
    expect(
      getPreferences()
        .dashboard.filter((w) => w.visible)
        .map((w) => w.id),
    ).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
    const custom = JSON.parse(V12_DEFAULT);
    custom[0].visible = false;
    await v8Db({ theme: 'dark', accent: 'lime', dashboard_json: JSON.stringify(custom) });
    const d = getPreferences().dashboard;
    expect(d.find((w) => w.id === 'today_workout')?.visible).toBe(false);
    expect(d.find((w) => w.id === 'nutrition')?.visible).toBe(true);
  });

  it('never touches updated_at, so a newer synced copy still wins', async () => {
    const db = await v8Db({ theme: 'light', accent: 'theme' });
    expect(db.get<{ updated_at: number }>('SELECT updated_at FROM preferences')?.updated_at).toBe(1000);
  });
});

describe('restoring 1.2 backups and syncing with 1.2 devices', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('applies the same rules to a preferences row without appearance', () => {
    applyRows({ preferences: [{ id: 'me', theme: 'system', accent: 'theme', dashboard_json: V12_DEFAULT, updated_at: Date.now() }] });
    const p = getPreferences();
    expect(p.accent).toBe('lime');
    expect(p.appearance.systemDark).toBe('original');
    // The Home that device's own migrations give it (v9, v10 then v12: the 1.6 default, as above),
    // not 1.8's new default for new installs (1.8: restores no longer follow the live default).
    expect(p.dashboard.filter((w) => w.visible).map((w) => w.id)).toEqual(['status', 'today_workout', 'quests', 'nutrition', 'body_weight', 'consistency']);
  });

  it('leaves 1.3 rows exactly as saved', () => {
    applyRows({ preferences: [{ id: 'me', theme: 'light', accent: 'theme', appearance_json: null, updated_at: Date.now() }] });
    expect(getPreferences()).toMatchObject({ theme: 'light', accent: 'theme' });
  });
});

describe('legacy helpers', () => {
  it('recognises every default an earlier version wrote, and nothing else', () => {
    expect(isUntouchedLegacyDashboard(null)).toBe(true);
    expect(isUntouchedLegacyDashboard('[]')).toBe(true);
    expect(isUntouchedLegacyDashboard(V12_DEFAULT)).toBe(true);
    expect(isUntouchedLegacyDashboard('{bad json')).toBe(false);
    const moved = JSON.parse(V12_DEFAULT);
    [moved[0], moved[1]] = [moved[1], moved[0]];
    expect(isUntouchedLegacyDashboard(moved)).toBe(false);
  });

  it('only writes what is needed', () => {
    expect(legacyPrefsPatch({ theme: 'graphite', accent: 'theme' })).toEqual({});
    expect(legacyPrefsPatch({ theme: 'light', accent: 'theme', appearance_json: null })).toEqual({ accent: 'lime' });
    expect(legacyPrefsPatch({ theme: 'system', accent: 'blue', appearance_json: '{"density":"compact"}' })).toEqual({});
  });
});
