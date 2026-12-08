/**
 * Achievements on screen (Forge 1.4): the collection model (grouping, recent, pinned, unseen,
 * honest progress text, the compact strip), the original badge art (a glyph for every icon, a
 * distinct frame per tier, readable colours in every look), the achievement share card, and the
 * workout share card's opt-in progression lines.
 */
import { describe, expect, it } from 'vitest';

import { ACHIEVEMENTS, achievementById, type Achievement, type AchievementIcon, type AchievementTier } from '@/core/progression/achievements';
import { achievementCardContent, achievementCardSvg, achievementCardText, achievementFilename } from '@/features/achievements/shareCard';
import {
  CATEGORY_ORDER,
  earnedCount,
  entryA11y,
  groupByCategory,
  hasProgressBar,
  pinnedEntries,
  progressShare,
  progressText,
  recentlyEarned,
  stripEntries,
  tierText,
  unseenIds,
  type BoardEntry,
  type EarnedRecord,
} from '@/features/achievements/model';
import { DEFAULT_SHARE_OPTIONS, shareCardContent, shareCardSvg, shareCardText, shareProgressionLines, type ShareSource } from '@/features/summary/shareCard';
import { contrastRatio } from '@/ui/color';
import { glassComposites } from '@/ui/panels';
import { ACHIEVEMENT_GLYPHS, achievementBadgeColors, achievementBadgeSvg, TIER_SHAPES, tierFrame } from '@/ui/progression/achievementArt';
import { ACCENTS, DEFAULT_APPEARANCE, palette, resolvePalette, SYSTEM_STYLE, THEME_IDS, type AccentChoice, type AccentKey, type Palette } from '@/ui/tokens';

const A = (id: string) => achievementById(id)!;
const rec = (id: string, earnedOn: string, o: Partial<EarnedRecord> = {}): EarnedRecord => ({ id, earnedOn, earnedAt: 1, detail: null, seenAt: 1, pinnedAt: null, ...o });
const entry = (a: Achievement, earned: EarnedRecord | null = null, value = 0): BoardEntry => ({ achievement: a, earned, progress: earned ? { value: a.target, target: a.target } : { value, target: a.target } });
const byIcon = (icon: AchievementIcon, minTarget = 2) => ACHIEVEMENTS.find((a) => a.icon === icon && a.target >= minTarget)!;

// ───────────────────────── Collection model ─────────────────────────

