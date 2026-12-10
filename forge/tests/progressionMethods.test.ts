/**
 * Progressive-overload suggestions (core/training/progression): every method (double, linear,
 * percentage, manual, reps, bodyweight, time, distance), the safety holds (deload, low readiness,
 * pain noted last time, failure on heavy compounds), repeated struggle with "See alternatives",
 * and the method chosen from what is logged.
 */
import { describe, expect, it } from 'vitest';

import { mentionsPain, methodFor, secondsText, suggestProgression, type ProgressionInput, type SessionSets } from '@/core/training/progression';
import type { SetType } from '@/core/types';

type In = { w?: number | null; r?: number | null; rir?: number | null; t?: SetType; sec?: number; m?: number; note?: string };
const sess = (sets: In[], o: { at?: number; notes?: string | null } = {}): SessionSets => ({
  at: o.at ?? 0,
  notes: o.notes ?? null,
  sets: sets.map((s) => ({ setType: s.t ?? 'normal', weightKg: s.w ?? null, reps: s.r ?? null, rir: s.rir ?? null, completed: true, durationSec: s.sec ?? null, distanceM: s.m ?? null, notes: s.note ?? null })),
});
const run = (history: SessionSets[], o: Partial<ProgressionInput> = {}) => suggestProgression({ method: 'double', repMin: 8, repMax: 12, incrementKg: 2.5, history, ...o });

describe('method from what is logged', () => {
  it('maps metric and load to a method; manual always wins', () => {
    expect(methodFor('double', 'duration')).toBe('time');
    expect(methodFor('linear', 'weight_duration', 'total')).toBe('time');
    expect(methodFor('double', 'distance_duration')).toBe('distance');
    expect(methodFor('double', 'weight_distance', 'total')).toBe('distance');
    expect(methodFor('double', 'reps_only', 'none')).toBe('reps');
    expect(methodFor('bodyweight', 'reps_only', 'none')).toBe('bodyweight');
    expect(methodFor('double', 'weight_reps', 'none')).toBe('bodyweight');
    expect(methodFor('reps', 'weight_reps', 'none')).toBe('reps');
    expect(methodFor('reps', 'weight_reps', 'total')).toBe('double');
    expect(methodFor('manual', 'duration')).toBe('manual');
    expect(methodFor('nonsense', 'weight_reps', 'total')).toBe('double');
    expect(methodFor(null)).toBe('double');
  });

  it('no longer needs weight × reps to make a suggestion', () => {
    expect(run([sess([{ sec: 30 }])], { metric: 'duration', loadType: 'none' }).action).toBe('increase');
    expect(run([sess([{ r: 10 }])], { metric: 'reps_only', loadType: 'none' }).action).toBe('add_reps');
    expect(run([sess([{ m: 400 }])], { metric: 'distance_duration', loadType: 'none' }).action).toBe('increase');
  });
});

describe('double, linear, percentage, manual', () => {
  it('double: a rep inside the range, then one increment at the top', () => {
    const mid = run([sess([{ w: 60, r: 10, rir: 2 }, { w: 60, r: 9, rir: 2 }])], { targetRir: 2 });
    expect(mid).toMatchObject({ action: 'add_reps', weightKg: 60, targetReps: 11, method: 'double' });
    const top = run([sess([{ w: 60, r: 12, rir: 2 }, { w: 60, r: 12, rir: 2 }])], { targetRir: 2 });
    expect(top).toMatchObject({ action: 'increase', weightKg: 62.5, targetReps: 8 });
  });

  it('linear: adds an increment when every set is done', () => {
    expect(run([sess([{ w: 100, r: 5 }, { w: 100, r: 5 }])], { method: 'linear', repMin: 5, repMax: 5 })).toMatchObject({ action: 'increase', weightKg: 102.5 });
  });

  it('percentage: a load from the estimated 1RM', () => {
    const s = run([sess([{ w: 100, r: 5, rir: 0 }])], { method: 'percentage', percentage: 0.8, repMin: 5, repMax: 5 });
    expect(s.action).toBe('maintain');
    expect(s.weightKg).toBeGreaterThan(80);
    expect(s.weightKg).toBeLessThan(100);
  });

  it('manual: never suggests', () => {
    expect(run([sess([{ w: 60, r: 12 }])], { method: 'manual' })).toMatchObject({ action: 'none', method: 'manual' });
  });
});

