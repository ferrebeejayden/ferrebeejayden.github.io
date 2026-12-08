/**
 * Progression engine (docs/13-PROGRESSION.md): every XP rule and limit, the worked example,
 * the anti-gaming limits (duplicates, re-imports, split workouts, log/delete cycles, edits,
 * future-dated data, typos), streaks with planned rest days and recovery breaks, milestones,
 * mastery, the 26-week series, and determinism (same answer whatever the input order).
 *
 * Dates: 2026-12-07 is a Monday.
 */
import { describe, expect, it } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import { earnedAchievements, nextAchievements } from '@/core/progression/achievements';
import { computeProgression, emptyProgressionData, setStatus, weeklyTargetOf, withoutSession, workoutXp } from '@/core/progression/engine';
import { xpForLevel } from '@/core/progression/rules';
import type { ProgressionData, ProgressionSession, ProgressionSet, ProgressionState } from '@/core/progression/types';

const MON = '2026-12-07';
const day = (n: number) => addDays(MON, n);

// ───────────────────────── Builders ─────────────────────────

interface ExIn {
  id: string;
  sets: number | Partial<ProgressionSet>[];
  category?: string | null;
  score?: number | null;
  bucket?: string;
  groups?: string[];
}

let seq = 0;
function S(date: DayKey, exs: ExIn[], o: { id?: string; planned?: boolean; hour?: number } = {}): ProgressionSession {
  const startedAt = Date.parse(`${date}T${String(o.hour ?? 18).padStart(2, '0')}:00:00Z`);
  let t = startedAt;
  return {
    id: o.id ?? `s${++seq}`,
    date,
    startedAt,
    durationSec: 3600,
    planned: !!o.planned,
    exercises: exs.map((e) => ({
      exerciseId: e.id,
      name: e.id.replace(/_/g, ' '),
      category: e.category === undefined ? 'strength' : e.category,
      bucket: e.bucket ?? '',
      score: e.score ?? null,
      muscleGroups: e.groups,
      sets: (typeof e.sets === 'number' ? Array.from({ length: e.sets }, () => ({})) : e.sets).map((s) => ({ at: (t += 60_000), weightKg: 50, reps: 8, durationSec: null, distanceM: null, ...s })),
    })),
  };
}

/** A plain training day: one strength exercise with `sets` working sets. */
const train = (date: DayKey, sets = 3, o: { id?: string; planned?: boolean; ex?: string } = {}) => S(date, [{ id: o.ex ?? 'squat', sets }], o);

const D = (today: DayKey, patch: Partial<ProgressionData> = {}): ProgressionData => ({ ...emptyProgressionData(today), ...patch });
const P = (today: DayKey, patch: Partial<ProgressionData> = {}) => computeProgression(D(today, patch));
const attr = (s: ProgressionState, key: string) => s.attributes.find((a) => a.key === key)!;
const cardio = (id: string, date: DayKey, min: number, o: { activity?: string; startMin?: number } = {}) => ({
  id,
  date,
  startedAt: Date.parse(`${date}T07:00:00Z`) + (o.startMin ?? 0) * 60_000,
  durationSec: min * 60,
  activity: o.activity ?? 'run',
});

// ───────────────────────── Tests ─────────────────────────

describe('empty history', () => {
  it('is level 1 everywhere with a full 26-week series of zeros', () => {
    const s = P(day(2));
    expect(s.overall).toMatchObject({ level: 1, xp: 0, levelSince: null });
    expect(s.attributes.every((a) => a.level === 1 && a.xp === 0 && a.weekly.length === 26)).toBe(true);
    expect(s.weekly).toHaveLength(26);
    expect(s.weekly.every((w) => w.xp === 0)).toBe(true);
    expect(s.weekly[25].week).toBe(MON);
    expect(s.weekly[0].week).toBe(addDays(MON, -25 * 7));
    expect(s.streak).toEqual({ weeks: 0, best: 0, target: 3, thisWeek: 0, onBreak: false });
    expect(s.mastery).toEqual([]);
    expect(earnedAchievements(s)).toEqual([]);
  });

  it('rejects a today that is not a day', () => {
    expect(() => computeProgression({ ...emptyProgressionData('2026-12-08'), today: 'tomorrow' })).toThrow();
  });
});

