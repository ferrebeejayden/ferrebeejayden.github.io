/**
 * Machine setup for an exercise's About tab: for each machine this exercise was set up for
 * (saved settings) or logged on (workouts), the person's own note on the machine
 * (`equipment.notes`) and the settings recorded with the latest workout on it
 * (`exercise_logs.settings_json`). The saved settings themselves are shown elsewhere on the tab,
 * so workout settings that are the same as a saved set for that machine are left out.
 *
 * Read only; nothing here writes or leaves the device.
 */
import { db } from '../driver';
import { ALIVE, parseJson } from '../helpers';

export interface MachineSetupNote {
  equipmentId: string;
  /** The machine's name. */
  name: string;
  gymName: string | null;
  /** The person's note on the machine, trimmed (null when there is none). */
  notes: string | null;
  /** Settings recorded with the latest workout on this machine, when they add something. */
  lastSettings: Record<string, string> | null;
  /** When that workout was (ms), with `lastSettings`. */
  lastUsedAt: number | null;
}

/** Non-empty string values only, keys in their saved order. */
function cleanValues(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (x == null) continue;
    const s = String(x).trim();
    if (s) out[k] = s;
  }
  return out;
}

/** Same keys and values, in any order. */
function sameValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] === a[k]);
}

export function machineSetupForExercise(exerciseId: string): MachineSetupNote[] {
  const machines = db().all<{ id: string; name: string; notes: string | null; gymName: string | null }>(
    `SELECT q.id, q.name, q.notes, g.name AS gymName
     FROM equipment q LEFT JOIN gyms g ON g.id = q.gym_id AND g.${ALIVE}
     WHERE q.${ALIVE} AND q.id IN (
       SELECT equipment_id FROM equipment_settings WHERE exercise_id = ? AND equipment_id IS NOT NULL AND ${ALIVE}
       UNION SELECT l.equipment_id FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id
         WHERE l.exercise_id = ? AND l.equipment_id IS NOT NULL AND l.${ALIVE} AND s.${ALIVE})
     ORDER BY q.name COLLATE NOCASE, q.id`,
    [exerciseId, exerciseId],
  );
  const out: MachineSetupNote[] = [];
  for (const m of machines) {
    const notes = m.notes?.trim() || null;
    const saved = db()
      .all<{ values_json: string }>(`SELECT values_json FROM equipment_settings WHERE exercise_id = ? AND equipment_id = ? AND ${ALIVE}`, [exerciseId, m.id])
      .map((r) => cleanValues(parseJson(r.values_json, {})));
    // The latest workout on this machine that recorded any settings.
    const logs = db().all<{ settings_json: string; performed_at: number }>(
      `SELECT l.settings_json, l.performed_at FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id
       WHERE l.exercise_id = ? AND l.equipment_id = ? AND l.${ALIVE} AND s.${ALIVE} AND l.settings_json NOT IN ('', '{}')
       ORDER BY l.performed_at DESC LIMIT 5`,
      [exerciseId, m.id],
    );
    let lastSettings: Record<string, string> | null = null;
    let lastUsedAt: number | null = null;
    for (const l of logs) {
      const v = cleanValues(parseJson(l.settings_json, {}));
      if (!Object.keys(v).length) continue;
      if (!saved.some((s) => sameValues(s, v))) {
        lastSettings = v;
        lastUsedAt = l.performed_at;
      }
      break;
    }
    if (notes || lastSettings) out.push({ equipmentId: m.id, name: m.name, gymName: m.gymName, notes, lastSettings, lastUsedAt });
  }
  return out;
}
