/**
 * Switching a workout of a training plan to another version (1.5.1), without rebuilding the plan:
 * Push A becomes the shoulder-focused push from today on. The plan's days that use the workout
 * point at the new one, and so does every planned calendar row from today that still holds it
 * (moved ones too). Completed and skipped workouts, anything before today, rows the user swapped
 * for something else and the old saved workout itself stay exactly as they were. Every switch
 * returns an undo.
 */
import { addDays, today, weekday, type DayKey } from '@/core/dates';
import type { ExerciseLookup, PlanSession } from '@/core/training/planTypes';
import { getPremadeSession, premadeKindOf, versionsOf } from '@/data/premade';

import { batch, emit } from '../bus';
import { db } from '../driver';
import { ALIVE, update } from '../helpers';
import { saveSessionCopy, uniqueName } from './premade';
import { deleteTemplate, getTemplate } from './templates';

const TABLES = ['programs', 'program_days', 'scheduled_workouts'];

/** One workout of a plan: its saved workout and the plan days that use it. */
export interface PlanWorkout {
  templateId: string;
  name: string;
  /** Premade session it was copied from, if any. */
  sourceId: string | null;
  variantGroup: string | null;
  variantLabel: string | null;
  /** Plan days that use it (every week). */
  dayIds: string[];
  dayIndexes: number[];
  /** Planned calendar rows from `from` that hold it. */
  upcoming: number;
  /** The next of those dates. */
  next: DayKey | null;
}

/** The plan's workouts in day order, each once (Push A on Monday and Thursday is one entry). */
export function planWorkouts(programId: string, from: DayKey = today()): PlanWorkout[] {
  const days = db().all<{ id: string; day_index: number; template_id: string }>(
    `SELECT id, day_index, template_id FROM program_days WHERE program_id = ? AND template_id IS NOT NULL AND kind IN ('workout', 'active_recovery') AND ${ALIVE} ORDER BY day_index, week`,
    [programId],
  );
  const out = new Map<string, PlanWorkout>();
  for (const d of days) {
    let w = out.get(d.template_id);
    if (!w) {
      const t = db().get<{ name: string; source_id: string | null; variant_group: string | null; variant_label: string | null }>(
        `SELECT name, source_id, variant_group, variant_label FROM workout_templates WHERE id = ? AND ${ALIVE}`,
        [d.template_id],
      );
      if (!t) continue;
      const rows = upcomingRows(programId, d.template_id, null, from);
      w = {
        templateId: d.template_id,
        name: t.name,
        sourceId: t.source_id ?? null,
        variantGroup: t.variant_group ?? null,
        variantLabel: t.variant_label ?? null,
        dayIds: [],
        dayIndexes: [],
        upcoming: rows.length,
        next: rows[0]?.date ?? null,
      };
      out.set(d.template_id, w);
    }
    w.dayIds.push(d.id);
    if (!w.dayIndexes.includes(Number(d.day_index))) w.dayIndexes.push(Number(d.day_index));
  }
  return [...out.values()];
}

/** Planned rows of the plan from `from` holding the template (on the given plan days, or any). */
function upcomingRows(programId: string, templateId: string, dayIds: readonly string[] | null, from: DayKey): { id: string; date: DayKey; program_day_id: string | null }[] {
  const rows = db().all<{ id: string; date: DayKey; program_day_id: string | null }>(
    `SELECT id, date, program_day_id FROM scheduled_workouts WHERE program_id = ? AND template_id = ? AND status = 'planned' AND date >= ? AND ${ALIVE} ORDER BY date, created_at`,
    [programId, templateId, from],
  );
  return dayIds ? rows.filter((r) => r.program_day_id != null && dayIds.includes(r.program_day_id)) : rows.filter((r) => r.program_day_id != null);
}

/** One plan day (every week of the plan) that holds a workout, for picking which days switch. */
export interface PlanDayGroup {
  dayIndex: number;
  /** The plan's day rows for it (one per week when the plan writes weeks out). */
  dayIds: string[];
  /** ISO weekday (0 = Monday … 6 = Sunday) on a weekly plan; null on a rotation. */
  weekday: number | null;
  /** Planned calendar rows from `from` on it that hold the workout. */
  upcoming: number;
}

/**
 * The plan days that hold a saved workout, grouped by day of the cycle: Push A on Monday and
 * Thursday is two groups. A weekly plan's weekday comes from the calendar rows it laid out (or
 * its start date when none are left).
 */
