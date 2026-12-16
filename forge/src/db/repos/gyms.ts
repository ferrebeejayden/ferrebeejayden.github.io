import { cleanKeys, EQUIPMENT_ITEMS, isEquipmentItem, splitKeys, type EquipmentItem, type EquipmentKey } from '@/core/training/equipmentItems';
import { EQUIPMENT, type EquipmentType } from '@/core/types';
import { validateVideoUrl } from '@/core/videoLinks';

import { emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, now, parseJson, remove, update } from '../helpers';
import { jsonStringRecord } from '../jsonShape';
import { equipmentUsedAtGym } from './analytics';
import { getPreferences } from './settings';

export interface Gym {
  id: string;
  name: string;
  notes: string | null;
  is_default: number;
  /** 1.5: equipment kinds (EquipmentType[], JSON) marked as not available at this gym. */
  unavailable_json?: string | null;
}

export interface Equipment {
  id: string;
  gym_id: string | null;
  name: string;
  kind: string;
  brand: string | null;
  model: string | null;
  increment_kg: number | null;
  base_weight_kg: number | null;
  notes: string | null;
  photo_uri: string | null;
  /** A video link for this machine (1.4); https only. */
  video_url?: string | null;
}

export interface EquipmentSettings {
  id: string;
  exercise_id: string;
  gym_id: string | null;
  equipment_id: string | null;
  values: Record<string, string>;
  notes: string | null;
  photo_uri: string | null;
  last_used_at: number | null;
}

/** Standard machine-setup fields. Users can add any custom key too. */
export const SETTING_FIELDS: { key: string; label: string; placeholder: string }[] = [
  { key: 'seat', label: 'Seat height', placeholder: 'e.g. 4' },
  { key: 'backrest', label: 'Backrest position', placeholder: 'e.g. 3' },
  { key: 'bench_angle', label: 'Bench angle', placeholder: 'e.g. 30°' },
  { key: 'chest_pad', label: 'Chest pad', placeholder: 'e.g. 2' },
  { key: 'pad', label: 'Leg / thigh pad', placeholder: 'e.g. 5' },
  { key: 'safety', label: 'Safety stops', placeholder: 'e.g. pin 7' },
  { key: 'cable_height', label: 'Cable height', placeholder: 'e.g. 12' },
  { key: 'attachment', label: 'Handle / attachment', placeholder: 'e.g. rope' },
  { key: 'grip', label: 'Grip / width', placeholder: 'e.g. 1 thumb from ring' },
  { key: 'feet', label: 'Foot placement', placeholder: 'e.g. high & wide' },
  { key: 'start', label: 'Starting position', placeholder: 'e.g. 2nd hole' },
  { key: 'brand', label: 'Machine brand', placeholder: 'e.g. Hammer Strength' },
  { key: 'model', label: 'Machine model', placeholder: 'e.g. MTS Incline' },
  { key: 'increment', label: 'Weight increments', placeholder: 'e.g. 5 lb' },
];

export const settingLabel = (key: string) => SETTING_FIELDS.find((f) => f.key === key)?.label ?? key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function listGyms(): Gym[] {
  return db().all<Gym>(`SELECT * FROM gyms WHERE ${ALIVE} ORDER BY is_default DESC, name`);
}

