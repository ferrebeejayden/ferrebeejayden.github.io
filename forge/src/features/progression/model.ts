/**
 * What the progression screens and widgets show, worked out from the progression state (the
 * engine's output, computed from the user's own logs) and the Settings → Progression switches.
 * Pure (no React, no database), unit tested in tests/progressionScreens.test.ts.
 *
 * Rules:
 *   - Only numbers from the state or the rules. With nothing logged the status model is `empty`
 *     and screens show the real starting point, "Level 1 · 0 / 50 XP", with what earns the first
 *     XP (startStatus), never a sample.
 *   - Every switch wins: levels off leaves out the level and XP, attributes off the attributes,
 *     mastery off the ranks.
 *   - Ranks describe practice in Forge, not strength standards (docs/13-PROGRESSION.md §6).
 */
import { addDays, startOfWeek, type DayKey } from '@/core/dates';
import type { ProgressionPrefs } from '@/core/progression/prefs';
import { ATTRIBUTES, attributeForCategory, levelForXp, nextRank, RANK_FROM_LEVEL, RANKS, XP, XP_SOURCE_LABELS, XP_SOURCES, xpForLevel, type Attribute, type Rank, type XpSource } from '@/core/progression/rules';
import type { AttributeState, MasteryState, ProgressionState, XpEvent } from '@/core/progression/types';

/** Short attribute names where space is tight (the status window's attribute row). */
export const ATTRIBUTE_SHORT: Record<Attribute, string> = {
  strength: 'Strength',
  endurance: 'Endurance',
  consistency: 'Consistency',
  mobility: 'Mobility',
  recovery: 'Recovery',
};

/** Three-letter attribute codes for stat strips (STR, END, CON, MOB, REC); the full name goes in the label. */
export const ATTRIBUTE_ABBR: Record<Attribute, string> = { strength: 'STR', endurance: 'END', consistency: 'CON', mobility: 'MOB', recovery: 'REC' };

/** A way to earn the first XP: what to log and the XP the rules give for it. */
export interface XpStarter {
  key: 'workout' | 'steps' | 'sleep' | 'habit' | 'checkin';
  label: string;
  /** One line on what counts, from the rules (no XP in it: it shows with levels off too). */
  detail: string;
  /** Added after the detail with levels on. */
  xpNote?: string;
  xp: number;
  /** The XP is a floor (a workout also earns XP per working set, records and so on). */
  orMore: boolean;
}