export function workoutDayGroups(programId: string, templateId: string, from: DayKey = today()): PlanDayGroup[] {
  const p = db().get<{ cycle_days: number; schedule_mode: string | null; start_date: string | null }>(`SELECT cycle_days, schedule_mode, start_date FROM programs WHERE id = ?`, [programId]);
  const weekly = Number(p?.cycle_days) === 7 && p?.schedule_mode !== 'rotation';
  const days = db().all<{ id: string; day_index: number }>(
    `SELECT id, day_index FROM program_days WHERE program_id = ? AND template_id = ? AND kind IN ('workout', 'active_recovery') AND ${ALIVE} ORDER BY day_index, week`,
    [programId, templateId],
  );
  const groups = new Map<number, string[]>();
  for (const d of days) groups.set(Number(d.day_index), [...(groups.get(Number(d.day_index)) ?? []), d.id]);
  return [...groups.entries()].map(([dayIndex, dayIds]) => {
    const rows = upcomingRows(programId, templateId, dayIds, from);
    let wd: number | null = null;
    if (weekly) {
      const any = rows[0]?.date ?? db().get<{ date: DayKey }>(`SELECT date FROM scheduled_workouts WHERE program_day_id IN (${dayIds.map(() => '?').join(', ')}) AND ${ALIVE} ORDER BY date DESC LIMIT 1`, dayIds)?.date;
      wd = any ? weekday(any) : p?.start_date ? weekday(addDays(p.start_date as DayKey, dayIndex % 7)) : null;
    }
    return { dayIndex, dayIds, weekday: wd, upcoming: rows.length };
  });
}

/**
 * The plan's workout on the day of the cycle that `programDayId` is ("every Wednesday"), and the
 * plan days that hold it on that day. Null when the day holds no saved workout.
 */
export function sameDayGroup(programId: string, programDayId: string): (PlanDayGroup & { templateId: string }) | null {
  const d = db().get<{ day_index: number; template_id: string | null }>(`SELECT day_index, template_id FROM program_days WHERE id = ? AND program_id = ? AND ${ALIVE}`, [programDayId, programId]);
  if (!d?.template_id) return null;
  const g = workoutDayGroups(programId, d.template_id).find((x) => x.dayIndex === Number(d.day_index));
  return g ? { ...g, templateId: d.template_id } : null;
}

/**
 * "Every Wednesday from now on": the plan day `programDayId` (every week of the plan) and its
 * planned rows from `from` switch to another saved workout. Other days with the same workout
 * (Push A on Monday too) keep it. Returns null when nothing would change; undo puts it back.
 */
export function switchPlanDay(programId: string, programDayId: string, toTemplateId: string, from: DayKey = today()): VersionSwitch | null {
  const g = sameDayGroup(programId, programDayId);
  if (!g) return null;
  return switchPlanVersion(programId, g.templateId, toTemplateId, { dayIds: g.dayIds, from });
}

export interface VersionChoices {
  /** Other premade versions of the same kind ("Shoulders", "Machines"…), when the workout came from the library. */
  premade: { id: string }[];
  /** The user's saved workouts that are versions of it: the same variation group or copies of one of those premade versions. */
  saved: { id: string; name: string; variantLabel: string | null; inPlan: boolean }[];
}

/** What a workout of a plan can switch to. */
export function versionChoices(programId: string, templateId: string): VersionChoices {
  const t = getTemplate(templateId);
  if (!t) return { premade: [], saved: [] };
  const source = t.sourceId ? getPremadeSession(t.sourceId) : null;
  const versions = source ? versionsOf(source) : [];
  const premade = versions.filter((v) => v.id !== source?.id).map((v) => ({ id: v.id }));
  const ids = versions.map((v) => v.id);
  const inPlan = new Set(
    db()
      .all<{ template_id: string }>(`SELECT template_id FROM program_days WHERE program_id = ? AND template_id IS NOT NULL AND ${ALIVE}`, [programId])
      .map((r) => r.template_id),
  );
  const params: (string | null)[] = [templateId];
  const where: string[] = [];
  if (t.variantGroup) {
    where.push('variant_group = ?');
    params.push(t.variantGroup);
  }
  if (ids.length) {
    where.push(`source_id IN (${ids.map(() => '?').join(', ')})`);
    params.push(...ids);
  }
  const saved = where.length
    ? db().all<{ id: string; name: string; variant_label: string | null }>(
        `SELECT id, name, variant_label FROM workout_templates WHERE id != ? AND archived = 0 AND ${ALIVE} AND (${where.join(' OR ')}) ORDER BY name`,
        params,
      )
    : [];
  return { premade, saved: saved.map((s) => ({ id: s.id, name: s.name, variantLabel: s.variant_label ?? null, inPlan: inPlan.has(s.id) })) };
}

export interface VersionSwitch {
  programId: string;
  /** First day switched. */
  from: DayKey;
  fromTemplateId: string;
  toTemplateId: string;
  /** Plan days switched. */
  dayIds: string[];
  /** Calendar rows switched. */
  rowIds: string[];
  /** A saved workout made for this switch (removed again by undo when nothing else uses it). */
  created: string | null;
  undo: () => void;
}