export function getGym(id: string): Gym | null {
  return db().get<Gym>(`SELECT * FROM gyms WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

export function saveGym(g: { id?: string; name: string; notes?: string | null; is_default?: boolean }): string {
  if (!g.name.trim()) throw new Error('Gym name is required');
  return db().tx(() => {
    if (g.is_default) db().run('UPDATE gyms SET is_default = 0, updated_at = ? WHERE is_default = 1', [now()]);
    if (g.id) {
      update('gyms', g.id, { name: g.name.trim(), notes: g.notes ?? null, is_default: g.is_default ? 1 : 0 });
      return g.id;
    }
    const first = !db().get(`SELECT id FROM gyms WHERE ${ALIVE}`);
    return insert('gyms', { name: g.name.trim(), notes: g.notes ?? null, is_default: g.is_default || first ? 1 : 0 });
  });
}

export function deleteGym(id: string): void {
  remove('gyms', id);
}

const KNOWN_EQUIPMENT = new Set<string>(EQUIPMENT);

/** Equipment kinds marked as not available at a gym (never bodyweight; unknown kinds dropped). */
export function gymUnavailableEquipment(gymId: string | null | undefined): EquipmentType[] {
  if (!gymId) return [];
  const r = db().get<{ unavailable_json: string | null }>(`SELECT unavailable_json FROM gyms WHERE id = ? AND ${ALIVE}`, [gymId]);
  const list = parseJson<unknown>(r?.unavailable_json, []);
  return Array.isArray(list) ? [...new Set(list.filter((k): k is EquipmentType => typeof k === 'string' && KNOWN_EQUIPMENT.has(k) && k !== 'bodyweight'))] : [];
}

/**
 * Replaces the list of equipment kinds that are not available at a gym (bodyweight is ignored).
 * Specific items marked missing (a leg press, a pec deck…) are kept as they are.
 */
export function setGymUnavailableEquipment(gymId: string, kinds: readonly EquipmentType[]): void {
  const clean = EQUIPMENT.filter((k) => k !== 'bodyweight' && kinds.includes(k));
  writeMissing(gymId, [...clean, ...gymMissingItems(gymId)]);
}

function writeMissing(gymId: string, keys: readonly EquipmentKey[]): void {
  const clean = cleanKeys(keys);
  update('gyms', gymId, { unavailable_json: clean.length ? json(clean) : null });
}

/**
 * 1.5.1: everything marked as not at a gym: equipment kinds and specific items (leg press, pec
 * deck, adjustable bench…), in one list. Stored in the same column as the kinds; older versions
 * read the kinds and ignore the items.
 */
export function gymMissingKeys(gymId: string | null | undefined): EquipmentKey[] {
  if (!gymId) return [];
  const r = db().get<{ unavailable_json: string | null }>(`SELECT unavailable_json FROM gyms WHERE id = ? AND ${ALIVE}`, [gymId]);
  return cleanKeys(parseJson<unknown>(r?.unavailable_json, []));
}

/** Specific items marked as not at a gym. */
export function gymMissingItems(gymId: string | null | undefined): EquipmentItem[] {
  return gymMissingKeys(gymId).filter(isEquipmentItem);
}

/** Replaces everything marked as not at a gym (kinds and items). */
export function setGymMissingKeys(gymId: string, keys: readonly string[]): void {
  const { kinds, items } = splitKeys(keys);
  writeMissing(gymId, [...kinds, ...EQUIPMENT_ITEMS.filter((k) => items.includes(k))]);
}

/** Marks one kind or item as not at a gym (or there again). */
export function setGymKeyMissing(gymId: string, key: EquipmentKey, missing = true): void {
  const current = gymMissingKeys(gymId);
  setGymMissingKeys(gymId, missing ? [...current, key] : current.filter((k) => k !== key));
}

/** The active gym's name and what is marked as not there (null: no active gym). */
export function activeGymEquipment(): { id: string; name: string; missing: EquipmentKey[] } | null {
  const id = getPreferences().active_gym_id;
  const gym = id ? getGym(id) : null;
  return gym ? { id: gym.id, name: gym.name, missing: gymMissingKeys(gym.id) } : null;
}

/** Marks one kind of equipment as not available (or available again) at a gym. */
export function setEquipmentUnavailable(gymId: string, kind: EquipmentType, unavailable = true): void {
  const current = gymUnavailableEquipment(gymId);
  const next = unavailable ? [...current, kind] : current.filter((k) => k !== kind);
  setGymUnavailableEquipment(gymId, next);
}

/**
 * What you can use at a gym, for the library's "My gym" filter: equipment added to it,
 * equipment you've logged there, and bodyweight (always), minus anything marked as not
 * available there. Unknown equipment kinds are ignored.
 */
export function gymEquipment(gymId: string): EquipmentType[] {
  const kinds = listEquipment(gymId)
    .map((e) => e.kind)
    .filter((k): k is EquipmentType => KNOWN_EQUIPMENT.has(k));
  const unavailable = new Set(gymUnavailableEquipment(gymId));
  return [...new Set<EquipmentType>([...kinds, ...equipmentUsedAtGym(gymId), 'bodyweight'])].filter((k) => !unavailable.has(k));
}

export function listEquipment(gymId?: string | null): Equipment[] {
  return gymId ? db().all<Equipment>(`SELECT * FROM equipment WHERE gym_id = ? AND ${ALIVE} ORDER BY name`, [gymId]) : db().all<Equipment>(`SELECT * FROM equipment WHERE ${ALIVE} ORDER BY name`);
}

export function getEquipment(id: string): Equipment | null {
  return db().get<Equipment>(`SELECT * FROM equipment WHERE id = ?`, [id]) ?? null;
}

/** A machine's video link as it will be stored: trimmed, checked, null when empty. Throws for an invalid link. */
function checkedVideoUrl(url: string | null | undefined): string | null | undefined {
  if (url === undefined) return undefined;
  if (url == null || !url.trim()) return null;
  const check = validateVideoUrl(url);
  if (!check.ok) throw new Error(check.error);
  return check.url;
}

/**
 * Adds or edits a machine. `video_url` is only changed when it is passed (null removes it);
 * an invalid link throws before anything is saved.
 */
export function saveEquipment(e: Partial<Equipment> & { name: string }): string {
  if (!e.name.trim()) throw new Error('Name is required');
  const videoUrl = checkedVideoUrl(e.video_url);
  const row = {
    gym_id: e.gym_id ?? null,
    name: e.name.trim(),
    kind: e.kind ?? 'other',
    brand: e.brand ?? null,
    model: e.model ?? null,
    increment_kg: e.increment_kg ?? null,
    base_weight_kg: e.base_weight_kg ?? null,
    notes: e.notes ?? null,
    photo_uri: e.photo_uri ?? null,
    ...(videoUrl !== undefined ? { video_url: videoUrl } : {}),
  };
  if (e.id) {
    update('equipment', e.id, row);
    return e.id;
  }
  return insert('equipment', row);
}

export function deleteEquipment(id: string): void {
  remove('equipment', id);
}

/** Saves (or with null / an empty string, removes) a machine's video link. Throws for an invalid link. */
export function setEquipmentVideoUrl(id: string, url: string | null): string | null {
  const v = checkedVideoUrl(url) ?? null;
  update('equipment', id, { video_url: v });
  return v;
}

export interface MachineVideo {
  equipmentId: string;
  name: string;
  gymId: string | null;
  gymName: string | null;
  videoUrl: string;
}

/**
 * Machines with a video link that this exercise has been done on or set up for (saved settings
 * or logged workouts), by name.
 */
export function machineVideosForExercise(exerciseId: string): MachineVideo[] {
  return db().all<MachineVideo>(
    `SELECT q.id AS equipmentId, q.name, q.gym_id AS gymId, g.name AS gymName, q.video_url AS videoUrl
     FROM equipment q LEFT JOIN gyms g ON g.id = q.gym_id AND g.${ALIVE}
     WHERE q.${ALIVE} AND q.video_url IS NOT NULL AND q.video_url != '' AND q.id IN (
       SELECT equipment_id FROM equipment_settings WHERE exercise_id = ? AND equipment_id IS NOT NULL AND ${ALIVE}
       UNION SELECT equipment_id FROM exercise_logs WHERE exercise_id = ? AND equipment_id IS NOT NULL AND ${ALIVE})
     ORDER BY q.name`,
    [exerciseId, exerciseId],
  );
}

type SettingsRow = Omit<EquipmentSettings, 'values'> & { values_json: string };
const mapSettings = (r: SettingsRow): EquipmentSettings => ({ ...r, values: jsonStringRecord(r.values_json) });

/** Latest settings for an exercise at a gym (separate per gym; null gym = "no gym"). */
export function getEquipmentSettings(exerciseId: string, gymId: string | null): EquipmentSettings | null {
  const r = db().get<SettingsRow>(`SELECT * FROM equipment_settings WHERE exercise_id = ? AND IFNULL(gym_id,'') = IFNULL(?, '') AND ${ALIVE}`, [exerciseId, gymId]);
  return r ? mapSettings(r) : null;
}

export function listSettingsForExercise(exerciseId: string): (EquipmentSettings & { gym_name: string | null })[] {
  return db()
    .all<SettingsRow & { gym_name: string | null }>(
      `SELECT es.*, g.name AS gym_name FROM equipment_settings es LEFT JOIN gyms g ON g.id = es.gym_id WHERE es.exercise_id = ? AND es.${ALIVE} ORDER BY es.last_used_at DESC`,
      [exerciseId],
    )
    .map((r) => ({ ...mapSettings(r), gym_name: r.gym_name }));
}

export function saveEquipmentSettings(
  exerciseId: string,
  gymId: string | null,
  patch: { values?: Record<string, string>; notes?: string | null; photoUri?: string | null; equipmentId?: string | null },
  opts: { emit?: boolean } = {},
): void {
  const existing = getEquipmentSettings(exerciseId, gymId);
  const values = Object.fromEntries(Object.entries(patch.values ?? existing?.values ?? {}).filter(([, v]) => v != null && String(v).trim() !== ''));
  const t = now();
  if (existing) {
    db().run(`UPDATE equipment_settings SET values_json = ?, notes = ?, photo_uri = ?, equipment_id = ?, last_used_at = ?, updated_at = ? WHERE id = ?`, [
      json(values),
      patch.notes !== undefined ? patch.notes : existing.notes,
      patch.photoUri !== undefined ? patch.photoUri : existing.photo_uri,
      patch.equipmentId !== undefined ? patch.equipmentId : existing.equipment_id,
      t,
      t,
      existing.id,
    ]);
  } else {
    insert(
      'equipment_settings',
      { exercise_id: exerciseId, gym_id: gymId, equipment_id: patch.equipmentId ?? null, values_json: json(values), notes: patch.notes ?? null, photo_uri: patch.photoUri ?? null, last_used_at: t },
      { emit: false },
    );
  }
  if (opts.emit !== false) emit('equipment_settings');
}

/**
 * Latest setup used for an exercise on one specific machine: the saved per-gym settings when
 * they were for this machine, otherwise the most recent workout on it (history is the record).
 */
export function machineSettings(exerciseId: string, equipmentId: string, gymId: string | null): Record<string, string> | null {
  const saved = getEquipmentSettings(exerciseId, gymId);
  if (saved && saved.equipment_id === equipmentId && Object.keys(saved.values).length) return saved.values;
  const r = db().get<{ settings_json: string }>(
    `SELECT l.settings_json FROM exercise_logs l JOIN workout_sessions s ON s.id = l.session_id WHERE l.exercise_id = ? AND l.equipment_id = ? AND l.${ALIVE} AND s.${ALIVE} ORDER BY l.performed_at DESC LIMIT 1`,
    [exerciseId, equipmentId],
  );
  return r ? jsonStringRecord(r.settings_json) : null;
}

/** All saved exercise settings at a gym (for the gym page). */
export function listSettingsForGym(gymId: string): (EquipmentSettings & { exercise_name: string })[] {
  return db()
    .all<SettingsRow & { exercise_name: string }>(`SELECT es.*, e.name AS exercise_name FROM equipment_settings es JOIN exercises e ON e.id = es.exercise_id WHERE es.gym_id = ? AND es.${ALIVE} ORDER BY e.name`, [gymId])
    .map((r) => ({ ...mapSettings(r), exercise_name: r.exercise_name }));
}
