import { describe, expect, it } from 'vitest';

import {
  addExercises,
  moveExerciseTo,
  newPlanExercise,
  replaceSession,
  setDuration,
  setExerciseNotes,
  setRepRange,
  setRest,
  setRir,
  setWarmups,
} from '@/core/training/planEdit';
import { generatePlan } from '@/core/training/planGenerator';
import { contextForPlan, resolveSession } from '@/core/training/planResolve';
import type { ExerciseInfo, PlanDraft } from '@/core/training/planTypes';
import { exerciseLibrary } from '@/data/exercises';
import { getPremadeSession, PREMADE_SESSIONS } from '@/data/premade';

const byId = new Map(exerciseLibrary().map((e) => [e.id, e]));
const lookup = (id: string): ExerciseInfo | null => byId.get(id) ?? null;
const plan = (): PlanDraft => generatePlan({ daysPerWeek: 3, sessionMinutes: 60, goal: 'hypertrophy', level: 'intermediate', equipment: 'gym', scheduleMode: 'calendar' }, lookup);
const ex = (d: PlanDraft, i = 0) => d.sessions[0]!.exercises[i]!;

describe('exercise edits in the plan preview', () => {
  it('sets reps (in order, 1–50), RIR (0–5 or none), rest (5 s steps, ≤ 10 min), warm-ups (0–5) and time', () => {
    const d = plan();
    const k = d.sessions[0]!.key;
    expect(ex(setRepRange(d, k, 0, 12, 6))).toMatchObject({ repMin: 6, repMax: 12 });
    expect(ex(setRepRange(d, k, 0, 0, 80))).toMatchObject({ repMin: 1, repMax: 50 });
    expect(ex(setRir(d, k, 0, 9)).rir).toBe(5);
    expect(ex(setRir(d, k, 0, null)).rir).toBeNull();
    expect(ex(setRest(d, k, 0, 93)).restSec).toBe(95);
    expect(ex(setRest(d, k, 0, 9999)).restSec).toBe(600);
    expect(ex(setWarmups(d, k, 0, 7)).warmups).toBe(5);
    expect(ex(setDuration(d, k, 0, 2)).durationSec).toBe(5);
    expect(ex(setExerciseNotes(d, k, 0, '  Pause at the bottom ')).notes).toBe('Pause at the bottom');
    expect(ex(setExerciseNotes(d, k, 0, '   ')).notes).toBeNull();
    expect(ex(d)).toEqual(plan().sessions[0]!.exercises[0]); // the input is unchanged
  });
  it('moves an exercise to any position and keeps the others in order', () => {
    const d = plan();
    const k = d.sessions[0]!.key;
    const ids = d.sessions[0]!.exercises.map((e) => e.exerciseId);
    const moved = moveExerciseTo(d, k, 0, ids.length - 1).sessions[0]!.exercises.map((e) => e.exerciseId);
    expect(moved).toEqual([...ids.slice(1), ids[0]]);
    expect(moveExerciseTo(d, k, 2, 0).sessions[0]!.exercises.map((e) => e.exerciseId)).toEqual([ids[2], ids[0], ids[1], ...ids.slice(3)]);
    expect(moveExerciseTo(d, k, 99, 0)).toEqual(d);
  });
  it('adds new exercises with their movement’s usual prescription, skipping duplicates', () => {
    const d = plan();
    const k = d.sessions[0]!.key;
    const curl = newPlanExercise('biceps-curl-dumbbell', lookup)!;
    expect(curl).toMatchObject({ exerciseId: 'biceps-curl-dumbbell', rir: 2, durationSec: null, notes: null });
    expect(curl.sets).toBeGreaterThan(0);
    expect(curl.repMin).toBeLessThan(curl.repMax!);
    const plank = newPlanExercise('plank', lookup)!;
    expect(plank).toMatchObject({ repMin: null, repMax: null, rir: null, durationSec: 45 });
    expect(newPlanExercise('no-such-exercise', lookup)).toBeNull();
    const first = d.sessions[0]!.exercises[0]!;
    const fresh = [curl, plank].filter((e) => !d.sessions[0]!.exercises.some((x) => x.exerciseId === e.exerciseId));
    const added = addExercises(d, k, [curl, plank, { ...first }]).sessions[0]!.exercises;
    expect(added).toHaveLength(d.sessions[0]!.exercises.length + fresh.length);
    expect(added.slice(added.length - fresh.length).map((e) => e.exerciseId)).toEqual(fresh.map((e) => e.exerciseId));
    expect(fresh.length).toBeGreaterThan(0);
  });
  it('puts another session in a slot, keeping its key, name and link to the other days', () => {
    const d = plan();
    const before = JSON.stringify(PREMADE_SESSIONS);
    const slot = d.sessions[0]!;
    const version = resolveSession(getPremadeSession('full-body-b')!, contextForPlan('gym'), lookup);
    const next = replaceSession(d, slot.key, version);
    const s = next.sessions[0]!;
    expect(s).toMatchObject({ key: slot.key, name: slot.name, group: slot.group, sourceId: 'full-body-b' });
    expect(s.exercises.map((e) => e.exerciseId)).toEqual(version.exercises.map((e) => e.exerciseId));
    expect(s.exercises[0]).not.toBe(version.exercises[0]); // a copy
    expect(next.sessions.slice(1)).toEqual(d.sessions.slice(1));
    expect(next.cycle).toEqual(d.cycle);
    expect(replaceSession(d, slot.key, version, { keepName: false }).sessions[0]!.name).toBe(version.name);
    expect(JSON.stringify(PREMADE_SESSIONS)).toBe(before);
  });
});