describe('achievements collection model', () => {
  const board = ACHIEVEMENTS.map((a) => entry(a));

  it('groups the whole catalogue by category in the collection order, keeping the catalogue order inside', () => {
    const groups = groupByCategory(board);
    expect(groups.map((g) => g.category)).toEqual(CATEGORY_ORDER.filter((c) => ACHIEVEMENTS.some((a) => a.category === c)));
    expect(groups.flatMap((g) => g.entries).length).toBe(ACHIEVEMENTS.length);
    for (const g of groups) {
      const ids = g.entries.map((e) => e.achievement.id);
      expect(ids).toEqual(ACHIEVEMENTS.filter((a) => a.category === g.category).map((a) => a.id));
      expect(g.label.length).toBeGreaterThan(0);
      expect(g.earned).toBe(0);
    }
  });

  it('counts earned per category, leaves out empty categories', () => {
    const first = A('workouts_1');
    const groups = groupByCategory([entry(first, rec(first.id, '2026-12-01'))]);
    expect(groups).toEqual([expect.objectContaining({ category: first.category, earned: 1 })]);
    expect(earnedCount([entry(first, rec(first.id, '2026-12-01')), entry(A(ACHIEVEMENTS[1].id))])).toBe(1);
  });

  it('recently earned: newest day first, then the one noticed last; capped', () => {
    const [a, b, c, d] = ACHIEVEMENTS;
    const list = [entry(a, rec(a.id, '2026-11-01', { earnedAt: 5 })), entry(b, rec(b.id, '2026-12-01', { earnedAt: 1 })), entry(c, rec(c.id, '2026-12-01', { earnedAt: 9 })), entry(d)];
    expect(recentlyEarned(list).map((e) => e.achievement.id)).toEqual([c.id, b.id, a.id]);
    expect(recentlyEarned(list, 2).map((e) => e.achievement.id)).toEqual([c.id, b.id]);
    expect(recentlyEarned(list, 0)).toEqual([]);
  });

  it('pinned in the order they were pinned; unseen ids are the earned ones never shown', () => {
    const [a, b, c] = ACHIEVEMENTS;
    const list = [entry(a, rec(a.id, '2026-11-01', { pinnedAt: 30 })), entry(b, rec(b.id, '2026-11-02', { pinnedAt: 10, seenAt: null })), entry(c, rec(c.id, '2026-11-03', { seenAt: null }))];
    expect(pinnedEntries(list).map((e) => e.achievement.id)).toEqual([b.id, a.id]);
    expect(unseenIds(list)).toEqual([b.id, c.id]);
  });

  it('the compact strip: pinned first when any, else the most recent', () => {
    const [a, b, c] = ACHIEVEMENTS;
    const pinned = [entry(a, rec(a.id, '2026-11-01')), entry(b, rec(b.id, '2026-11-05', { pinnedAt: 3 })), entry(c, rec(c.id, '2026-12-01'))];
    expect(stripEntries(pinned, 'auto', 3).map((e) => e.achievement.id)).toEqual([b.id]);
    expect(stripEntries(pinned, 'recent', 2).map((e) => e.achievement.id)).toEqual([c.id, b.id]);
    expect(stripEntries(pinned, 'pinned', 3).map((e) => e.achievement.id)).toEqual([b.id]);
    const none = pinned.map((e) => ({ ...e, earned: e.earned && { ...e.earned, pinnedAt: null } }));
    expect(stripEntries(none, 'auto', 3).map((e) => e.achievement.id)).toEqual([c.id, b.id, a.id]);
    expect(stripEntries(none, 'pinned', 3)).toEqual([]);
    expect(stripEntries(ACHIEVEMENTS.map((x) => entry(x)), 'auto', 3)).toEqual([]);
  });

  it('progress is the engine count, never rounded up, in plain words', () => {
    const workouts = ACHIEVEMENTS.find((a) => a.icon === 'workout' && a.target === 10) ?? byIcon('workout');
    expect(progressText(entry(workouts, null, 7))).toBe(`7 of ${workouts.target} workouts`);
    expect(progressShare({ value: 7, target: 10 })).toBeCloseTo(0.7);
    expect(progressShare({ value: 12, target: 10 })).toBe(1);
    expect(progressShare({ value: 0, target: 0 })).toBe(0);
    const level = byIcon('level');
    expect(progressText(entry(level, null, 3))).toBe(`Level 3 of ${level.target}`);
    const rank = byIcon('rank');
    expect(progressText(entry(rank, null, 4))).toBe(`Best mastery level 4 of ${rank.target}`);
    const one = ACHIEVEMENTS.find((a) => a.target <= 1)!;
    expect(hasProgressBar(one)).toBe(false);
    expect(progressText(entry(one))).toBe('Not yet');
    expect(progressText(entry(workouts, rec(workouts.id, '2026-12-08')))).toBe('Earned Dec 8, 2026');
  });

  it('every catalogue entry gets readable progress text, a tier line and a screen-reader label', () => {
    for (const a of ACHIEVEMENTS) {
      const e = entry(a, null, Math.max(0, a.target - 1));
      expect(progressText(e)).not.toMatch(/undefined|NaN/);
      expect(tierText(a.tier)).toMatch(new RegExp(`^Tier ${a.tier} of 5 · \\w`));
      expect(entryA11y(e)).toContain(a.title);
    }
    const a = ACHIEVEMENTS[0];
    expect(entryA11y(entry(a, rec(a.id, '2026-12-01', { pinnedAt: 1 })))).toMatch(/pinned$/);
  });
});

// ───────────────────────── Badge art ─────────────────────────

const ICONS: AchievementIcon[] = ['workout', 'record', 'streak', 'target', 'plan', 'rank', 'level', 'cardio', 'mobility', 'checkin', 'sleep', 'rest', 'groups', 'comeback'];
const TIERS: AchievementTier[] = [1, 2, 3, 4, 5];