describe('worked example (§10)', () => {
  // Wednesday, 4-day weekly target, a planned upper-body workout: 18 working sets, records on two
  // exercises, a third beating its last session.
  const history = [S(day(-14), [{ id: 'row', sets: 3, score: 100 }], { id: 'old' })];
  const example = S(
    day(2),
    [
      { id: 'bench', sets: 6, score: 90 },
      { id: 'ohp', sets: 6, score: 50 },
      { id: 'row', sets: 6, score: 105 },
    ],
    { id: 'today', planned: true },
  );
  const data = D(day(2), {
    weeklyTarget: 4,
    sessions: [...history, example],
    records: [
      { sessionId: 'today', exerciseId: 'bench', kind: 'e1rm' },
      { sessionId: 'today', exerciseId: 'bench', kind: 'weight' },
      { sessionId: 'today', exerciseId: 'ohp', kind: 'reps' },
    ],
  });

  it('adds 133 XP: 55 Consistency, 78 Strength', () => {
    const w = workoutXp(data, 'today');
    expect(w.bySource).toEqual({ training_day: 40, working_sets: 54, plan: 15, record: 20, improvement: 4 });
    expect(w.xp).toBe(133);
    expect(w.attributes).toEqual([expect.objectContaining({ key: 'strength', xp: 78 }), expect.objectContaining({ key: 'consistency', xp: 55 })]);
    expect(w.overall.after - w.overall.before).toBe(133);
  });

  it('as the fourth training day of the week it adds the weekly target and streak bonus', () => {
    // Two earlier weeks on target (4 days each), then Mon/Tue/Wed of this week, then Thursday.
    const earlier = [-14, -13, -12, -11, -7, -6, -5, -4, 0, 1, 2].map((n) => train(day(n), 3));
    const thu = S(
      day(3),
      [
        { id: 'bench', sets: 6, score: 90 },
        { id: 'ohp', sets: 6, score: 50 },
        { id: 'row', sets: 6, score: 105 },
      ],
      { id: 'thu', planned: true },
    );
    const d = D(day(3), {
      weeklyTarget: 4,
      sessions: [S(day(-20), [{ id: 'row', sets: 3, score: 100 }]), ...earlier, thu],
      records: [
        { sessionId: 'thu', exerciseId: 'bench', kind: 'e1rm' },
        { sessionId: 'thu', exerciseId: 'ohp', kind: 'reps' },
      ],
    });
    const w = workoutXp(d, 'thu');
    expect(w.bySource).toEqual({ training_day: 40, working_sets: 54, plan: 15, record: 20, improvement: 4, weekly_target: 50, streak: 20 });
    expect(w.xp).toBe(133 + 50 + 20);
  });

  it('the total equals the per-source sum and the difference with and without', () => {
    const w = workoutXp(data, 'today');
    expect(Object.values(w.bySource).reduce((a, b) => a + (b ?? 0), 0)).toBe(w.xp);
    expect(computeProgression(data).overall.xp - computeProgression(withoutSession(data, 'today')).overall.xp).toBe(w.xp);
    const bench = w.mastery.find((m) => m.exerciseId === 'bench')!;
    expect(bench).toMatchObject({ xp: 8 + 2 * 6 + 12, rankBefore: null, rankAfter: 'E', levelBefore: 1 });
    expect(w.mastery.find((m) => m.exerciseId === 'row')!.xp).toBe(8 + 12 + 4);
  });
});

describe('training days', () => {
  it('needs 3 working sets or 20 minutes of cardio', () => {
    expect(P(day(2), { sessions: [train(day(0), 2)] }).bySource).toMatchObject({ training_day: 0, working_sets: 6 });
    expect(P(day(2), { sessions: [train(day(0), 3)] }).bySource).toMatchObject({ training_day: 40, working_sets: 9 });
    expect(P(day(2), { cardio: [cardio('c', day(0), 19)] }).bySource).toMatchObject({ training_day: 0, cardio: 19 });
    expect(P(day(2), { cardio: [cardio('c', day(0), 20)] }).bySource).toMatchObject({ training_day: 40, cardio: 20 });
    // Two 10-minute sessions make 20 minutes; a 9-minute one doesn't count at all.
    expect(P(day(2), { cardio: [cardio('a', day(0), 10), cardio('b', day(0), 10, { startMin: 60 })] }).bySource).toMatchObject({ training_day: 40, cardio: 20 });
    expect(P(day(2), { cardio: [cardio('a', day(0), 9), cardio('b', day(0), 11, { startMin: 60 })] }).bySource).toMatchObject({ training_day: 0, cardio: 11 });
  });

  it('earns training-day XP once a day however the workout is split', () => {
    const whole = P(day(2), { sessions: [train(day(0), 12)] });
    const split = P(day(2), { sessions: [train(day(0), 4, { ex: 'squat' }), S(day(0), [{ id: 'bench', sets: 4 }], { hour: 19 }), S(day(0), [{ id: 'row', sets: 4 }], { hour: 20 })] });
    expect(split.bySource.training_day).toBe(40);
    expect(split.bySource.working_sets).toBe(whole.bySource.working_sets);
    expect(split.counts.workouts).toBe(3);
    expect(split.counts.trainingDays).toBe(1);
  });

  it('a 7th training day in a week earns no training-day or set XP', () => {
    const week = [0, 1, 2, 3, 4, 5, 6].map((n) => train(day(n), 3));
    const s = P(day(7), { sessions: week });
    expect(s.bySource.training_day).toBe(6 * 40);
    expect(s.bySource.working_sets).toBe(6 * 9);
    expect(s.counts.trainingDays).toBe(7);
    // Mastery still notes the day.
    expect(s.mastery[0].days).toBe(7);
  });
});

