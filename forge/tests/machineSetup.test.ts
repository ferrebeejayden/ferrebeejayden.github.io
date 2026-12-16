/**
 * Machine setup on an exercise's About tab (db/repos/machineSetup.ts, features/exercises/
 * machineSetupText.ts): the person's note on each machine (equipment.notes) and the settings from
 * the latest workout on it (exercise_logs.settings_json), skipping deleted rows, other exercises
 * and settings that only repeat a saved set.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/db/driver';
import { machineSetupForExercise } from '@/db/repos/machineSetup';
import { machineSetupLines, settingsText } from '@/features/exercises/machineSetupText';

import { freshDb } from './helpers/db';

const EX = 'leg-press-machine';
const OTHER = 'chest-press-machine';
/** Noon UTC on 14 and 15 Dec 2026, so the day is the same in any test time zone within ±11 h. */
const DEC14 = Date.parse('2026-12-14T12:00:00Z');
const DEC15 = Date.parse('2026-12-15T12:00:00Z');

function machine(id: string, name: string, notes: string | null, opts: { gym?: string | null; deleted?: boolean } = {}) {
  db().run('INSERT INTO equipment (id, gym_id, name, kind, notes, created_at, updated_at, deleted_at) VALUES (?,?,?,?,?,?,?,?)', [id, opts.gym ?? null, name, 'other', notes, 1, 1, opts.deleted ? 2 : null]);
}
function gym(id: string, name: string) {
  db().run('INSERT INTO gyms (id, name, is_default, created_at, updated_at) VALUES (?,?,0,1,1)', [id, name]);
}
function session(id: string, at: number, deleted = false) {
  db().run('INSERT INTO workout_sessions (id, name, started_at, date, created_at, updated_at, deleted_at) VALUES (?,?,?,?,?,?,?)', [id, 'Legs', at, '2026-12-14', at, at, deleted ? at + 1 : null]);
}
function log(id: string, sessionId: string, exerciseId: string, equipmentId: string | null, settings: string, at: number, deleted = false) {
  db().run('INSERT INTO exercise_logs (id, session_id, exercise_id, exercise_name, equipment_id, settings_json, performed_at, created_at, updated_at, deleted_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [
    id,
    sessionId,
    exerciseId,
    exerciseId,
    equipmentId,
    settings,
    at,
    at,
    at,
    deleted ? at + 1 : null,
  ]);
}
function saved(id: string, exerciseId: string, gymId: string | null, equipmentId: string | null, values: string) {
  db().run('INSERT INTO equipment_settings (id, exercise_id, gym_id, equipment_id, values_json, created_at, updated_at) VALUES (?,?,?,?,?,1,1)', [id, exerciseId, gymId, equipmentId, values]);
}

beforeEach(async () => {
  await freshDb();
});