const hm = (min: number) => `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;

/** What earns XP, as shown before anything has (the rules' own numbers, audit HH-9). */
export const XP_STARTERS: readonly XpStarter[] = [
  { key: 'workout', label: 'Workout', detail: `A day with ${XP.trainingDay.minSets}+ working sets or ${XP.trainingDay.minCardioMin}+ min of cardio.`, xpNote: 'Plus XP per set.', xp: XP.trainingDay.xp, orMore: true },
  { key: 'steps', label: 'Step goal', detail: `A day at your step goal (at least ${XP.steps.minSteps.toLocaleString('en-GB')} steps).`, xp: XP.steps.xp, orMore: false },
  { key: 'sleep', label: 'Sleep goal', detail: `A night within ${XP.sleep.graceMin} min of your sleep goal (counted as at least ${hm(XP.sleep.minGoalMin)}).`, xp: XP.sleep.xp, orMore: false },
  { key: 'habit', label: 'Habit', detail: 'Each habit you tick off on a day it is planned.', xpNote: `Up to ${XP.habit.maxPerDay} XP a day.`, xp: XP.habit.xp, orMore: false },
  { key: 'checkin', label: 'Check-in', detail: 'A recovery check-in, once a day.', xp: XP.checkin.xp, orMore: false },
];

/** The starter's line: what counts, and with levels on any XP limit. */
export const starterDetail = (s: XpStarter, showXp: boolean): string => (showXp && s.xpNote ? `${s.detail} ${s.xpNote}` : s.detail);

/** "40+ XP" (or more) / "5 XP", as the daily quests write it. */
export const starterXpText = (s: XpStarter): string => `${s.xp}${s.orMore ? '+' : ''} XP`;

/** The starting point the status window and level screen show before anything earns XP. */
export interface StartStatus {
  title: string;
  message: string;
  /** Level 1 at 0 XP and the XP level 2 takes (null with levels off). */
  level: { level: number; xp: number; next: number } | null;
  /** What to log first (just a workout when only exercise ranks are on). */
  starters: readonly XpStarter[];
  /** XP amounts are shown with levels on only. */
  showXp: boolean;
}

/**
 * Before anything earns XP: with levels on, the real start (Level 1, 0 of 50 XP) and what earns
 * XP; with levels off, what starts the attributes or the exercise ranks, with no XP or level;
 * with all three off (achievements only), where to switch them on.
 */
export function startStatus(prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery'>): StartStatus {
  const next = xpForLevel(2, 'overall');
  if (prefs.levels)
    return {
      title: `Level 1 · 0 / ${next} XP`,
      message: 'Everything you log earns XP toward level 2: workouts, step and sleep goals, habits and check-ins.',
      level: { level: 1, xp: 0, next },
      starters: XP_STARTERS,
      showXp: true,
    };
  if (prefs.attributes)
    return {
      title: 'Your attributes start as you log',
      message: 'Strength, endurance, consistency, mobility and recovery grow from workouts, step and sleep goals, habits and check-ins.',
      level: null,
      starters: XP_STARTERS,
      showXp: false,
    };
  if (prefs.mastery)
    return {
      title: 'Exercise ranks start with your first workout',
      message: 'Every exercise you train gets a rank from E to S, from how often you practise it.',
      level: null,
      starters: XP_STARTERS.filter((x) => x.key === 'workout'),
      showXp: false,
    };
  // Only achievements on: nothing for the status window to show.
  return {
    title: 'Level, attributes and ranks are off',
    message: 'Switch any of them on in Settings → Progression to see them here. Nothing was deleted.',
    level: null,
    starters: [],
    showXp: false,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** Something has earned XP (overall XP counts every event, whichever switches are on). */
export const hasProgress = (state: ProgressionState | null | undefined): state is ProgressionState => !!state && state.overall.xp > 0;

// ───────────────────────── Mastery ranks ─────────────────────────

export interface RankSummary {
  /** The highest rank any exercise holds. */
  rank: Rank;
  /** How many exercises hold it. */
  count: number;
  /** The exercise with the most mastery XP at that rank. */
  top: { exerciseId: string; name: string; level: number };
}

/** The highest mastery rank reached and how many exercises hold it, or null with nothing trained. */
export function rankSummary(mastery: readonly MasteryState[]): RankSummary | null {
  let best = -1;
  for (const m of mastery) best = Math.max(best, RANKS.indexOf(m.rank));
  if (best < 0) return null;
  const rank = RANKS[best];
  const at = mastery.filter((m) => m.rank === rank).sort((a, b) => b.xp - a.xp || cmp(a.name, b.name));
  return { rank, count: at.length, top: { exerciseId: at[0].exerciseId, name: at[0].name, level: at[0].level } };
}

/** Who holds the top rank: "3 exercises", or the exercise's name when only one does. */
export const rankHolders = (s: RankSummary): string => (s.count === 1 ? s.top.name : plural(s.count, 'exercise'));

/** "Rank C · 3 exercises" / "Rank B · Bench Press". */
export const rankSummaryText = (s: RankSummary): string => `Rank ${s.rank} · ${rankHolders(s)}`;

export type RankFilter = Rank | 'all';
export type AttributeFilter = Attribute | 'all';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Mastery rankings: exercises by mastery level (then XP, then name), optionally only one rank
 * and/or the exercises counting toward one attribute (by their category, as the engine does).
 */
export function masteryRankings(mastery: readonly MasteryState[], f: { rank?: RankFilter; attribute?: AttributeFilter } = {}, limit = Infinity): MasteryState[] {
  return mastery
    .filter((m) => (!f.rank || f.rank === 'all' || m.rank === f.rank) && (!f.attribute || f.attribute === 'all' || attributeForCategory(m.category) === f.attribute))
    .sort((a, b) => b.level - a.level || b.xp - a.xp || cmp(a.name, b.name) || cmp(a.exerciseId, b.exerciseId))
    .slice(0, Math.max(0, limit));
}

/** How many exercises hold each rank (every rank listed, zeros included). */
export function rankCounts(mastery: readonly MasteryState[]): Record<Rank, number> {
  const out = Object.fromEntries(RANKS.map((r) => [r, 0])) as Record<Rank, number>;
  for (const m of mastery) out[m.rank]++;
  return out;
}

export interface RankStep {
  rank: Rank;
  /** First mastery level of the rank. */
  level: number;
  /** Mastery XP it starts at. */
  xp: number;
  reached: boolean;
  current: boolean;
}

/** The rank ladder for an exercise (E 1, D 5, C 10, B 15, A 20, S 25) with where it stands. */
export function rankLadder(m: Pick<MasteryState, 'rank' | 'level'> | null): RankStep[] {
  return RANKS.map((rank) => {
    const level = RANK_FROM_LEVEL[rank];
    return { rank, level, xp: xpForLevel(level, 'mastery'), reached: !!m && m.level >= level, current: !!m && m.rank === rank };
  });
}

export interface MasteryCardModel {
  rank: Rank;
  level: number;
  /** Mastery XP into this level and what the level needs. */
  into: number;
  span: number;
  /** XP still needed for the next level. */
  toNextLevel: number;
  /** The next rank, its level and the XP still needed (null at S). */
  nextRank: { rank: Rank; level: number; xpToGo: number } | null;
  sessions: number;
  workingSets: number;
  recordDays: number;
  ladder: RankStep[];
}

/** The mastery card on an exercise's screen, or null when the exercise hasn't been trained. */
export function masteryCard(m: MasteryState | null | undefined): MasteryCardModel | null {
  if (!m) return null;
  const nr = nextRank(m.rank);
  return {
    rank: m.rank,
    level: m.level,
    into: m.xp - m.levelXp,
    span: m.nextXp - m.levelXp,
    toNextLevel: Math.max(0, m.nextXp - m.xp),
    nextRank: nr ? { rank: nr, level: RANK_FROM_LEVEL[nr], xpToGo: Math.max(0, xpForLevel(RANK_FROM_LEVEL[nr], 'mastery') - m.xp) } : null,
    sessions: m.days,
    workingSets: m.workingSets,
    recordDays: m.recordDays,
    ladder: rankLadder(m),
  };
}

// ───────────────────────── The status window ─────────────────────────

export interface StatusAttribute {
  key: Attribute;
  label: string;
  short: string;
  level: number;
  into: number;
  span: number;
  /** 0–1 through the current level. */
  progress: number;
  /** XP still needed for the next level. */
  xpToGo: number;
  last28Xp: number;
}

export interface StatusModel {
  /** Nothing to show from the logs yet: show the start (startStatus) instead. */
  empty: boolean;
  /** Overall level and progress (null with levels off or nothing logged). */
  level: { level: number; xp: number; into: number; span: number; progress: number; xpToGo: number } | null;
  /** Highest mastery rank (null with mastery off or nothing trained). */
  rank: RankSummary | null;
  /** Attributes with data, most XP first (empty with attributes off). */
  attributes: StatusAttribute[];
  /** Current weekly streak and target, for the expanded window (null with levels off). */
  streak: { weeks: number; thisWeek: number; target: number; onBreak: boolean } | null;
}

const attr = (a: AttributeState): StatusAttribute => ({
  key: a.key,
  label: a.label,
  short: ATTRIBUTE_SHORT[a.key],
  level: a.level,
  into: a.xp - a.levelXp,
  span: a.nextXp - a.levelXp,
  progress: a.toNext,
  xpToGo: Math.max(0, a.nextXp - a.xp),
  last28Xp: a.last28Xp,
});

/** Attributes with data (an attribute shows once something counted toward it), most XP first. */
export function attributesWithData(state: ProgressionState): AttributeState[] {
  return state.attributes.filter((a) => a.xp > 0).sort((a, b) => b.xp - a.xp || ATTRIBUTES.indexOf(a.key) - ATTRIBUTES.indexOf(b.key));
}

/** The status window's content for a state and the switches. */
export function statusModel(state: ProgressionState | null | undefined, prefs: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery'>): StatusModel {
  if (!hasProgress(state)) return { empty: true, level: null, rank: null, attributes: [], streak: null };
  const o = state.overall;
  const attributes = prefs.attributes ? attributesWithData(state).map(attr) : [];
  const rank = prefs.mastery ? rankSummary(state.mastery) : null;
  const level = prefs.levels ? { level: o.level, xp: o.xp, into: o.xp - o.levelXp, span: o.nextXp - o.levelXp, progress: o.toNext, xpToGo: Math.max(0, o.nextXp - o.xp) } : null;
  const s = state.streak;
  const streak = prefs.levels ? { weeks: s.weeks, thisWeek: s.thisWeek, target: s.target, onBreak: s.onBreak } : null;
  // Switches can leave nothing to show although XP exists (e.g. only mastery on, nothing trained).
  const empty = !level && !rank && !attributes.length;
  return { empty, level, rank, attributes, streak };
}

/** What a screen reader reads for the status window. */
export function statusLabel(m: StatusModel, name?: string | null, prefs?: Pick<ProgressionPrefs, 'levels' | 'attributes' | 'mastery'>): string {
  if (m.empty) return `${name ? `${name}. ` : ''}${startStatus(prefs ?? { levels: true, attributes: true, mastery: true }).title}. Opens your progression.`;
  const parts = [name || null, m.level ? `Level ${m.level.level}, ${m.level.into.toLocaleString('en-GB')} of ${m.level.span.toLocaleString('en-GB')} XP to the next level` : null];
  if (m.rank) parts.push(`highest exercise rank ${m.rank.rank}, ${plural(m.rank.count, 'exercise')}`);
  if (m.attributes.length) parts.push(m.attributes.map((a) => `${a.label} ${a.level}`).join(', '));
  return `${parts.filter(Boolean).join('. ')}. Opens your progression.`;
}

// ───────────────────────── XP by source ─────────────────────────

export interface SourceXp {
  source: XpSource;
  label: string;
  xp: number;
}

/** XP per source, most first, sources with XP only. */
export function sourcesOf(totals: Partial<Record<XpSource, number>>): SourceXp[] {
  return XP_SOURCES.map((source) => ({ source, label: XP_SOURCE_LABELS[source], xp: Math.round(totals[source] ?? 0) }))
    .filter((s) => s.xp > 0)
    .sort((a, b) => b.xp - a.xp || XP_SOURCES.indexOf(a.source) - XP_SOURCES.indexOf(b.source));
}

/** XP per source from events dated `from` to `to` (inclusive). */
export function xpBySource(events: readonly XpEvent[], from: DayKey, to: DayKey): SourceXp[] {
  const totals: Partial<Record<XpSource, number>> = {};
  for (const e of events) if (e.day >= from && e.day <= to) totals[e.source] = (totals[e.source] ?? 0) + e.xp;
  return sourcesOf(totals);
}

export interface XpWindow {
  key: 'week' | 'last4' | 'all';
  label: string;
  from: DayKey | null;
  total: number;
  sources: SourceXp[];
}

const sum = (xs: readonly SourceXp[]) => xs.reduce((n, s) => n + s.xp, 0);

/**
 * XP by source for this week (from the week start), the last 4 weeks (28 days to today) and all
 * time. All time comes from the state; the windows need its events.
 */
export function xpWindows(state: ProgressionState, events: readonly XpEvent[] | null | undefined, today: DayKey, weekStart = 0): XpWindow[] {
  const week = startOfWeek(today, weekStart);
  const last4 = addDays(today, -27);
  const ev = events ?? [];
  const w = xpBySource(ev, week, today);
  const l = xpBySource(ev, last4, today);
  const a = sourcesOf(state.bySource);
  return [
    { key: 'week', label: 'This week', from: week, total: sum(w), sources: w },
    { key: 'last4', label: 'Last 4 weeks', from: last4, total: sum(l), sources: l },
    { key: 'all', label: 'All time', from: null, total: sum(a), sources: a },
  ];
}

// ───────────────────────── Attributes ─────────────────────────

export interface AttributeHistoryPoint {
  /** First day of the week. */
  week: DayKey;
  /** XP that week. */
  xp: number;
  /** Total attribute XP at the end of the week. */
  total: number;
  /** Attribute level at the end of the week. */
  level: number;
}

/**
 * An attribute's last 26 weeks from the state: XP each week, the running total and the level
 * at the end of each week. The total before the window is what the weeks don't account for.
 */
export function attributeHistory(a: Pick<AttributeState, 'xp' | 'weekly'>): AttributeHistoryPoint[] {
  const inWindow = a.weekly.reduce((n, w) => n + w.xp, 0);
  let total = Math.max(0, a.xp - inWindow);
  return a.weekly.map((w) => {
    total += w.xp;
    return { week: w.week, xp: w.xp, total, level: levelForXp(total, 'attribute') };
  });
}

/** Whether a history has anything to draw (some XP in the window). */
export const historyHasData = (h: readonly AttributeHistoryPoint[]) => h.some((p) => p.xp > 0);

export interface DayGain {
  day: DayKey;
  total: number;
  sources: SourceXp[];
}

/** An attribute's XP in the last `days` days (default 28), per day, newest first, grouped by source. */
export function recentAttributeGains(events: readonly XpEvent[] | null | undefined, key: Attribute, today: DayKey, days = 28): DayGain[] {
  const from = addDays(today, -(days - 1));
  const byDay = new Map<DayKey, Partial<Record<XpSource, number>>>();
  for (const e of events ?? []) {
    if (e.attribute !== key || e.day < from || e.day > today) continue;
    const d = byDay.get(e.day) ?? {};
    d[e.source] = (d[e.source] ?? 0) + e.xp;
    byDay.set(e.day, d);
  }
  return [...byDay.entries()]
    .sort((a, b) => cmp(b[0], a[0]))
    .map(([day, totals]) => {
      const sources = sourcesOf(totals);
      return { day, total: sum(sources), sources };
    });
}

/** Attribute levels worth marking: every fifth level. */
export const ATTRIBUTE_MILESTONE_STEP = 5;

export interface AttributeMilestone {
  level: number;
  /** Attribute XP the level starts at. */
  xp: number;
  reached: boolean;
  /** XP still needed (0 once reached). */
  xpToGo: number;
}

/**
 * An attribute's milestones: the last `passed` it reached (every fifth level) and the next
 * `upcoming`, with the XP each still needs.
 */
export function attributeMilestones(a: Pick<AttributeState, 'level' | 'xp'>, upcoming = 2, passed = 2): AttributeMilestone[] {
  const S = ATTRIBUTE_MILESTONE_STEP;
  const done: AttributeMilestone[] = [];
  for (let lv = S; lv <= a.level; lv += S) done.push({ level: lv, xp: xpForLevel(lv, 'attribute'), reached: true, xpToGo: 0 });
  const next: AttributeMilestone[] = [];
  for (let lv = (Math.floor(a.level / S) + 1) * S, i = 0; i < upcoming; lv += S, i++) {
    const xp = xpForLevel(lv, 'attribute');
    next.push({ level: lv, xp, reached: false, xpToGo: Math.max(0, xp - a.xp) });
  }
  return [...done.slice(-passed), ...next];
}

/**
 * Whether an achievement may be shown with these switches: level achievements reveal the level,
 * rank achievements the mastery ranks, so they follow those switches too.
 */
export function achievementAllowed(category: string, prefs: Pick<ProgressionPrefs, 'levels' | 'mastery'>): boolean {
  if (category === 'level') return prefs.levels;
  if (category === 'mastery') return prefs.mastery;
  return true;
}

/** Achievement categories that belong with each attribute (shown with its milestones). */
export const ATTRIBUTE_ACHIEVEMENT_CATEGORIES: Record<Attribute, readonly string[]> = {
  strength: ['records'],
  endurance: ['endurance'],
  consistency: ['consistency', 'workouts'],
  mobility: ['mobility'],
  recovery: ['recovery'],
};

// ───────────────────────── Muscle activity by group ─────────────────────────

export interface GroupActivity {
  group: string;
  /** Effective sets this week of the group's most-trained muscle. */
  thisWeek: number;
  /** Effective sets a week, 4-week average, of the group's most-trained muscle on average. */
  weeklyAvg: number;
  /** The muscle the average comes from (label), or null with nothing logged. */
  muscle: string | null;
}

/**
 * Sets per muscle group from the per-muscle overview. A set counts for every muscle it trains, so
 * adding a group's muscles would count one squat for quads and again for glutes: each group shows
 * its busiest muscle instead (this week and the 4-week average each take their own busiest).
 */
export function muscleGroupActivity<M extends string>(overview: ReadonlyMap<M, { thisWeek: number; weeklyAvg: number }>, groups: Record<string, readonly M[]>, labels: Record<M, string>): GroupActivity[] {
  return Object.entries(groups).map(([group, muscles]) => {
    let thisWeek = 0;
    let weeklyAvg = 0;
    let muscle: string | null = null;
    for (const m of muscles) {
      const s = overview.get(m);
      if (!s) continue;
      thisWeek = Math.max(thisWeek, s.thisWeek);
      if (s.weeklyAvg > weeklyAvg) {
        weeklyAvg = s.weeklyAvg;
        muscle = labels[m];
      }
    }
    return { group, thisWeek, weeklyAvg, muscle };
  });
}

/** "+2", "−1.5", "same" for this week against the average (sets, one decimal at most). */
export function setsDelta(thisWeek: number, avg: number): { text: string; tone: 'up' | 'down' | 'neutral' } {
  const d = Math.round((thisWeek - avg) * 2) / 2;
  if (Math.abs(d) < 0.5) return { text: 'about the same', tone: 'neutral' };
  const n = Math.abs(d);
  return { text: `${d > 0 ? '+' : '−'}${Number.isInteger(n) ? n : n.toFixed(1)}`, tone: d > 0 ? 'up' : 'down' };
}
