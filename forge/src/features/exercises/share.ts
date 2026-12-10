/**
 * Sharing exercises between people and devices, with no account or server.
 *
 * API (safe to call from any feature, e.g. social or backups):
 *   exportExercise(id)           → ExerciseSharePayload | null   portable JSON object
 *   exerciseShareText(idOrPayload) → string | null               readable text for a share sheet,
 *                                                                with the JSON payload embedded
 *   parseExerciseShare(text)     → ExerciseSharePayload | null   accepts the share text or raw JSON
 *   importExercise(textOrPayload) → ImportExerciseResult         adds it, or finds the copy you have
 *
 * Payload ("forge.exercise", v1): { format, v, builtinId?, exercise: { name, aliases, primary,
 * secondary, equipment, category, pattern, mechanic, level, metric, loadType, unilateral,
 * instructions, cues, mistakes, repMin, repMax, restSec, alternatives } }. Readers ignore unknown
 * fields, so later versions can add fields without breaking older apps. No ids of the sender's
 * own data, usage or history are included.
 *
 * Import never edits or duplicates what is already there:
 *  - a built-in (builtinId known to this library) resolves to the local library entry;
 *  - a custom exercise with the same name (ignoring case, punctuation, plurals and common
 *    abbreviations), equipment and tracking resolves to that exercise (restored if archived);
 *  - anything else becomes a new custom exercise.
 * Every field is validated and clamped: the payload is untrusted input.
 */
import {
  EQUIPMENT,
  EQUIPMENT_LABELS,
  EXERCISE_CATEGORIES,
  LOAD_TYPE_LABELS,
  LOAD_TYPES,
  MOVEMENT_PATTERNS,
  MUSCLE_LABELS,
  MUSCLES,
  TRACKING_METRICS,
  type Difficulty,
  type Mechanic,
  type MuscleId,
  type TrackingMetric,
} from '@/core/types';
import { getExerciseDef } from '@/data/exercises/library';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { canonicalWords } from '@/db/repos/exerciseSearch';
import { archiveExercise, exerciseToInput, getExercise, saveCustomExercise, validateExerciseInput, type ExerciseInput } from '@/db/repos/exercises';

export const EXERCISE_SHARE_FORMAT = 'forge.exercise';
export const EXERCISE_SHARE_VERSION = 1;
/** Line that separates the readable text from the JSON payload in share text. */
export const EXERCISE_SHARE_MARKER = '--- forge exercise ---';

export type SharedExercise = Required<Omit<ExerciseInput, 'notes' | 'family'>>;

export interface ExerciseSharePayload {
  format: typeof EXERCISE_SHARE_FORMAT;
  /** Schema version of the payload. */
  v: number;
  /** Set when the exercise is part of the built-in library. */
  builtinId?: string;
  exercise: SharedExercise;
}

export type ImportExerciseResult =
  | { status: 'builtin'; id: string; name: string }
  | { status: 'existing'; id: string; name: string; restored: boolean }
  | { status: 'created'; id: string; name: string }
  | { status: 'invalid'; error: string };

const METRIC_TEXT: Record<TrackingMetric, string> = {
  weight_reps: 'Weight & reps',
  reps_only: 'Reps only',
  duration: 'Time',
  weight_duration: 'Weight & time',
  distance_duration: 'Distance & time',
  weight_distance: 'Weight & distance',
};

/** The portable payload for an exercise, or null when it does not exist. */
export function exportExercise(id: string): ExerciseSharePayload | null {
  const e = getExercise(id);
  if (!e) return null;
  const def = e.isBuiltin ? getExerciseDef(id) : undefined;
  const input = exerciseToInput(e);
  const exercise: SharedExercise = {
    ...input,
    aliases: input.aliases ?? [],
    secondary: input.secondary ?? [],
    // Only library ids mean the same thing on another device.
    alternatives: (input.alternatives ?? []).filter((a) => !!getExerciseDef(a)),
  } as SharedExercise;
  return { format: EXERCISE_SHARE_FORMAT, v: EXERCISE_SHARE_VERSION, ...(e.isBuiltin ? { builtinId: def?.canonicalId ?? id } : {}), exercise };
}

const restText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Readable share-sheet text with the payload at the end so the receiver can import it. */
export function exerciseShareText(idOrPayload: string | ExerciseSharePayload): string | null {
  const p = typeof idOrPayload === 'string' ? exportExercise(idOrPayload) : idOrPayload;
  if (!p) return null;
  const e = p.exercise;
  const lines = [
    e.name,
    `${EQUIPMENT_LABELS[e.equipment]} · ${METRIC_TEXT[e.metric]} · ${LOAD_TYPE_LABELS[e.loadType]}`,
    `Primary: ${e.primary.map((m) => MUSCLE_LABELS[m]).join(', ')}`,
    ...(e.secondary.length ? [`Secondary: ${e.secondary.map((m) => MUSCLE_LABELS[m]).join(', ')}`] : []),
    `Reps ${e.repMin}–${e.repMax} · Rest ${restText(e.restSec)}`,
  ];
  if (e.instructions.length) lines.push('', 'How to', ...e.instructions.map((s, i) => `${i + 1}. ${s}`));
  if (e.cues.length) lines.push('', 'Cues', ...e.cues.map((s) => `• ${s}`));
  if (e.mistakes.length) lines.push('', 'Common mistakes', ...e.mistakes.map((s) => `• ${s}`));
  lines.push('', 'Shared from Forge. To add it: Exercises → Import, then paste this whole message.', EXERCISE_SHARE_MARKER, JSON.stringify(p));
  return lines.join('\n');
}

function tryJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

/** Reads a payload from share text (or bare JSON). Returns null when there is none or it is not valid. */
export function parseExerciseShare(text: string): ExerciseSharePayload | null {
  if (typeof text !== 'string' || text.length > 200_000) return null;
  const at = text.indexOf(EXERCISE_SHARE_MARKER);
  const tail = at >= 0 ? text.slice(at + EXERCISE_SHARE_MARKER.length) : text;
  const start = tail.indexOf('{');
  const end = tail.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const raw = tail.slice(start, end + 1);
  // Some messaging apps turn straight quotes into curly ones.
  const parsed = tryJson(raw) ?? tryJson(raw.replace(/[“”„‟″]/g, '"'));
  return sanitizePayload(parsed);
}

const str = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';
const list = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v)
    ? v
        .map((x) => str(x, maxLen))
        .filter(Boolean)
        .slice(0, maxItems)
    : [];
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => ((allowed as readonly unknown[]).includes(v) ? (v as T) : fallback);
const int = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
const muscles = (v: unknown): MuscleId[] => [...new Set(Array.isArray(v) ? v.filter((m): m is MuscleId => (MUSCLES as readonly unknown[]).includes(m)) : [])];

/** Validates and clamps an untrusted payload object. */
export function sanitizePayload(value: unknown): ExerciseSharePayload | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  if (o.format !== EXERCISE_SHARE_FORMAT || !o.exercise || typeof o.exercise !== 'object') return null;
  const x = o.exercise as Record<string, unknown>;
  const primary = muscles(x.primary);
  const repMin = int(x.repMin, 1, 100, 8);
  const exercise: SharedExercise = {
    name: str(x.name, 80),
    aliases: list(x.aliases, 12, 60),
    primary,
    secondary: muscles(x.secondary).filter((m) => !primary.includes(m)),
    equipment: oneOf(x.equipment, EQUIPMENT, 'other'),
    category: oneOf(x.category, EXERCISE_CATEGORIES, 'strength'),
    pattern: oneOf(x.pattern, MOVEMENT_PATTERNS, 'other'),
    mechanic: oneOf<Mechanic>(x.mechanic, ['compound', 'isolation'], 'compound'),
    level: oneOf<Difficulty>(x.level, ['beginner', 'intermediate', 'advanced'], 'intermediate'),
    metric: oneOf(x.metric, TRACKING_METRICS, 'weight_reps'),
    loadType: oneOf(x.loadType, LOAD_TYPES, 'total'),
    unilateral: x.unilateral === true,
    instructions: list(x.instructions, 20, 400),
    cues: list(x.cues, 20, 300),
    mistakes: list(x.mistakes, 20, 300),
    repMin,
    repMax: int(x.repMax, repMin, 100, Math.max(repMin, 12)),
    restSec: int(x.restSec, 0, 900, 120),
    alternatives: list(x.alternatives, 12, 120).filter((a) => !!getExerciseDef(a)),
  };
  if (!exercise.name || !exercise.primary.length) return null;
  const v = int(o.v, 1, 1_000_000, 1);
  const builtinId = typeof o.builtinId === 'string' && o.builtinId.length <= 120 ? o.builtinId : undefined;
  return { format: EXERCISE_SHARE_FORMAT, v, ...(builtinId ? { builtinId } : {}), exercise };
}

/** Identity used to spot an exercise the user already has. */
function dedupeKey(name: string, equipment: string, metric: string): string {
  return `${canonicalWords(name).join(' ')}|${equipment}|${metric}`;
}

/** Imports a shared exercise (text or payload). Never modifies existing exercises except to un-archive a match. */
export function importExercise(input: string | ExerciseSharePayload | unknown): ImportExerciseResult {
  const p = typeof input === 'string' ? parseExerciseShare(input) : sanitizePayload(input);
  if (!p) return { status: 'invalid', error: 'That does not look like a shared Forge exercise.' };
  if (p.builtinId) {
    const def = getExerciseDef(p.builtinId);
    const local = def ? getExercise(def.canonicalId ?? def.id) : null;
    if (local?.isBuiltin) return { status: 'builtin', id: local.id, name: local.name };
    // Unknown to this library version: fall through and keep it as a custom exercise.
  }
  const e = p.exercise;
  const key = dedupeKey(e.name, e.equipment, e.metric);
  const match = db()
    .all<{ id: string; name: string; equipment: string; metric: string; archived: number }>(`SELECT id, name, equipment, metric, archived FROM exercises WHERE is_builtin = 0 AND ${ALIVE}`)
    .find((r) => dedupeKey(r.name, r.equipment, r.metric) === key);
  if (match) {
    if (match.archived) archiveExercise(match.id, false);
    return { status: 'existing', id: match.id, name: match.name, restored: !!match.archived };
  }
  const err = validateExerciseInput(e);
  if (err) return { status: 'invalid', error: err };
  const id = saveCustomExercise(e);
  return { status: 'created', id, name: e.name };
}