describe('working sets', () => {
  it('3 XP for sets 1–20, 1 XP for sets 21–30, nothing after, in the order done that day', () => {
    expect(P(day(2), { sessions: [train(day(0), 20)] }).bySource.working_sets).toBe(60);
    expect(P(day(2), { sessions: [train(day(0), 25)] }).bySource.working_sets).toBe(65);
    expect(P(day(2), { sessions: [train(day(0), 30)] }).bySource.working_sets).toBe(70);
    expect(P(day(2), { sessions: [train(day(0), 80)] }).bySource.working_sets).toBe(70);
  });

  it('counts by exercise type: strength, endurance (cardio, plyometric), mobility', () => {
    const s = P(day(2), {
      sessions: [
        S(day(0), [
          { id: 'squat', sets: 2 },
          { id: 'rower', sets: 2, category: 'cardio' },
          { id: 'jumps', sets: 2, category: 'plyometric' },
          { id: 'hips', sets: 2, category: 'mobility' },
        ]),
      ],
    });
    expect(attr(s, 'strength').xp).toBe(6);
    expect(attr(s, 'endurance').xp).toBe(12);
    expect(attr(s, 'mobility').xp).toBe(6);
    expect(attr(s, 'consistency').xp).toBe(40);
  });

  it('the cheaper sets after 20 go to whichever exercise came later', () => {
    const s = P(day(2), {
      sessions: [
        S(day(0), [
          { id: 'squat', sets: 20 },
          { id: 'hips', sets: 10, category: 'mobility' },
        ]),
      ],
    });
    expect(attr(s, 'strength').xp).toBe(60);
    expect(attr(s, 'mobility').xp).toBe(10);
  });

  it('ignores empty sets and typos (over 200 reps, over 700 kg, over 4 hours, negative, not a number)', () => {
    expect(setStatus({ weightKg: 100, reps: 5, durationSec: null, distanceM: null })).toBe('valid');
    expect(setStatus({ weightKg: null, reps: null, durationSec: null, distanceM: null })).toBe('empty');
    expect(setStatus({ weightKg: 100, reps: 0, durationSec: null, distanceM: null })).toBe('empty');
    expect(setStatus({ weightKg: null, reps: 200, durationSec: null, distanceM: null })).toBe('valid');
    expect(setStatus({ weightKg: null, reps: 201, durationSec: null, distanceM: null })).toBe('out_of_range');
    expect(setStatus({ weightKg: 700, reps: 1, durationSec: null, distanceM: null })).toBe('valid');
    expect(setStatus({ weightKg: 700.5, reps: 1, durationSec: null, distanceM: null })).toBe('out_of_range');
    expect(setStatus({ weightKg: null, reps: null, durationSec: 4 * 3600, distanceM: null })).toBe('valid');
    expect(setStatus({ weightKg: null, reps: null, durationSec: 4 * 3600 + 1, distanceM: null })).toBe('out_of_range');
    expect(setStatus({ weightKg: -5, reps: 5, durationSec: null, distanceM: null })).toBe('out_of_range');
    expect(setStatus({ weightKg: NaN, reps: 5, durationSec: null, distanceM: null })).toBe('out_of_range');
    expect(setStatus({ weightKg: null, reps: null, durationSec: null, distanceM: 400 })).toBe('valid');

    const s = P(day(2), { sessions: [S(day(0), [{ id: 'squat', sets: [{ reps: 1000 }, { weightKg: 5000 }, { reps: null, weightKg: null }, {}, {}] }])] });
    expect(s.counts.workingSets).toBe(2);
    expect(s.bySource).toMatchObject({ working_sets: 6, training_day: 0 });
  });
});

describe('plan', () => {
  it('15 XP once a day for a planned session with working sets', () => {
    expect(P(day(2), { sessions: [train(day(0), 3, { planned: true })] }).bySource.plan).toBe(15);
    expect(P(day(2), { sessions: [train(day(0), 3, { planned: true }), S(day(0), [{ id: 'bench', sets: 3 }], { planned: true, hour: 19 })] }).bySource.plan).toBe(15);
    expect(P(day(2), { sessions: [S(day(0), [{ id: 'squat', sets: [{ reps: null }] }], { planned: true })] }).bySource.plan).toBe(0);
    expect(P(day(2), { sessions: [train(day(0), 3)] }).bySource.plan).toBe(0);
  });
});

describe('personal records', () => {
  const exs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const session = S(
    day(0),
    exs.map((id) => ({ id, sets: 1 })),
    { id: 'pr' },
  );

  it('10 XP per exercise with a record that day (any kinds count once), up to 5 exercises', () => {
    const one = P(day(2), {
      sessions: [session],
      records: [
        { sessionId: 'pr', exerciseId: 'a', kind: 'e1rm' },
        { sessionId: 'pr', exerciseId: 'a', kind: 'weight' },
      ],
    });
    expect(one.bySource.record).toBe(10);
    const seven = P(day(2), { sessions: [session], records: exs.map((exerciseId) => ({ sessionId: 'pr', exerciseId, kind: 'e1rm' })) });
    expect(seven.bySource.record).toBe(50);
    expect(seven.counts.records).toBe(7);
  });

  it('goes to Strength, Endurance for duration and distance records, Mobility for mobility exercises', () => {
    const full = computeProgression(
      D(day(2), {
        sessions: [
          S(
            day(0),
            [
              { id: 'plank', sets: 1 },
              { id: 'squat', sets: 1 },
              { id: 'hips', sets: 1, category: 'mobility' },
            ],
            { id: 'x' },
          ),
        ],
        records: [
          { sessionId: 'x', exerciseId: 'plank', kind: 'duration' },
          { sessionId: 'x', exerciseId: 'squat', kind: 'duration' },
          { sessionId: 'x', exerciseId: 'squat', kind: 'weight' },
          { sessionId: 'x', exerciseId: 'hips', kind: 'duration' },
        ],
      }),
      { events: true },
    );
    const rec = full.events!.filter((e) => e.source === 'record').map((e) => [e.exerciseId, e.attribute]);
    expect(rec).toEqual([
      ['plank', 'endurance'],
      ['squat', 'strength'],
      ['hips', 'mobility'],
    ]);
  });

  it('a record in a session with a typo on that exercise is ignored, and records need working sets', () => {
    const typo = S(day(0), [{ id: 'squat', sets: [{}, {}, { reps: 900 }] }], { id: 't' });
    expect(P(day(2), { sessions: [typo], records: [{ sessionId: 't', exerciseId: 'squat', kind: 'reps' }] }).bySource.record).toBe(0);
    const empty = S(
      day(0),
      [
        { id: 'squat', sets: 3 },
        { id: 'bench', sets: [{ reps: 0 }] },
      ],
      { id: 'e' },
    );
    expect(P(day(2), { sessions: [empty], records: [{ sessionId: 'e', exerciseId: 'bench', kind: 'reps' }] }).bySource.record).toBe(0);
    // Records for a session that isn't there (deleted) count for nothing.
    expect(P(day(2), { sessions: [train(day(0))], records: [{ sessionId: 'gone', exerciseId: 'squat', kind: 'reps' }] }).bySource.record).toBe(0);
  });
});

