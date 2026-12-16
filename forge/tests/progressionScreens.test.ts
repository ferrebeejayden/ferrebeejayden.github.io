/**
 * What the status window, the progression and attribute screens, the mastery card and the
 * progression widgets show (src/features/progression/model.ts): only numbers from the engine's
 * state, an honest empty state before anything is logged, every switch respected, mastery
 * rankings sorted and filtered, XP by source per window, an attribute's history and milestones.
 */
import { describe, expect, it } from 'vitest';

import { addDays } from '@/core/dates';
import { computeProgression, emptyProgressionData } from '@/core/progression/engine';
import { DEFAULT_PROGRESSION_PREFS } from '@/core/progression/prefs';
import { levelForXp, levelProgress, nextRank, RANK_FROM_LEVEL, rankForLevel, XP, xpForLevel } from '@/core/progression/rules';
import type { MasteryState, ProgressionData, ProgressionSession } from '@/core/progression/types';
import { MUSCLE_GROUPS, MUSCLE_LABELS, type MuscleId } from '@/core/types';
import {
  achievementAllowed,
  attributeHistory,
  attributeMilestones,
  attributesWithData,
  hasProgress,
  historyHasData,
  masteryCard,
  masteryRankings,
  muscleGroupActivity,
  rankCounts,
  rankHolders,
  rankLadder,
  rankSummary,
  rankSummaryText,
  recentAttributeGains,
  setsDelta,
  sourcesOf,
  startStatus,
  starterDetail,
  starterXpText,
  statusLabel,
  statusModel,
  XP_STARTERS,
  xpBySource,
  xpWindows,
} from '@/features/progression/model';

const TODAY = '2026-12-08';
const prefs = DEFAULT_PROGRESSION_PREFS;

function session(id: string, date: string, exercises: [string, string, number][]): ProgressionSession {
  const startedAt = Date.parse(`${date}T18:00:00Z`);
  return {
    id,
    date,
    startedAt,
    durationSec: 3600,
    planned: false,
    exercises: exercises.map(([exerciseId, category, sets], i) => ({
      exerciseId,
      name: exerciseId.replace(/_/g, ' '),
      category,
      bucket: '',
      score: null,
      sets: Array.from({ length: sets }, (_, k) => ({ at: startedAt + (i * 10 + k) * 60_000, weightKg: 60, reps: 8, durationSec: null, distanceM: null })),
    })),
  };
}

const data = (sessions: ProgressionSession[]): ProgressionData => ({ ...emptyProgressionData(TODAY), sessions });

/** Twelve weeks of training: squats and bench twice a week, stretching once, a run now and then. */
const sessions: ProgressionSession[] = [];
for (let w = 0; w < 12; w++) {
  const mon = addDays('2026-09-14', w * 7);
  sessions.push(
    session(`a${w}`, mon, [
      ['back_squat', 'strength', 4],
      ['hip_stretch', 'mobility', 2],
    ]),
  );
  sessions.push(session(`b${w}`, addDays(mon, 3), [['bench_press', 'strength', 5]]));
  if (w % 3 === 0) sessions.push(session(`c${w}`, addDays(mon, 5), [['rower_intervals', 'cardio', 6]]));
}
const trained = computeProgression(data(sessions), { events: true });
const empty = computeProgression(emptyProgressionData(TODAY), { events: true });

function m(exerciseId: string, xp: number, category: string | null = 'strength', name = exerciseId): MasteryState {
  const lp = levelProgress(xp, 'mastery');
  const rank = rankForLevel(lp.level);
  const nr = nextRank(rank);
  return {
    ...lp,
    exerciseId,
    name,
    category,
    rank,
    next: nr ? { rank: nr, xp: xpForLevel(RANK_FROM_LEVEL[nr], 'mastery') } : null,
    days: 3,
    workingSets: 12,
    recordDays: 1,
    firstDate: '2026-10-01',
    lastDate: '2026-12-01',
  };
}

