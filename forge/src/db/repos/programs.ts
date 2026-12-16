/**
 * Programs (repeating cycles of template days, with optional blocks and deloads) and the
 * calendar of scheduled workouts generated from them or added manually.
 *
 * Scheduling rules (1.5):
 *  - A planned row the user moves remembers the date it was first planned for
 *    (`original_date`). The calendar shows it as rescheduled, and editing the plan keeps it.
 *  - Editing an active plan rebuilds only the planned rows the user hasn't changed. Moved and
 *    swapped rows, one-off rows and completed or skipped rows are kept, and a plan day whose row
 *    was kept is not added a second time.
 *  - Several workouts can share a day: program_days rows with the same day_index, in order
 *    (their created_at holds the order), and the scheduled rows of a date in created_at order.
 *  - A rotation can wait for you (meta.advance = 'on_complete'): the next workout is always the
 *    one after the last completed or skipped one (rollRotation).
 *  - Archived plans (archived_at) are hidden from the lists; their history stays.
 *  - A weekly plan's day 0 falls on the weekday stored in meta.weekStart (1.5.1), fixed when the
 *    plan was made, so changing "Week starts on" later never moves its workouts (planAnchor).
 *  - A repeating plan (meta.repeat, 1.5.1) runs until the user stops it: `lengthWeeks` is one
 *    block (its last week can be a lighter week), the block repeats, and the calendar is laid out
 *    only REPEAT_HORIZON_DAYS ahead and topped up as days pass (extendRepeatingPlan).
 */
import { addDays, diffDays, startOfWeek, today, weekday, type DayKey } from '@/core/dates';
import { uuid } from '@/core/ids';
import { dayStatus, type DayStatus, type PlannedDay } from '@/core/training/stats';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, insert, json, kvGet, kvSet, now, placeholders, remove, update } from '../helpers';
import { jsonObject } from '../jsonShape';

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

/**
 * What a rotation does when a workout is missed. 'by_date' (the default, and how every plan
 * before 1.5 behaves) keeps the calendar: day i of the plan is always the start date + i.
 * 'on_complete' waits for you: the next workout is always the one after the last completed or
 * skipped one, and the rest of the plan moves with it.
 */
export type RotationAdvance = 'by_date' | 'on_complete';

/** Descriptive facts about a plan, used by the library and the plan card. All optional. */
export interface ProgramMeta {
  split?: string;
  daysPerWeek?: number;
  level?: 'beginner' | 'intermediate' | 'advanced';
  equipment?: string;
  focus?: string;
  /** Rotations only; missing = 'by_date'. */
  advance?: RotationAdvance;
  /** When the plan was last started, restarted or resumed (ms); rows created before belong to an earlier run. */
  runStartedAt?: number;
  /**
   * 1.5.1, weekly plans: the Monday-first weekday (0 = Monday … 6 = Sunday) that day 0 falls on,
   * fixed when the plan was made. Missing on older plans: see planAnchor.
   */
  weekStart?: number;
  /** 1.5.1: the plan repeats until the user stops it; `lengthWeeks` is the length of one block. */
  repeat?: boolean;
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
  /** Set when the plan is archived (hidden from the lists, history kept). */
  archivedAt?: number | null;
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
  /** The date it was first planned for, when the user moved it (null: never moved). */
  original_date?: DayKey | null;
  template_name?: string | null;
}

const TABLES = ['programs', 'program_days', 'program_blocks', 'scheduled_workouts'];

export type ProgramSummary = Omit<Program, 'days' | 'blocks'> & { workoutDays: number };

/**
 * Saved training plans: active first, then paused, drafts and completed ones, most recently
 * changed first. Archived plans are left out unless `includeArchived`.
 */
export function listPrograms(opts: { includeArchived?: boolean } = {}): ProgramSummary[] {
  return db()
    .all<Record<string, unknown>>(
      `SELECT p.*, (SELECT COUNT(DISTINCT d.day_index) FROM program_days d WHERE d.program_id = p.id AND d.week IS NULL AND d.kind = 'workout' AND d.${ALIVE}) AS workout_days
       FROM programs p WHERE p.${ALIVE}${opts.includeArchived ? '' : ' AND p.archived_at IS NULL'}
       ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, p.updated_at DESC`,
    )
    .map((r) => ({ ...mapProgram(r), workoutDays: Number(r.workout_days) }));
}

/**
 * With no active plan: the plan the user most likely meant to follow (their newest draft, else a
 * paused plan), so Training’s "nothing planned" can offer to activate it instead (1.5.1).
 */
export function inactivePlan(): { id: string; name: string; status: 'draft' | 'paused' } | null {
  const list = listPrograms();
  if (list.some((p) => p.status === 'active')) return null;
  const p = list.find((x) => x.status === 'draft') ?? list.find((x) => x.status === 'paused');
  return p ? { id: p.id, name: p.name, status: p.status as 'draft' | 'paused' } : null;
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
    meta: jsonObject<ProgramMeta & Record<string, unknown>>(r.meta_json, {}) as ProgramMeta,
    archivedAt: r.archived_at == null ? null : Number(r.archived_at),
  };
}