describe('beat last time', () => {
  const at = (n: number, score: number, o: { bucket?: string; id?: string; ex?: string } = {}) => S(day(n), [{ id: o.ex ?? 'squat', sets: 3, score, bucket: o.bucket }], { id: o.id });

  it('4 XP when the score beats the previous session of the same exercise and bucket', () => {
    expect(P(day(9), { sessions: [at(0, 100), at(2, 105)] }).bySource.improvement).toBe(4);
    expect(P(day(9), { sessions: [at(0, 100), at(2, 100)] }).bySource.improvement).toBe(0);
    expect(P(day(9), { sessions: [at(0, 100), at(2, 95)] }).bySource.improvement).toBe(0);
    // Compared with the previous session, not the best ever.
    expect(P(day(9), { sessions: [at(0, 100), at(2, 90), at(4, 95)] }).bySource.improvement).toBe(4);
    // Like with like: another machine or load type is a different bucket.
    expect(P(day(9), { sessions: [at(0, 100, { bucket: 'machine:a' }), at(2, 105, { bucket: 'machine:b' })] }).bySource.improvement).toBe(0);
    expect(P(day(9), { sessions: [at(0, 100, { bucket: 'machine:a' }), at(1, 50, { bucket: 'machine:b' }), at(2, 105, { bucket: 'machine:a' })] }).bySource.improvement).toBe(4);
    // The first session has nothing to beat.
    expect(P(day(9), { sessions: [at(0, 100)] }).bySource.improvement).toBe(0);
  });

  it('a record supersedes it (never both on one exercise on one day)', () => {
    const s = P(day(9), { sessions: [at(0, 100), at(2, 120, { id: 'r' })], records: [{ sessionId: 'r', exerciseId: 'squat', kind: 'e1rm' }] });
    expect(s.bySource).toMatchObject({ record: 10, improvement: 0 });
  });

  it('up to 5 exercises a day', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const before = S(
      day(0),
      ids.map((id) => ({ id, sets: 1, score: 10 })),
    );
    const after = S(
      day(2),
      ids.map((id) => ({ id, sets: 1, score: 11 })),
    );
    expect(P(day(9), { sessions: [before, after] }).bySource.improvement).toBe(20);
  });
});

describe('cardio', () => {
  it('1 XP a minute from sessions of 10 minutes or more, 45 a day', () => {
    expect(P(day(2), { cardio: [cardio('a', day(0), 30)] }).bySource.cardio).toBe(30);
    expect(P(day(2), { cardio: [cardio('a', day(0), 30), cardio('b', day(0), 30, { startMin: 120 })] }).bySource.cardio).toBe(45);
    expect(P(day(2), { cardio: [cardio('a', day(0), 30), cardio('b', day(0), 30, { startMin: 120 })] }).counts.cardioMinutes).toBe(60);
    expect(attr(P(day(2), { cardio: [cardio('a', day(0), 30)] }), 'endurance').xp).toBe(30);
  });

  it('the same activity starting within 2 minutes with a length within a minute counts once', () => {
    const dup = P(day(2), { cardio: [cardio('a', day(0), 30), cardio('b', day(0), 30.5, { startMin: 1.5 })] });
    expect(dup.counts.cardioMinutes).toBe(30);
    const other = P(day(2), { cardio: [cardio('a', day(0), 30), cardio('b', day(0), 30, { startMin: 1, activity: 'cycle' })] });
    expect(other.counts.cardioMinutes).toBe(60);
    const later = P(day(2), { cardio: [cardio('a', day(0), 30), cardio('b', day(0), 30, { startMin: 3 })] });
    expect(later.counts.cardioMinutes).toBe(60);
  });

  it('a session longer than 6 hours counts as 6 hours; nonsense lengths are ignored', () => {
    expect(P(day(2), { cardio: [cardio('a', day(0), 600)] }).counts.cardioMinutes).toBe(360);
    expect(P(day(2), { cardio: [cardio('a', day(0), -30), { ...cardio('b', day(0), 30), durationSec: NaN }] }).counts.cardioMinutes).toBe(0);
  });
});