describe('the status window model', () => {
  // 1.6 (audit HH-9): before anything earns XP the window shows the real start, Level 1 at
  // 0 of 50 XP, and what earns XP (it used to say "Log a workout to start your level" and show
  // no level at all). Still no sample numbers: only the start and the rules' own XP.
  it('is empty before anything earns XP, and shows the real start: Level 1, 0 of 50 XP', () => {
    for (const s of [null, undefined, empty]) {
      const model = statusModel(s, prefs);
      expect(model).toEqual({ empty: true, level: null, rank: null, attributes: [], streak: null });
    }
    expect(hasProgress(empty)).toBe(false);
    const start = startStatus(prefs);
    expect(start.title).toBe('Level 1 · 0 / 50 XP');
    expect(start.level).toEqual({ level: 1, xp: 0, next: xpForLevel(2, 'overall') });
    expect(xpForLevel(2, 'overall')).toBe(50);
    expect(statusLabel(statusModel(empty, prefs), 'Sam', prefs)).toBe('Sam. Level 1 · 0 / 50 XP. Opens your progression.');
  });

  it('says what earns XP with the rules’ own numbers: workouts, step and sleep goals, habits, check-ins', () => {
    expect(XP_STARTERS.map((x) => x.key)).toEqual(['workout', 'steps', 'sleep', 'habit', 'checkin']);
    const xp = Object.fromEntries(XP_STARTERS.map((x) => [x.key, x.xp]));
    expect(xp).toEqual({ workout: XP.trainingDay.xp, steps: XP.steps.xp, sleep: XP.sleep.xp, habit: XP.habit.xp, checkin: XP.checkin.xp });
    expect(starterXpText(XP_STARTERS[0]!)).toBe(`${XP.trainingDay.xp}+ XP`);
    expect(starterXpText(XP_STARTERS[1]!)).toBe(`${XP.steps.xp} XP`);
    expect(XP_STARTERS.find((x) => x.key === 'steps')!.detail).toContain('5,000');
    expect(XP_STARTERS.find((x) => x.key === 'sleep')!.detail).toContain('7 h');
    // With levels off the lines never mention XP.
    for (const x of XP_STARTERS) expect(starterDetail(x, false)).not.toMatch(/XP/);
    expect(starterDetail(XP_STARTERS.find((x) => x.key === 'habit')!, true)).toContain(`${XP.habit.maxPerDay} XP a day`);
  });

  it('the start follows the switches: no level or XP with levels off', () => {
    const noLevels = startStatus({ ...prefs, levels: false });
    expect(noLevels.level).toBeNull();
    expect(noLevels.showXp).toBe(false);
    expect(noLevels.title).not.toMatch(/Level|XP/);
    expect(noLevels.starters.length).toBe(XP_STARTERS.length);
    const ranksOnly = startStatus({ ...prefs, levels: false, attributes: false });
    expect(ranksOnly.starters.map((x) => x.key)).toEqual(['workout']);
    expect(ranksOnly.title).not.toMatch(/Level|XP/);
    const none = startStatus({ ...prefs, levels: false, attributes: false, mastery: false });
    expect(none.starters).toEqual([]);
    expect(none.level).toBeNull();
    expect(statusLabel(statusModel(empty, { ...prefs, levels: false }), null, { ...prefs, levels: false })).not.toContain('Level 1');
  });

  it('shows the engine’s level, highest rank and attributes with XP, most first', () => {
    const model = statusModel(trained, prefs);
    expect(model.empty).toBe(false);
    const o = trained.overall;
    expect(model.level).toEqual({ level: o.level, xp: o.xp, into: o.xp - o.levelXp, span: o.nextXp - o.levelXp, progress: o.toNext, xpToGo: o.nextXp - o.xp });
    expect(model.level!.level).toBeGreaterThan(1);
    expect(model.rank).toEqual(rankSummary(trained.mastery));
    expect(model.attributes.map((a) => a.key)).toEqual(attributesWithData(trained).map((a) => a.key));
    const xps = model.attributes.map((a) => trained.attributes.find((x) => x.key === a.key)!.xp);
    expect([...xps].sort((a, b) => b - a)).toEqual(xps);
    // Only attributes something counted toward.
    for (const a of model.attributes) expect(trained.attributes.find((x) => x.key === a.key)!.xp).toBeGreaterThan(0);
    for (const a of model.attributes) expect(a.xpToGo).toBe(trained.attributes.find((x) => x.key === a.key)!.nextXp - trained.attributes.find((x) => x.key === a.key)!.xp);
    expect(model.streak).toEqual({ weeks: trained.streak.weeks, thisWeek: trained.streak.thisWeek, target: trained.streak.target, onBreak: trained.streak.onBreak });
    const label = statusLabel(model, 'Sam');
    expect(label).toContain(`Level ${o.level}`);
    expect(label).toContain(`highest exercise rank ${model.rank!.rank}`);
  });

  it('follows each switch, and is empty when the switches leave nothing to show', () => {
    expect(statusModel(trained, { ...prefs, levels: false }).level).toBeNull();
    expect(statusModel(trained, { ...prefs, levels: false }).streak).toBeNull();
    expect(statusModel(trained, { ...prefs, attributes: false }).attributes).toEqual([]);
    expect(statusModel(trained, { ...prefs, mastery: false }).rank).toBeNull();
    expect(statusModel(trained, { ...prefs, levels: false, attributes: false, mastery: false }).empty).toBe(true);
    expect(statusLabel(statusModel(trained, { ...prefs, levels: false, mastery: false }), null)).not.toContain('Level');
  });
});