describe('rep progression (reps only)', () => {
  const o = { metric: 'reps_only', loadType: 'none', repMin: 8, repMax: 15 } as const;
  it('adds one rep, never past the top of the range', () => {
    expect(run([sess([{ r: 10 }, { r: 9 }])], o)).toMatchObject({ action: 'add_reps', targetReps: 11, weightKg: null, method: 'reps' });
    expect(run([sess([{ r: 15 }, { r: 14 }])], o)).toMatchObject({ action: 'add_reps', targetReps: 15 });
  });
  it('at the top on every set: make it harder, with alternatives', () => {
    const s = run([sess([{ r: 15 }, { r: 15 }])], o);
    expect(s).toMatchObject({ action: 'harder', alternatives: true, targetReps: 8 });
    expect(s.reason).toMatch(/harder variation/);
  });
  it('below the range two sessions in a row: hold and look at alternatives', () => {
    const s = run([sess([{ r: 5 }], { at: 2 }), sess([{ r: 6 }], { at: 1 })], o);
    expect(s).toMatchObject({ action: 'maintain', hold: 'struggle', alternatives: true, targetReps: 5 });
  });
  it('deload: about a third fewer reps', () => {
    expect(run([sess([{ r: 12 }])], { ...o, deload: true })).toMatchObject({ action: 'deload', targetReps: 8, hold: 'deload' });
  });
});

describe('bodyweight progression', () => {
  const o = { metric: 'reps_only', loadType: 'none', method: 'bodyweight', repMin: 5, repMax: 12 } as const;
  it('easy sets (3+ in reserve) take two more reps', () => {
    expect(run([sess([{ r: 8, rir: 4 }, { r: 8, rir: 3 }])], o)).toMatchObject({ action: 'add_reps', targetReps: 10, method: 'bodyweight' });
  });
  it('hard sets take one', () => {
    expect(run([sess([{ r: 8, rir: 1 }])], o)).toMatchObject({ targetReps: 9 });
  });
  it('a weight × reps exercise with no load is bodyweight work; harder suggests tempo too', () => {
    const s = run([sess([{ r: 12 }, { r: 12 }])], { loadType: 'none', repMin: 8, repMax: 12 });
    expect(s).toMatchObject({ action: 'harder', method: 'bodyweight', weightKg: null });
    expect(s.reason).toMatch(/slower tempo/);
  });
  it('weighted bodyweight keeps the added load', () => {
    expect(run([sess([{ w: 10, r: 6 }])], { metric: 'reps_only', loadType: 'bodyweight_added', repMin: 5, repMax: 8 })).toMatchObject({ weightKg: 10, targetReps: 7 });
  });
});

describe('time progression', () => {
  const o = { metric: 'duration', loadType: 'none', category: 'core' } as const;
  it('adds about 5–10%, in 5 s steps for short holds', () => {
    expect(run([sess([{ sec: 30 }])], o)).toMatchObject({ action: 'increase', durationSec: 35, method: 'time' });
    expect(run([sess([{ sec: 60 }, { sec: 55 }])], o)).toMatchObject({ durationSec: 65 });
  });
  it('longer work steps by 15 s, at most ~10%', () => {
    const s = run([sess([{ sec: 300 }])], { ...o, category: 'cardio' });
    expect(s.durationSec).toBe(330);
  });
  it('never past the cap; at the cap, make it harder', () => {
    expect(run([sess([{ sec: 118 }])], o)).toMatchObject({ action: 'increase', durationSec: 120 });
    expect(run([sess([{ sec: 120 }])], o)).toMatchObject({ action: 'harder', durationSec: 120, alternatives: true });
    expect(run([sess([{ sec: 45 }])], { ...o, maxDurationSec: 45 })).toMatchObject({ action: 'harder' });
    expect(run([sess([{ sec: 60 }])], { ...o, category: 'stretching' })).toMatchObject({ action: 'harder', durationSec: 60 });
  });
  it('a big drop holds instead of adding', () => {
    expect(run([sess([{ sec: 40 }], { at: 2 }), sess([{ sec: 60 }], { at: 1 })], o)).toMatchObject({ action: 'maintain', durationSec: 40 });
  });
  it('keeps the load of a weighted hold', () => {
    expect(run([sess([{ w: 20, sec: 40 }])], { metric: 'weight_duration', loadType: 'total' })).toMatchObject({ weightKg: 20, durationSec: 45 });
  });
  it('deload: about 30% shorter', () => {
    expect(run([sess([{ sec: 60 }])], { ...o, deload: true })).toMatchObject({ action: 'deload', durationSec: 40 });
  });
});