describe('weekly target and streak', () => {
  const weeks = (n: number, perWeek: number, from = -7 * n) => Array.from({ length: n }, (_, w) => Array.from({ length: perWeek }, (_, d) => train(day(from + w * 7 + d)))).flat();

  it('target from the plan or settings, limited to 1–6, 3 when unset', () => {
    expect(weeklyTargetOf(null)).toBe(3);
    expect(weeklyTargetOf(0)).toBe(1);
    expect(weeklyTargetOf(4.4)).toBe(4);
    expect(weeklyTargetOf(7)).toBe(6);
    expect(weeklyTargetOf(NaN)).toBe(3);
  });

  it('50 XP a target week plus 10 for each earlier week in the streak, up to 50', () => {
    const s = P(day(2), { weeklyTarget: 2, sessions: weeks(8, 2) });
    expect(s.bySource.weekly_target).toBe(8 * 50);
    expect(s.bySource.streak).toBe(0 + 10 + 20 + 30 + 40 + 50 + 50 + 50);
    expect(s.streak).toMatchObject({ weeks: 8, best: 8, target: 2, thisWeek: 0 });
  });

  it('a missed week resets the streak; the week in progress never breaks it', () => {
    const missed = P(day(2), { weeklyTarget: 2, sessions: [...weeks(2, 2, -28), ...weeks(1, 2, -7)] });
    expect(missed.streak).toMatchObject({ weeks: 1, best: 2 });
    // Today (Wednesday) nothing yet this week: the streak still counts back from last week.
    const inProgress = P(day(2), { weeklyTarget: 2, sessions: weeks(3, 2) });
    expect(inProgress.streak.weeks).toBe(3);
    // Next Monday, last week (missed) breaks it.
    expect(P(day(7 + 7), { weeklyTarget: 2, sessions: weeks(3, 2) }).streak.weeks).toBe(0);
  });

  it('the bonus is awarded on the day the target is reached', () => {
    const s = computeProgression(D(day(9), { weeklyTarget: 2, sessions: [train(day(0)), train(day(3)), train(day(5))] }), { events: true });
    expect(s.events!.filter((e) => e.source === 'weekly_target')).toEqual([{ day: day(3), source: 'weekly_target', xp: 50, attribute: 'consistency' }]);
  });

  it('follows the week start setting', () => {
    // Sunday and Monday: one week when weeks start on Sunday, two weeks when they start on Monday.
    const sessions = [train(day(6)), train(day(7))];
    expect(P(day(9), { weeklyTarget: 2, weekStart: 6, sessions }).bySource.weekly_target).toBe(50);
    expect(P(day(9), { weeklyTarget: 2, weekStart: 0, sessions }).bySource.weekly_target).toBe(0);
  });

  it('a recovery break week that misses the target is skipped; one that reaches it counts', () => {
    const sessions = [...weeks(2, 2, -28), ...weeks(1, 2, -7)];
    const onBreak = P(day(2), { weeklyTarget: 2, sessions, breaks: [{ from: day(-12), to: day(-10) }] });
    expect(onBreak.streak.weeks).toBe(3);
    expect(onBreak.bySource.streak).toBe(0 + 10 + 20);
    const open = P(day(2), { weeklyTarget: 2, sessions: weeks(2, 2, -28), breaks: [{ from: day(-14), to: null }] });
    expect(open.streak).toMatchObject({ weeks: 2, onBreak: true });
    // Workouts during a break still count normally.
    const during = P(day(2), { weeklyTarget: 2, sessions, breaks: [{ from: day(-7), to: day(-1) }] });
    expect(during.bySource.weekly_target).toBe(3 * 50);
    // Nonsense breaks are ignored.
    expect(
      P(day(2), {
        weeklyTarget: 2,
        sessions,
        breaks: [
          { from: 'soon', to: null },
          { from: day(-8), to: day(-12) },
        ],
      }).streak.weeks,
    ).toBe(1);
  });

  it('planned rest days never count against the target', () => {
    // Target 4 with Wednesday, Saturday and Sunday planned rest: four weeks in a row on target.
    const sessions = [-28, -21, -14, -7].flatMap((w) => [0, 1, 3, 4].map((d) => train(day(w + d))));
    const s = P(day(2), { weeklyTarget: 4, restWeekdays: [2, 5, 6], sessions });
    expect(s.streak.weeks).toBe(4);
    expect(s.milestones.map((m) => m.id)).toContain('streak_weeks_4');
  });
});

describe('planned rest days', () => {
  it('10 XP for a planned rest day with no workout after a training day in the 3 days before, once the day is over', () => {
    const sessions = [train(day(1))]; // Tuesday
    expect(P(day(3), { restWeekdays: [2], sessions }).bySource.rest_day).toBe(10);
    // Not yet while the day is still going.
    expect(P(day(2), { restWeekdays: [2], sessions }).bySource.rest_day).toBe(0);
    // Not a planned rest day.
    expect(P(day(3), { restWeekdays: [], sessions }).bySource.rest_day).toBe(0);
    // No training day in the 3 days before.
    expect(P(day(9), { restWeekdays: [4], sessions: [train(day(0))] }).bySource.rest_day).toBe(0);
    expect(P(day(9), { restWeekdays: [3], sessions: [train(day(0))] }).bySource.rest_day).toBe(10);
  });

  it('training on a planned rest day earns nothing and does not count toward the weekly target', () => {
    // Tuesday training, Wednesday a planned rest day with a workout on it.
    const wed = S(day(2), [{ id: 'squat', sets: 5, score: 120 }], { id: 'wed' });
    const s = P(day(3), { restWeekdays: [2], weeklyTarget: 2, sessions: [train(day(1)), wed], records: [{ sessionId: 'wed', exerciseId: 'squat', kind: 'e1rm' }] });
    const tue = P(day(3), { restWeekdays: [2], weeklyTarget: 2, sessions: [train(day(1))] });
    // Only Tuesday counts, and the workout also uses up the rest day (10 XP).
    expect(tue.bySource.rest_day).toBe(10);
    expect(s.overall.xp).toBe(tue.overall.xp - 10);
    expect(s.bySource).toMatchObject({ rest_day: 0, training_day: 40, weekly_target: 0, record: 0 });
    expect(s.streak.thisWeek).toBe(1);
    // It is still a workout, and still "last time" for the next session.
    expect(s.counts).toMatchObject({ workouts: 2, trainingDays: 2, records: 1 });
    expect(s.mastery[0]).toMatchObject({ days: 2, workingSets: 8, xp: 8 + 6 });
    const next = P(day(4), {
      restWeekdays: [2],
      sessions: [S(day(1), [{ id: 'squat', sets: 3, score: 100 }]), S(day(2), [{ id: 'squat', sets: 3, score: 120 }]), S(day(3), [{ id: 'squat', sets: 3, score: 110 }])],
    });
    expect(next.bySource.improvement).toBe(0);
    // 20 minutes of cardio is training too; a walk under 20 minutes isn't.
    expect(P(day(3), { restWeekdays: [2], cardio: [cardio('c', day(2), 30)] }).overall.xp).toBe(0);
    expect(P(day(3), { restWeekdays: [2], cardio: [cardio('c', day(2), 15)] }).bySource.cardio).toBe(15);
  });

  it('light mobility work or a short walk does not cancel a rest day', () => {
    const light = P(day(3), { restWeekdays: [2], sessions: [train(day(1)), S(day(2), [{ id: 'hips', sets: 4, category: 'mobility' }])], cardio: [cardio('w', day(2), 15)] });
    expect(light.bySource).toMatchObject({ rest_day: 10, training_day: 40, working_sets: 9 + 12, cardio: 15 });
  });

  it('a session from the plan on a rest weekday is not a rest day', () => {
    const s = P(day(3), { restWeekdays: [2], sessions: [train(day(1)), train(day(2), 3, { planned: true })] });
    expect(s.bySource).toMatchObject({ rest_day: 0, training_day: 80, plan: 15, working_sets: 18 });
  });

  it('at most 2 a week', () => {
    const s = P(day(6), { restWeekdays: [1, 2, 3], sessions: [train(day(0))] });
    expect(s.bySource.rest_day).toBe(20);
    expect(s.counts.restDays).toBe(3);
    expect(attr(s, 'recovery').xp).toBe(20);
  });
});

