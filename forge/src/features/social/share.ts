/**
 * Snapshots of templates and programs that friends can preview and import as their own copy.
 *
 * - Built-in exercises travel by id; every referenced exercise also carries a definition so a
 *   recipient on a different library version (or receiving a custom exercise) can match or
 *   recreate it. Custom exercises are deduped on import (see exerciseShare.ts).
 * - Target weights are NOT shared: a friend's numbers are not yours (and they are personal).
 * - Import only ever inserts new templates / programs / custom exercises. It never edits an
 *   existing row, so the recipient's history and own templates are untouched.
 * - Snapshots from the network are untrusted: parseSnapshot validates and bounds everything.
 */
import { z } from 'zod';

import { uuid } from '@/core/ids';
import { LOAD_TYPES, SET_TYPES, type LoadType, type SetType } from '@/core/types';
import { db } from '@/db/driver';
import { getProgram, saveProgram, type DayKind, type ProgramBlock } from '@/db/repos/programs';
import { getTemplate, saveTemplate, type Template } from '@/db/repos/templates';

import { exerciseShare, type SharedExerciseDef } from './exerciseShare';
import type { SharedKind } from './types';

export const SHARE_FORMAT = 'forge-share';
export const SHARE_VERSION = 1;

const text = (max: number) => z.string().max(max);
const optText = (max: number) => z.string().max(max).nullable().optional();
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const optNum = (min: number, max: number) => z.number().min(min).max(max).nullable().optional();

const setSchema = z.object({
  setType: z.enum(SET_TYPES),
  targetReps: int(0, 1000).nullable().optional(),
  targetRir: optNum(0, 10),
  targetDurationSec: int(0, 86400).nullable().optional(),
  targetDistanceM: optNum(0, 1_000_000),
});

const templateExerciseSchema = z.object({
  exerciseId: text(128).min(1),
  name: text(80),
  supersetGroup: int(0, 100).nullable().optional(),
  repMin: int(1, 100).nullable().optional(),
  repMax: int(1, 100).nullable().optional(),
  targetRir: optNum(0, 10),
  restSec: int(0, 3600).nullable().optional(),
  loadType: z.enum(LOAD_TYPES).nullable().optional(),
  progression: z.enum(['double', 'linear', 'percentage', 'manual']).nullable().optional(),
  notes: optText(1000),
  sets: z.array(setSchema).max(30),
});

const templateSchema = z.object({
  ref: text(128),
  name: text(80).min(1),
  notes: optText(2000),
  warmupNotes: optText(1000),
  exercises: z.array(templateExerciseSchema).max(40),
});

const exerciseDefSchema = z.object({
  id: text(128).min(1),
  builtin: z.boolean(),
  name: text(80).min(1),
  aliases: z.array(text(80)).max(10),
  primary: z.array(text(32)).max(10),
  secondary: z.array(text(32)).max(10),
  equipment: text(32),
  category: text(32),
  pattern: text(32),
  mechanic: text(16),
  level: text(16),
  metric: text(32),
  loadType: text(32),
  unilateral: z.boolean(),
  instructions: z.array(text(500)).max(20),
  cues: z.array(text(200)).max(20),
  repMin: int(1, 100),
  repMax: int(1, 100),
  restSec: int(0, 3600),
});

const programSchema = z.object({
  name: text(80).min(1),
  description: optText(1000),
  goal: optText(80),
  lengthWeeks: int(1, 104),
  cycleDays: int(1, 28),
  notes: optText(2000),
  days: z
    .array(
      z.object({
        dayIndex: int(0, 27),
        week: int(1, 104).nullable(),
        kind: z.enum(['workout', 'rest', 'cardio', 'active_recovery']),
        templateRef: text(128).nullable(),
        label: optText(80),
        notes: optText(500),
      }),
    )
    .max(400),
  blocks: z
    .array(
      z.object({
        name: text(80).min(1),
        kind: z.enum(['accumulation', 'intensification', 'realization', 'deload', 'maintenance']),
        startWeek: int(1, 104),
        endWeek: int(1, 104),
        volumeTargets: z.record(z.string().max(32), z.number().min(0).max(100)).optional(),
        intensityNote: optText(200),
      }),
    )
    .max(20),
});

const snapshotSchema = z.object({
  format: z.literal(SHARE_FORMAT),
  version: z.number().int().min(1),
  kind: z.enum(['template', 'program']),
  template: templateSchema.optional(),
  program: programSchema.optional(),
  templates: z.array(templateSchema).max(28).optional(),
  exercises: z.array(exerciseDefSchema).max(300).default([]),
});

export type ShareSnapshot = z.infer<typeof snapshotSchema>;
type SharedTemplate = z.infer<typeof templateSchema>;

// ───────────── Build ─────────────