describe('mastery ranks', () => {
  const list = [m('squat', 2000, 'strength', 'Back Squat'), m('bench', 2000, 'strength', 'Bench Press'), m('row', 400, 'cardio', 'Rower'), m('curl', 30, 'strength', 'Curl'), m('stretch', 700, 'mobility', 'Hip Stretch')];

  it('summarises the highest rank and who holds it', () => {
    const s = rankSummary(list)!;
    expect(s.rank).toBe(rankForLevel(levelForXp(2000, 'mastery')));
    expect(s.count).toBe(2);
    expect(rankHolders(s)).toBe('2 exercises');
    expect(rankSummaryText(s)).toBe(`Rank ${s.rank} · 2 exercises`);
    expect(rankHolders(rankSummary([list[2]])!)).toBe('Rower');
    expect(rankSummary([])).toBeNull();
  });

  it('ranks by level, then XP, then name; filters by rank and attribute; limits', () => {
    // Back Squat and Bench Press tie on XP: by name.
    expect(masteryRankings(list).map((x) => x.exerciseId)).toEqual(['squat', 'bench', 'stretch', 'row', 'curl']);
    expect(masteryRankings(list, { attribute: 'endurance' }).map((x) => x.exerciseId)).toEqual(['row']);
    expect(masteryRankings(list, { attribute: 'mobility' }).map((x) => x.exerciseId)).toEqual(['stretch']);
    expect(masteryRankings(list, { attribute: 'strength' }).map((x) => x.exerciseId)).toEqual(['squat', 'bench', 'curl']);
    expect(masteryRankings(list, { rank: 'E' }).map((x) => x.exerciseId)).toEqual(['curl']);
    expect(masteryRankings(list, { rank: 'S' })).toEqual([]);
    expect(masteryRankings(list, { rank: 'all', attribute: 'all' }, 2).map((x) => x.exerciseId)).toEqual(['squat', 'bench']);
    // Doesn't reorder the input.
    expect(list[0].exerciseId).toBe('squat');
    const counts = rankCounts(list);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(list.length);
    expect(counts.E).toBe(1);
  });

  it('the ladder marks reached ranks and the current one', () => {
    const none = rankLadder(null);
    expect(none.map((s) => [s.rank, s.level])).toEqual([
      ['E', 1],
      ['D', 5],
      ['C', 10],
      ['B', 15],
      ['A', 20],
      ['S', 25],
    ]);
    expect(none.some((s) => s.reached || s.current)).toBe(false);
    const at12 = rankLadder({ rank: 'C', level: 12 });
    expect(at12.filter((s) => s.reached).map((s) => s.rank)).toEqual(['E', 'D', 'C']);
    expect(at12.filter((s) => s.current).map((s) => s.rank)).toEqual(['C']);
    expect(at12[3].xp).toBe(xpForLevel(15, 'mastery'));
  });

  it('the mastery card shows the exercise’s own numbers, or nothing before it is trained', () => {
    expect(masteryCard(null)).toBeNull();
    const x = m('squat', 700);
    const card = masteryCard(x)!;
    expect(card).toMatchObject({ rank: x.rank, level: x.level, into: x.xp - x.levelXp, span: x.nextXp - x.levelXp, toNextLevel: x.nextXp - x.xp, sessions: 3, workingSets: 12, recordDays: 1 });
    expect(card.nextRank).toEqual({ rank: nextRank(x.rank), level: RANK_FROM_LEVEL[nextRank(x.rank)!], xpToGo: xpForLevel(RANK_FROM_LEVEL[nextRank(x.rank)!], 'mastery') - x.xp });
    expect(masteryCard(m('top', xpForLevel(26, 'mastery')))!.nextRank).toBeNull();
    // From the real engine, for every kind of exercise trained.
    for (const t of trained.mastery) expect(masteryCard(t)!.sessions).toBe(t.days);
    expect(new Set(trained.mastery.map((t) => t.category))).toEqual(new Set(['strength', 'mobility', 'cardio']));
  });
});