describe('habits, steps, sleep, check-ins', () => {
  it('habits: 5 XP each on scheduled days, 15 a day, each habit once a day', () => {
    const habitsDone = ['a', 'b', 'c', 'd', 'a'].map((habitId) => ({ date: day(0), habitId }));
    const s = P(day(2), { habitsDone });
    expect(s.bySource.habit).toBe(15);
    expect(s.counts.habitsDone).toBe(4);
    expect(
      P(day(2), {
        habitsDone: [
          { date: day(0), habitId: 'a' },
          { date: day(0), habitId: 'a' },
        ],
      }).bySource.habit,
    ).toBe(5);
  });

  it('steps: 5 XP on days reaching the goal; nothing without a goal', () => {
    const steps = [
      { date: day(0), steps: 9999 },
      { date: day(1), steps: 10000 },
      { date: day(2), steps: 4000 },
      { date: day(2), steps: 12000 },
    ];
    expect(P(day(2), { steps, stepGoal: 10000 }).bySource.steps).toBe(10);
    expect(P(day(2), { steps, stepGoal: null }).bySource.steps).toBe(0);
    expect(attr(P(day(2), { steps, stepGoal: 10000 }), 'endurance').xp).toBe(10);
  });

  it('sleep: 8 XP for a night within 30 minutes of the goal or longer', () => {
    const sleep = [
      { date: day(0), minutes: 449 },
      { date: day(1), minutes: 450 },
      { date: day(2), minutes: 600 },
      { date: day(2), minutes: 300 },
      { date: day(-1), minutes: 25 * 60 },
    ];
    const s = P(day(2), { sleep, sleepGoalMin: 480 });
    expect(s.bySource.sleep).toBe(16);
    expect(s.counts.sleepGoalNights).toBe(2);
    expect(attr(s, 'recovery').xp).toBe(16);
    expect(P(day(2), { sleep, sleepGoalMin: null }).bySource.sleep).toBe(0);
  });

  it('check-ins: 4 XP once a day', () => {
    const s = P(day(2), { checkins: [day(0), day(0), day(1), 'not a day'] });
    expect(s.bySource.checkin).toBe(8);
    expect(s.counts.checkins).toBe(2);
  });

  it('nutrition, water, weigh-ins and body changes are not inputs at all', () => {
    const keys = Object.keys(emptyProgressionData(day(0))).join(' ');
    expect(keys).not.toMatch(/food|nutrition|calorie|water|hydration|weight|body/i);
  });
});

describe('milestones', () => {
  it('first workout, 10 workouts, records, on the day reached', () => {
    const sessions = Array.from({ length: 10 }, (_, i) => train(day(-30 + i * 2), 3, { id: `m${i}` }));
    const records = sessions.map((s) => ({ sessionId: s.id, exerciseId: 'squat', kind: 'e1rm' }));
    const s = P(day(2), { sessions, records });
    expect(s.milestones).toEqual([
      { id: 'workouts_1', on: day(-30) },
      { id: 'workouts_10', on: day(-12) },
      { id: 'records_10', on: day(-12) },
    ]);
    expect(s.bySource.milestone).toBe(50 + 100 + 100);
    expect(attr(s, 'strength').xp + attr(s, 'consistency').xp + s.bySource.milestone).toBe(s.overall.xp);
  });

  it('workouts are distinct sessions with at least one working set', () => {
    const s = P(day(2), { sessions: [S(day(0), [{ id: 'squat', sets: [{ reps: 0 }] }]), train(day(0), 1)] });
    expect(s.counts.workouts).toBe(1);
  });
});

describe('mastery', () => {
  it('8 a day trained, 2 per set up to 8, 12 for a record, 4 for beating last time', () => {
    const a = S(day(0), [{ id: 'squat', sets: 3, score: 100 }]);
    const b = S(day(2), [{ id: 'squat', sets: 10, score: 110 }]);
    const c = S(day(4), [{ id: 'squat', sets: 1, score: 120 }], { id: 'c' });
    const s = P(day(5), { sessions: [a, b, c], records: [{ sessionId: 'c', exerciseId: 'squat', kind: 'e1rm' }] });
    const m = s.mastery[0];
    expect(m.xp).toBe(8 + 6 + (8 + 16 + 4) + (8 + 2 + 12));
    expect(m).toMatchObject({ days: 3, workingSets: 14, recordDays: 1, firstDate: day(0), lastDate: day(4), rank: 'E', next: { rank: 'D', xp: 192 } });
  });

  it('ranks by mastery level: D at 192 XP', () => {
    // 8 + 16 = 24 a day with 8 sets: 8 days = 192.
    const sessions = Array.from({ length: 8 }, (_, i) => train(day(-60 + i * 7), 8));
    const s = P(day(2), { sessions });
    expect(s.mastery[0]).toMatchObject({ xp: 192, level: 5, rank: 'D' });
    expect(s.timeline!.ranks.D).toEqual({ on: day(-60 + 7 * 7), exerciseId: 'squat' });
    expect(earnedAchievements(s).map((a) => a.id)).toContain('rank_d');
  });

  it('each exercise is mastered separately; most mastery XP first', () => {
    const s = P(day(2), {
      sessions: [
        S(day(0), [
          { id: 'bench', sets: 2 },
          { id: 'squat', sets: 5 },
        ]),
      ],
    });
    expect(s.mastery.map((m) => m.exerciseId)).toEqual(['squat', 'bench']);
  });
});