/**
 * Switches a workout of a plan to another saved workout from `from` (default today): the plan
 * days that use it (or only `dayIds`) and the planned rows from `from` on those days that still
 * hold it. Returns null when nothing would change.
 */
export function switchPlanVersion(programId: string, fromTemplateId: string, toTemplateId: string, opts: { dayIds?: readonly string[]; from?: DayKey; created?: string | null } = {}): VersionSwitch | null {
  if (fromTemplateId === toTemplateId || !getTemplate(toTemplateId)) return null;
  const from = opts.from ?? today();
  const days = db()
    .all<{ id: string }>(`SELECT id FROM program_days WHERE program_id = ? AND template_id = ? AND ${ALIVE}`, [programId, fromTemplateId])
    .map((d) => d.id)
    .filter((id) => !opts.dayIds || opts.dayIds.includes(id));
  if (!days.length) return null;
  const rows = upcomingRows(programId, fromTemplateId, days, from).map((r) => r.id);
  batch(() =>
    db().tx(() => {
      for (const id of days) update('program_days', id, { template_id: toTemplateId }, { emit: false });
      for (const id of rows) update('scheduled_workouts', id, { template_id: toTemplateId }, { emit: false });
      update('programs', programId, {}, { emit: false });
      emit(TABLES);
    }),
  );
  const created = opts.created ?? null;
  const done = { programId, from, fromTemplateId, toTemplateId, dayIds: days, rowIds: rows, created };
  return { ...done, undo: () => undoSwitch(done) };
}

/**
 * Puts a switch back: the days that still hold the new version, and the planned rows from the
 * switch date on those days that still hold it (rows a plan edit laid out again since included).
 */
function undoSwitch(s: Omit<VersionSwitch, 'undo'>): void {
  batch(() =>
    db().tx(() => {
      for (const id of s.dayIds) {
        const d = db().get<{ template_id: string | null }>(`SELECT template_id FROM program_days WHERE id = ? AND ${ALIVE}`, [id]);
        if (d?.template_id === s.toTemplateId) update('program_days', id, { template_id: s.fromTemplateId }, { emit: false });
      }
      for (const r of upcomingRows(s.programId, s.toTemplateId, s.dayIds, s.from)) update('scheduled_workouts', r.id, { template_id: s.fromTemplateId }, { emit: false });
      // A saved workout made just for this switch goes again, unless something now uses it.
      if (s.created && !templateInUse(s.created)) deleteTemplate(s.created);
      emit(TABLES);
    }),
  );
}

/** Used by a plan day, a calendar row or a logged workout. */
function templateInUse(id: string): boolean {
  const n = (sql: string) => db().get<{ n: number }>(sql, [id])?.n ?? 0;
  return (
    n(`SELECT COUNT(*) AS n FROM program_days WHERE template_id = ? AND ${ALIVE}`) > 0 ||
    n(`SELECT COUNT(*) AS n FROM scheduled_workouts WHERE template_id = ? AND ${ALIVE}`) > 0 ||
    n(`SELECT COUNT(*) AS n FROM workout_sessions WHERE template_id = ? AND ${ALIVE}`) > 0
  );
}

/** "Push A · Shoulders": the old workout's name with the version, free among saved workouts. */
export function versionName(oldName: string, label: string): string {
  const base = oldName.split(' · ')[0]!.trim() || oldName;
  const taken = new Set(
    db()
      .all<{ name: string }>(`SELECT name FROM workout_templates WHERE ${ALIVE}`)
      .map((r) => r.name),
  );
  return uniqueName(`${base} · ${label}`, taken);
}

/**
 * Saves `session` (a premade version resolved for the user and the workout's place by the caller)
 * as a new saved workout next to the old one (same collection, variation group and label, and
 * place) and switches the plan to it. The old saved workout is kept unchanged.
 */
export function switchToSessionVersion(programId: string, fromTemplateId: string, session: PlanSession, lookup: ExerciseLookup, opts: { label: string; dayIds?: readonly string[]; from?: DayKey }): VersionSwitch | null {
  const old = getTemplate(fromTemplateId);
  if (!old) return null;
  const equipment = old.defaults?.equipment ?? null;
  const id = saveSessionCopy({ ...session, variant: old.variantLabel ?? session.variant, ...(equipment ? { equipment } : null) }, lookup, {
    folderId: old.folderId,
    name: versionName(old.name, opts.label),
    group: old.variantGroup ?? null,
  });
  const res = switchPlanVersion(programId, fromTemplateId, id, { dayIds: opts.dayIds, from: opts.from, created: id });
  if (!res) deleteTemplate(id);
  return res;
}

/** The premade kind of a saved workout's source, for labels ("push"). */
export function workoutKind(templateId: string): string | null {
  const t = getTemplate(templateId);
  const s = t?.sourceId ? getPremadeSession(t.sourceId) : null;
  return s ? premadeKindOf(s) : null;
}
