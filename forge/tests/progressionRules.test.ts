/**
 * Progression rules: the level curves and ranks, their boundaries, and that the numbers in
 * docs/13-PROGRESSION.md match rules.ts (the tables are parsed from the markdown, so changing
 * one without the other fails here).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ACHIEVEMENTS } from '@/core/progression/achievements';
import { attributeForCategory, CURVE, levelForXp, levelProgress, MASTERY, MILESTONES, nextRank, RANK_FROM_LEVEL, RANKS, rankForLevel, XP, xpForLevel } from '@/core/progression/rules';

const DOC = readFileSync(join(__dirname, '..', 'docs', '13-PROGRESSION.md'), 'utf8');
const num = (s: string) => Number(s.replace(/[,*]/g, '').trim());

/** Rows of the markdown table whose header row starts with `header` (cells trimmed). */
function table(header: string): string[][] {
  const lines = DOC.split('\n');
  const cells = (l: string) =>
    l
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
  const start = lines.findIndex((l, i) => l.startsWith('|') && cells(l)[0] === header && /^\|\s*:?-{3}/.test(lines[i + 1] ?? ''));
  if (start < 0) throw new Error(`table "${header}" not found`);
  const rows: string[][] = [];
  for (let i = start + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]));
  return rows;
}

describe('level curves', () => {
  it('XP to reach level L is k × (L − 1)² for each curve', () => {
    expect(CURVE).toEqual({ overall: 50, attribute: 25, mastery: 12 });
    for (const kind of ['overall', 'attribute', 'mastery'] as const) for (const L of [1, 2, 3, 10, 57, 100, 250]) expect(xpForLevel(L, kind)).toBe(CURVE[kind] * (L - 1) ** 2);
  });

  it('levelForXp is the inverse at every boundary (one XP short stays on the level below)', () => {
    for (const kind of ['overall', 'attribute', 'mastery'] as const)
      for (let L = 1; L <= 200; L++) {
        const at = xpForLevel(L, kind);
        expect(levelForXp(at, kind)).toBe(L);
        if (L > 1) expect(levelForXp(at - 1, kind)).toBe(L - 1);
      }
  });

  it('there is no top level, and odd input is safe', () => {
    expect(levelForXp(50 * 999 ** 2, 'overall')).toBe(1000);
    expect(levelForXp(0, 'overall')).toBe(1);
    expect(levelForXp(-500, 'overall')).toBe(1);
    expect(levelProgress(-10, 'overall')).toMatchObject({ level: 1, xp: 0, levelXp: 0, nextXp: 50, toNext: 0 });
  });

  it('levelProgress reports the share of the current level', () => {
    expect(levelProgress(75, 'overall')).toMatchObject({ level: 2, levelXp: 50, nextXp: 200 });
    expect(levelProgress(75, 'overall').toNext).toBeCloseTo(25 / 150);
    expect(levelProgress(200, 'overall')).toMatchObject({ level: 3, toNext: 0 });
    expect(levelProgress(12.6, 'mastery')).toMatchObject({ level: 2, xp: 13 });
  });
});

describe('ranks', () => {
  it('E to S by mastery level, with nothing above S', () => {
    expect(RANKS).toEqual(['E', 'D', 'C', 'B', 'A', 'S']);
    expect(rankForLevel(1)).toBe('E');
    expect(rankForLevel(4)).toBe('E');
    expect(rankForLevel(5)).toBe('D');
    expect(rankForLevel(9)).toBe('D');
    expect(rankForLevel(10)).toBe('C');
    expect(rankForLevel(24)).toBe('A');
    expect(rankForLevel(25)).toBe('S');
    expect(rankForLevel(400)).toBe('S');
    expect(nextRank('A')).toBe('S');
    expect(nextRank('S')).toBeNull();
  });
});

