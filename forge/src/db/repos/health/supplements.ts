/**
 * Supplements: name, dose and unit exactly as the user enters them, a weekday schedule with
 * optional times, and a log of doses taken. Forge never suggests what or how much to take.
 */
import { atMinutes } from '@/core/health/sleep';
import { doseAdherence, isScheduled, streak, type StreakResult } from '@/core/health/habits';
import { addDays, dayKey, type DayKey } from '@/core/dates';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, remove, update } from '../../helpers';
import { jsonNumbers, jsonStrings } from '../../jsonShape';

export interface Supplement {
  id: string;
  name: string;
  dose: number | null;
  unit: string | null;
  days: number[];
  times: string[];
  reminders: boolean;
  active: boolean;
  notes: string | null;
  position: number;
  created_at: number;
}

export interface SupplementInput {
  name: string;
  dose?: number | null;
  unit?: string | null;
  days?: number[];
  times?: string[];
  reminders?: boolean;
  active?: boolean;
  notes?: string | null;
}

export interface SupplementLog {
  id: string;
  supplement_id: string;
  date: DayKey;
  taken_at: number;
  dose: number | null;
}

type Raw = Omit<Supplement, 'days' | 'times' | 'reminders' | 'active'> & { days_json: string; times_json: string; reminders: number; active: number };
const map = (r: Raw): Supplement => ({ ...r, days: jsonNumbers(r.days_json, [0, 1, 2, 3, 4, 5, 6], { min: 0, max: 6, int: true }), times: jsonStrings(r.times_json), reminders: !!r.reminders, active: !!r.active });

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateSupplement(i: SupplementInput): string | null {
  if (!i.name.trim()) return 'Enter a name.';
  if (i.dose != null && !(i.dose > 0)) return 'Dose must be a positive number (or leave it empty).';
  if (i.days && !i.days.length) return 'Pick at least one day.';
  if (i.times?.some((t) => !HM.test(t))) return 'Times must be HH:MM.';
  return null;
}

export function saveSupplement(i: SupplementInput, id?: string): string {
  const err = validateSupplement(i);
  if (err) throw new Error(err);
  const row = {
    name: i.name.trim(),
    dose: i.dose ?? null,
    unit: i.unit?.trim() || null,
    days_json: json([...new Set(i.days ?? [0, 1, 2, 3, 4, 5, 6])].sort()),
    times_json: json([...new Set(i.times ?? [])].sort()),
    reminders: i.reminders ?? false,
    active: i.active ?? true,
    notes: i.notes?.trim() || null,
  };
  if (id) {
    update('supplements', id, row);
    return id;
  }
  const pos = db().get<{ p: number | null }>(`SELECT MAX(position) AS p FROM supplements WHERE ${ALIVE}`)?.p ?? -1;
  return insert('supplements', { ...row, position: pos + 1 });
}

export const deleteSupplement = (id: string) => remove('supplements', id);

export function getSupplement(id: string): Supplement | null {
  const r = db().get<Raw>(`SELECT * FROM supplements WHERE id = ? AND ${ALIVE}`, [id]);
  return r ? map(r) : null;
}

export function listSupplements(opts: { includeInactive?: boolean } = {}): Supplement[] {
  return db()
    .all<Raw>(`SELECT * FROM supplements WHERE ${ALIVE} ${opts.includeInactive ? '' : 'AND active = 1'} ORDER BY position, created_at`)
    .map(map);
}

/** Records a dose taken (snapshotting the dose as configured, unless one is given). */
export function logSupplement(supplementId: string, date: DayKey, opts: { at?: number; dose?: number | null } = {}): string {
  const s = getSupplement(supplementId);
  // A dose logged for a past day is placed at midday of that day, so taken_at and date agree.
  const at = opts.at ?? (date === dayKey(Date.now()) ? Date.now() : atMinutes(date, 12 * 60));
  return insert('supplement_logs', { supplement_id: supplementId, date, taken_at: at, dose: opts.dose !== undefined ? opts.dose : (s?.dose ?? null) });
}

export const deleteSupplementLog = (id: string) => remove('supplement_logs', id);

export function getSupplementLog(id: string): SupplementLog | null {
  return db().get<SupplementLog>(`SELECT * FROM supplement_logs WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

/** Edits a logged dose (time taken and/or amount). Moving it to another day re-files it. */
export function updateSupplementLog(id: string, patch: { at?: number; dose?: number | null }, nowMs = Date.now()): void {
  if (patch.at != null && patch.at > nowMs + 5 * 60000) throw new Error('That time is in the future.');
  if (patch.dose != null && !(patch.dose > 0)) throw new Error('Dose must be a positive number (or leave it empty).');
  const p: Record<string, string | number | null> = {};
  if (patch.at != null) Object.assign(p, { taken_at: patch.at, date: dayKey(patch.at) });
  if (patch.dose !== undefined) p.dose = patch.dose;
  update('supplement_logs', id, p);
}

export function supplementLogs(date: DayKey): SupplementLog[] {
  return db().all<SupplementLog>(`SELECT * FROM supplement_logs WHERE ${ALIVE} AND date = ? ORDER BY taken_at`, [date]);
}

/** Doses due per scheduled day: one per scheduled time, or one if no times are set. */
export const dosesPerDay = (s: Supplement) => Math.max(1, s.times.length);

function counts(supplementId: string, to: DayKey): Map<DayKey, number> {
  const rows = db().all<{ date: DayKey; n: number }>(`SELECT date, COUNT(*) AS n FROM supplement_logs WHERE supplement_id = ? AND ${ALIVE} AND date <= ? GROUP BY date`, [supplementId, to]);
  return new Map(rows.map((r) => [r.date, r.n]));
}

export interface SupplementDay {
  supplement: Supplement;
  taken: number;
  due: number;
  scheduled: boolean;
  logs: SupplementLog[];
  streak: StreakResult;
}

export function supplementsForDay(date: DayKey): SupplementDay[] {
  const logs = supplementLogs(date);
  return listSupplements()
    .map((s) => {
      const sched = { target: dosesPerDay(s), days: s.days };
      const mine = logs.filter((l) => l.supplement_id === s.id);
      return { supplement: s, taken: mine.length, due: dosesPerDay(s), scheduled: isScheduled(sched, date), logs: mine, streak: streak(sched, counts(s.id, date), date, dayKey(s.created_at)) };
    })
    .sort((a, b) => Number(b.scheduled) - Number(a.scheduled) || a.supplement.position - b.supplement.position);
}

/** Adherence over the last `days` days: doses taken vs doses scheduled (see doseAdherence). */
export function supplementAdherence(supplementId: string, today: DayKey, days = 30): ReturnType<typeof doseAdherence> | null {
  const s = getSupplement(supplementId);
  if (!s) return null;
  const from = [addDays(today, -(days - 1)), dayKey(s.created_at)].sort()[1];
  return doseAdherence({ target: dosesPerDay(s), days: s.days }, counts(s.id, today), from, today, today);
}

export function reorderSupplements(ids: string[]): void {
  ids.forEach((id, i) => update('supplements', id, { position: i }, { emit: false }));
  emit('supplements');
}