function sharedTemplate(t: Template): SharedTemplate {
  return {
    ref: t.id,
    name: t.name.slice(0, 80),
    notes: t.notes?.slice(0, 2000) ?? null,
    warmupNotes: t.warmupNotes?.slice(0, 1000) ?? null,
    exercises: t.exercises.slice(0, 40).map((e) => ({
      exerciseId: e.exerciseId,
      name: e.name.slice(0, 80),
      supersetGroup: e.supersetGroup,
      repMin: e.repMin,
      repMax: e.repMax,
      targetRir: e.targetRir,
      restSec: e.restSec,
      loadType: e.loadType,
      progression: (['double', 'linear', 'percentage', 'manual'] as const).find((p) => p === e.progression) ?? null,
      notes: e.notes?.slice(0, 1000) ?? null,
      // Weights stay private: the recipient fills in their own.
      sets: e.sets.slice(0, 30).map((s) => ({ setType: s.setType, targetReps: s.targetReps, targetRir: s.targetRir, targetDurationSec: s.targetDurationSec, targetDistanceM: s.targetDistanceM })),
    })),
  };
}

export function templateSnapshot(templateId: string): ShareSnapshot | null {
  const t = getTemplate(templateId);
  if (!t) return null;
  const st = sharedTemplate(t);
  return { format: SHARE_FORMAT, version: SHARE_VERSION, kind: 'template', template: st, exercises: exerciseShare.exportDefs(st.exercises.map((e) => e.exerciseId)) as ShareSnapshot['exercises'] };
}

export function programSnapshot(programId: string): ShareSnapshot | null {
  const p = getProgram(programId);
  if (!p) return null;
  const templateIds = [...new Set(p.days.map((d) => d.templateId).filter((x): x is string => !!x))];
  const templates = templateIds
    .map(getTemplate)
    .filter((t): t is Template => !!t)
    .slice(0, 28)
    .map(sharedTemplate);
  const refs = new Set(templates.map((t) => t.ref));
  return {
    format: SHARE_FORMAT,
    version: SHARE_VERSION,
    kind: 'program',
    program: {
      name: p.name.slice(0, 80),
      description: p.description?.slice(0, 1000) ?? null,
      goal: p.goal?.slice(0, 80) ?? null,
      lengthWeeks: p.lengthWeeks,
      cycleDays: p.cycleDays,
      notes: p.notes?.slice(0, 2000) ?? null,
      days: p.days.map((d) => ({ dayIndex: d.dayIndex, week: d.week, kind: d.kind, templateRef: d.templateId && refs.has(d.templateId) ? d.templateId : null, label: d.label, notes: d.notes })),
      blocks: p.blocks.map((b) => ({ name: b.name, kind: b.kind, startWeek: b.startWeek, endWeek: b.endWeek, volumeTargets: b.volumeTargets, intensityNote: b.intensityNote })),
    },
    templates,
    exercises: exerciseShare.exportDefs(templates.flatMap((t) => t.exercises.map((e) => e.exerciseId))) as ShareSnapshot['exercises'],
  };
}

// ───────────── Parse & preview ─────────────

export function parseSnapshot(raw: unknown, expected?: SharedKind): { ok: true; snapshot: ShareSnapshot } | { ok: false; error: string } {
  const r = snapshotSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, error: 'This shared item is damaged or from a newer version of Forge.' };
  }
  const s = r.data;
  if (s.version > SHARE_VERSION) return { ok: false, error: 'This was shared from a newer version of Forge. Update the app to import it.' };
  if (expected && s.kind !== expected) return { ok: false, error: 'This shared item is damaged.' };
  if (s.kind === 'template' && !s.template) return { ok: false, error: 'This shared template is empty.' };
  if (s.kind === 'program' && !s.program) return { ok: false, error: 'This shared program is empty.' };
  return { ok: true, snapshot: s };
}

export interface SnapshotPreview {
  kind: SharedKind;
  name: string;
  subtitle: string;
  templates: { name: string; exercises: { name: string; sets: number; reps: string }[] }[];
  /** Exercises the recipient does not have yet (will be created as custom exercises). */
  newExercises: string[];
}

export function previewSnapshot(s: ShareSnapshot): SnapshotPreview {
  const templates = (s.kind === 'template' ? [s.template!] : (s.templates ?? [])).map((t) => ({
    name: t.name,
    exercises: t.exercises.map((e) => ({ name: e.name, sets: e.sets.filter((x) => x.setType !== 'warmup').length, reps: e.repMin && e.repMax ? (e.repMin === e.repMax ? `${e.repMin}` : `${e.repMin}–${e.repMax}`) : '' })),
  }));
  const have = new Set(
    db()
      .all<{ id: string; name: string }>('SELECT id, lower(name) AS name FROM exercises WHERE deleted_at IS NULL')
      .flatMap((e) => [e.id, e.name]),
  );
  const newExercises = s.exercises.filter((d) => !(d.builtin && have.has(d.id)) && !have.has(d.name.toLowerCase())).map((d) => d.name);
  if (s.kind === 'template') {
    const t = s.template!;
    return { kind: 'template', name: t.name, subtitle: `${t.exercises.length} exercises · ${t.exercises.reduce((n, e) => n + e.sets.length, 0)} sets`, templates, newExercises };
  }
  const p = s.program!;
  const workoutDays = p.days.filter((d) => d.week == null && d.kind === 'workout').length;
  return { kind: 'program', name: p.name, subtitle: `${p.lengthWeeks} weeks · ${p.cycleDays}-day cycle · ${workoutDays} workout days`, templates, newExercises };
}