describe('docs/13-PROGRESSION.md matches rules.ts', () => {
  it('overall level table (§4)', () => {
    const rows = table('Overall level');
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const [level, xp] of rows) expect(xpForLevel(num(level), 'overall')).toBe(num(xp));
  });

  it('rank table (§6)', () => {
    const rows = table('Rank');
    expect(rows.map((r) => r[0])).toEqual([...RANKS]);
    for (const [rank, from, xp] of rows) {
      expect(RANK_FROM_LEVEL[rank as keyof typeof RANK_FROM_LEVEL]).toBe(num(from));
      expect(xpForLevel(num(from), 'mastery')).toBe(num(xp));
    }
  });

  it('mastery per day (§6)', () => {
    const rows = table('Per exercise, per day trained');
    const xp = rows.map((r) => num(r[1]));
    expect(xp).toEqual([MASTERY.session, MASTERY.perSet, MASTERY.record, MASTERY.improvement]);
    expect(rows[1][0]).toContain(`up to ${MASTERY.maxSets}`);
  });

  it('XP sources (§3)', () => {
    const rows = new Map(table('Source').map((r) => [r[0].split(':')[0].trim(), r]));
    expect(num(rows.get('Training day')![1])).toBe(XP.trainingDay.xp);
    expect(rows.get('Training day')![0]).toContain(`≥ ${XP.trainingDay.minSets} working sets`);
    expect(rows.get('Training day')![0]).toContain(`≥ ${XP.trainingDay.minCardioMin} min of cardio`);
    expect(rows.get('Training day')![2]).toContain(`at most ${XP.maxTrainingDaysPerWeek} training days`);
    const [t1, t2] = XP.workingSets.tiers;
    expect(rows.get('Working sets, in the order done that day')![1]).toBe(`${t1.xp} each for sets 1–${t1.upTo}, ${t2.xp} each for sets ${t1.upTo + 1}–${t2.upTo}`);
    expect(num(rows.get('Followed your plan')![1])).toBe(XP.plan.xp);
    expect(num(rows.get('Personal record')![1])).toBe(XP.record.xp);
    expect(rows.get('Personal record')![2]).toBe(`${XP.record.maxExercisesPerDay} exercises a day`);
    expect(num(rows.get('Beat last time')![1])).toBe(XP.improvement.xp);
    expect(rows.get('Beat last time')![2]).toBe(`${XP.improvement.maxExercisesPerDay} exercises a day`);
    expect(rows.get('Cardio')![0]).toContain(`≥ ${XP.cardio.minSessionMin} min`);
    expect(rows.get('Cardio')![2]).toBe(`${XP.cardio.maxPerDay} a day`);
    expect(num(rows.get('Weekly target reached')![1])).toBe(XP.weeklyTarget.xp);
    expect(rows.get('Streak bonus on a target week')![0]).toContain(`+${XP.streak.perWeek}`);
    expect(rows.get('Streak bonus on a target week')![1]).toBe(`up to +${XP.streak.perWeek * XP.streak.maxWeeks}`);
    expect(num(rows.get('Habit done on a scheduled day')![1])).toBe(XP.habit.xp);
    expect(rows.get('Habit done on a scheduled day')![2]).toBe(`${XP.habit.maxPerDay} a day`);
    expect(num(rows.get('Step goal reached')![1])).toBe(XP.steps.xp);
    expect(num(rows.get('Sleep goal reached')![1])).toBe(XP.sleep.xp);
    expect(rows.get('Sleep goal reached')![0]).toContain(`within ${XP.sleep.graceMin} min`);
    // The healthy floors (audit HH-2).
    expect(rows.get('Step goal reached')![0]).toContain(`never fewer than ${XP.steps.minSteps.toLocaleString('en-GB')} steps`);
    expect(rows.get('Sleep goal reached')![0]).toContain(`at least ${XP.sleep.minGoalMin / 60} h`);
    expect(num(rows.get('Recovery check-in')![1])).toBe(XP.checkin.xp);
    expect(num(rows.get('Planned rest day')![1])).toBe(XP.restDay.xp);
    expect(rows.get('Planned rest day')![0]).toContain(`in the ${XP.restDay.afterDays} days before`);
    expect(rows.get('Planned rest day')![2]).toBe(`${XP.restDay.maxPerWeek} a week`);
  });

  it('milestones (§8)', () => {
    const rows = table('Milestone');
    const pairs: [string, number, number][] = [];
    for (const [label, xp] of rows) {
      const counts = label.match(/[\d,]+(?= |\/|-)/g)?.map(num) ?? [1];
      const xps = xp.split('/').map(num);
      const metric = /record/.test(label) ? 'records' : /streak/.test(label) ? 'streak_weeks' : 'workouts';
      expect(counts.length).toBe(xps.length);
      counts.forEach((c, i) => pairs.push([metric, c, xps[i]]));
    }
    expect(pairs.sort()).toEqual(MILESTONES.map((m) => [m.metric, m.at, m.xp] as [string, number, number]).sort());
  });

  it('worked example adds up (§10)', () => {
    const rows = table('');
    const total = rows.find((r) => r[0].includes('Workout total'))!;
    const parts = rows.filter((r) => !r[0].includes('total')).map((r) => num(r[1]));
    expect(parts.reduce((a, b) => a + b, 0)).toBe(num(total[1]));
    expect(num(total[1])).toBe(XP.trainingDay.xp + 18 * XP.workingSets.tiers[0].xp + XP.plan.xp + 2 * XP.record.xp + XP.improvement.xp);
  });
});

describe('attributes by category', () => {
  it('maps library categories to attributes, unknown to strength', () => {
    expect(attributeForCategory('strength')).toBe('strength');
    expect(attributeForCategory('cardio')).toBe('endurance');
    expect(attributeForCategory('mobility')).toBe('mobility');
    expect(attributeForCategory(null)).toBe('strength');
  });
});

describe('achievement catalogue', () => {
  it('ids are unique and include every milestone', () => {
    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MILESTONES) expect(ids).toContain(m.id);
  });

  it('nothing rewards weight, food, water, body shape or training without rest', () => {
    const text = ACHIEVEMENTS.map((a) => `${a.id} ${a.title} ${a.description}`)
      .join('\n')
      .toLowerCase();
    for (const word of ['weight', 'calorie', 'kcal', 'water', 'lose', 'lost', 'body fat', 'waist', 'shape', 'in a row without', 'every day', 'fast']) expect(text).not.toContain(word);
  });

  it('plain fitness language (no game terms)', () => {
    const text = ACHIEVEMENTS.map((a) => `${a.title} ${a.description}`)
      .join('\n')
      .toLowerCase();
    for (const word of ['quest', 'guild', 'battle', 'class', 'coin', 'gem', 'loot', 'boss']) expect(text).not.toMatch(new RegExp(`\\b${word}`));
  });
});