describe('machine setup notes', () => {
  it('is empty with no machines', () => {
    expect(machineSetupForExercise(EX)).toEqual([]);
  });

  it('shows a machine note and the latest workout settings, by machine name', () => {
    gym('g1', 'Town Gym');
    machine('m-b', 'Leg Press B', null);
    machine('m-a', 'leg press A', '  Seat pin sticks; use the left hole.  ', { gym: 'g1' });
    session('s1', DEC14);
    session('s2', DEC15);
    log('l1', 's1', EX, 'm-b', '{"seat":"3"}', DEC14);
    log('l2', 's2', EX, 'm-b', '{"seat":"5","pad":"2"}', DEC15);
    log('l3', 's2', EX, 'm-a', '{}', DEC15);
    expect(machineSetupForExercise(EX)).toEqual([
      { equipmentId: 'm-a', name: 'leg press A', gymName: 'Town Gym', notes: 'Seat pin sticks; use the left hole.', lastSettings: null, lastUsedAt: null },
      { equipmentId: 'm-b', name: 'Leg Press B', gymName: null, notes: null, lastSettings: { seat: '5', pad: '2' }, lastUsedAt: DEC15 },
    ]);
  });

  it('uses the latest workout that recorded settings, ignoring empty ones and blank values', () => {
    machine('m', 'Leg Press', null);
    session('s1', DEC14);
    session('s2', DEC15);
    log('l1', 's1', EX, 'm', '{"seat":"4","feet":" "}', DEC14);
    log('l2', 's2', EX, 'm', '{}', DEC15);
    expect(machineSetupForExercise(EX)).toEqual([{ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: null, lastSettings: { seat: '4' }, lastUsedAt: DEC14 }]);
  });

  it('leaves out workout settings that repeat the saved settings for that machine', () => {
    gym('g1', 'Town Gym');
    machine('m', 'Leg Press', 'Squeaky footplate');
    saved('es1', EX, 'g1', 'm', '{"seat":"4","pad":"2"}');
    session('s1', DEC14);
    log('l1', 's1', EX, 'm', '{"pad":"2","seat":"4"}', DEC14);
    expect(machineSetupForExercise(EX)).toEqual([{ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: 'Squeaky footplate', lastSettings: null, lastUsedAt: null }]);
  });

  it('lists a machine known only from saved settings when it has a note', () => {
    machine('m', 'Hack Squat', 'Use the second safety hole');
    saved('es1', EX, null, 'm', '{"safety":"2"}');
    expect(machineSetupForExercise(EX).map((m) => m.notes)).toEqual(['Use the second safety hole']);
  });

  it('skips deleted machines, deleted workouts, other exercises and machines with nothing to add', () => {
    machine('gone', 'Old Press', 'Broken', {});
    db().run('UPDATE equipment SET deleted_at = 5 WHERE id = ?', ['gone']);
    machine('m1', 'Press One', null);
    machine('m2', 'Press Two', '   ');
    machine('m3', 'Press Three', 'Other exercise only');
    session('s-live', DEC14);
    session('s-dead', DEC15, true);
    log('l1', 's-live', EX, 'gone', '{"seat":"1"}', DEC14);
    log('l2', 's-dead', EX, 'm1', '{"seat":"2"}', DEC15);
    log('l3', 's-live', EX, 'm1', '{"seat":"9"}', DEC14, true);
    log('l4', 's-live', EX, 'm2', '{}', DEC14);
    log('l5', 's-live', OTHER, 'm3', '{"seat":"3"}', DEC14);
    log('l6', 's-live', EX, null, '{"seat":"7"}', DEC14);
    expect(machineSetupForExercise(EX)).toEqual([]);
    expect(machineSetupForExercise(OTHER).map((m) => m.equipmentId)).toEqual(['m3']);
  });

  it('survives malformed settings JSON', () => {
    machine('m', 'Leg Press', 'Note');
    session('s1', DEC14);
    log('l1', 's1', EX, 'm', 'not json', DEC14);
    log('l2', 's1', EX, 'm', '[1,2]', DEC14 - 1000);
    expect(machineSetupForExercise(EX)).toEqual([{ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: 'Note', lastSettings: null, lastUsedAt: null }]);
  });
});

describe('machine setup text', () => {
  it('names standard settings and keeps custom keys readable', () => {
    expect(settingsText({ seat: '5', pad: '2', hole_count: '3' })).toBe('Seat height: 5 · Leg / thigh pad: 2 · Hole count: 3');
  });

  it('shows the note, then the latest workout with its day', () => {
    expect(machineSetupLines({ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: 'Squeaky', lastSettings: { seat: '5' }, lastUsedAt: DEC14 })).toEqual([
      'Note: Squeaky',
      'Last workout (Mon, Dec 14): Seat height: 5',
    ]);
    expect(machineSetupLines({ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: null, lastSettings: { seat: '5' }, lastUsedAt: null })).toEqual(['Last workout: Seat height: 5']);
    expect(machineSetupLines({ equipmentId: 'm', name: 'Leg Press', gymName: null, notes: 'Only a note', lastSettings: null, lastUsedAt: null })).toEqual(['Note: Only a note']);
  });
});