describe('levels and series', () => {
  it('levelSince is the day the current level was reached; the series covers 26 weeks including empty ones', () => {
    // 99 (9 sets XP + training day + first workout), then 49, then 52: 200 XP, level 3 on the last day.
    const s = P(day(2), { sessions: [train(day(-200)), train(day(-10)), train(day(0), 4)] });
    expect(xpForLevel(3, 'overall')).toBe(200);
    expect(s.overall).toMatchObject({ xp: 200, level: 3, levelSince: day(0) });
    expect(P(day(-1), { sessions: [train(day(-200)), train(day(-10))] }).overall).toMatchObject({ level: 2, levelSince: day(-200) });
    expect(s.weekly).toHaveLength(26);
    expect(s.weekly.reduce((n, w) => n + w.xp, 0)).toBe(49 + 52);
    expect(s.weekly[25]).toEqual({ week: MON, xp: 52 });
    expect(s.weekly[24]).toEqual({ week: day(-7), xp: 0 });
    expect(s.weekly[23]).toEqual({ week: day(-14), xp: 49 });
    expect(s.last28Xp).toBe(49 + 52);
    expect(attr(s, 'consistency')).toMatchObject({ xp: 120, level: 3, levelSince: day(0), last28Xp: 80 });
    expect(attr(s, 'strength')).toMatchObject({ xp: 30, level: 2, levelSince: day(0) });
    expect(attr(s, 'recovery')).toMatchObject({ xp: 0, level: 1, levelSince: null });
  });

  it('last 28 days run from today − 27 to today', () => {
    expect(P(day(27), { sessions: [train(day(0))] }).last28Xp).toBe(99);
    expect(P(day(28), { sessions: [train(day(0))] }).last28Xp).toBe(0);
  });
});

describe('anti-gaming', () => {
  it('the same workout saved twice on a day counts once (the earliest is kept)', () => {
    const a = train(day(0), 5, { id: 'first' });
    const b = { ...train(day(0), 5, { id: 'second' }), startedAt: a.startedAt + 3600_000 };
    const s = P(day(2), { sessions: [b, a] });
    expect(s.counts.workouts).toBe(1);
    expect(s.duplicateSessions).toEqual(['second']);
    expect(s.overall.xp).toBe(P(day(2), { sessions: [a] }).overall.xp);
    // The same sets on another day is another workout.
    expect(P(day(2), { sessions: [a, { ...b, date: day(1) }] }).counts.workouts).toBe(2);
  });

  it('re-importing (the same session id twice) counts once', () => {
    const a = train(day(0), 5, { id: 'imp' });
    expect(P(day(2), { sessions: [a, a, { ...a }] })).toEqual(P(day(2), { sessions: [a] }));
  });

  it('logging then deleting leaves nothing; logging again gives the same as before', () => {
    const base = [train(day(-3), 4, { id: 'keep' })];
    const extra = train(day(0), 6, { id: 'x' });
    const before = P(day(2), { sessions: base });
    const logged = P(day(2), { sessions: [...base, extra], records: [{ sessionId: 'x', exerciseId: 'squat', kind: 'reps' }] });
    const deleted = P(day(2), { sessions: base, records: [{ sessionId: 'x', exerciseId: 'squat', kind: 'reps' }] });
    expect(deleted).toEqual(before);
    expect(P(day(2), { sessions: [...base, extra], records: [{ sessionId: 'x', exerciseId: 'squat', kind: 'reps' }] })).toEqual(logged);
    expect(logged.overall.xp).toBeGreaterThan(before.overall.xp);
  });

  it('editing a workout changes XP to exactly what the edited workout earns', () => {
    const original = train(day(0), 4, { id: 'e' });
    const edited = train(day(0), 22, { id: 'e' });
    expect(P(day(2), { sessions: [edited] }).bySource.working_sets).toBe(62);
    expect(P(day(2), { sessions: [original] }).bySource.working_sets).toBe(12);
  });

  it('anything dated after today is ignored until that day (moving the clock forward gains nothing)', () => {
    const future = [train(day(5), 6, { id: 'f' })];
    const records = [{ sessionId: 'f', exerciseId: 'squat', kind: 'e1rm' }];
    const habitsDone = [{ date: day(5), habitId: 'h' }];
    const now = P(day(2), { sessions: future, records, habitsDone, cardio: [cardio('c', day(4), 30)], checkins: [day(3)], steps: [{ date: day(5), steps: 20000 }], stepGoal: 5000 });
    expect(now.overall.xp).toBe(0);
    const then = P(day(5), { sessions: future, records, habitsDone, cardio: [cardio('c', day(4), 30)], checkins: [day(3)], steps: [{ date: day(5), steps: 20000 }], stepGoal: 5000 });
    expect(then.overall.xp).toBeGreaterThan(0);
  });

  it('clock skew inside a day (timestamps off, out of order or missing) changes nothing', () => {
    const a = train(day(0), 5, { id: 'k' });
    const skewed: ProgressionSession = { ...a, startedAt: a.startedAt + 400 * 86_400_000, exercises: a.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, at: NaN })) })) };
    const s = P(day(2), { sessions: [skewed] });
    expect(s.overall.xp).toBe(P(day(2), { sessions: [a] }).overall.xp);
  });

  it('typos are ignored rather than rewarded', () => {
    const typo = S(day(0), [{ id: 'squat', sets: [{ reps: 1000 }, { reps: 8 }, { reps: 8 }, { reps: 8 }] }], { id: 'ty' });
    const s = P(day(2), { sessions: [typo], records: [{ sessionId: 'ty', exerciseId: 'squat', kind: 'reps' }] });
    expect(s.counts.workingSets).toBe(3);
    expect(s.bySource.record).toBe(0);
  });

  it('malformed input is skipped, not thrown on', () => {
    const bad = [
      null,
      { id: 5, date: day(0) },
      { id: 'x', date: 'yesterday', exercises: [] },
      { id: 'y', date: day(0), exercises: [null, { exerciseId: 7 }, { exerciseId: 'squat', sets: [null, {}] }] },
    ] as unknown as ProgressionSession[];
    expect(() => P(day(2), { sessions: bad, records: [null] as never, cardio: [null] as never })).not.toThrow();
  });
});

