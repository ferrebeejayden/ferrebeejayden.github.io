/**
 * Pure helpers behind the redesigned Health, Progress, Body and Profile screens: one colour per
 * health metric (legible in every theme), the Today cards' wording and empty states, the theme
 * summary on Profile, the settings groups' wording, and the Progress / Records hero numbers.
 */
import { describe, expect, it } from 'vitest';

import { compactVolume, muscleGroupOf, percentDelta, periodTitle, progressHero, recordsOverview } from '@/features/analytics/summary';
import { ensureContrast, HEALTH_METRICS, healthMetricColor, healthMetricColors, tileTint } from '@/features/health/metrics';
import { compactNumber, healthTiles, loggedTodayText, withSourceText, type HealthGoals, type HealthTodayInput } from '@/features/health/summary';
import { groupStrings, profileGroups, toneColor, TRAINING_PREFS_ROUTE, type ProfileState, type RowTone } from '@/features/profile/settingsGroups';
import { themeSummary } from '@/features/settings/themeSummary';
import { contrastRatio } from '@/ui/color';
import { DEFAULT_APPEARANCE, palette, THEME_IDS, THEMES } from '@/ui/tokens';

const ALL_PALETTES = THEME_IDS.flatMap((id) => [palette(id, 'theme'), palette(id, 'blue'), palette(id, 'custom', '#ffee00')]);

describe('health metric colours', () => {
  it('reach 3:1 on cards and on their own icon tile in every theme and accent', () => {
    for (const c of ALL_PALETTES)
      for (const m of HEALTH_METRICS) {
        const col = healthMetricColor(c, m);
        for (const bg of [c.surface, c.surface2, tileTint(c, col)]) expect(contrastRatio(col, bg), `${c.theme} ${m}`).toBeGreaterThanOrEqual(3);
      }
  });

  it('keep sleep, water, steps and weight apart', () => {
    for (const id of THEME_IDS) {
      const all = healthMetricColors(palette(id, 'theme'));
      const core = [all.sleep, all.water, all.steps, all.weight];
      expect(new Set(core).size, id).toBe(4);
    }
  });

  it('only adjusts colours that need it', () => {
    const c = palette('original', 'theme');
    expect(healthMetricColor(c, 'sleep')).toBe(c.info);
    expect(healthMetricColor(c, 'water')).toBe(c.muscle.Shoulders);
    const light = palette('light', 'theme');
    // Teal is too pale on white for an icon; it is deepened, not swapped for another hue.
    expect(healthMetricColor(light, 'water')).not.toBe(light.muscle.Shoulders);
    expect(ensureContrast('#000000', () => ['#ffffff'], '#ffffff')).toBe('#000000');
  });
});

const goals: HealthGoals = { step_goal: 10000, sleep_goal_min: 480, water_goal_ml: 2500, unit_weight: 'lb', unit_fluid: 'oz' };
const empty: HealthTodayInput = {
  steps: null,
  sleepMin: null,
  waterMl: 0,
  weightKg: null,
  trendKg: null,
  restingHr: null,
  stepsSource: null,
  sleepSources: [],
  waterSources: [],
  weightSource: null,
  restingHrSource: null,
};