describe('XP by source', () => {
  it('all time matches the state; this week and the last 4 weeks come from the events', () => {
    const [week, last4, all] = xpWindows(trained, trained.events, TODAY);
    expect([week.key, last4.key, all.key]).toEqual(['week', 'last4', 'all']);
    expect(all.total).toBe(Object.values(trained.bySource).reduce((a, b) => a + Math.round(b), 0));
    expect(all.total).toBe(trained.overall.xp);
    expect(last4.from).toBe(addDays(TODAY, -27));
    expect(last4.total).toBe(Math.round(trained.events!.filter((e) => e.day >= addDays(TODAY, -27)).reduce((a, e) => a + e.xp, 0)));
    expect(week.total).toBeLessThanOrEqual(last4.total);
    expect(last4.total).toBeLessThanOrEqual(all.total);
    for (const w of [week, last4, all]) {
      expect(w.sources.every((s) => s.xp > 0)).toBe(true);
      expect(w.sources.map((s) => s.xp)).toEqual([...w.sources.map((s) => s.xp)].sort((a, b) => b - a));
      expect(w.total).toBe(w.sources.reduce((a, s) => a + s.xp, 0));
    }
    // Without events the windows are empty, never estimated.
    const [w0, l0] = xpWindows(trained, null, TODAY);
    expect(w0.total + l0.total).toBe(0);
  });

  it('counts a date range inclusively, and leaves out sources with nothing', () => {
    const ev = [
      { day: '2026-12-01', source: 'record' as const, xp: 10, attribute: 'strength' as const },
      { day: '2026-12-03', source: 'record' as const, xp: 10, attribute: 'strength' as const },
      { day: '2026-12-04', source: 'cardio' as const, xp: 30, attribute: 'endurance' as const },
    ];
    expect(xpBySource(ev, '2026-12-01', '2026-12-03')).toEqual([{ source: 'record', label: 'Personal records', xp: 20 }]);
    expect(xpBySource(ev, '2026-12-01', '2026-12-04').map((s) => s.source)).toEqual(['cardio', 'record']);
    expect(sourcesOf({ record: 0, cardio: 0.2 })).toEqual([]);
  });
});