export function getProgram(id: string): Program | null {
  const r = db().get<Record<string, unknown>>(`SELECT * FROM programs WHERE id = ? AND ${ALIVE}`, [id]);
  if (!r) return null;
  const days = db()
    .all<Record<string, unknown>>(`SELECT * FROM program_days WHERE program_id = ? AND ${ALIVE} ORDER BY COALESCE(week, 0), day_index, created_at, rowid`, [id])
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
        volumeTargets: jsonObject(b.volume_targets_json, {}),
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

/** What a plan day held (deleted days included), to tell the user's own changes from the plan's. */
interface DayDef {
  kind: DayKind;
  templateId: string | null;
  dayIndex: number;
}

function dayDefs(programId: string): Map<string, DayDef> {
  return new Map(
    db()
      .all<{ id: string; kind: DayKind; template_id: string | null; day_index: number }>(`SELECT id, kind, template_id, day_index FROM program_days WHERE program_id = ?`, [programId])
      .map((d) => [d.id, { kind: d.kind, templateId: d.template_id ?? null, dayIndex: Number(d.day_index) }]),
  );
}

/**
 * Create or replace a program definition. Days keep their ids across edits (scheduled rows keep
 * pointing at them). If the plan is active, the planned days the user hasn't changed are rebuilt
 * from today; moves, swaps and completed workouts are kept.
 */
export function saveProgram(p: Omit<Program, 'id' | 'status' | 'startDate'> & { id?: string }): string {
  const err = validateProgram(p);
  if (err) throw new Error(err);
  const id = p.id ?? uuid();
  batch(() =>
    db().tx(() => {
      const t = now();
      const exists = !!p.id && !!db().get('SELECT id FROM programs WHERE id = ?', [p.id]);
      const before = dayDefs(id);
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
      // A day id is reused only when it already belongs to this plan (never another plan's row).
      const used = new Set<string>();
      const rows = p.days.map((d) => {
        const reuse = before.has(d.id) && !used.has(d.id);
        const dayId = reuse ? d.id : uuid();
        used.add(dayId);
        return { d, dayId, reuse };
      });
      const keep = rows.filter((r) => r.reuse).map((r) => r.dayId);
      db().run(`UPDATE program_days SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND ${ALIVE}${keep.length ? ` AND id NOT IN (${placeholders(keep.length)})` : ''}`, [t, t, id, ...keep]);
      rows.forEach(({ d, dayId, reuse }, i) => {
        // created_at orders the workouts that share a day.
        const row = { program_id: id, day_index: d.dayIndex, week: d.week, kind: d.kind, template_id: d.templateId, label: d.label, notes: d.notes, created_at: t + i };
        if (reuse) update('program_days', dayId, { ...row, deleted_at: null }, { emit: false });
        else insert('program_days', { id: dayId, ...row }, { emit: false });
      });
      db().run(`UPDATE program_blocks SET deleted_at = ?, updated_at = ? WHERE program_id = ? AND ${ALIVE}`, [t, t, id]);
      for (const b of p.blocks)
        insert(
          'program_blocks',
          { program_id: id, name: b.name, kind: b.kind, start_week: b.startWeek, end_week: b.endWeek, volume_targets_json: json(b.volumeTargets), intensity_note: b.intensityNote },
          { emit: false },
        );
      const prog = getProgram(id)!;
      if (prog.status === 'active' && prog.startDate) regenerate(prog, today(), { keepChanges: true, before });
    }),
  );
  emit(TABLES);
  return id;
}

/**
 * Everything planned for a week and cycle day, in order (several workouts can share a day). A
 * week's own entries replace the usual ones.
 */
export function programDaysFor(p: Pick<Program, 'days'> & RepeatInfo, week: number, dayIndex: number): ProgramDay[] {
  const w = blockWeek(p, week);
  const own = p.days.filter((d) => d.week === w && d.dayIndex === dayIndex);
  return own.length ? own : p.days.filter((d) => d.week == null && d.dayIndex === dayIndex);
}

/** What the repeat helpers need from a plan (all optional, so plain day lists still work). */
type RepeatInfo = { lengthWeeks?: number; meta?: ProgramMeta | null };

/** Days a repeating plan is laid out ahead of the day it is (re)laid out or topped up from. */
export const REPEAT_HORIZON_DAYS = 56;

/** True when the plan repeats until the user stops it. */
export function repeats(p: { meta?: ProgramMeta | null }): boolean {
  return !!p.meta?.repeat;
}

/** The week within the plan's block: a repeating plan starts its weeks (and lighter week) again after each block. */
export function blockWeek(p: RepeatInfo, week: number): number {
  return repeats(p) && p.lengthWeeks && p.lengthWeeks > 0 ? ((week - 1) % p.lengthWeeks) + 1 : week;
}

/**
 * The Monday-first weekday day 0 of a weekly plan falls on: the one stored when it was made, else
 * (plans from before 1.5.1) the weekday of its start date, else the user's current week start.
 */
export function planAnchor(p: { meta?: ProgramMeta | null; startDate?: DayKey | null }, weekStart: number): number {
  const m = p.meta?.weekStart;
  if (typeof m === 'number' && Number.isInteger(m) && m >= 0 && m <= 6) return m;
  if (p.startDate) return weekday(p.startDate);
  return weekStart;
}

/** Days from the start a layout covers: the whole plan, or for a repeating plan up to the horizon after `ref`. */
export function planSpanDays(p: Pick<Program, 'startDate' | 'lengthWeeks' | 'cycleDays'> & RepeatInfo, ref: DayKey): number {
  const len = Math.max(1, p.lengthWeeks) * p.cycleDays;
  if (!repeats(p) || !p.startDate) return len;
  const need = Math.max(0, diffDays(p.startDate, ref)) + REPEAT_HORIZON_DAYS;
  return Math.max(len, Math.ceil(need / p.cycleDays) * p.cycleDays);
}

/** "Week 3 of 8", or "Week 11" for a repeating plan ("Cycle" for rotations). */
export function planWeekLabel(p: Pick<Program, 'lengthWeeks'> & RepeatInfo, week: number, unit = 'Week'): string {
  return repeats(p) ? `${unit} ${week}` : `${unit} ${week} of ${p.lengthWeeks}`;
}

/** The first entry for a week/day (week override wins). */
export function programDayFor(p: Pick<Program, 'days'>, week: number, dayIndex: number): ProgramDay | null {
  return programDaysFor(p, week, dayIndex)[0] ?? null;
}

export function isDeloadWeek(p: Pick<Program, 'blocks'> & RepeatInfo, week: number): boolean {
  const w = blockWeek(p, week);
  return p.blocks.some((b) => b.kind === 'deload' && w >= b.startWeek && w <= b.endWeek);
}

/** Week number (1-based) and cycle day for a date, or null outside the program. */
export function programPosition(p: Pick<Program, 'startDate' | 'cycleDays' | 'lengthWeeks'> & RepeatInfo, date: DayKey): { week: number; dayIndex: number } | null {
  if (!p.startDate) return null;
  const n = diffDays(p.startDate, date);
  if (n < 0) return null;
  const week = Math.floor(n / p.cycleDays) + 1;
  if (!repeats(p) && week > p.lengthWeeks) return null;
  return { week, dayIndex: n % p.cycleDays };
}

// ───────────── Laying a plan out on the calendar ─────────────

interface SchedRow {
  id: string;
  date: DayKey;
  kind: DayKind;
  template_id: string | null;
  title: string | null;
  program_day_id: string | null;
  program_week: number | null;
  original_date: DayKey | null;
  status: ScheduledWorkout['status'];
  created_at: number;
}

const programRows = (programId: string) =>
  db().all<SchedRow>(
    `SELECT id, date, kind, template_id, title, program_day_id, program_week, original_date, status, created_at FROM scheduled_workouts WHERE program_id = ? AND ${ALIVE} ORDER BY date, created_at`,
    [programId],
  );

/** The date the plan put a row on (before the user moved it). */
const slotDate = (r: Pick<SchedRow, 'date' | 'original_date'>): DayKey => r.original_date ?? r.date;
const slotKey = (date: DayKey, week: number | null, dayId: string | null) => `${date}|${week ?? '?'}|${dayId ?? '-'}`;

/** Day kinds whose calendar rows carry the day's workout (an active recovery day links its light session). */
const carriesTemplate = (kind: DayKind) => kind === 'workout' || kind === 'active_recovery';

/** The row no longer holds what the plan put there (another workout, a rest day instead…). */
function isSwapped(r: Pick<SchedRow, 'kind' | 'template_id' | 'program_day_id'>, defs: ReadonlyMap<string, DayDef>): boolean {
  if (!r.program_day_id) return r.kind !== 'rest' || r.template_id != null;
  const d = defs.get(r.program_day_id);
  if (!d) return false;
  return r.kind !== d.kind || (r.template_id ?? null) !== (carriesTemplate(d.kind) ? (d.templateId ?? null) : null);
}

/** A planned row the user changed: moved to another day, or swapped for something else. */
function isUserChanged(r: SchedRow, defs: ReadonlyMap<string, DayDef>): boolean {
  return !!r.original_date || isSwapped(r, defs);
}

/**
 * Lays the plan out from `from` on. A fresh layout (start, restart, resume) replaces every
 * planned row from `from`. A plan edit (`keepChanges`) keeps the rows the user changed and
 * rebuilds only the others, without laying a plan day again where its row was kept (or done).
 */
function regenerate(p: Program, from: DayKey, opts: { keepChanges?: boolean; before?: ReadonlyMap<string, DayDef>; horizonFrom?: DayKey } = {}) {
  const t = now();
  const defs = opts.before ?? dayDefs(p.id);
  const current = new Map(p.days.map((d) => [d.id, d]));
  const taken = new Set<string>();
  /** Completed or skipped rows by the date the plan had them on (keep mode). */
  const done = new Map<DayKey, string[]>();
  /** Dates that get nothing new (fresh mode: a completed or skipped row is there). */
  const skipDates = new Set<DayKey>();
  for (const r of programRows(p.id)) {
    const planned = r.status === 'planned';
    if (planned && r.date >= from && !(opts.keepChanges && isUserChanged(r, defs))) {
      update('scheduled_workouts', r.id, { deleted_at: t }, { emit: false });
      continue;
    }
    if (!opts.keepChanges) {
      if (!planned) skipDates.add(r.date);
      continue;
    }
    const key = slotKey(slotDate(r), r.program_week, r.program_day_id);
    taken.add(key);
    if (!planned) done.set(slotDate(r), [...(done.get(slotDate(r)) ?? []), key]);
    // A moved workout follows the plan when its workout is replaced there.
    const day = r.program_day_id ? current.get(r.program_day_id) : undefined;
    if (planned && r.original_date && day && day.kind === 'workout' && r.kind === 'workout' && !isSwapped(r, defs) && (day.templateId !== r.template_id || (day.label ?? null) !== r.title))
      update('scheduled_workouts', r.id, { template_id: day.templateId, title: day.label }, { emit: false });
  }
  if (!p.startDate) return;
  // A repeating plan is laid out REPEAT_HORIZON_DAYS past `horizonFrom` (today when topping up), else past `from`.
  const total = planSpanDays(p, opts.horizonFrom ?? from);
  for (let i = 0; i < total; i++) {
    const date = addDays(p.startDate, i);
    if (date < from || skipDates.has(date)) continue;
    const week = Math.floor(i / p.cycleDays) + 1;
    const entries: (ProgramDay | null)[] = programDaysFor(p, week, i % p.cycleDays);
    if (!entries.length) entries.push(null);
    const keys = entries.map((d) => slotKey(date, week, d?.id ?? null));
    // A completed row this layout doesn't know (an older version of the plan) keeps its day.
    if (done.get(date)?.some((k) => !keys.includes(k))) continue;
    entries.forEach((day, k) => {
      if (taken.has(keys[k]!)) return;
      const kind: DayKind = day?.kind ?? 'rest';
      insert(
        'scheduled_workouts',
        {
          date,
          kind,
          title: day?.label ?? null,
          template_id: carriesTemplate(kind) ? (day?.templateId ?? null) : null,
          program_id: p.id,
          program_day_id: day?.id ?? null,
          program_week: week,
          is_deload: isDeloadWeek(p, week) ? 1 : 0,
          status: 'planned',
          created_at: t + k,
        },
        { emit: false },
      );
    });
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
      const row = db().get<{ meta_json: string; cycle_days: number; schedule_mode: string | null }>('SELECT meta_json, cycle_days, schedule_mode FROM programs WHERE id = ?', [id]);
      const meta = jsonObject<ProgramMeta & Record<string, unknown>>(row?.meta_json, {}) as ProgramMeta;
      // A weekly plan keeps the weekday its first day falls on from now on (see planAnchor).
      const weekly = row?.cycle_days === 7 && row.schedule_mode !== 'rotation';
      const anchor = weekly && typeof meta.weekStart !== 'number' ? { weekStart: weekday(startDate) } : null;
      update('programs', id, { status: 'active', start_date: startDate, archived_at: null, meta_json: json({ ...meta, ...anchor, runStartedAt: now() }) }, { emit: false });
      const from = opts.from && opts.from > startDate ? opts.from : startDate;
      regenerate(getProgram(id)!, today() > from ? today() : from);
    }),
  );
  emit(TABLES);
}

