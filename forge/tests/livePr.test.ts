/**
 * The live record marker during a workout (features/workout/livePr): which completed sets beat
 * every earlier set, limited to the record kinds that need no load context; the same answer the
 * saved workout's records give (parity on a real database through the real save path); only
 * ticked sets count; the haptic only for the tick that just happened; and the cost per tick on a
 * four-year history.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import type { PrSet } from '@/core/training/prs';
import { newSet, type DraftSet } from '@/core/workout';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { seedExercises } from '@/db/repos/exercises';
import { priorRecordSets } from '@/db/repos/records';
import { updatePreferences } from '@/db/repos/settings';
import { freshPrSets, livePrKey, livePrKinds, livePrLabel, livePrs } from '@/features/workout/livePr';

import { buildBigDataset } from './helpers/bigDataset';
import { freshDb } from './helpers/db';
import { logSession } from './helpers/training';

const prior = (sets: [number, number][]): PrSet[] => sets.map(([w, r], i) => ({ id: `p${i}`, setType: 'normal', weightKg: w, reps: r, completed: true }));
const draft = (sets: [number | null, number | null, boolean?][]): DraftSet[] => sets.map(([w, r, done = true], i) => newSet({ id: `d${i}`, weightKg: w, reps: r, completed: done, completedAt: done ? 1000 + i : null }));

describe('live record marks', () => {
  const history = prior([
    [100, 5],
    [100, 5],
    [90, 8],
  ]);

  it('marks the best set per kind, in display order', () => {
    const m = livePrs(draft([[100, 5], [102.5, 5], [90, 9]]), history, 'weight_reps', 'total');
    expect(m.get('d0')).toBeUndefined();
    expect(m.get('d1')).toEqual(['weight', 'e1rm']);
    expect(m.get('d2')).toEqual(['reps_at_weight']);
    expect(livePrLabel(m.get('d1')!)).toBe('Weight PR +1');
    expect(livePrLabel(['reps_at_weight'])).toBe('Rep PR');
    expect(livePrLabel([])).toBe('');
  });

  it('only ticked sets count; warm-ups never do', () => {
    expect(livePrs(draft([[110, 5, false]]), history, 'weight_reps', 'total').size).toBe(0);
    const warm = draft([[110, 5]]).map((s) => ({ ...s, setType: 'warmup' as const }));
    expect(livePrs(warm, history, 'weight_reps', 'total').size).toBe(0);
  });

  it('no marks before the history is loaded, or the first time an exercise is done', () => {
    expect(livePrs(draft([[110, 5]]), null, 'weight_reps', 'total').size).toBe(0);
    expect(livePrs(draft([[110, 5]]), [], 'weight_reps', 'total').size).toBe(0);
  });

  it('kinds that depend on bar, bodyweight or side are left out live', () => {
    expect([...livePrKinds('weight_reps', 'total')].sort()).toEqual(['distance', 'duration', 'e1rm', 'reps', 'reps_at_weight', 'weight']);
    expect(livePrKinds('weight_reps', 'per_side').has('e1rm')).toBe(false);
    expect(livePrKinds('weight_reps', 'bodyweight_added').has('e1rm')).toBe(false);
    expect(livePrKinds('weight_reps', 'total').has('set_volume')).toBe(false);
    expect(livePrKinds('weight_reps', 'total', true).size).toBe(0);
    // A heavier dumbbell is still a weight record; its 1RM (two dumbbells or one?) is not shown live.
    expect(livePrs(draft([[32, 8]]), prior([[30, 8]]), 'weight_reps', 'per_dumbbell').get('d0')).toEqual(['weight']);
    // Assisted: less assistance is the record.
    expect(livePrs(draft([[20, 8]]), prior([[25, 8]]), 'weight_reps', 'assisted').get('d0')).toEqual(['weight']);
    expect(livePrs(draft([[30, 8]]), prior([[25, 8]]), 'weight_reps', 'assisted').get('d0')).toBeUndefined();
  });

  it('reps, time and distance records', () => {
    expect(livePrs(draft([[null, 16]]), prior([[0, 15]]), 'reps_only', 'none').get('d0')).toEqual(['reps']);
    const plank = [newSet({ id: 'x', durationSec: 95, completed: true, completedAt: 1 })];
    expect(livePrs(plank, [{ id: 'p', setType: 'normal', weightKg: null, reps: null, durationSec: 90, completed: true }], 'duration', 'none').get('x')).toEqual(['duration']);
  });

  it('the key ignores what is being typed in unticked sets', () => {
    const a = draft([[100, 5], [null, null, false]]);
    const b = a.map((s, i) => (i === 1 ? { ...s, weightKg: 120, reps: 3 } : s));
    expect(livePrKey(b)).toBe(livePrKey(a));
    const c = a.map((s, i) => (i === 0 ? { ...s, reps: 6 } : s));
    expect(livePrKey(c)).not.toBe(livePrKey(a));
  });

  it('the haptic is for a set that just became a record, not for marks that appear on load', () => {
    const sets = draft([[100, 5], [105, 5]]);
    const before = new Map([['d0', ['weight' as const]]]);
    const after = new Map([['d1', ['weight' as const]]]);
    expect(freshPrSets(before, after, sets, 1001 + 2000)).toEqual(['d1']);
    expect(freshPrSets(before, after, sets, 1001 + 60_000)).toEqual([]);
    expect(freshPrSets(after, after, sets, 1002)).toEqual([]);
  });
});

describe('live marks match the saved records', () => {
  const SQUAT = 'back-squat-barbell';
  const TODAY = '2026-12-08';
  beforeEach(async () => {
    await freshDb();
    seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
    updatePreferences({ unit_weight: 'kg', bar_weight_kg: 20, week_start: 0 });
  });

  it('every live mark is a record the saved workout has, on the same set', () => {
    logSession({ date: '2026-12-01', exercises: [{ id: SQUAT, sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 90, r: 8 }] }] });
    logSession({ date: '2026-12-04', exercises: [{ id: SQUAT, sets: [{ w: 100, r: 6 }, { w: 95, r: 6 }] }] });
    const before = Date.parse(`${TODAY}T18:00:00`);
    const loadType = EXERCISES.find((e) => e.id === SQUAT)!.loadType;
    const history = priorRecordSets({ exerciseId: SQUAT, loadType, before: before + 1, gymId: null, equipmentId: null });
    expect(history.length).toBe(5);

    const today = [
      { w: 102.5, r: 5 },
      { w: 90, r: 10 },
      { w: 100, r: 4 },
    ];
    const live = livePrs(
      today.map((s, i) => newSet({ id: `t${i}`, weightKg: s.w, reps: s.r, completed: true, completedAt: i })),
      history,
      'weight_reps',
      loadType,
    );
    const saved = logSession({ date: TODAY, exercises: [{ id: SQUAT, sets: today }] });
    const rows = db().all<{ kind: string; set_id: string }>('SELECT kind, set_id FROM personal_records WHERE session_id = ?', [saved.sessionId]);
    const setIds = db()
      .all<{ id: string }>('SELECT s.id FROM sets s JOIN exercise_logs l ON l.id = s.exercise_log_id WHERE l.session_id = ? ORDER BY s.position', [saved.sessionId])
      .map((r) => r.id);
    const savedByIndex = new Map<number, string[]>();
    for (const r of rows) {
      const i = setIds.indexOf(r.set_id);
      savedByIndex.set(i, [...(savedByIndex.get(i) ?? []), r.kind]);
    }
    expect(live.size).toBeGreaterThan(0);
    for (const [id, kinds] of live) {
      const i = Number(id.slice(1));
      for (const k of kinds) expect(savedByIndex.get(i) ?? []).toContain(k);
    }
    // And nothing the saved records hold of a live kind is missing live.
    const liveKinds = livePrKinds('weight_reps', loadType);
    for (const [i, kinds] of savedByIndex) for (const k of kinds) if (liveKinds.has(k as never)) expect(live.get(`t${i}`) ?? []).toContain(k);
  });

  it('per tick on a four-year history: well under a frame', () => {
    buildBigDataset(TODAY);
    const SQUAT_LOAD = EXERCISES.find((e) => e.id === SQUAT)!.loadType;
    const t0 = performance.now();
    const history = priorRecordSets({ exerciseId: SQUAT, loadType: SQUAT_LOAD, before: Date.parse(`${TODAY}T23:00:00`), gymId: null, equipmentId: null });
    const loadMs = performance.now() - t0;
    expect(history.length).toBeGreaterThan(500);
    const sets = Array.from({ length: 6 }, (_, i) => newSet({ id: `s${i}`, weightKg: 100 + i * 2.5, reps: 5, completed: true, completedAt: i }));
    const runs = 50;
    const t1 = performance.now();
    for (let i = 0; i < runs; i++) livePrs(sets, history, 'weight_reps', SQUAT_LOAD);
    const perTick = (performance.now() - t1) / runs;
    // Reported for docs/qa; the bound is loose so a shared CI machine does not flake.
    console.info(`live PR marks: history ${history.length} sets read in ${loadMs.toFixed(1)} ms (once per exercise, after the card draws); ${perTick.toFixed(3)} ms per tick`);
    expect(perTick).toBeLessThan(8);
  });
});