describe('determinism', () => {
  const sessions = [
    S(
      day(-20),
      [
        { id: 'squat', sets: 5, score: 100 },
        { id: 'hips', sets: 2, category: 'mobility' },
      ],
      { id: 'a', planned: true },
    ),
    S(day(-18), [{ id: 'bench', sets: 4, score: 70 }], { id: 'b' }),
    S(day(-18), [{ id: 'row', sets: 4, score: 60, groups: ['Back'] }], { id: 'c', hour: 19 }),
    S(day(-13), [{ id: 'squat', sets: 6, score: 105 }], { id: 'd' }),
    S(day(-11), [{ id: 'bench', sets: 30, score: 75 }], { id: 'e' }),
    S(day(-6), [{ id: 'squat', sets: 3, score: 104 }], { id: 'f', planned: true }),
    S(day(-4), [{ id: 'squat', sets: 3, score: 104 }], { id: 'g' }),
    S(day(1), [{ id: 'bench', sets: 3, score: 80 }], { id: 'h' }),
  ];
  const data = D(day(2), {
    sessions,
    records: [
      { sessionId: 'd', exerciseId: 'squat', kind: 'e1rm' },
      { sessionId: 'e', exerciseId: 'bench', kind: 'reps' },
      { sessionId: 'h', exerciseId: 'bench', kind: 'e1rm' },
    ],
    cardio: [cardio('c1', day(-19), 40), cardio('c2', day(-12), 25), cardio('c3', day(-12), 25, { startMin: 1 })],
    habitsDone: [
      { date: day(-5), habitId: 'stretch' },
      { date: day(-5), habitId: 'walk' },
    ],
    steps: [{ date: day(-3), steps: 12000 }],
    stepGoal: 8000,
    sleep: [{ date: day(-2), minutes: 470 }],
    sleepGoalMin: 480,
    checkins: [day(-1)],
    restWeekdays: [2, 5],
    weeklyTarget: 2,
    breaks: [{ from: day(-30), to: day(-25) }],
  });

  const shuffle = <T>(arr: readonly T[], seed: number): T[] => {
    const a = [...arr];
    let x = seed;
    for (let i = a.length - 1; i > 0; i--) {
      x = (x * 1103515245 + 12345) % 2147483648;
      const j = x % (i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  it('the same data always gives the same state', () => {
    expect(computeProgression(data, { events: true })).toEqual(computeProgression(structuredClone(data), { events: true }));
  });

  it('the order of every input array does not matter', () => {
    const expected = computeProgression(data, { events: true });
    for (const seed of [1, 7, 42, 99]) {
      const mixed: ProgressionData = {
        ...data,
        sessions: shuffle(data.sessions, seed).map((s) => ({ ...s, exercises: shuffle(s.exercises, seed + 1).map((e) => ({ ...e, sets: shuffle(e.sets, seed + 2) })) })),
        records: shuffle(data.records, seed),
        cardio: shuffle(data.cardio, seed),
        habitsDone: shuffle(data.habitsDone, seed),
        checkins: shuffle(data.checkins, seed),
        restWeekdays: shuffle(data.restWeekdays, seed),
      };
      expect(computeProgression(mixed, { events: true })).toEqual(expected);
    }
  });

  it('events add up to the totals', () => {
    const s = computeProgression(data, { events: true });
    expect(s.events!.reduce((n, e) => n + e.xp, 0)).toBe(s.overall.xp);
    for (const a of s.attributes) expect(s.events!.filter((e) => e.attribute === a.key).reduce((n, e) => n + e.xp, 0)).toBe(a.xp);
    expect(Object.values(s.bySource).reduce((n, v) => n + v, 0)).toBe(s.overall.xp);
  });
});

describe('achievements from the state', () => {
  it('are dated by the data, and the next ones are the closest', () => {
    const sessions = [
      S(day(-40), [{ id: 'squat', sets: 3, groups: ['Legs'] }]),
      // 3 weeks and more without training, then a comeback covering every muscle group.
      S(day(-10), [
        { id: 'bench', sets: 1, groups: ['Chest', 'Arms'] },
        { id: 'row', sets: 1, groups: ['Back'] },
        { id: 'press', sets: 1, groups: ['Shoulders'] },
        { id: 'squat', sets: 1, groups: ['Legs'] },
        { id: 'plank', sets: 1, groups: ['Core'] },
      ]),
    ];
    const s = P(day(2), { sessions, checkins: Array.from({ length: 10 }, (_, i) => day(-20 + i)), cardio: [cardio('c', day(-5), 600)] });
    const earned = new Map(earnedAchievements(s).map((a) => [a.id, a.on]));
    expect(earned.get('workouts_1')).toBe(day(-40));
    expect(earned.get('comeback')).toBe(day(-10));
    expect(earned.get('all_groups_week')).toBe(day(-10));
    expect(earned.get('checkins_10')).toBe(day(-11));
    expect(earned.has('cardio_hours_10')).toBe(false);
    expect(s.counts.cardioMinutes).toBe(360);
    const next = nextAchievements(s, 3);
    expect(next).toHaveLength(3);
    expect(next.every((n) => !earned.has(n.achievement.id) && n.progress.value < n.progress.target)).toBe(true);
    expect(next.map((n) => n.achievement.id)).toContain('cardio_hours_10');
    const shares = next.map((n) => n.progress.value / n.progress.target);
    expect([...shares].sort((a, b) => b - a)).toEqual(shares);
  });
});