/**
 * Start options for a program: weekly cycles start on the first day of their week (the plan's
 * own week start, see planAnchor); the first workout is from `on`.
 */
export function startChoices(
  p: Pick<Program, 'cycleDays'> & { scheduleMode?: ScheduleMode; meta?: ProgramMeta | null; startDate?: DayKey | null },
  weekStart: number,
  on: DayKey = today(),
): { label: 'This week' | 'Next week' | 'In 2 weeks' | null; startDate: DayKey; from: DayKey }[] {
  if (p.cycleDays === 7 && p.scheduleMode !== 'rotation') {
    const w = startOfWeek(on, planAnchor(p, weekStart));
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
  const anchor = planAnchor(p, weekStart);
  if (!repeats(p) && idx >= p.lengthWeeks * p.cycleDays) return startProgram(id, p.cycleDays === 7 ? startOfWeek(on, anchor) : on, { from: on });
  const startDate = p.cycleDays === 7 ? addDays(startOfWeek(on, anchor), -7 * Math.floor(idx / 7)) : addDays(on, -idx);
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
export function programEnd(p: Pick<Program, 'startDate' | 'lengthWeeks' | 'cycleDays'> & RepeatInfo): DayKey | null {
  return p.startDate && !repeats(p) ? addDays(p.startDate, p.lengthWeeks * p.cycleDays - 1) : null;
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

// ───────────── Managing plans (1.5) ─────────────

/**
 * Archives a plan: it leaves the lists, while its completed workouts, history and past calendar
 * days stay. An active plan is paused first (its upcoming planned days are removed).
 */
export function archiveProgram(id: string): void {
  batch(() =>
    db().tx(() => {
      const p = db().get<{ status: string }>(`SELECT status FROM programs WHERE id = ? AND ${ALIVE}`, [id]);
      if (!p) return;
      if (p.status === 'active') pauseProgram(id, { emit: false });
      update('programs', id, { archived_at: now() }, { emit: false });
    }),
  );
  emit(TABLES);
}

/** Brings an archived plan back to the lists, as it was (paused, draft or completed). */
export function unarchiveProgram(id: string): void {
  update('programs', id, { archived_at: null }, { emit: false });
  emit(TABLES);
}

export function renameProgram(id: string, name: string): void {
  const n = name.trim();
  if (!n) throw new Error('Name is required');
  update('programs', id, { name: n }, { emit: false });
  emit(TABLES);
}

/** `base`, or "base (2)", "base (3)"… whichever no other plan uses. */
function freeProgramName(base: string): string {
  const taken = new Set(db().all<{ name: string }>(`SELECT name FROM programs WHERE ${ALIVE}`).map((r) => r.name));
  const name = base.trim();
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) if (!taken.has(`${name} (${n})`)) return `${name} (${n})`;
}

/**
 * A copy of a plan as a draft ("Copy of …"): its days, blocks and settings. The saved workouts
 * are shared with the original (not copied) and nothing is scheduled. Returns the new id.
 */
export function duplicateProgram(id: string, name?: string): string | null {
  const p = getProgram(id);
  if (!p) return null;
  const newId = uuid();
  batch(() =>
    db().tx(() => {
      const t = now();
      const { runStartedAt: _run, ...meta } = p.meta ?? {};
      insert(
        'programs',
        {
          id: newId,
          name: freeProgramName(name?.trim() || `Copy of ${p.name}`),
          description: p.description,
          goal: p.goal,
          length_weeks: p.lengthWeeks,
          cycle_days: p.cycleDays,
          status: 'draft',
          notes: p.notes,
          schedule_mode: p.scheduleMode ?? 'calendar',
          source_id: p.sourceId ?? null,
          meta_json: json(meta),
        },
        { emit: false },
      );
      p.days.forEach((d, i) =>
        insert('program_days', { program_id: newId, day_index: d.dayIndex, week: d.week, kind: d.kind, template_id: d.templateId, label: d.label, notes: d.notes, created_at: t + i }, { emit: false }),
      );
      for (const b of p.blocks)
        insert(
          'program_blocks',
          { program_id: newId, name: b.name, kind: b.kind, start_week: b.startWeek, end_week: b.endWeek, volume_targets_json: json(b.volumeTargets), intensity_note: b.intensityNote },
          { emit: false },
        );
    }),
  );
  emit(TABLES);
  return newId;
}

// ───────────── Calendar ─────────────

export function listScheduled(from: DayKey, to: DayKey): ScheduledWorkout[] {
  return db().all<ScheduledWorkout>(
    `SELECT s.*, t.name AS template_name FROM scheduled_workouts s LEFT JOIN workout_templates t ON t.id = s.template_id
     WHERE s.date >= ? AND s.date <= ? AND s.${ALIVE} ORDER BY s.date, s.created_at, s.rowid`,
    [from, to],
  );
}

/** Plans a workout (or rest, cardio, recovery) on a day; a day can hold several workouts. */
export function scheduleWorkout(s: { date: DayKey; kind?: DayKind; templateId?: string | null; title?: string | null; notes?: string | null }): string {
  return insert('scheduled_workouts', { date: s.date, kind: s.kind ?? 'workout', template_id: s.templateId ?? null, title: s.title ?? null, notes: s.notes ?? null, status: 'planned' });
}

/**
 * Moves a planned row to another day. The first move remembers the day it was planned for, so
 * the calendar shows it as rescheduled and a plan edit keeps it; moving it back clears that.
 * Returns an undo.
 */
export function moveScheduled(id: string, date: DayKey): () => void {
  const r = db().get<{ date: DayKey; original_date: DayKey | null }>(`SELECT date, original_date FROM scheduled_workouts WHERE id = ?`, [id]);
  if (!r) return () => {};
  const first = r.original_date ?? r.date;
  // Moved by hand after a plan shift: from now on it is the user's own move.
  const shifted = kvGet<string[]>(SHIFTED_KEY, []);
  const wasShifted = shifted.includes(id);
  update('scheduled_workouts', id, { date, original_date: first === date ? null : first });
  if (wasShifted) kvSet(SHIFTED_KEY, shifted.filter((x) => x !== id));
  return () => {
    update('scheduled_workouts', id, { date: r.date, original_date: r.original_date });
    if (wasShifted) kvSet(SHIFTED_KEY, [...kvGet<string[]>(SHIFTED_KEY, []).filter((x) => x !== id), id]);
  };
}

/**
 * Skips (or un-skips) a planned row. A rotation that waits for you moves on to the next workout.
 * Returns an undo.
 */
export function skipScheduled(id: string, skipped = true): () => void {
  const r = db().get<{ program_id: string | null }>(`SELECT program_id FROM scheduled_workouts WHERE id = ?`, [id]);
  batch(() => {
    update('scheduled_workouts', id, { status: skipped ? 'skipped' : 'planned' });
    if (r?.program_id) rollRotation(r.program_id);
  });
  return () => void skipScheduled(id, !skipped);
}

export const deleteScheduled = (id: string) => remove('scheduled_workouts', id);

/**
 * Shift all planned program days from `from` by n days (e.g. "I missed Monday, push the week").
 * Moved rows remember the day they were planned for, so a later plan edit keeps the shift.
 * Returns an undo that puts every row back.
 *
 * A shift moves the whole plan, so it is not a reschedule by the user: rows it moves that the
 * user hadn't moved by hand are listed as shifted (see `shiftedRows`) and the calendar shows them
 * as planned, not rescheduled. A row the user had already moved stays a move.
 */
export function shiftSchedule(programId: string, from: DayKey, n: number): () => void {
  const rows = db().all<{ id: string; date: DayKey; original_date: DayKey | null }>(
    `SELECT id, date, original_date FROM scheduled_workouts WHERE program_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE}`,
    [programId, from],
  );
  const before = kvGet<string[]>(SHIFTED_KEY, []);
  const was = new Set(before);
  const apply = (fn: (r: (typeof rows)[number]) => Record<string, string | null>, shifted: string[]) => {
    batch(() => {
      db().tx(() => {
        for (const r of rows) update('scheduled_workouts', r.id, fn(r), { emit: false });
      });
      kvSet(SHIFTED_KEY, shifted);
    });
    emit('scheduled_workouts');
  };
  // Rows moved by hand (and not by an earlier shift) keep counting as the user's moves.
  const byShift = rows.filter((r) => !r.original_date || was.has(r.id)).map((r) => r.id);
  const touched = new Set(rows.map((r) => r.id));
  apply(
    (r) => {
      const date = addDays(r.date, n);
      const first = r.original_date ?? r.date;
      return { date, original_date: first === date ? null : first };
    },
    [...before.filter((id) => !touched.has(id)), ...byShift].slice(-SHIFTED_MAX),
  );
  return () => apply((r) => ({ date: r.date, original_date: r.original_date }), before);
}

const SHIFTED_KEY = 'training.shifted_rows';
/** kv table key to listen to for the shifted rows (useLive). */
export const SHIFTED_TABLE = `kv:${SHIFTED_KEY}`;
/** Newest shifted rows kept (a long plan shifted a few times stays well under this). */
const SHIFTED_MAX = 2000;

/**
 * Planned rows that moved because the whole plan was shifted ("Shift my plan", "Shift
 * schedule") rather than moved one by one. Display only: they keep `original_date` like any
 * moved row (so plan edits keep them), but the calendar shows them as planned. Kept on this
 * device; elsewhere (or after a restore) they read as rescheduled, as before 1.5.
 */
export function shiftedRows(): Set<string> {
  return new Set(kvGet<string[]>(SHIFTED_KEY, []));
}

/** A planned row the user moved to this day by hand (a whole-plan shift doesn't count). */
export function isRescheduled(r: Pick<ScheduledWorkout, 'id' | 'date' | 'original_date'>, shifted: ReadonlySet<string>): boolean {
  return !!r.original_date && r.original_date !== r.date && !shifted.has(r.id);
}

const KIND_RANK: Record<DayKind, number> = { workout: 0, cardio: 1, active_recovery: 1, rest: 2 };

/** Everything planned on a date, in order: workouts (in the order they were planned), then cardio and recovery, then rest. */
export function plansFor(date: DayKey = today()): ScheduledWorkout[] {
  return listScheduled(date, date).sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
}

/**
 * Today's plan: the first workout of the date (or its rest, cardio or recovery day). With several
 * workouts on the day, the first one not yet done or skipped.
 */
export function planFor(date: DayKey = today()): ScheduledWorkout | null {
  const all = plansFor(date);
  const workouts = all.filter((s) => s.kind === 'workout');
  if (workouts.length > 1) return workouts.find((s) => s.status === 'planned') ?? workouts[0]!;
  return all[0] ?? null;
}

export interface CalendarDay {
  date: DayKey;
  status: DayStatus;
  /** Workouts logged that day; `scheduled_id` links one started from a planned row. */
  sessions: { id: string; name: string; duration_sec: number | null; scheduled_id?: string | null }[];
  scheduled: ScheduledWorkout[];
  /** Planned rows moved by a whole-plan shift (shown as planned, not rescheduled). */
  shifted?: string[];
}

/** The row that decides a day's status: its first unfinished workout, else its first workout, else whatever is planned. */
function primaryOf(plans: readonly ScheduledWorkout[]): ScheduledWorkout | undefined {
  return plans.find((p) => p.kind === 'workout' && p.status === 'planned') ?? plans.find((p) => p.kind === 'workout') ?? plans[0];
}

/**
 * Status for every day in range, combining logged sessions, cardio and the plan. The light
 * session of an active-recovery (or cardio) day is not a workout: a day where only that was
 * logged keeps its recovery state. Rows moved by a whole-plan shift read as planned.
 */
export function calendarRange(from: DayKey, to: DayKey): CalendarDay[] {
  const sessions = db().all<{ id: string; name: string; date: string; duration_sec: number | null; scheduled_id: string | null }>(
    `SELECT id, name, date, duration_sec, scheduled_id FROM workout_sessions WHERE date >= ? AND date <= ? AND ${ALIVE} ORDER BY started_at`,
    [from, to],
  );
  const cardio = new Set(
    db()
      .all<{ date: string }>(`SELECT DISTINCT date FROM cardio_sessions WHERE date >= ? AND date <= ? AND ${ALIVE} AND activity NOT IN ('mobility','stretching','yoga')`, [from, to])
      .map((r) => r.date),
  );
  const sched = listScheduled(from, to);
  const light = new Set(sched.filter((s) => s.kind !== 'workout').map((s) => s.id));
  const shifted = sched.some((s) => s.original_date) ? shiftedRows() : new Set<string>();
  const t = today();
  const out: CalendarDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ss = sessions.filter((s) => s.date === d);
    const plans = sched.filter((s) => s.date === d);
    const primary = primaryOf(plans);
    const plan: PlannedDay | undefined = primary ? { date: d, kind: primary.kind, status: primary.status, rescheduled: isRescheduled(primary, shifted) } : undefined;
    const workedOut = ss.some((s) => !s.scheduled_id || !light.has(s.scheduled_id));
    const moved = plans.filter((s) => s.original_date && shifted.has(s.id)).map((s) => s.id);
    out.push({ date: d, status: dayStatus(d, t, plan, workedOut, cardio.has(d)), sessions: ss, scheduled: plans, ...(moved.length ? { shifted: moved } : null) });
  }
  return out;
}

// ───────────── Missed workouts (1.5) ─────────────

/** How many days back a missed workout is still offered (do it today, skip, shift). */
export const MISSED_LOOKBACK_DAYS = 14;

export interface MissedWorkout extends ScheduledWorkout {
  program_name: string | null;
}

/**
 * Planned workouts whose day has passed without a workout, newest first. Rest, cardio and
 * active recovery days are never missed; a day with a logged workout counts as done; workouts
 * of a paused, archived or finished plan aren't offered. A workout the plan has already come
 * back round to (the same workout planned again later, up to and including `on`) isn't offered
 * either: catching up on last week's Upper B on the day of this week's would only repeat it.
 */
export function missedWorkouts(on: DayKey = today(), lookback = MISSED_LOOKBACK_DAYS): MissedWorkout[] {
  return db().all<MissedWorkout>(
    `SELECT s.*, t.name AS template_name, p.name AS program_name
     FROM scheduled_workouts s
     LEFT JOIN workout_templates t ON t.id = s.template_id
     LEFT JOIN programs p ON p.id = s.program_id
     WHERE s.kind = 'workout' AND s.status = 'planned' AND s.date < ? AND s.date >= ? AND s.${ALIVE}
       AND (s.program_id IS NULL OR (p.status = 'active' AND p.archived_at IS NULL AND p.${ALIVE}))
       AND NOT EXISTS (SELECT 1 FROM workout_sessions w WHERE w.date = s.date AND w.${ALIVE})
       AND (s.template_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM scheduled_workouts n
         WHERE n.template_id = s.template_id AND n.kind = 'workout' AND n.date > s.date AND n.date <= ? AND n.${ALIVE}
           AND n.program_id IS s.program_id))
     ORDER BY s.date DESC, s.created_at DESC`,
    [on, addDays(on, -lookback), on],
  );
}

const DISMISSED_KEY = 'training.missed_dismissed';
/** kv table key the missed-workout card listens to. */
export const MISSED_DISMISSED_TABLE = `kv:${DISMISSED_KEY}`;

/** Missed workouts the user chose not to see again on the card (row ids). */
export function dismissedMissed(): Set<string> {
  return new Set(kvGet<string[]>(DISMISSED_KEY, []));
}

/** Hides a missed workout from the card for good (the calendar still shows the day). Returns an undo. */
export function dismissMissed(id: string): () => void {
  const before = kvGet<string[]>(DISMISSED_KEY, []);
  kvSet(DISMISSED_KEY, [...before.filter((x) => x !== id), id].slice(-100));
  return () => kvSet(DISMISSED_KEY, before);
}

/** "Do it today": the missed workout moves to `on` (shown as rescheduled there). Returns an undo. */
export function doMissedToday(id: string, on: DayKey = today()): () => void {
  return moveScheduled(id, on);
}

/** "Skip it, continue with the next": the missed workout is marked skipped. Returns an undo. */
export function skipMissed(id: string): () => void {
  return skipScheduled(id, true);
}

/** Days "Shift my plan" would move the plan by, or null when it can't (not part of a plan, not in the past). */
export function shiftDaysFor(row: Pick<ScheduledWorkout, 'program_id' | 'date'>, on: DayKey = today()): number | null {
  if (!row.program_id) return null;
  const n = diffDays(row.date, on);
  return n > 0 ? n : null;
}

/**
 * "Shift my plan": the missed workout moves to `on` and every later planned day of its plan moves
 * by the same number of days, so the sequence carries on unchanged. Returns an undo, or null for
 * a workout that isn't part of a plan.
 */
export function shiftPlanFrom(id: string, on: DayKey = today()): (() => void) | null {
  const r = db().get<{ program_id: string | null; date: DayKey }>(`SELECT program_id, date FROM scheduled_workouts WHERE id = ? AND ${ALIVE}`, [id]);
  const n = r ? shiftDaysFor(r, on) : null;
  if (!r?.program_id || n == null) return null;
  return shiftSchedule(r.program_id, r.date, n);
}

// ───────────── Rotations that wait for you (1.5) ─────────────

/** Whether a plan keeps the calendar or waits for you after a missed workout (rotations only). */
export function advanceOf(p: Pick<Program, 'cycleDays' | 'scheduleMode' | 'meta'>): RotationAdvance {
  return isRotation(p) && p.meta?.advance === 'on_complete' ? 'on_complete' : 'by_date';
}

/**
 * For a rotation that waits for you ('on_complete'): lays the rest of the plan out so the next
 * workout, the one after the last completed or skipped one, is on `on` (or later, when rest
 * days come first), keeping the plan's spacing. Every planned row from that workout on goes to
 * its place in the new layout; rows the user moved stay on their day. The start date moves too,
 * so weeks and days still line up. Only the current run of the plan counts (rows created since
 * it was last started or resumed). Deterministic and idempotent; true when anything changed.
 */
export function rollRotation(programId: string, on: DayKey = today()): boolean {
  const p = getProgram(programId);
  if (!p || p.status !== 'active' || !p.startDate || advanceOf(p) !== 'on_complete') return false;
  const start = p.startDate;
  const total = planSpanDays(p, on);
  const defs = dayDefs(p.id);
  const since = p.meta?.runStartedAt ?? 0;
  const rows = db()
    .all<SchedRow & { session_date: DayKey | null }>(
      `SELECT s.id, s.date, s.kind, s.template_id, s.title, s.program_day_id, s.program_week, s.original_date, s.status, s.created_at, w.date AS session_date
       FROM scheduled_workouts s LEFT JOIN workout_sessions w ON w.id = s.session_id AND w.${ALIVE}
       WHERE s.program_id = ? AND s.${ALIVE} AND s.created_at >= ?`,
      [p.id, since],
    )
    .map((r) => {
      // Its place in the plan: the stored week and day, else where the plan put it.
      const day = r.program_day_id ? defs.get(r.program_day_id) : undefined;
      const pos = day && r.program_week != null ? (r.program_week - 1) * p.cycleDays + day.dayIndex : diffDays(start, slotDate(r));
      return { ...r, pos };
    })
    .filter((r) => r.pos >= 0 && r.pos < total);
  if (!rows.length) return false;
  let next: number;
  let date: DayKey;
  const last = rows.filter((r) => r.status !== 'planned').reduce<(typeof rows)[number] | null>((a, r) => (!a || r.pos > a.pos ? r : a), null);
  if (last) {
    next = last.pos + 1;
    const when = last.session_date && last.session_date > last.date ? last.session_date : last.date;
    date = addDays(when, 1);
  } else {
    next = Math.min(...rows.map((r) => r.pos));
    date = addDays(start, next);
  }
  // Rest, cardio and recovery days pass with the calendar; a workout waits for you.
  while (next < total && date < on) {
    if (programDaysFor(p, Math.floor(next / p.cycleDays) + 1, next % p.cycleDays).some((d) => d.kind === 'workout')) break;
    next++;
    date = addDays(date, 1);
  }
  if (next >= total) return false;
  const newStart = addDays(date < on ? on : date, -next);
  const moves: { id: string; patch: Record<string, string | null> }[] = [];
  for (const r of rows) {
    if (r.status !== 'planned' || r.pos < next) continue;
    const target = addDays(newStart, r.pos);
    if (r.original_date) {
      const first = target === r.date ? null : target;
      if (first !== r.original_date) moves.push({ id: r.id, patch: { original_date: first } });
    } else if (r.date !== target) moves.push({ id: r.id, patch: { date: target } });
  }
  if (newStart === start && !moves.length) return false;
  batch(() =>
    db().tx(() => {
      for (const m of moves) update('scheduled_workouts', m.id, m.patch, { emit: false });
      if (newStart !== start) update('programs', p.id, { start_date: newStart }, { emit: false });
    }),
  );
  emit(TABLES);
  return true;
}

/**
 * Keeps the active plan current (called when Training or Home opens): rolls a rotation that waits
 * for you, and tops up a repeating plan's calendar to REPEAT_HORIZON_DAYS ahead.
 */
export function rollActivePlan(on: DayKey = today()): boolean {
  const r = db().get<{ id: string }>(`SELECT id FROM programs WHERE status = 'active' AND ${ALIVE} LIMIT 1`);
  if (!r) return false;
  const rolled = rollRotation(r.id, on);
  const p = getProgram(r.id);
  return (p ? extendRepeatingPlan(p, on) : false) || rolled;
}

/**
 * Lays a repeating plan out further when less than four weeks of it are left on the calendar.
 * Only adds days after the last one already there: nothing the user moved, swapped or logged is
 * touched. Returns true when rows were added.
 */
export function extendRepeatingPlan(p: Program, on: DayKey = today()): boolean {
  if (p.status !== 'active' || !p.startDate || !repeats(p)) return false;
  const last = db().get<{ d: DayKey | null }>(`SELECT MAX(COALESCE(original_date, date)) AS d FROM scheduled_workouts WHERE program_id = ? AND ${ALIVE}`, [p.id])?.d ?? null;
  if (last && last >= addDays(on, REPEAT_HORIZON_DAYS - 28)) return false;
  const next = last ? addDays(last, 1) : on;
  batch(() => db().tx(() => regenerate(p, next < on ? on : next, { keepChanges: true, horizonFrom: on })));
  emit(TABLES);
  return true;
}

/** What happens to the plan that is active when another one starts. */
export type OtherPlanChoice = 'pause' | 'replace';

/**
 * Activates a plan. Another active plan is never changed silently: the caller asks the user and
 * passes their choice. 'pause' keeps it in the list to resume later; 'replace' archives it (its
 * workouts and history stay, and it can be restored from the archive). Planned days of the other
 * plan from today on leave the calendar either way; completed workouts stay.
 */
export function activatePlan(id: string, startDate: DayKey, opts: { from?: DayKey; other?: OtherPlanChoice } = {}): void {
  batch(() =>
    db().tx(() => {
      for (const o of db().all<{ id: string }>(`SELECT id FROM programs WHERE status = 'active' AND id != ? AND ${ALIVE}`, [id])) {
        if (opts.other === 'replace') archiveProgram(o.id);
        else pauseProgram(o.id, { emit: false });
      }
      startProgram(id, startDate, { from: opts.from });
    }),
  );
  emit(TABLES);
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
  if (!repeats(p) && idx >= p.lengthWeeks * p.cycleDays) return startProgram(id, on);
  startProgram(id, addDays(on, -idx), { from: on });
}

/** Training plans copied from a premade plan, most recent first (archived ones left out). */
export function programsFromSource(sourceId: string): { id: string; name: string; status: Program['status'] }[] {
  return db().all(`SELECT id, name, status FROM programs WHERE source_id = ? AND archived_at IS NULL AND ${ALIVE} ORDER BY updated_at DESC`, [sourceId]);
}