describe('distance progression', () => {
  it('about 5% further, at least one step, load kept', () => {
    expect(run([sess([{ w: 32, m: 400 }])], { metric: 'weight_distance', loadType: 'total' })).toMatchObject({ action: 'increase', distanceM: 420, weightKg: 32, method: 'distance' });
    expect(run([sess([{ m: 5000 }])], { metric: 'distance_duration', loadType: 'none' })).toMatchObject({ distanceM: 5250 });
    expect(run([sess([{ m: 20 }])], { metric: 'distance_duration', loadType: 'none' })).toMatchObject({ distanceM: 25 });
  });
  it('a big drop repeats last time', () => {
    expect(run([sess([{ m: 800 }], { at: 2 }), sess([{ m: 1000 }], { at: 1 })], { metric: 'distance_duration', loadType: 'none' })).toMatchObject({ action: 'maintain', distanceM: 800 });
  });
});

describe('safety: holds, never more', () => {
  it('pain noted on a set last time → hold last time’s numbers, offer alternatives', () => {
    const s = run([sess([{ w: 60, r: 12, rir: 2 }, { w: 60, r: 12, rir: 2, note: 'slight pain at the bottom' }])]);
    expect(s).toMatchObject({ action: 'maintain', hold: 'pain', weightKg: 60, targetReps: 12, alternatives: true });
  });
  it('pain on the exercise note counts too, but not the standing cue or "no pain"', () => {
    expect(run([sess([{ w: 60, r: 12 }], { notes: 'Shoulder hurt on the last set' })]).hold).toBe('pain');
    expect(run([sess([{ w: 60, r: 12 }], { notes: 'Stop if it hurts' })], { standingNotes: 'Stop if it hurts' }).hold).toBeUndefined();
    expect(run([sess([{ w: 60, r: 12 }], { notes: 'Felt good, no pain' })]).hold).toBeUndefined();
  });
  it('pain holds time and reps progressions as well', () => {
    expect(run([sess([{ sec: 40, note: 'lower back pain' }])], { metric: 'duration', loadType: 'none' })).toMatchObject({ hold: 'pain', durationSec: 40 });
    expect(run([sess([{ r: 10, note: 'elbow twinge' }])], { metric: 'reps_only', loadType: 'none' })).toMatchObject({ hold: 'pain', targetReps: 10 });
  });
  it('low readiness → hold, for every method', () => {
    expect(run([sess([{ w: 60, r: 12, rir: 2 }])], { readiness: 30 }).hold).toBe('readiness');
    expect(run([sess([{ sec: 30 }])], { metric: 'duration', loadType: 'none', readiness: 25 })).toMatchObject({ action: 'maintain', hold: 'readiness', durationSec: 30 });
    expect(run([sess([{ r: 10 }])], { metric: 'reps_only', loadType: 'none', readiness: 20 })).toMatchObject({ hold: 'readiness', targetReps: 10 });
    expect(run([sess([{ sec: 30 }])], { metric: 'duration', loadType: 'none', readiness: 70 }).action).toBe('increase');
  });
  it('deload week → deload, whatever the method', () => {
    expect(run([sess([{ w: 100, r: 10 }])], { deload: true })).toMatchObject({ action: 'deload', hold: 'deload', weightKg: 90 });
  });
  it('failure on a heavy compound → hold and stop short (never suggests failure)', () => {
    const heavy = { mechanic: 'compound', repMin: 3, repMax: 5 } as const;
    const s = run([sess([{ w: 140, r: 5, rir: 0 }, { w: 140, r: 5, rir: 1 }])], heavy);
    expect(s).toMatchObject({ action: 'maintain', hold: 'failure', weightKg: 140 });
    expect(s.reason).toMatch(/stop 1–2 reps short/);
    // A failure set type counts as 0 in reserve.
    expect(run([sess([{ w: 140, r: 5, t: 'failure' }])], heavy).hold).toBe('failure');
    // Isolation work is not held for it.
    expect(run([sess([{ w: 20, r: 12, rir: 0 }])], { mechanic: 'isolation' }).hold).toBeUndefined();
  });
  it('rehab exercises are left to the clinician', () => {
    expect(run([sess([{ w: 5, r: 15 }])], { category: 'rehab' })).toMatchObject({ action: 'none' });
  });
  it('no suggestion ever goes above last time when a hold applies', () => {
    const last = sess([{ w: 60, r: 12, rir: 2, note: 'knee tweaked' }]);
    for (const o of [{}, { readiness: 10 }, { mechanic: 'compound' as const, repMax: 5 }]) {
      const s = run([last], o);
      expect(s.weightKg).toBeLessThanOrEqual(60);
      expect(s.targetReps).toBeLessThanOrEqual(12);
    }
  });
});

