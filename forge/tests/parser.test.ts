import { describe, expect, it } from 'vitest';

import { matchExercise, normalizeUtterance, parseUtterance, type ExerciseCandidate } from '@/core/ai/parser';

const LIB: ExerciseCandidate[] = [
  { id: 'mts-incline', name: 'Hammer Strength MTS Incline Press', aliases: ['Incline MTS press', 'MTS incline'] },
  { id: 'incline-db', name: 'Incline Dumbbell Press' },
  { id: 'bench', name: 'Barbell Bench Press', aliases: ['Bench press', 'Flat bench'] },
  { id: 'lat-pd', name: 'Lat Pulldown' },
  { id: 'rdl', name: 'Romanian Deadlift', aliases: ['RDL'] },
  { id: 'pullup', name: 'Pull-Up' },
  { id: 'plank', name: 'Plank' },
];

const ctx = (o: Partial<Parameters<typeof parseUtterance>[1]> = {}) => ({ exercises: LIB, hasFocus: true, hasPlanned: false, ...o });

describe('conversational parser — brief example sequence', () => {
  it('selects the exercise and logs a per-side warm-up', () => {
    const a = parseUtterance('Incline MTS press, warm-up 40 per side for 10', ctx({ hasFocus: false }));
    expect(a[0]).toMatchObject({ type: 'select_exercise', exerciseId: 'mts-incline' });
    expect(a[1]).toMatchObject({ type: 'log_set', setType: 'warmup', weight: 40, reps: 10, loadHint: 'per_side' });
  });
  it('logs a bare set on the focused exercise with unspecified type', () => {
    expect(parseUtterance('60 for 11', ctx())).toEqual([expect.objectContaining({ type: 'log_set', weight: 60, reps: 11, setType: null })]);
  });
  it('plans the next working set with a rep range', () => {
    expect(parseUtterance('Going to 70, aiming for 6–8', ctx())).toEqual([expect.objectContaining({ type: 'plan_set', weight: 70, repMin: 6, repMax: 8 })]);
  });
  it('completes the planned set', () => {
    expect(parseUtterance('Got 7', ctx({ hasPlanned: true }))).toEqual([expect.objectContaining({ type: 'complete_planned', reps: 7 })]);
  });
});

describe('set phrasing', () => {
  it.each([
    ['100 x 5', 100, 5],
    ['100x5', 100, 5],
    ['225 lbs for 3', 225, 3],
    ['8 reps at 60', 60, 8],
    ['eighty by twelve', 80, 12],
    ['twenty five for ten', 25, 10],
  ])('%s', (s, w, r) => {
    expect(parseUtterance(s, ctx())[0]).toMatchObject({ type: 'log_set', weight: w, reps: r });
  });
  it('captures units, effort and side', () => {
    expect(parseUtterance('100 kg for 5 rpe 8', ctx())[0]).toMatchObject({ unit: 'kg', rpe: 8 });
    expect(parseUtterance('60 for 10, 2 in the tank', ctx())[0]).toMatchObject({ rir: 2 });
    expect(parseUtterance('30 for 12 left side', ctx())[0]).toMatchObject({ side: 'left' });
    expect(parseUtterance('40 for 8 to failure', ctx())[0]).toMatchObject({ setType: 'failure', rir: 0 });
  });
  it('bodyweight and reps-only sets', () => {
    expect(parseUtterance('bodyweight for 12', ctx())[0]).toMatchObject({ type: 'log_set', bodyweight: true, reps: 12, weight: null });
    expect(parseUtterance('12 reps', ctx())[0]).toMatchObject({ type: 'log_set', reps: 12, weight: null });
  });
  it('exercise name inline without comma', () => {
    const a = parseUtterance('bench press 100 for 5', ctx({ hasFocus: false }));
    expect(a[0]).toMatchObject({ type: 'select_exercise', exerciseId: 'bench' });
    expect(a[1]).toMatchObject({ type: 'log_set', weight: 100, reps: 5 });
  });
  it('rest and notes', () => {
    expect(parseUtterance('rest 2 minutes', ctx())).toEqual([{ type: 'rest', sec: 120 }]);
    expect(parseUtterance('rest 90 seconds', ctx())).toEqual([{ type: 'rest', sec: 90 }]);
    expect(parseUtterance('Note: seat felt high', ctx())).toEqual([{ type: 'note', text: 'seat felt high' }]);
  });
});

describe('never guesses', () => {
  it('asks which exercise when nothing is in focus', () => {
    expect(parseUtterance('60 for 11', ctx({ hasFocus: false }))[0]).toMatchObject({ type: 'clarify' });
  });
  it('asks when the exercise name is ambiguous or unknown', () => {
    const a = parseUtterance('zercher thing, 40 for 10', ctx({ hasFocus: false }));
    expect(a.at(-1)).toMatchObject({ type: 'clarify' });
    expect(a[0]).toMatchObject({ type: 'select_exercise', exerciseId: null });
  });
  it('rejects implausible numbers', () => {
    expect(parseUtterance('60 for 500', ctx())[0]).toMatchObject({ type: 'clarify' });
  });
  it('falls back to a hint for unrelated text', () => {
    expect(parseUtterance('hello there', ctx())[0]).toMatchObject({ type: 'clarify' });
  });
});

describe('helpers', () => {
  it('normalises dashes and number words', () => {
    expect(normalizeUtterance('Six–Eight')).toBe('6-8');
  });
  it('matches aliases and abbreviations', () => {
    expect(matchExercise('rdl', LIB)[0].id).toBe('rdl');
    expect(matchExercise('lat pulldowns', LIB)[0].id).toBe('lat-pd');
  });
});