describe('Health "Today" cards', () => {
  it('show empty states, never zeros, when nothing is logged', () => {
    const tiles = healthTiles(empty, goals);
    expect(tiles.map((t) => t.key)).toEqual(['steps', 'sleep', 'water', 'weight']);
    for (const t of tiles) {
      expect(t.empty).toBe(true);
      expect(t.value).toBeNull();
      expect(t.progress).toBeNull();
    }
    expect(loggedTodayText(tiles)).toBe('Nothing logged yet today');
  });

  it('keep the labels the end-to-end tests use', () => {
    const [steps, sleep] = healthTiles(empty, goals);
    expect(steps.accessibilityLabel).toMatch(/^Steps .*Tap to add/);
    expect(sleep.accessibilityLabel).toMatch(/^Sleep /);
    const logged = healthTiles({ ...empty, sleepMin: 465 }, goals)[1];
    expect(logged.accessibilityLabel).toMatch(/^Sleep 7h 45m/);
  });

  it('give progress toward goals in the user’s units, with sources', () => {
    const tiles = healthTiles(
      {
        ...empty,
        steps: 7500,
        stepsSource: 'apple_health',
        sleepMin: 540,
        sleepSources: ['manual'],
        waterMl: 1250,
        waterSources: ['manual'],
        weightKg: 80,
        trendKg: 80.4,
        weightSource: 'manual',
        restingHr: 58.4,
        restingHrSource: 'manual',
      },
      goals,
      { scheduled: 3, done: 1, total: 4 },
    );
    const by = Object.fromEntries(tiles.map((t) => [t.key, t]));
    expect(by.steps.progress).toBeCloseTo(0.75);
    expect(by.steps.caption).toBe('Apple Health · goal 10k');
    expect(by.sleep.progress).toBe(1); // capped
    expect(by.water.value).toBe('42 oz');
    expect(by.water.progress).toBeCloseTo(0.5);
    expect(by.weight.value).toBe('176.4');
    expect(by.weight.unit).toBe('lb');
    // Rewritten in 1.6 (W6 polish): a value you entered yourself is no longer labelled "Manual"
    // on the Health tab; a source is named only when something was imported. Was
    // 'Manual · trend 177.3 lb (est.)'.
    expect(by.weight.caption).toBe('trend 177.3 lb (est.)');
    expect(by.heart.value).toBe('58');
    expect(by.habits.value).toBe('1/3');
    expect(by.habits.caption).toBe('2 left today');
    expect(loggedTodayText(tiles)).toBe('Everything logged today');
  });

  it('leave out heart rate and habits when there is nothing to show', () => {
    expect(healthTiles(empty, goals, { scheduled: 0, done: 0, total: 0 }).map((t) => t.key)).toEqual(['steps', 'sleep', 'water', 'weight']);
    const off = healthTiles(empty, goals, { scheduled: 0, done: 0, total: 2 }).find((t) => t.key === 'habits')!;
    expect(off.caption).toBe('None scheduled today');
    expect(off.progress).toBeNull();
  });

  it('format compact numbers and sources', () => {
    expect(compactNumber(10000)).toBe('10k');
    expect(compactNumber(7500)).toBe('7.5k');
    expect(compactNumber(800)).toBe('800');
    expect(withSourceText(['manual', 'apple_health'], 'goal 8h')).toBe('Manual + Apple Health · goal 8h');
    expect(withSourceText([null], 'latest')).toBe('latest');
    expect(withSourceText(['manual'], 'goal 8h')).toBe('goal 8h');
    expect(withSourceText(['manual', 'manual'], 'goal 8h')).toBe('goal 8h');
    expect(withSourceText(['assistant'], 'goal 8h')).toBe('Assistant · goal 8h');
    expect(withSourceText(['file'], 'goal 8h')).toBe('File import · goal 8h');
  });
});

describe('theme summary', () => {
  it('names the theme shown, with its own swatch', () => {
    const s = themeSummary('midnight', 'theme', null, 'dark');
    expect(s.label).toBe('Midnight Blue');
    expect(s.swatch).toEqual([THEMES.midnight.surfaces.bg, THEMES.midnight.surfaces.surface, palette('midnight', 'theme').accent]);
  });

  it('follows the device and reads old preferences', () => {
    expect(themeSummary('system', 'theme', null, 'light').label).toBe('Match device · Light');
    // New users: Graphite for dark. Users who had "Match device" before 1.3 keep Forge Original (migration v9).
    expect(themeSummary('system', 'theme', null, 'dark').label).toBe('Match device · Graphite');
    expect(themeSummary('system', 'lime', null, 'dark', { ...DEFAULT_APPEARANCE, systemDark: 'original' }).label).toBe('Match device · Forge Original');
    expect(themeSummary('custom', 'theme', null, 'dark').label).toBe('Custom');
    expect(themeSummary('dark', 'theme', null, 'light').name).toBe('Forge Original');
    expect(themeSummary(null, null, null, null).id).toBe('original');
  });

  it('mentions a different accent', () => {
    expect(themeSummary('ember', 'teal', null, 'dark').label).toBe('Ember · Teal accent');
    expect(themeSummary('original', 'lime', null, 'dark').label).toBe('Forge Original');
    const custom = themeSummary('royal', 'custom', '#ff00aa', 'dark');
    expect(custom.label).toBe('Royal Purple · Custom accent');
    expect(custom.swatch[2]).toBe(palette('royal', 'custom', '#ff00aa').accent);
  });
});

