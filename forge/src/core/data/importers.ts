/**
 * Workout-history importers for CSV exports from Strong, Hevy and Forge itself. Pure functions:
 * they turn a file into normalized workouts; the repo layer decides how to store them. Values are
 * converted to canonical units (kg, m, s). Nothing is invented: rows without any performance
 * data are skipped and reported.
 */
import type { SetType } from '@/core/types';
import { toKg, type WeightUnit } from '@/core/units';

import { csvObjects } from './csv';

export type ImportFormat = 'strong' | 'hevy' | 'forge';

export interface ImportedSet {
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  distanceM: number | null;
  durationSec: number | null;
  rpe: number | null;
  rir: number | null;
  notes: string | null;
}

export interface ImportedExercise {
  name: string;
  notes: string | null;
  sets: ImportedSet[];
}

export interface ImportedWorkout {
  /** Stable key (format + start time + name) so re-importing the same file never duplicates. */
  key: string;
  name: string;
  startedAt: number;
  durationSec: number | null;
  notes: string | null;
  exercises: ImportedExercise[];
}

export interface ImportResult {
  format: ImportFormat;
  workouts: ImportedWorkout[];
  skippedRows: number;
  warnings: string[];
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

/** Local-time parser for "2024-05-01 18:30:00", "2024-05-01T18:30", "26 Nov 2024, 18:05" and "Nov 26, 2024 6:05 PM". */
export function parseDateTime(s: string): number | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
  m = t.match(/^(\d{1,2})\s+([A-Za-z]{3,4})[a-z]*\.?\s+(\d{4}),?\s*(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (m && MONTHS[m[2].toLowerCase()] != null) return new Date(+m[3], MONTHS[m[2].toLowerCase()], +m[1], hour12(+m[4], m[6]), +m[5]).getTime();
  m = t.match(/^([A-Za-z]{3,4})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4}),?\s*(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (m && MONTHS[m[1].toLowerCase()] != null) return new Date(+m[3], MONTHS[m[1].toLowerCase()], +m[2], hour12(+m[4], m[6]), +m[5]).getTime();
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s*(\d{1,2}):(\d{2}))?/);
  if (m) return new Date(+m[3], +m[1] - 1, +m[2], +(m[4] ?? 12), +(m[5] ?? 0)).getTime();
  return null;
}

function hour12(h: number, ampm?: string): number {
  if (!ampm) return h;
  const pm = ampm.toUpperCase() === 'PM';
  return (h % 12) + (pm ? 12 : 0);
}

/** "1h 5m", "45m", "1:05:00", "3900" (seconds) → seconds. */
export function parseDuration(s: string | undefined): number | null {
  if (!s?.trim()) return null;
  const t = s.trim();
  if (/^\d+$/.test(t)) return +t;
  const hms = t.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hms) return hms[3] != null ? +hms[1] * 3600 + +hms[2] * 60 + +hms[3] : +hms[1] * 60 + +hms[2];
  const h = t.match(/(\d+)\s*h/);
  const m = t.match(/(\d+)\s*m(?!s)/);
  const sec = t.match(/(\d+)\s*s/);
  if (!h && !m && !sec) return null;
  return (h ? +h[1] * 3600 : 0) + (m ? +m[1] * 60 : 0) + (sec ? +sec[1] : 0);
}

const num = (s: string | undefined): number | null => {
  if (s == null || !s.trim()) return null;
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};

const nonZero = (v: number | null) => (v != null && v > 0 ? v : null);

export function detectFormat(headers: string[]): ImportFormat | null {
  const h = new Set(headers);
  if (h.has('exercise_title') && h.has('start_time')) return 'hevy';
  if (h.has('exercise') && h.has('set type') && (h.has('weight (kg)') || h.has('weight (lb)'))) return 'forge';
  if (h.has('exercise name') && h.has('set order')) return 'strong';
  return null;
}

function setTypeFrom(raw: string | undefined): SetType {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'w' || s.startsWith('warm')) return 'warmup';
  if (s === 'd' || s.startsWith('drop')) return 'drop';
  if (s === 'f' || s.startsWith('fail')) return 'failure';
  return 'normal';
}

interface Row {
  workoutKey: string;
  workoutName: string;
  startedAt: number;
  durationSec: number | null;
  workoutNotes: string | null;
  exercise: string;
  exerciseNotes: string | null;
  set: ImportedSet;
}

