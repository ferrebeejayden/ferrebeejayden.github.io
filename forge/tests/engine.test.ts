/**
 * 1.7 engine: the five-day Upper/Lower + Push/Pull/Legs week as one program, locked exercises,
 * keeping a plan's exercises through a rebuild, a new block replacing lifts that have stalled,
 * starred exercises, workout history and muscle priorities, and the "Why this exercise?" text.
 */
import { describe, expect, it } from 'vitest';

import { generatePlan, isRecoverySession, type GeneratorInput } from '@/core/training/planGenerator';
import { isLightWork } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft, PlanSession } from '@/core/training/planTypes';
import type { ExerciseHistory } from '@/core/training/selection';
import { homeSlot } from '@/core/training/slots';
import { exerciseLibrary } from '@/data/exercises';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const ulppl: GeneratorInput = { daysPerWeek: 5, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar', split: 'ul_ppl' };

const gen = (over: Partial<GeneratorInput> = {}) => generatePlan({ ...ulppl, ...over }, lookup);
const hard = (d: PlanDraft) => d.sessions.filter((s) => !isRecoverySession(s));
const lifts = (s: PlanSession) => s.exercises.filter((e) => !isLightWork(e, lookup) && e.sets > 0);
const session = (d: PlanDraft, name: string) => d.sessions.find((s) => s.name === name)!;
const ids = (s: PlanSession) => lifts(s).map((e) => e.exerciseId);
const allIds = (d: PlanDraft) => hard(d).flatMap(ids);
/** What the builder passes as `keep`: each session's exercises with their movement slot. */
const keepOf = (d: PlanDraft) => Object.fromEntries(d.sessions.map((s) => [s.name, s.exercises.map((e) => ({ exerciseId: e.exerciseId, slot: homeSlot(lookup(e.exerciseId)!) ?? e.slot }))]));
/** The plan with one exercise swapped by the user (as the review screen does). */
const swap = (d: PlanDraft, from: string, to: string): PlanDraft => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, exercises: s.exercises.map((e) => (e.exerciseId === from ? { ...e, exerciseId: to } : e)) })) });
const hist = (sessions: number, trend: ExerciseHistory['trend'] = null, daysAgo = 3): ExerciseHistory => ({ sessions, daysAgo, trend });

