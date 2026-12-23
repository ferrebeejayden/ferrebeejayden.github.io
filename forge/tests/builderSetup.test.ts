/**
 * Machine setup on the builder's Setup tab (features/builder/data builderSetup / saveBuilderSetup):
 * seat, backrest, cable height, grip, attachment… and the person's own setup notes are saved to
 * the same per-gym store the active workout uses (equipment_settings), so a workout started at
 * that gym shows them. Each gym keeps its own. The fields shown follow the equipment
 * (features/workout/setup). Setup notes typed during a workout are saved back too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { db } from '@/db/driver';
import { getEffectiveExercise, invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { getEquipmentSettings, listSettingsForGym, saveEquipment, saveGym, SETTING_FIELDS } from '@/db/repos/gyms';
import { updatePreferences } from '@/db/repos/settings';
import { saveTemplate } from '@/db/repos/templates';
import { builderSetup, exerciseFromLibrary, saveBuilderSetup } from '@/features/builder/data';
import { draftFromTemplate } from '@/features/workout/build';
import { setupFields } from '@/features/workout/setup';
import { getPreferences } from '@/db/repos/settings';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

const PULLDOWN = 'lat-pulldown-selectorized';
const FLY = 'rear-delt-fly-cable';

let townGym: string;
let homeGym: string;

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
  townGym = saveGym({ name: 'Town Gym', is_default: true });
  homeGym = saveGym({ name: 'Home Gym' });
  updatePreferences({ unit_weight: 'kg', active_gym_id: townGym, auto_rest_timer: false });
  useWorkout.setState({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
  useRestTimer.setState({ timer: null });
});

function pullA(equipmentId: string | null = null) {
  const a = { ...exerciseFromLibrary(PULLDOWN, {})!, equipmentId };
  const b = exerciseFromLibrary(FLY, {})!;
  return saveTemplate({ name: 'Pull A', folderId: null, notes: null, warmupNotes: null, color: null, defaults: {}, exercises: [a, b] });
}

const workoutAt = (tid: string, gymId: string | null) => draftFromTemplate(tid, { gymId, prefs: getPreferences() })!;

describe('machine setup in the builder', () => {
  it('shows only the fields that fit the equipment, the rest one tap away', () => {
    const all = SETTING_FIELDS.map((f) => f.key);
    const machine = setupFields({ equipment: getEffectiveExercise(PULLDOWN)!.equipment, loadType: getEffectiveExercise(PULLDOWN)!.loadType, filled: [], all });
    expect(machine.fields).toEqual(['seat', 'backrest', 'chest_pad', 'pad', 'start']);
    const cable = setupFields({ equipment: getEffectiveExercise(FLY)!.equipment, loadType: getEffectiveExercise(FLY)!.loadType, filled: [], all });
    expect(cable.fields).toEqual(['cable_height', 'attachment', 'grip', 'start']);
    expect(cable.more).toContain('seat');
    // A field already filled in always shows.
    expect(setupFields({ equipment: 'cable', loadType: 'stack', filled: ['seat'], all }).fields[0]).toBe('seat');
  });

  it('saves to the active gym, and a workout there starts with it', () => {
    const tid = pullA();
    expect(builderSetup(FLY, townGym, null)).toEqual({ equipmentId: null, equipmentName: null, values: {}, notes: null });
    saveBuilderSetup(FLY, townGym, null, { values: { cable_height: '12', attachment: ' D-handles ', grip: '' }, notes: '  Left cable column  ' });
    saveBuilderSetup(PULLDOWN, townGym, null, { values: { seat: '4', pad: '3' }, notes: null });
    expect(getEquipmentSettings(FLY, townGym)).toMatchObject({ values: { cable_height: '12', attachment: 'D-handles' }, notes: 'Left cable column' });
    expect(builderSetup(FLY, townGym, null)).toMatchObject({ values: { cable_height: '12', attachment: 'D-handles' }, notes: 'Left cable column' });

    // Started the usual way (the store, at the active gym).
    expect(useWorkout.getState().startTemplate(tid)).toBe(true);
    const d = useWorkout.getState().draft!;
    expect(d.gymId).toBe(townGym);
    const [pulldown, fly] = d.exercises;
    expect(pulldown!.settings).toEqual({ seat: '4', pad: '3' });
    expect(pulldown!.setupNotes).toBeUndefined();
    expect(fly!.settings).toEqual({ cable_height: '12', attachment: 'D-handles' });
    expect(fly!.setupNotes).toBe('Left cable column');
  });

  it('keeps a separate setup at each gym', () => {
    const tid = pullA();
    saveBuilderSetup(PULLDOWN, townGym, null, { values: { seat: '4' }, notes: 'Town: the newer machine' });
    saveBuilderSetup(PULLDOWN, homeGym, null, { values: { seat: '7', backrest: '2' }, notes: null });
    expect(workoutAt(tid, townGym).exercises[0]!).toMatchObject({ settings: { seat: '4' }, setupNotes: 'Town: the newer machine' });
    expect(workoutAt(tid, homeGym).exercises[0]!.settings).toEqual({ seat: '7', backrest: '2' });
    expect(workoutAt(tid, homeGym).exercises[0]!.setupNotes).toBeUndefined();
    // Editing one gym's setup leaves the other alone.
    saveBuilderSetup(PULLDOWN, homeGym, null, { values: { seat: '8' }, notes: null });
    expect(workoutAt(tid, townGym).exercises[0]!.settings).toEqual({ seat: '4' });
    expect(listSettingsForGym(townGym)).toHaveLength(1);
    expect(listSettingsForGym(homeGym)).toHaveLength(1);
  });

  it('is saved for the machine the workout uses: the one planned, or the one used there last', () => {
    const machine = saveEquipment({ gym_id: townGym, name: 'Pulldown by the window', kind: 'machine_selectorized' });
    const tid = pullA(machine);
    expect(builderSetup(PULLDOWN, townGym, machine)).toMatchObject({ equipmentId: machine, equipmentName: 'Pulldown by the window' });
    saveBuilderSetup(PULLDOWN, townGym, machine, { values: { seat: '5', pad: '2' }, notes: null });
    expect(getEquipmentSettings(PULLDOWN, townGym)!.equipment_id).toBe(machine);
    const ex = workoutAt(tid, townGym).exercises[0]!;
    expect(ex.equipmentId).toBe(machine);
    expect(ex.settings).toEqual({ seat: '5', pad: '2' });
    // At a gym where that machine isn't, the setup there is its own.
    expect(builderSetup(PULLDOWN, homeGym, machine).equipmentId).toBeNull();
    expect(workoutAt(tid, homeGym).exercises[0]!.settings).toEqual({});

    // No machine planned: the one used at the gym last time, so the workout shows what was typed.
    const other = saveEquipment({ gym_id: homeGym, name: 'Old pulldown', kind: 'machine_selectorized' });
    const t2 = pullA(null);
    updatePreferences({ active_gym_id: homeGym });
    expect(useWorkout.getState().startTemplate(t2)).toBe(true);
    useWorkout.getState().setEquipment(useWorkout.getState().draft!.exercises[0]!.id, other);
    const e = useWorkout.getState().draft!.exercises[0]!;
    useWorkout.getState().updateSet(e.id, e.sets[0]!.id, { weightKg: 50, reps: 10 });
    useWorkout.getState().completeSet(e.id, e.sets[0]!.id, { noTimer: true });
    useWorkout.getState().finish();
    expect(builderSetup(PULLDOWN, homeGym, null).equipmentId).toBe(other);
    saveBuilderSetup(PULLDOWN, homeGym, null, { values: { seat: '3' }, notes: 'Wobbly seat pin' });
    const next = workoutAt(t2, homeGym).exercises[0]!;
    expect(next.equipmentId).toBe(other);
    expect(next.settings).toEqual({ seat: '3' });
    expect(next.setupNotes).toBe('Wobbly seat pin');
  });

  it('setup notes typed during a workout are kept with the setup; untouched exercises create nothing', () => {
    const tid = pullA();
    saveBuilderSetup(FLY, townGym, null, { values: { cable_height: '12' }, notes: 'Left column' });
    const w = useWorkout.getState;
    w().startTemplate(tid);
    const [pulldown, fly] = w().draft!.exercises;
    w().updateExercise(fly!.id, { setupNotes: 'Right column today, left is broken' });
    for (const e of [pulldown!, fly!]) {
      w().updateSet(e.id, e.sets[0]!.id, { weightKg: 20, reps: 12 });
      w().completeSet(e.id, e.sets[0]!.id, { noTimer: true });
    }
    w().finish();
    expect(getEquipmentSettings(FLY, townGym)).toMatchObject({ values: { cable_height: '12' }, notes: 'Right column today, left is broken' });
    expect(builderSetup(FLY, townGym, null).notes).toBe('Right column today, left is broken');
    // The pulldown had no setup and no note: no saved setup appears for it.
    expect(getEquipmentSettings(PULLDOWN, townGym)).toBeNull();

    // Clearing the note in a workout clears it.
    w().startTemplate(tid);
    const f2 = w().draft!.exercises[1]!;
    expect(f2.setupNotes).toBe('Right column today, left is broken');
    w().updateExercise(f2.id, { setupNotes: '' });
    w().updateSet(f2.id, f2.sets[0]!.id, { weightKg: 20, reps: 12 });
    w().completeSet(f2.id, f2.sets[0]!.id, { noTimer: true });
    w().finish();
    expect(getEquipmentSettings(FLY, townGym)!.notes).toBeNull();
  });

  it('drafts from older versions (no setup note) leave a saved note as it is', () => {
    const tid = pullA();
    saveBuilderSetup(FLY, townGym, null, { values: { cable_height: '9' }, notes: 'Keep me' });
    const w = useWorkout.getState;
    w().startTemplate(tid);
    const d = w().draft!;
    // As a 1.7.0 draft restored after the update would be: no setupNotes field at all.
    const old = { ...d, exercises: d.exercises.map(({ setupNotes: _n, ...e }) => e) };
    w().startDraft(old);
    const fly = w().draft!.exercises[1]!;
    w().updateSet(fly.id, fly.sets[0]!.id, { weightKg: 20, reps: 12 });
    w().completeSet(fly.id, fly.sets[0]!.id, { noTimer: true });
    w().finish();
    expect(getEquipmentSettings(FLY, townGym)!.notes).toBe('Keep me');
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM equipment_settings')!.n).toBe(1);
  });
});
