/** Habits: user-defined daily targets on chosen weekdays, with counts, streaks and adherence. */
import { adherence, isDone, isScheduled, streak, type StreakResult } from '@/core/health/habits';
import { addDays, dayKey, type DayKey } from '@/core/dates';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, remove, update } from '../../helpers';
import { jsonNumbers } from '../../jsonShape';

export interface Habit {
  id: string;
  name: string;
  icon: string | null;
  target: number;
  unit: string | null;
  days: number[];
  reminder_time: string | null;
  active: boolean;
  position: number;
  created_at: number;
}

export interface HabitInput {
  name: string;
  icon?: string | null;
  target?: number;
  unit?: string | null;
  days?: number[];
  reminderTime?: string | null;
  active?: boolean;
}

type Raw = Omit<Habit, 'days' | 'active'> & { days_json: string; active: number };
const map = (r: Raw): Habit => ({ ...r, days: jsonNumbers(r.days_json, [0, 1, 2, 3, 4, 5, 6], { min: 0, max: 6, int: true }), active: !!r.active });

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateHabit(i: HabitInput): string | null {
  if (!i.name.trim()) return 'Give the habit a name.';
  if (i.target != null && (!Number.isInteger(i.target) || i.target < 1 || i.target > 1000)) return 'Target must be a whole number from 1 to 1000.';
  if (i.days && !i.days.length) return 'Pick at least one day.';
  if (i.reminderTime && !HM.test(i.reminderTime)) return 'Reminder time must be HH:MM.';
  return null;
}

export function saveHabit(i: HabitInput, id?: string): string {
  const err = validateHabit(i);
  if (err) throw new Error(err);
  const row = {
    name: i.name.trim(),
    icon: i.icon ?? null,
    target: i.target ?? 1,
    unit: i.unit?.trim() || null,
    days_json: json([...new Set(i.days ?? [0, 1, 2, 3, 4, 5, 6])].sort()),
    reminder_time: i.reminderTime || null,
    active: i.active ?? true,
  };
  if (id) {
    update('habits', id, row);
    return id;
  }
  const pos = db().get<{ p: number | null }>(`SELECT MAX(position) AS p FROM habits WHERE ${ALIVE}`)?.p ?? -1;
  return insert('habits', { ...row, position: pos + 1 });
}

export const deleteHabit = (id: string) => remove('habits', id);

export function getHabit(id: string): Habit | null {
  const r = db().get<Raw>(`SELECT * FROM habits WHERE id = ? AND ${ALIVE}`, [id]);
  return r ? map(r) : null;
}

export function listHabits(opts: { includeInactive?: boolean } = {}): Habit[] {
  return db()
    .all<Raw>(`SELECT * FROM habits WHERE ${ALIVE} ${opts.includeInactive ? '' : 'AND active = 1'} ORDER BY position, created_at`)
    .map(map);
}

export function habitValue(habitId: string, date: DayKey): number {
  return db().get<{ value: number }>(`SELECT value FROM habit_logs WHERE habit_id = ? AND date = ? AND ${ALIVE}`, [habitId, date])?.value ?? 0;
}

/** Sets the count for a day (0 clears it). (habit_id, date) is unique, tombstones included. */
export function setHabitValue(habitId: string, date: DayKey, value: number): void {
  const v = Math.max(0, Math.min(1000, Math.round(value)));
  const existing = db().get<{ id: string; deleted_at: number | null }>('SELECT id, deleted_at FROM habit_logs WHERE habit_id = ? AND date = ?', [habitId, date]);
  if (v === 0) {
    if (existing && existing.deleted_at == null) remove('habit_logs', existing.id);
    return;
  }
  if (existing) update('habit_logs', existing.id, { value: v, deleted_at: null });
  else insert('habit_logs', { habit_id: habitId, date, value: v });
}

export function incrementHabit(habitId: string, date: DayKey, delta = 1): number {
  const v = Math.max(0, habitValue(habitId, date) + delta);
  setHabitValue(habitId, date, v);
  return v;
}

export function habitValues(habitId: string, from = '0000-00-00', to = '9999-12-31'): Map<DayKey, number> {
  const rows = db().all<{ date: DayKey; value: number }>(`SELECT date, value FROM habit_logs WHERE habit_id = ? AND ${ALIVE} AND date >= ? AND date <= ?`, [habitId, from, to]);
  return new Map(rows.map((r) => [r.date, r.value]));
}

export interface HabitDay {
  habit: Habit;
  value: number;
  done: boolean;
  scheduled: boolean;
  streak: StreakResult;
}

/** Active habits for a day with today's count and streak (scheduled ones first). */
export function habitsForDay(date: DayKey): HabitDay[] {
  return listHabits()
    .map((h) => {
      const values = habitValues(h.id, '0000-00-00', date);
      const value = values.get(date) ?? 0;
      return { habit: h, value, done: isDone(h, value), scheduled: isScheduled(h, date), streak: streak(h, values, date, dayKey(h.created_at)) };
    })
    .sort((a, b) => Number(b.scheduled) - Number(a.scheduled) || a.habit.position - b.habit.position);
}

export function habitStats(habitId: string, today: DayKey): { streak: StreakResult; last7: ReturnType<typeof adherence>; last30: ReturnType<typeof adherence> } | null {
  const h = getHabit(habitId);
  if (!h) return null;
  const values = habitValues(h.id, '0000-00-00', today);
  const since = dayKey(h.created_at);
  const from = (n: number) => [addDays(today, -(n - 1)), since].sort()[1];
  return { streak: streak(h, values, today, since), last7: adherence(h, values, from(7), today, today), last30: adherence(h, values, from(30), today, today) };
}

export function reorderHabits(ids: string[]): void {
  ids.forEach((id, i) => update('habits', id, { position: i }, { emit: false }));
  emit('habits');
}