describe('an attribute’s history, recent gains and milestones', () => {
  const strength = trained.attributes.find((a) => a.key === 'strength')!;

  it('the history ends at the attribute’s XP and level, from its own weekly XP', () => {
    const h = attributeHistory(strength);
    expect(h).toHaveLength(strength.weekly.length);
    expect(h.at(-1)!.total).toBe(strength.xp);
    expect(h.at(-1)!.level).toBe(strength.level);
    for (let i = 1; i < h.length; i++) {
      expect(h[i].total).toBeGreaterThanOrEqual(h[i - 1].total);
      expect(h[i].level).toBeGreaterThanOrEqual(h[i - 1].level);
    }
    expect(historyHasData(h)).toBe(true);
    // Nothing logged: an empty history, nothing to draw.
    const none = attributeHistory(empty.attributes.find((a) => a.key === 'strength')!);
    expect(historyHasData(none)).toBe(false);
    expect(none.every((p) => p.total === 0 && p.level === 1)).toBe(true);
  });

  it('recent gains are the attribute’s own XP in the last 28 days, newest first', () => {
    const gains = recentAttributeGains(trained.events, 'strength', TODAY);
    expect(gains.length).toBeGreaterThan(0);
    for (const g of gains) expect(g.day >= addDays(TODAY, -27) && g.day <= TODAY).toBe(true);
    expect(gains.map((g) => g.day)).toEqual([...gains.map((g) => g.day)].sort().reverse());
    const fromEvents = trained.events!.filter((e) => e.attribute === 'strength' && e.day >= addDays(TODAY, -27)).reduce((a, e) => a + e.xp, 0);
    expect(gains.reduce((a, g) => a + g.total, 0)).toBe(Math.round(fromEvents));
    expect(recentAttributeGains(null, 'strength', TODAY)).toEqual([]);
    expect(recentAttributeGains(trained.events, 'recovery', TODAY)).toEqual([]);
  });

  it('milestones are every fifth level: the last ones reached and the next ones with the XP to go', () => {
    const a = { level: 7, xp: xpForLevel(7, 'attribute') + 10 };
    const ms = attributeMilestones(a);
    expect(ms.map((x) => [x.level, x.reached])).toEqual([
      [5, true],
      [10, false],
      [15, false],
    ]);
    expect(ms[1].xpToGo).toBe(xpForLevel(10, 'attribute') - a.xp);
    expect(attributeMilestones({ level: 1, xp: 0 }).map((x) => x.level)).toEqual([5, 10]);
    expect(attributeMilestones({ level: 23, xp: xpForLevel(23, 'attribute') }).map((x) => x.level)).toEqual([15, 20, 25, 30]);
  });
});

describe('achievements and muscle activity', () => {
  it('level and rank achievements follow their switches', () => {
    expect(achievementAllowed('level', { levels: false, mastery: true })).toBe(false);
    expect(achievementAllowed('mastery', { levels: true, mastery: false })).toBe(false);
    expect(achievementAllowed('consistency', { levels: false, mastery: false })).toBe(true);
  });

  it('shows each group’s busiest muscle (never adds muscles, so one set isn’t counted twice)', () => {
    const overview = new Map<MuscleId, { thisWeek: number; weeklyAvg: number }>([
      ['quads', { thisWeek: 8, weeklyAvg: 10 }],
      ['glutes', { thisWeek: 9, weeklyAvg: 6 }],
      ['chest', { thisWeek: 4, weeklyAvg: 4 }],
    ]);
    const rows = muscleGroupActivity(overview, MUSCLE_GROUPS, MUSCLE_LABELS);
    expect(rows.map((r) => r.group)).toEqual(Object.keys(MUSCLE_GROUPS));
    const legs = rows.find((r) => r.group === 'Legs')!;
    expect(legs).toEqual({ group: 'Legs', thisWeek: 9, weeklyAvg: 10, muscle: MUSCLE_LABELS.quads });
    expect(rows.find((r) => r.group === 'Core')).toEqual({ group: 'Core', thisWeek: 0, weeklyAvg: 0, muscle: null });
    expect(setsDelta(9, 10)).toEqual({ text: '−1', tone: 'down' });
    expect(setsDelta(6, 4.5)).toEqual({ text: '+1.5', tone: 'up' });
    expect(setsDelta(4.2, 4)).toEqual({ text: 'about the same', tone: 'neutral' });
  });
});