describe('Upper/Lower + Push/Pull/Legs is one coordinated week', () => {
  for (const level of ['beginner', 'intermediate', 'advanced'] as const)
    for (const sessionMinutes of [45, 60, 75])
      it(`${level}, ${sessionMinutes} min`, () => {
        const d = gen({ level, sessionMinutes });
        expect(hard(d).map((s) => s.name)).toEqual(['Upper', 'Lower', 'Push', 'Pull', 'Legs']);
        const first = (name: string) => lookup(lifts(session(d, name))[0]!.exerciseId)!;
        // Upper leads with a flat press, Push with an incline press: two angles for the chest.
        expect(lifts(session(d, 'Upper'))[0]!.slot).toBe('chest_press');
        expect(lifts(session(d, 'Push'))[0]!.slot).toBe('upper_chest_press');
        // Lower leads with a squat, Legs with a hinge: each leg day is heavy for different muscles.
        expect(first('Lower').pattern).toBe('squat');
        expect(first('Legs').pattern).toBe('hinge');
        // Pull leads with a vertical pull; Upper's back work starts with a row.
        expect(lifts(session(d, 'Pull'))[0]!.slot).toBe('vertical_pull');
        expect(lifts(session(d, 'Upper')).find((e) => /row|pull/.test(e.slot))!.slot).toBe('horizontal_row');
        // Complementary, not repeated: no exercise is done twice in the week.
        expect(new Set(allIds(d)).size).toBe(allIds(d).length);
        // The big areas are trained directly on two days.
        const daysFor = (m: string[]) => hard(d).filter((s) => lifts(s).some((e) => lookup(e.exerciseId)!.primary.some((p) => m.includes(p)))).length;
        for (const m of [['chest'], ['lats', 'upper_back'], ['quads'], ['hamstrings']]) expect(daysFor(m), m.join('/')).toBeGreaterThanOrEqual(2);
      });

  it('says how the days fit together', () => {
    const d = gen();
    const bench = lifts(session(d, 'Upper'))[0]!;
    expect(bench.why?.[0]).toMatch(/^Main lift for chest/);
    expect(bench.why?.some((t) => /^Chest work is spread over 2 days a week: here and on Push \(/.test(t))).toBe(true);
    const legs = lifts(session(d, 'Legs'))[0]!;
    expect(legs.why?.some((t) => /here and on Lower \(/.test(t))).toBe(true);
  });

  it('is the same every time', () => {
    expect(JSON.stringify(gen())).toBe(JSON.stringify(gen()));
  });
});

describe('locked exercises', () => {
  it('a lock is placed, marked and explained', () => {
    const d = gen({ locked: [{ exerciseId: 'leg-press-45-degree' }] });
    const at = hard(d).filter((s) => ids(s).includes('leg-press-45-degree'));
    expect(at).toHaveLength(1);
    const e = at[0]!.exercises.find((x) => x.exerciseId === 'leg-press-45-degree')!;
    expect(e.locked).toBe(true);
    expect(e.why?.[0]).toBe('Locked by you: rebuilding the plan keeps it.');
    expect(d.reasons!.some((r) => r.startsWith(`Locked by you: ${lookup('leg-press-45-degree')!.name} (Lower)`))).toBe(true);
  });

  it('a lock with a workout goes to that workout', () => {
    const d = gen({ locked: [{ exerciseId: 'preacher-curl-ez-bar', session: 'Pull' }] });
    expect(ids(session(d, 'Pull'))).toContain('preacher-curl-ez-bar');
    expect(hard(d).filter((s) => ids(s).includes('preacher-curl-ez-bar'))).toHaveLength(1);
  });

  it('an exercise already in the plan is just marked', () => {
    const plain = gen();
    const id = lifts(session(plain, 'Lower'))[1]!.exerciseId;
    const d = gen({ locked: [{ exerciseId: id, session: 'Lower' }] });
    expect(ids(session(d, 'Lower'))).toEqual(ids(session(plain, 'Lower')));
    expect(session(d, 'Lower').exercises.find((e) => e.exerciseId === id)!.locked).toBe(true);
  });

  it('locks survive every rebuild: shorter time, another split, another place', () => {
    const locked = [{ exerciseId: 'hack-squat-plate-loaded' }, { exerciseId: 'preacher-curl-ez-bar', session: 'Pull' }];
    for (const over of [{ sessionMinutes: 30 }, { sessionMinutes: 90 }, { level: 'beginner' as const }, { daysPerWeek: 4, split: 'upper_lower' as const }, { daysPerWeek: 3, split: 'full_body' as const }, { equipment: 'machines' as const }]) {
      const d = gen({ ...over, locked });
      const all = allIds(d);
      if (over.equipment !== 'machines') expect(all, JSON.stringify(over)).toContain('preacher-curl-ez-bar');
      expect(all, JSON.stringify(over)).toContain('hack-squat-plate-loaded');
    }
  });

  it('time-fitting never drops a lock', () => {
    const d = gen({ sessionMinutes: 30, locked: ['leg-extension', 'leg-curl-lying', 'standing-calf-raise-selectorized'].map((exerciseId) => ({ exerciseId, session: 'Lower' })) });
    for (const id of ['leg-extension', 'leg-curl-lying', 'standing-calf-raise-selectorized']) expect(ids(session(d, 'Lower'))).toContain(id);
  });

  it('a lock that cannot fit says why', () => {
    const avoided = gen({ locked: [{ exerciseId: 'leg-press-45-degree' }], avoid: new Set(['leg-press-45-degree']) });
    expect(allIds(avoided)).not.toContain('leg-press-45-degree');
    expect(avoided.reasons!.join(' ')).toMatch(/is locked but also on your avoid list/);
    const home = gen({ equipment: 'home_dumbbell', locked: [{ exerciseId: 'leg-press-45-degree' }] });
    expect(allIds(home)).not.toContain('leg-press-45-degree');
    expect(home.reasons!.join(' ')).toMatch(/is locked but needs equipment this plan doesn't use/);
  });
});

describe('keeping exercises through a rebuild', () => {
  const before = swap(swap(gen(), 'bench-press-barbell', 'bench-press-smith'), 'leg-curl-seated', 'leg-curl-lying');
  const keep = keepOf(before);

  it('the user’s swaps stay when answers change', () => {
    for (const over of [{ sessionMinutes: 75 }, { sessionMinutes: 45 }, { level: 'advanced' as const }, { daysPerWeek: 4, split: 'upper_lower' as const }]) {
      const d = gen({ ...over, keep });
      expect(allIds(d), JSON.stringify(over)).toContain('bench-press-smith');
      expect(allIds(d), JSON.stringify(over)).toContain('leg-curl-lying');
      expect(d.reasons!.join(' ')).toMatch(/current exercises stay in the plan/);
      // Without keep, the defaults come back.
      expect(allIds(gen(over))).not.toContain('bench-press-smith');
    }
  });

  it('kept lifts say so', () => {
    const d = gen({ sessionMinutes: 75, keep });
    const smith = session(d, 'Upper').exercises.find((e) => e.exerciseId === 'bench-press-smith')!;
    expect(smith.why).toContain('Kept from your current plan, so you keep building on the same numbers.');
  });

  it('most of the plan stays when nothing forces a change', () => {
    const d = gen({ sessionMinutes: 75, keep: keepOf(gen()) });
    const was = new Set(allIds(gen()));
    expect(allIds(d).filter((id) => was.has(id)).length).toBeGreaterThanOrEqual(was.size - 2);
  });

  it('a new block replaces a kept lift that has stopped improving, and says so', () => {
    const history = new Map([['bench-press-barbell', hist(10, 'flat')]]);
    const same = gen({ keep: keepOf(gen()), history });
    expect(ids(session(same, 'Upper'))).toContain('bench-press-barbell');
    const block = gen({ keep: keepOf(gen()), history, newBlock: true });
    expect(allIds(block)).not.toContain('bench-press-barbell');
    expect(lifts(session(block, 'Upper'))[0]!.slot).toBe('chest_press');
    expect(block.reasons!.join(' ')).toMatch(/Bench Press \(Barbell\) has stopped improving over your recent workouts/);
  });

  it('a new block keeps a lift that is still improving', () => {
    const block = gen({ keep: keepOf(gen()), history: new Map([['bench-press-barbell', hist(10, 'up')]]), newBlock: true });
    expect(ids(session(block, 'Upper'))).toContain('bench-press-barbell');
  });
});

describe('starred exercises and history', () => {
  it('a starred exercise wins its slot and says why', () => {
    const d = gen({ favorites: new Set(['bench-press-dumbbell']) });
    const e = lifts(session(d, 'Upper'))[0]!;
    expect(e.exerciseId).toBe('bench-press-dumbbell');
    expect(e.why).toContain('One of your starred exercises.');
    expect(allIds(d).filter((id) => id === 'bench-press-dumbbell')).toHaveLength(1);
  });

  it('a lift the user has logged a lot is preferred', () => {
    const d = gen({ history: new Map([['bench-press-smith', hist(12)]]) });
    const e = hard(d).flatMap(lifts).find((x) => x.exerciseId === 'bench-press-smith');
    expect(e).toBeTruthy();
    expect(e!.why?.some((t) => /^You've logged it 12 times recently/.test(t))).toBe(true);
  });

  it('a starred exercise is never forced past the avoid list or the equipment', () => {
    expect(allIds(gen({ favorites: new Set(['bench-press-dumbbell']), avoid: new Set(['bench-press-dumbbell']) }))).not.toContain('bench-press-dumbbell');
    expect(allIds(gen({ equipment: 'home_dumbbell', favorites: new Set(['leg-press-45-degree']) }))).not.toContain('leg-press-45-degree');
  });
});

describe('redundancy', () => {
  it('a second exercise for a muscle in one workout is a different movement', () => {
    const lower = session(gen({ daysPerWeek: 2, split: 'upper_lower', sessionMinutes: 90 }), 'Lower');
    const curls = ids(lower).filter((id) => /leg-curl/.test(id));
    expect(curls).toEqual(['leg-curl-seated', 'leg-curl-lying']);
    const arms = session(gen({ split: 'bro' }), 'Arms');
    const biceps = lifts(arms).filter((e) => e.slot === 'biceps').map((e) => lookup(e.exerciseId)!.family);
    expect(biceps).toHaveLength(2);
    expect(new Set(biceps).size).toBe(2);
  });
});

describe('muscle priorities', () => {
  const setsFor = (d: PlanDraft, test: (e: ExerciseInfo) => boolean) => hard(d).flatMap(lifts).reduce((n, e) => n + (test(lookup(e.exerciseId)!) ? e.sets : 0), 0);
  const cases: [string, (e: ExerciseInfo) => boolean][] = [
    ['upper_chest', (e) => e.pattern === 'incline_push' || /incline/.test(e.id)],
    ['side_delts', (e) => e.primary.includes('side_delts')],
    ['biceps', (e) => e.primary.includes('biceps')],
    ['triceps', (e) => e.primary.includes('triceps')],
    ['quads', (e) => e.primary.includes('quads')],
  ];
  for (const [area, test] of cases)
    it(`${area}: more work, explained`, () => {
      const d = gen({ focus: { [area]: 'emphasis' } });
      expect(setsFor(d, test)).toBeGreaterThan(setsFor(gen(), test));
      expect(hard(d).flatMap(lifts).some((e) => e.why?.some((t) => /^(Extra work for your|A second weekly session for your)/.test(t)))).toBe(true);
    });
});
