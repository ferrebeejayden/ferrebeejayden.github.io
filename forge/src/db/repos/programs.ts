/**
 * Programs (repeating cycles of template days, with optional blocks and deloads) and the
 * calendar of scheduled workouts generated from them or added manually.
 */
import { addDays, diffDays, startOfWeek, today, type DayKey } from '@/core/dates';
import { uuid } from '@/core/ids';
import { dayStatus, type DayStatus, type PlannedDay } from '@/core/training/stats';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, now, parseJson, remove, update } from '../helpers';

export type DayKind = 'workout' | 'rest' | 'cardio' | 'active_recovery';

export interface ProgramDay {
  id: string;
  dayIndex: number;
  /** null = every week; else an override for that week (1-based). */
  week: number | null;
  kind: DayKind;
  templateId: string | null;
  label: string | null;
  notes: string | null;
}

export interface ProgramBlock {
  id: string;
  name: string;
  kind: 'accumulation' | 'intensification' | 'realization' | 'deload' | 'maintenance';
  startWeek: number;
  endWeek: number;
  /** Weekly hard-set targets per muscle (optional). */
  volumeTargets: Record<string, number>;
  intensityNote: string | null;
}

/**
 * How a training plan maps onto the calendar. "calendar": a 7-day cycle pinned to weekdays
 * (Push on Monday). "rotation": the cycle simply repeats (Push A, Pull A, Legs A, Rest, Push B…),
 * whatever the weekday.
 */
export type ScheduleMode = 'calendar' | 'rotation';

/** Descriptive facts about a plan, used by the library and the plan card. All optional. */
export interface ProgramMeta {
  split?: string;
  daysPerWeek?: number;
  level?: 'beginner' | 'intermediate' | 'advanced';
  equipment?: string;
  focus?: string;
}

export interface Program {
  id: string;
  name: string;
  description: string | null;
  goal: string | null;
  lengthWeeks: number;
  cycleDays: number;
  startDate: DayKey | null;
  status: 'draft' | 'active' | 'paused' | 'completed';
  notes: string | null;
  days: ProgramDay[];
  blocks: ProgramBlock[];
  scheduleMode?: ScheduleMode;
  /** Premade plan this was copied from. */
  sourceId?: string | null;
  meta?: ProgramMeta;
}

export interface ScheduledWorkout {
  id: string;
  date: DayKey;
  kind: DayKind;
  title: string | null;
  template_id: string | null;
  program_id: string | null;
  program_day_id: string | null;
  program_week: number | null;
  is_deload: number;
  status: 'planned' | 'completed' | 'skipped';
  session_id: string | null;
  notes: string | null;
  template_name?: string | null;
}

const TABLES = ['programs', 'program_days', 'program_blocks', 'scheduled_workouts'];

export function listPrograms(): (Omit<Program, 'days' | 'blocks'> & { workoutDays: number })[] {
  return db()
    .all<Record<string, unknown>>(
      `SELECT p.*, (SELECT COUNT(*) FROM program_days d WHERE d.program_id = p.id AND d.week IS NULL AND d.kind = 'workout' AND d.${ALIVE}) AS workout_days
       FROM programs p WHERE p.${ALIVE} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, p.updated_at DESC`,
    )
    .map((r) => ({ ...mapProgram(r), workoutDays: Number(r.workout_days) }));
}

function mapProgram(r: Record<string, unknown>): Omit<Program, 'days' | 'blocks'> {
  return {
    id: String(r.id),
    name: String(r.name),
    description: (r.description as string) ?? null,
    goal: (r.goal as string) ?? null,
    lengthWeeks: Number(r.length_weeks),
    cycleDays: Number(r.cycle_days),
    startDate: (r.start_date as string) ?? null,
    status: r.status as Program['status'],
    notes: (r.notes as string) ?? null,
    scheduleMode: r.schedule_mode === 'rotation' ? 'rotation' : 'calendar',
    sourceId: (r.source_id as string) ?? null,
    meta: parseJson<ProgramMeta>(r.meta_json, {}),
  };
}