function group(format: ImportFormat, rows: Row[]): ImportedWorkout[] {
  const byWorkout = new Map<string, ImportedWorkout>();
  for (const r of rows) {
    let w = byWorkout.get(r.workoutKey);
    if (!w) {
      w = { key: `${format}:${r.startedAt}:${r.workoutName.toLowerCase()}`, name: r.workoutName, startedAt: r.startedAt, durationSec: r.durationSec, notes: r.workoutNotes, exercises: [] };
      byWorkout.set(r.workoutKey, w);
    }
    let ex = w.exercises[w.exercises.length - 1];
    if (!ex || ex.name !== r.exercise) {
      ex = { name: r.exercise, notes: r.exerciseNotes, sets: [] };
      w.exercises.push(ex);
    }
    ex.sets.push(r.set);
  }
  return [...byWorkout.values()].sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * @param weightUnit unit used in the file when the file does not say (Strong exports in the
 *   unit set in the Strong app).
 */
export function parseWorkoutCsv(text: string, opts: { weightUnit: WeightUnit; distanceUnit?: 'km' | 'mi' }): ImportResult | { error: string } {
  const { headers, rows } = csvObjects(text);
  const format = detectFormat(headers);
  if (!format) return { error: 'This file does not look like a Strong, Hevy or Forge workout export.' };
  const warnings: string[] = [];
  const parsed: Row[] = [];
  let skipped = 0;

  for (const r of rows) {
    let row: Row | null = null;
    if (format === 'strong') {
      const startedAt = parseDateTime(r['date'] ?? '');
      const name = r['exercise name'];
      if (startedAt == null || !name) {
        skipped++;
        continue;
      }
      if ((r['set order'] ?? '').toLowerCase().startsWith('rest')) {
        skipped++;
        continue;
      }
      const wu = (r['weight unit'] || opts.weightUnit) as string;
      const w = num(r['weight']);
      const du = (r['distance unit'] || opts.distanceUnit || 'km').toLowerCase();
      const d = num(r['distance']);
      row = {
        workoutKey: `${r['date']}|${r['workout name']}`,
        workoutName: r['workout name'] || 'Imported workout',
        startedAt,
        durationSec: parseDuration(r['duration'] ?? r['workout duration']),
        workoutNotes: r['workout notes'] || null,
        exercise: name,
        exerciseNotes: null,
        set: {
          setType: setTypeFrom(r['set order']),
          weightKg: w == null ? null : toKg(w, wu.toLowerCase().startsWith('lb') ? 'lb' : 'kg'),
          reps: nonZero(num(r['reps'])),
          distanceM: nonZero(d == null ? null : du.startsWith('mi') ? d * 1609.344 : du === 'm' ? d : d * 1000),
          durationSec: nonZero(num(r['seconds'])),
          rpe: nonZero(num(r['rpe'])),
          rir: null,
          notes: r['notes'] || null,
        },
      };
    } else if (format === 'hevy') {
      const startedAt = parseDateTime(r['start_time'] ?? '');
      const name = r['exercise_title'];
      if (startedAt == null || !name) {
        skipped++;
        continue;
      }
      const end = parseDateTime(r['end_time'] ?? '');
      const wKg = num(r['weight_kg']);
      const wLb = num(r['weight_lbs']);
      const dKm = num(r['distance_km']);
      const dMi = num(r['distance_miles']);
      row = {
        workoutKey: `${r['start_time']}|${r['title']}`,
        workoutName: r['title'] || 'Imported workout',
        startedAt,
        durationSec: end != null && end > startedAt ? Math.round((end - startedAt) / 1000) : null,
        workoutNotes: r['description'] || null,
        exercise: name,
        exerciseNotes: r['exercise_notes'] || null,
        set: {
          setType: setTypeFrom(r['set_type']),
          weightKg: wKg != null ? wKg : wLb != null ? toKg(wLb, 'lb') : null,
          reps: nonZero(num(r['reps'])),
          distanceM: nonZero(dKm != null ? dKm * 1000 : dMi != null ? dMi * 1609.344 : null),
          durationSec: nonZero(num(r['duration_seconds'])),
          rpe: nonZero(num(r['rpe'])),
          rir: null,
          notes: null,
        },
      };
    } else {
      const startedAt = parseDateTime(`${r['date'] ?? ''} ${r['start'] ?? ''}`.trim());
      const name = r['exercise'];
      if (startedAt == null || !name) {
        skipped++;
        continue;
      }
      const wKg = num(r['weight (kg)']);
      const wLb = num(r['weight (lb)']);
      const mins = num(r['duration (min)']);
      row = {
        workoutKey: `${r['date']} ${r['start']}|${r['workout']}`,
        workoutName: r['workout'] || 'Imported workout',
        startedAt,
        durationSec: mins == null ? null : Math.round(mins * 60),
        workoutNotes: null,
        exercise: name,
        exerciseNotes: null,
        set: {
          setType: setTypeFrom(r['set type']),
          weightKg: wKg != null ? wKg : wLb != null ? toKg(wLb, 'lb') : null,
          reps: nonZero(num(r['reps'])),
          distanceM: nonZero(num(r['distance (m)'])),
          durationSec: nonZero(num(r['time (s)'])),
          rpe: nonZero(num(r['rpe'])),
          rir: num(r['rir']),
          notes: r['notes'] || null,
        },
      };
    }
    const s = row.set;
    if (s.reps == null && s.durationSec == null && s.distanceM == null && !(s.weightKg && s.weightKg > 0)) {
      skipped++;
      continue;
    }
    if (s.weightKg != null && (s.weightKg < 0 || s.weightKg > 1500)) {
      warnings.push(`Skipped an implausible weight for ${row.exercise}.`);
      skipped++;
      continue;
    }
    parsed.push(row);
  }
  return { format, workouts: group(format, parsed), skippedRows: skipped, warnings: [...new Set(warnings)].slice(0, 10) };
}