describe('Profile settings groups', () => {
  const state: ProfileState = { goalLabel: 'Build muscle', workoutCount: 1204, unitWeight: 'lb', unitDistance: 'mi', themeLabel: 'Ember', aiOn: false, syncOn: true, web: true, version: '1.2.0' };

  it('use plain, current terminology', () => {
    const text = groupStrings(profileGroups({ ...state, trainingPrefs: true })).join('\n');
    expect(text).not.toMatch(/template|routine|program|folder|empty workout/i);
    expect(text).toMatch(/Profile picture/);
  });

  it('leave training destinations to the Training tab', () => {
    const hrefs = profileGroups({ ...state, trainingPrefs: true }).flatMap((g) => g.rows.map((r) => r.href));
    for (const h of ['/history', '/training', '/gyms', '/progress', '/progress/report']) expect(hrefs).not.toContain(h);
    expect(hrefs).toContain('/settings/avatar');
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('keep the rows other screens and tests open', () => {
    const titles = profileGroups(state).flatMap((g) => g.rows.map((r) => r.title));
    for (const t of ['Goals', 'Profile picture', 'Friends', 'Export & import', 'Install & offline', 'Appearance', 'Units', 'Home widgets', 'Account & sync']) expect(titles).toContain(t);
    expect(profileGroups({ ...state, web: false }).flatMap((g) => g.rows.map((r) => r.title))).toContain('App & storage');
  });

  it('shows current values', () => {
    const rows = Object.fromEntries(profileGroups(state).flatMap((g) => g.rows.map((r) => [r.key, r])));
    expect(rows.appearance.subtitle).toBe('Ember');
    expect(rows.units.value).toBe('lb · mi');
    // The account row (was Backup & sync) shows the sync switch only once there's an account.
    expect(rows.sync.value).toBeUndefined();
    expect(rows.sync.href).toBe('/account');
    const signedIn = Object.fromEntries(profileGroups({ ...state, accountEmail: 'a@example.com' }).flatMap((g) => g.rows.map((r) => [r.key, r])));
    expect(signedIn.sync.value).toBe(state.syncOn ? 'Sync on' : 'Sync off');
    expect(signedIn.sync.subtitle).toBe('a@example.com');
    expect(rows.ai.value).toBe('Off');
    expect(rows.goals.href).toBe('/settings/goals');
  });

  it('links Training preferences only when the screen is ready', () => {
    const hrefs = (on: boolean) => profileGroups({ ...state, trainingPrefs: on }).flatMap((g) => g.rows.map((r) => r.href));
    expect(hrefs(false)).not.toContain(TRAINING_PREFS_ROUTE);
    expect(hrefs(true)).toContain(TRAINING_PREFS_ROUTE);
  });

  it('gives every row a legible icon colour', () => {
    const tones = new Set<RowTone>(profileGroups({ ...state, trainingPrefs: true }).flatMap((g) => g.rows.map((r) => r.tone)));
    for (const c of ALL_PALETTES)
      for (const t of tones) {
        const col = toneColor(c, t);
        expect(contrastRatio(col, c.surface), `${c.theme} ${t}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(col, tileTint(c, col)), `${c.theme} ${t} tile`).toBeGreaterThanOrEqual(3);
      }
  });
});

describe('Progress and records heroes', () => {
  it('compares with the previous period only when there is one', () => {
    expect(percentDelta(12, 10)).toEqual({ text: '+20%', direction: 'up' });
    expect(percentDelta(8, 10)).toEqual({ text: '−20%', direction: 'down' });
    expect(percentDelta(10, 10)).toEqual({ text: 'Same', direction: 'flat' });
    expect(percentDelta(5, 0)).toBeNull();
    expect(percentDelta(5, null)).toBeNull();
  });

  it('summarises a period in plain words', () => {
    const h = progressHero({ workouts: 12, seconds: 12 * 3600, volumeKg: 20000, hardSets: 150 }, { workouts: 10, seconds: 10 * 3600, volumeKg: 25000, hardSets: 150 }, 28, 'kg');
    expect(h.workouts).toBe(12);
    expect(h.workoutsDelta?.text).toBe('+20%');
    expect(h.perWeek).toBe('About 3 a week');
    expect(h.stats.map((s) => [s.label, s.value, s.delta?.text])).toEqual([
      ['Time training', '12h', '+20%'],
      ['Volume (kg)', '20K', '−20%'],
      ['Hard sets', '150', 'Same'],
    ]);
    const none = progressHero({ workouts: 0, seconds: 0, volumeKg: 0, hardSets: 0 }, null, 3, 'lb');
    expect(none.perWeek).toBeNull();
    expect(none.workoutsDelta).toBeNull();
    expect(periodTitle('28', 'Last 28 days')).toBe('Last 4 weeks');
    expect(periodTitle('custom', 'Jan 1 – Feb 1')).toBe('Jan 1 – Feb 1');
    expect(compactVolume(9999)).toBe((9999).toLocaleString());
  });

  it('counts records, recent ones and the latest', () => {
    const now = Date.UTC(2026, 11, 7);
    const day = 86_400_000;
    const o = recordsOverview(
      [
        { achieved_at: now - 2 * day, exercise_name: 'Bench', kind: 'e1rm' },
        { achieved_at: now - 40 * day, exercise_name: 'Bench', kind: 'weight' },
        { achieved_at: now - 5 * day, exercise_name: 'Squat', kind: 'e1rm' },
      ],
      now,
    );
    expect(o).toMatchObject({ total: 3, recent: 2, exercises: 2 });
    expect(o.latest?.exercise_name).toBe('Bench');
    expect(recordsOverview([], now)).toEqual({ total: 0, recent: 0, exercises: 0, latest: null });
  });

  it('maps every muscle to its colour group', () => {
    expect(muscleGroupOf('chest')).toBe('Chest');
    expect(muscleGroupOf('upper_back')).toBe('Back');
    expect(muscleGroupOf('rear_delts')).toBe('Shoulders');
    expect(muscleGroupOf('forearms')).toBe('Arms');
    expect(muscleGroupOf('hip_flexors')).toBe('Legs');
    expect(muscleGroupOf('obliques')).toBe('Core');
  });
});
