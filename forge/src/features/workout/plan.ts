/**
 * The plan for one exercise as the lifter reads it during a workout ("Plan: W · 40 lb per
 * side × 10 · 1–2 · 70 lb per side × 6–8 at 1 RIR · 3 · … at 0 RIR"), built from the targets a
 * saved workout carried into the draft. Kept apart from "Previous" so targets never read as
 * history. Returns null when nothing was planned beyond the usual suggestion.
 */
import { weightText } from '@/core/training/builder';
import type { WeightUnit } from '@/core/units';
import type { DraftExercise, DraftSet } from '@/core/workout';

const trim = (n: number) => String(Math.round(n * 10) / 10);

function reps(s: DraftSet): string | null {
  const lo = s.targetRepMin ?? null;
  const hi = s.targetRepMax ?? null;
  if (lo != null && hi != null) return lo === hi ? trim(lo) : `${trim(lo)}–${trim(hi)}`;
  if (lo != null || hi != null) return trim((lo ?? hi)!);
  return s.targetReps != null ? trim(s.targetReps) : null;
}

function effort(s: DraftSet, ex: Pick<DraftExercise, 'targetRpe'>): string | null {
  if (s.setType === 'failure') return 'to failure';
  if (s.setType === 'amrap') return 'as many reps as possible';
  if (s.targetRpe != null) return `at RPE ${trim(s.targetRpe)}`;
  if (s.targetRir != null) return `at ${trim(s.targetRir)} RIR`;
  if (ex.targetRpe != null) return `at RPE ${trim(ex.targetRpe)}`;
  return null;
}

/** One set's planned target, e.g. "70 lb per side × 6–8 at 1 RIR". */
export function plannedSetText(s: DraftSet, ex: Pick<DraftExercise, 'loadType' | 'targetRpe'>, u: WeightUnit): string {
  const w = s.targetWeightKg != null || ex.loadType === 'none' ? weightText(s.targetWeightKg, ex.loadType, u) : null;
  const r = reps(s);
  const main = w && r ? `${w} × ${r}` : (w ?? (r ? `${r} reps` : ''));
  return [main, effort(s, ex)].filter(Boolean).join(' ');
}

/** True when the draft carries per-set plan details from a saved workout (not just a suggestion). */
export function hasPlan(ex: Pick<DraftExercise, 'sets' | 'tempo'>): boolean {
  return !!ex.tempo || ex.sets.some((s) => s.targetRepMin != null || s.targetRepMax != null || s.targetRir != null || s.targetRpe != null);
}

/** Grouped plan lines: identical neighbouring sets share a line ("Sets 1–2"). */
export function planLines(ex: Pick<DraftExercise, 'sets' | 'loadType' | 'targetRpe' | 'tempo'>, u: WeightUnit): string[] {
  if (!hasPlan(ex)) return [];
  const out: { label: string; text: string; from: number; to: number; warm: boolean }[] = [];
  let work = 0;
  let warm = 0;
  for (const s of ex.sets) {
    const isWarm = s.setType === 'warmup';
    const n = isWarm ? ++warm : ++work;
    const text = plannedSetText(s, ex, u);
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.warm === isWarm && last.text === text && last.to === n - 1) last.to = n;
    else out.push({ label: '', text, from: n, to: n, warm: isWarm });
  }
  const lines = out.map((l) => {
    const range = l.from === l.to ? `${l.from}` : `${l.from}–${l.to}`;
    const label = l.warm ? (warm === 1 ? 'Warm-up' : `Warm-up ${range}`) : l.from === l.to ? `Set ${range}` : `Sets ${range}`;
    return `${label}: ${l.text}`;
  });
  if (ex.tempo) lines.push(`Tempo ${ex.tempo}`);
  return lines;
}