describe('achievement badge art', () => {
  it('every icon the catalogue uses has its own glyph drawn on the 24 grid', () => {
    for (const a of ACHIEVEMENTS) expect(ACHIEVEMENT_GLYPHS[a.icon]?.length).toBeGreaterThan(0);
    const drawn = ICONS.map((i) => ACHIEVEMENT_GLYPHS[i].map((p) => p.d).join('|'));
    expect(new Set(drawn).size).toBe(ICONS.length);
    for (const i of ICONS)
      for (const p of ACHIEVEMENT_GLYPHS[i]) {
        expect(p.d).toMatch(/^M/);
        const nums = (p.d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
        expect(nums.every((n) => Number.isFinite(n))).toBe(true);
      }
  });

  it('each tier has a distinct outline, so a tier never relies on colour alone', () => {
    const outlines = TIERS.map((t) => `${tierFrame(t).outer}#${tierFrame(t).inner ?? ''}`);
    expect(new Set(outlines).size).toBe(5);
    expect(new Set(Object.values(TIER_SHAPES)).size).toBe(5);
    expect(tierFrame(1).inner).toBeNull();
  });

  it('badge outlines and glyphs are at least 3:1 in every look, earned and locked, on solid and glass panels', () => {
    const looks: { name: string; c: Palette }[] = [];
    const accents: AccentChoice[] = ['theme', ...(Object.keys(ACCENTS) as AccentKey[])];
    for (const mode of THEME_IDS) for (const accent of accents) looks.push({ name: `${mode}/${accent}`, c: palette(mode, accent) });
    for (const mode of ['dark', 'light', 'oled'] as const) {
      const { c } = resolvePalette({ pref: 'custom', accent: 'custom', customAccent: '#FF3366', appearance: { ...DEFAULT_APPEARANCE, ...SYSTEM_STYLE, mode } });
      looks.push({ name: `system ${mode}`, c });
    }
    const fails: string[] = [];
    for (const { name, c } of looks)
      for (const tier of TIERS)
        for (const earned of [true, false]) {
          const b = achievementBadgeColors(c, tier, earned);
          const label = `${name} tier ${tier} ${earned ? 'earned' : 'locked'}`;
          if (contrastRatio(b.ink, b.fill) < 3) fails.push(`${label} glyph ${b.ink} on ${b.fill}: ${contrastRatio(b.ink, b.fill).toFixed(2)}`);
          for (const bg of [c.surface, ...glassComposites(c)]) if (contrastRatio(b.stroke, bg) < 3) fails.push(`${label} outline ${b.stroke} on ${bg}: ${contrastRatio(b.stroke, bg).toFixed(2)}`);
        }
    expect(fails).toEqual([]);
  });

  it('earned badges are tinted by tier; locked ones are neutral', () => {
    const c = palette('graphite', 'theme');
    const earned = TIERS.map((t) => achievementBadgeColors(c, t, true).stroke);
    expect(new Set(earned).size).toBe(5);
    const locked = TIERS.map((t) => achievementBadgeColors(c, t, false));
    expect(new Set(locked.map((l) => l.stroke)).size).toBe(1);
    expect(locked[0].fill).toBe(c.surface2);
  });

  it('the SVG badge uses the same frame and glyph as the app', () => {
    const colors = { fill: '#111111', stroke: '#22AA88', ink: '#EEEEEE', sheen: '#FFFFFF' };
    const svg = achievementBadgeSvg('record', 3, colors, { x: 10, y: 20, size: 128 });
    expect(svg).toContain(tierFrame(3).outer);
    expect(svg).toContain(ACHIEVEMENT_GLYPHS.record[0].d);
    expect(svg).toContain('translate(10 20) scale(2)');
    expect(svg).toContain('stroke="#EEEEEE"');
  });
});

// ───────────────────────── Share cards ─────────────────────────

const CARD_COLORS = { bg: '#000000', surface: '#111111', border: '#222222', text: '#FFFFFF', textMuted: '#999999', accent: '#FF6600', badge: { fill: '#111111', stroke: '#22AA88', ink: '#EEEEEE', sheen: '#FFFFFF' } };
/** Words that would mean health, body, food or photo data had leaked onto a card. */
const PRIVATE = /weight|kg\b|lb\b|calorie|kcal|protein|nutrition|food|meal|sleep score|heart rate|photo|body ?fat|bmi/i;

describe('achievement share card', () => {
  it('shows the badge, title, tier, what it took and the day, and nothing else', () => {
    const a = A('workouts_1');
    const content = achievementCardContent(a, '2026-12-08');
    expect(content).toMatchObject({ title: a.title, description: a.description, tierLine: tierText(a.tier), earnedLine: 'Earned December 8, 2026' });
    const svg = achievementCardSvg(content, CARD_COLORS);
    expect(svg).toMatch(/^<svg [^>]*width="1080" height="1350"/);
    expect(svg).toContain(tierFrame(a.tier).outer);
    expect(svg).toContain('Earned with Forge');
    const text = achievementCardText(content);
    expect(text).toContain(a.title);
    expect(text.endsWith('Earned with Forge')).toBe(true);
  });

  it('no catalogue entry puts health, body, food or photo words on the card', () => {
    for (const a of ACHIEVEMENTS) {
      const c = achievementCardContent(a, '2026-12-08');
      // Sleep-goal achievements say "nights", never a sleep measurement.
      expect(`${c.title} ${c.description}`).not.toMatch(PRIVATE);
    }
  });

  it('escapes text and names the file from the title', () => {
    const svg = achievementCardSvg({ ...achievementCardContent(A('workouts_1'), '2026-12-08'), title: 'Lift <& "go">' }, CARD_COLORS);
    expect(svg).toContain('Lift &lt;&amp; &quot;go&quot;&gt;');
    expect(achievementFilename('First workout!')).toBe('forge-achievement-first-workout.png');
    expect(achievementFilename('***')).toBe('forge-achievement-achievement.png');
  });
});

describe('workout share card: include progression', () => {
  const source: ShareSource = {
    name: 'Push day',
    date: '2026-11-06',
    startedAt: new Date(2026, 10, 6, 6, 45).getTime(),
    durationSec: 3600,
    volumeKg: 5000,
    unit: 'kg',
    workingSets: 16,
    prs: [],
    exercises: [{ name: 'Bench press', detail: '100 kg × 5, 5, 5' }],
    muscleFills: {},
    muscleGroups: [],
    bodyweightKg: 83.4,
    notes: null,
    gymName: null,
    progression: { level: 7, xpGained: 1133, rankUps: [{ exercise: 'Bench press', from: 'D', to: 'C' }] },
  };
  const colors = { bg: '#000000', surface: '#111111', border: '#222222', text: '#ffffff', textMuted: '#999999', accent: '#ff6600', gold: '#ffcc00', muscleBase: '#333333', muscleBody: '#222222' };

  it('is off by default: nothing about progression on the card or in the text', () => {
    expect(DEFAULT_SHARE_OPTIONS.progression).toBe(false);
    const c = shareCardContent(source);
    expect(c.progression).toBeNull();
    expect(shareCardText(c)).not.toContain('XP');
    expect(shareCardSvg(c, colors)).not.toContain('XP');
  });

  it('when switched on: level, XP gained and rank-ups', () => {
    const c = shareCardContent(source, { ...DEFAULT_SHARE_OPTIONS, progression: true });
    expect(c.progression).toEqual({ line: 'Level 7 · +1,133 XP', rankUps: ['Bench press: rank D → C'] });
    const text = shareCardText(c);
    expect(text).toContain('Level 7 · +1,133 XP');
    expect(text).toContain('Bench press: rank D → C');
    const svg = shareCardSvg(c, colors);
    expect(svg).toContain('Level 7 · +1,133 XP');
    expect(svg).toContain('rank D → C');
    // Still no body weight: progression never brings private details with it.
    expect(text).not.toContain('83.4');
  });

  it('leaves out what the switches hid and says nothing when there is nothing', () => {
    expect(shareProgressionLines(null)).toBeNull();
    expect(shareProgressionLines({ level: null, xpGained: null, rankUps: [] })).toBeNull();
    expect(shareProgressionLines({ level: 3, xpGained: 0, rankUps: [] })).toEqual({ line: 'Level 3', rankUps: [] });
    expect(shareProgressionLines({ level: null, xpGained: null, rankUps: [{ exercise: 'Squat', from: 'E', to: 'D' }] })).toEqual({ line: '', rankUps: ['Squat: rank E → D'] });
    const c = shareCardContent({ ...source, progression: null }, { ...DEFAULT_SHARE_OPTIONS, progression: true });
    expect(c.progression).toBeNull();
  });
});