describe('repeated struggle', () => {
  it('below the range at the same weight twice → hold, smaller jump or substitute', () => {
    const s = run([sess([{ w: 62.5, r: 6 }], { at: 2 }), sess([{ w: 62.5, r: 7 }], { at: 1 })]);
    expect(s).toMatchObject({ action: 'maintain', weightKg: 62.5, hold: 'struggle', alternatives: true });
    expect(s.reason).toMatch(/smaller jump/);
    expect(s.reason).toMatch(/substitute/);
  });
  it('to failure at the same weight twice with no more reps → struggle', () => {
    const s = run([sess([{ w: 40, r: 9, rir: 0 }], { at: 2 }), sess([{ w: 40, r: 9, rir: 0 }], { at: 1 })], { mechanic: 'isolation' });
    expect(s).toMatchObject({ hold: 'struggle', alternatives: true, weightKg: 40 });
  });
  it('linear: missed twice → struggle', () => {
    const s = run([sess([{ w: 100, r: 4 }], { at: 2 }), sess([{ w: 100, r: 3 }], { at: 1 })], { method: 'linear', repMin: 5, repMax: 5 });
    expect(s).toMatchObject({ hold: 'struggle', alternatives: true });
  });
  it('one bad session is not a struggle', () => {
    expect(run([sess([{ w: 62.5, r: 6 }], { at: 2 }), sess([{ w: 60, r: 12 }], { at: 1 })]).hold).toBeUndefined();
  });
});

describe('notes and text', () => {
  it('mentionsPain', () => {
    expect(mentionsPain('slight pain at the bottom')).toBe(true);
    expect(mentionsPain('knee tweaked')).toBe(true);
    expect(mentionsPain('Hurts a bit')).toBe(true);
    expect(mentionsPain('no pain')).toBe(false);
    expect(mentionsPain('pain-free today')).toBe(false);
    expect(mentionsPain('Stop if it hurts')).toBe(false);
    expect(mentionsPain('Painted the garage, legs tired')).toBe(false);
    expect(mentionsPain(null)).toBe(false);
  });
  it('secondsText', () => {
    expect(secondsText(45)).toBe('45 s');
    expect(secondsText(90)).toBe('1:30');
    expect(secondsText(3723)).toBe('1:02:03');
  });
});
