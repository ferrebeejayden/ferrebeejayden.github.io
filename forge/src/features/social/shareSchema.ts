/**
 * Validation of shared template/program snapshots received from the network (untrusted).
 * Kept apart from share.ts so the schema library is only loaded by the screen that opens a
 * shared item, not on every start-up.
 */
import { z } from 'zod';

import { LOAD_TYPES, SET_TYPES } from '@/core/types';

import { SHARE_FORMAT, SHARE_VERSION } from './share';
import type { SharedKind } from './types';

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
export type SharedTemplate = z.infer<typeof templateSchema>;

export function parseSnapshot(raw: unknown, expected?: SharedKind): { ok: true; snapshot: ShareSnapshot } | { ok: false; error: string } {
  const r = snapshotSchema.safeParse(raw);
  if (!r.success) {
    return { ok: false, error: 'This shared item is damaged or from a newer version of Forge.' };
  }
  const s = r.data;
  if (s.version > SHARE_VERSION) return { ok: false, error: 'This was shared from a newer version of Forge. Update the app to import it.' };
  if (expected && s.kind !== expected) return { ok: false, error: 'This shared item is damaged.' };
  if (s.kind === 'template' && !s.template) return { ok: false, error: 'This shared workout is empty.' };
  if (s.kind === 'program' && !s.program) return { ok: false, error: 'This shared training plan is empty.' };
  return { ok: true, snapshot: s };
}