export function getProgram(id: string): Program | null {
  const r = db().get<Record<string, unknown>>(`SELECT * FROM programs WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  const days = db()
    .all<Record<string, unknown>>(`SELECT * FROM program_days WHERE program_id = ? AND ${ALIVE} ORDER BY COALESCE(week, 0), day_index`, [id])
    .map(
      (d): ProgramDay => ({
        id: String(d.id),
        dayIndex: Number(d.day_index),
        week: d.week == null ? null : Number(d.week),
        kind: d.kind as DayKind,
        templateId: (d.template_id as string) ?? null,
        label: (d.label as string) ?? null,
        notes: (d.notes as string) ?? null,
      }),
    );
  const blocks = db()
    .all<Record<string, unknown>>(`SELECT * FROM program_blocks WHERE program_id = ? AND ${ALIVE} ORDER BY start_week`, [id])
    .map(
      (b): ProgramBlock => ({
        id: String(b.id),
        name: String(b.name),
        kind: b.kind as ProgramBlock['kind'],
        startWeek: Number(b.start_week),
        endWeek: Number(b.end_week),
        volumeTargets: parseJson(b.volume_targets_json, {}),
        intensityNote: (b.intensity_note as string) ?? null,
      }),
    );
  return { ...mapProgram(r), days, blocks };
}

export function validateProgram(p: Pick<Program, 'name' | 'lengthWeeks' | 'cycleDays' | 'days' | 'blocks'>): string | null {
  if (!p.name.trim()) return 'Name is required';
  if (p.lengthWeeks < 1 || p.lengthWeeks > 104) return 'Length must be 1–104 weeks';
  if (p.cycleDays < 1 || p.cycleDays > 28) return 'Cycle must be 1–28 days';
  if (!p.days.some((d) => d.kind === 'workout' && d.templateId)) return 'Add at least one workout day with a template';
  for (const b of p.blocks) if (b.startWeek < 1 || b.endWeek < b.startWeek || b.endWeek > p.lengthWeeks) return `Block “${b.name}” has invalid weeks`;
  return null;
}

/** Create or replace a program definition. Regenerates future scheduled days if active. */
export function saveProgram(p: Omit<Program, 'id' | 'status' | 'startDate'> & { id?: string }): string {
  const err = validateProgram(p);
  if (err) throw new Error(err);
  const id = p.id ?? uuid();
  batch(() =>
    db().tx(() => {
      const t = now();
      const exists = !!p.id && !!db().get('SELECT id FROM programs WHERE id = ?', [p.id]);
      const extra: Record<string, unknown> = {};
      if (p.scheduleMode !== undefined) extra.schedule_mode = p.scheduleMode;
      if (p.sourceId !== undefined) extra.source_id = p.sourceId;
      if (p.meta !== undefined) extra.meta_json = json(p.meta);
      if (exists) update('programs', id, { name: p.name.trim(), description: p.description, goal: p.goal, length_weeks: p.lengthWeeks, cycle_days: p.cycleDays, notes: p.notes, ...extra }, { emit: false });
      else
        insert(
          'programs',
          { id, name: p.name.trim(), description: p.description, goal: p.goal, length_weeks: p.lengthWeeks, cycle_days: p.cycleDays, status: 'draft', notes: p.notes, schedule_mode: 'calendar', meta_json: '{}', ...extra },
          { emit: false },
        );
      db().run(`UPDATE program_days SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND ${ALIVE}`, [t, t, id]);
      db().run(`UPDATE program_blocks SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND ${ALIVE}`, [t, t, id]);
      for (const d of p.days) insert('program_days', { program_id: id, day_index: d.dayIndex, week: d.week, kind: d.kind, template_id: d.templateId, label: d.label, notes: d.notes }, { emit: false });
      for (const b of p.blocks)
        insert(
          'program_blocks',
          { program_id: id, name: b.name, kind: b.kind, start_week: b.startWeek, end_week: b.endWeek, volume_targets_json: json(b.volumeTargets), intensity_note: b.intensityNote },
          { emit: false },
        );
      const prog = getProgram(id)!;
      if (prog.status === 'active' && prog.startDate) regenerate(prog, today());
    }),
  );
  emit(TABLES);
  return id;
}

/** Day definition for a week/day (week override wins). */
export function programDayFor(p: Program, week: number, dayIndex: number): ProgramDay | null {
  return p.days.find((d) => d.week === week && d.dayIndex === dayIndex) ?? p.days.find((d) => d.week == null && d.dayIndex === dayIndex) ?? null;
}

export function isDeloadWeek(p: Program, week: number): boolean {
  return p.blocks.some((b) => b.kind === 'deload' && week >= b.startWeek && week <= b.endWeek);
}

/** Week number (1-based) and cycle day for a date, or null outside the program. */
export function programPosition(p: Program, date: DayKey): { week: number; dayIndex: number } | null {
  if (!p.startDate) return null;
  const n = diffDays(p.startDate, date);
  if (n < 0) return null;
  const week = Math.floor(n / p.cycleDays) + 1;
  if (week > p.lengthWeeks) return null;
  return { week, dayIndex: n % p.cycleDays };
}

/** Replace planned (not completed/skipped) scheduled days from `from` onward. */
function regenerate(p: Program, from: DayKey) {
  const t = now();
  db().run(`UPDATE scheduled_workouts SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE}`, [t, t, p.id, from]);
  if (!p.startDate) return;
  const total = p.lengthWeeks * p.cycleDays;
  for (let i = 0; i < total; i++) {
    const date = addDays(p.startDate, i);
    if (date < from) continue;
    const week = Math.floor(i / p.cycleDays) + 1;
    const day = programDayFor(p, week, i % p.cycleDays);
    const kind: DayKind = day?.kind ?? 'rest';
    if (db().get(`SELECT id FROM scheduled_workouts WHERE program_id = ? AND date = ? AND status != 'planned' AND ${ALIVE}`, [p.id, date])) continue;
    insert(
      'scheduled_workouts',
      {
        date,
        kind,
        title: day?.label ?? null,
        template_id: kind === 'workout' ? (day?.templateId ?? null) : null,
        program_id: p.id,
        program_day_id: day?.id ?? null,
        program_week: week,
        is_deload: isDeloadWeek(p, week) ? 1 : 0,
        status: 'planned',
      },
      { emit: false },
    );
  }
}

/**
 * Activates a program with week 1 day 1 on `startDate`. `from` (default: the start) is the first
 * day to schedule; a weekly program started mid-week starts on the week's first day so Monday's
 * workout stays on Monday, and only the days from today onward are planned.
 */
export function startProgram(id: string, startDate: DayKey = today(), opts: { from?: DayKey } = {}): void {
  batch(() =>
    db().tx(() => {
      for (const other of db().all<{ id: string }>(`SELECT id FROM programs WHERE status = 'active' AND id != ? AND ${ALIVE}`, [id])) pauseProgram(other.id, { emit: false });
      update('programs', id, { status: 'active', start_date: startDate }, { emit: false });
      const from = opts.from && opts.from > startDate ? opts.from : startDate;
      regenerate(getProgram(id)!, today() > from ? today() : from);
    }),
  );
  emit(TABLES);
}

/** Start options for a program: weekly cycles start on the first day of a week (per `weekStart`). */
export function startChoices(
  p: Pick<Program, 'cycleDays'> & { scheduleMode?: ScheduleMode },
  weekStart: number,
  on: DayKey = today(),
): { label: 'This week' | 'Next week' | 'In 2 weeks' | null; startDate: DayKey; from: DayKey }[] {
  if (p.cycleDays === 7 && p.scheduleMode !== 'rotation') {
    const w = startOfWeek(on, weekStart);
    return [
      { label: 'This week', startDate: w, from: on },
      { label: 'Next week', startDate: addDays(w, 7), from: addDays(w, 7) },
      { label: 'In 2 weeks', startDate: addDays(w, 14), from: addDays(w, 14) },
    ];
  }
  return Array.from({ length: 7 }, (_, n) => ({ label: null, startDate: addDays(on, n), from: addDays(on, n) }));
}

/**
 * Where a paused program left off: the 0-based program day after the last day that was still
 * on the calendar when it was paused (completed or past days stay; future plans were cleared).
 */
export function pausedIndex(p: Program): number {
  if (!p.startDate) return 0;
  const last = db().get<{ date: string; program_week: number | null; program_day_id: string | null }>(
    `SELECT date, program_week, program_day_id FROM scheduled_workouts WHERE program_id = ? AND ${ALIVE} ORDER BY date DESC LIMIT 1`,
    [p.id],
  );
  if (!last) return 0;
  const day = last.program_day_id ? p.days.find((d) => d.id === last.program_day_id) : null;
  // Prefer the stored week/day (robust to shifted schedules); fall back to the date.
  const idx = day && last.program_week ? (last.program_week - 1) * p.cycleDays + day.dayIndex : diffDays(p.startDate, last.date);
  return Math.max(0, idx + 1);
}

/**
 * Resumes a paused program from where it left off instead of restarting at week 1. Weekly
 * programs continue the same week on the current calendar week (weekday pattern kept);
 * other cycles continue with the next program day on `on`.
 */
export function resumeProgram(id: string, weekStart: number, on: DayKey = today()): void {
  const p = getProgram(id);
  if (!p) return;
  const idx = pausedIndex(p);
  if (idx >= p.lengthWeeks * p.cycleDays) return startProgram(id, p.cycleDays === 7 ? startOfWeek(on, weekStart) : on, { from: on });
  const startDate = p.cycleDays === 7 ? addDays(startOfWeek(on, weekStart), -7 * Math.floor(idx / 7)) : addDays(on, -idx);
  startProgram(id, startDate, { from: on });
}

/** Marks a program as finished and clears its remaining planned days. */
export function completeProgram(id: string): void {
  const t = now();
  db().run(`UPDATE scheduled_workouts SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE}`, [t, t, id, today()]);
  update('programs', id, { status: 'completed' }, { emit: false });
  emit(TABLES);
}

/** Last day of the program (inclusive), or null before it is started. */
export function programEnd(p: Pick<Program, 'startDate' | 'lengthWeeks' | 'cycleDays'>): DayKey | null {
  return p.startDate ? addDays(p.startDate, p.lengthWeeks * p.cycleDays - 1) : null;
}

export function pauseProgram(id: string, opts: { emit?: boolean } = {}): void {
  const t = now();
  db().run(`UPDATE scheduled_workouts SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE}`, [t, t, id, today()]);
  update('programs', id, { status: 'paused' }, { emit: false });
  if (opts.emit !== false) emit(TABLES);
}

export function deleteProgram(id: string): void {
  batch(() =>
    db().tx(() => {
      pauseProgram(id, { emit: false });
      remove('programs', id, { emit: false });
    }),
  );
  emit(TABLES);
}

export function activeProgram(): Program | null {
  const r = db().get<{ id: string }>(`SELECT id FROM programs WHERE status = 'active' AND ${ALIVE} LIMIT 1`);
  return r ? getProgram(r.id) : null;
}

// ───────────── Calendar ─────────────

export function listScheduled(from: DayKey, to: DayKey): ScheduledWorkout[] {
  return db().all<ScheduledWorkout>(
    `SELECT s.*, t.name AS template_name FROM scheduled_workouts s LEFT JOIN workout_templates t ON t.id = s.template_id
     WHERE s.date >= ? AND s.date <= ? AND s.${ALIVE} ORDER BY s.date, s.created_at`,
    [from, to],
  );
}

export function scheduleWorkout(s: { date: DayKey; kind?: DayKind; templateId?: string | null; title?: string | null; notes?: string | null }): string {
  return insert('scheduled_workouts', { date: s.date, kind: s.kind ?? 'workout', template_id: s.templateId ?? null, title: s.title ?? null, notes: s.notes ?? null, status: 'planned' });
}

export function moveScheduled(id: string, date: DayKey): void {
  update('scheduled_workouts', id, { date });
}

export function skipScheduled(id: string, skipped = true): void {
  update('scheduled_workouts', id, { status: skipped ? 'skipped' : 'planned' });
}

export const deleteScheduled = (id: string) => remove('scheduled_workouts', id);

/** Shift all planned program days from `from` by n days (e.g. "I missed Monday, push the week"). */
export function shiftSchedule(programId: string, from: DayKey, n: number): void {
  batch(() =>
    db().tx(() => {
      for (const r of db().all<{ id: string; date: string }>(`SELECT id, date FROM scheduled_workouts WHERE program_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE}`, [programId, from]))
        update('scheduled_workouts', r.id, { date: addDays(r.date, n) }, { emit: false });
    }),
  );
  emit('scheduled_workouts');
}

/** Today's plan: the first planned workout (or rest) for the date. */
export function planFor(date: DayKey = today()): ScheduledWorkout | null {
  return listScheduled(date, date).sort((a, b) => (a.kind === 'workout' ? -1 : 1) - (b.kind === 'workout' ? -1 : 1))[0] ?? null;
}

export interface CalendarDay {
  date: DayKey;
  status: DayStatus;
  sessions: { id: string; name: string; duration_sec: number | null }[];
  scheduled: ScheduledWorkout[];
}

/** Status for every day in range, combining logged sessions, cardio and the plan. */
export function calendarRange(from: DayKey, to: DayKey): CalendarDay[] {
  const sessions = db().all<{ id: string; name: string; date: string; duration_sec: number | null }>(
    `SELECT id, name, date, duration_sec FROM workout_sessions WHERE date >= ? AND date <= ? AND ${ALIVE} ORDER BY started_at`,
    [from, to],
  );
  const cardio = new Set(
    db()
      .all<{ date: string }>(`SELECT DISTINCT date FROM cardio_sessions WHERE date >= ? AND date <= ? AND ${ALIVE}`, [from, to])
      .map((r) => r.date),
  );
  const sched = listScheduled(from, to);
  const t = today();
  const out: CalendarDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ss = sessions.filter((s) => s.date === d);
    const plans = sched.filter((s) => s.date === d);
    const primary = plans.find((p) => p.kind === 'workout') ?? plans[0];
    const plan: PlannedDay | undefined = primary ? { date: d, kind: primary.kind, status: primary.status } : undefined;
    out.push({ date: d, status: dayStatus(d, t, plan, ss.length > 0, cardio.has(d)), sessions: ss, scheduled: plans });
  }
  return out;
}

// ── Plans (Phase 9) ──

/** True when a plan rotates through its cycle instead of pinning workouts to weekdays. */
export function isRotation(p: Pick<Program, 'cycleDays' | 'scheduleMode'>): boolean {
  return p.scheduleMode === 'rotation' || p.cycleDays !== 7;
}

/**
 * Resumes a paused plan where it left off. Weekly plans keep their weekday pattern (see
 * `resumeProgram`); a rotation simply continues with its next day today, whatever the weekday.
 */
export function resumeTrainingPlan(id: string, weekStart: number, on: DayKey = today()): void {
  const p = getProgram(id);
  if (!p) return;
  if (!isRotation(p)) return resumeProgram(id, weekStart, on);
  const idx = pausedIndex(p);
  if (idx >= p.lengthWeeks * p.cycleDays) return startProgram(id, on);
  startProgram(id, addDays(on, -idx), { from: on });
}

/** Training plans copied from a premade plan, most recent first. */
export function programsFromSource(sourceId: string): { id: string; name: string; status: Program['status'] }[] {
  return db().all(`SELECT id, name, status FROM programs WHERE source_id = ? AND ${ALIVE} ORDER BY updated_at DESC`, [sourceId]);
}