// ───────────── Import ─────────────

const uniqueName = (table: 'workout_templates' | 'programs', name: string) => {
  const taken = new Set(
    db()
      .all<{ name: string }>(`SELECT name FROM ${table} WHERE deleted_at IS NULL`)
      .map((r) => r.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; i < 100; i++) {
    const n = `${name.slice(0, 72)} (${i})`;
    if (!taken.has(n.toLowerCase())) return n;
  }
  return `${name.slice(0, 60)} (${uuid().slice(0, 4)})`;
};

function importTemplate(t: SharedTemplate, ids: Map<string, string>, from?: string): string {
  return saveTemplate({
    name: uniqueName('workout_templates', t.name),
    folderId: null,
    notes: [t.notes, from ? `Shared by ${from}` : null].filter(Boolean).join('\n') || null,
    warmupNotes: t.warmupNotes ?? null,
    color: null,
    exercises: t.exercises
      .filter((e) => ids.has(e.exerciseId) || db().get('SELECT id FROM exercises WHERE id = ? AND is_builtin = 1', [e.exerciseId]))
      .map((e) => ({
        id: uuid(),
        exerciseId: ids.get(e.exerciseId) ?? e.exerciseId,
        name: e.name,
        supersetGroup: e.supersetGroup ?? null,
        repMin: e.repMin ?? null,
        repMax: e.repMin != null && e.repMax != null && e.repMax < e.repMin ? e.repMin : (e.repMax ?? null),
        targetRir: e.targetRir ?? null,
        restSec: e.restSec ?? null,
        loadType: (e.loadType ?? null) as LoadType | null,
        progression: e.progression ?? null,
        notes: e.notes ?? null,
        alternatives: [],
        sets: e.sets.map((s) => ({
          id: uuid(),
          setType: s.setType as SetType,
          targetReps: s.targetReps ?? null,
          targetWeightKg: null,
          targetRir: s.targetRir ?? null,
          targetDurationSec: s.targetDurationSec ?? null,
          targetDistanceM: s.targetDistanceM ?? null,
        })),
      })),
  });
}

export interface ImportResult {
  kind: SharedKind;
  templateIds: string[];
  programId: string | null;
  createdExercises: number;
}

/** Imports a validated snapshot as the recipient's own copy. Throws only on invalid program structure. */
export function importSnapshot(s: ShareSnapshot, opts: { from?: string } = {}): ImportResult {
  let out!: ImportResult;
  db().tx(() => {
    const { ids, created } = exerciseShare.resolveOnImport(s.exercises as SharedExerciseDef[]);
    if (s.kind === 'template') {
      out = { kind: 'template', templateIds: [importTemplate(s.template!, ids, opts.from)], programId: null, createdExercises: created };
      return;
    }
    const p = s.program!;
    const refMap = new Map<string, string>();
    for (const t of s.templates ?? []) refMap.set(t.ref, importTemplate(t, ids, opts.from));
    const blocks: ProgramBlock[] = p.blocks
      .filter((b) => b.startWeek <= b.endWeek && b.endWeek <= p.lengthWeeks)
      .map((b) => ({ id: uuid(), name: b.name, kind: b.kind, startWeek: b.startWeek, endWeek: b.endWeek, volumeTargets: b.volumeTargets ?? {}, intensityNote: b.intensityNote ?? null }));
    const programId = saveProgram({
      name: uniqueName('programs', p.name),
      description: p.description ?? null,
      goal: p.goal ?? null,
      lengthWeeks: p.lengthWeeks,
      cycleDays: p.cycleDays,
      notes: [p.notes, opts.from ? `Shared by ${opts.from}` : null].filter(Boolean).join('\n') || null,
      days: p.days
        .filter((d) => d.dayIndex < p.cycleDays)
        .map((d) => ({ id: uuid(), dayIndex: d.dayIndex, week: d.week, kind: d.kind as DayKind, templateId: d.templateRef ? (refMap.get(d.templateRef) ?? null) : null, label: d.label ?? null, notes: d.notes ?? null })),
      blocks,
    });
    out = { kind: 'program', templateIds: [...refMap.values()], programId, createdExercises: created };
  });
  return out;
}
