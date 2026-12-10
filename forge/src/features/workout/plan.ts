/**
 * The plan for one exercise as the lifter reads it during a workout ("Plan: W · 40 lb per
 * side × 10 · 1–2 · 70 lb per side × 6–8 at 1 RIR · 3 · … at 0 RIR"), built from the targets a
 * saved workout carried into the draft. Kept apart from "Previous" so targets never read as
 * history. Returns null when nothing was planned beyond the usual suggestion.
 */
import { weightText } from '@/core/training/builder';
import { loadUnitLabel } from '@/core/training/load';
import { secondsText } from '@/core/training/progression';
import type { DistanceUnit, WeightUnit } from '@/core/units';
import type { DraftExercise, DraftSet, DraftSuggestion } from '@/core/workout';

import { showDistance, showWeight } from './format';

const trim = (n: number) => String(Math.round(n * 10) / 10);

/** "2:00", "0:45". */
export const restClock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

type TargetFields = Pick<DraftExercise, 'metric' | 'repMin' | 'repMax' | 'targetRir' | 'targetRpe' | 'restSec'>;

/**
 * The card's one-line target, "8–12 reps · RIR 2 · 2:00 rest". With a plan box (which already
 * lists each set's reps and effort) only the rest is left to say.
 */
export function targetSummary(ex: TargetFields, withPlan: boolean): string {
  const parts: string[] = [];
  if (!withPlan) {
    if (ex.metric === 'weight_reps' || ex.metric === 'reps_only') parts.push(ex.repMin === ex.repMax ? `${ex.repMin} reps` : `${ex.repMin}–${ex.repMax} reps`);
    if (ex.targetRir != null) parts.push(`RIR ${trim(ex.targetRir)}`);
    else if (ex.targetRpe != null) parts.push(`RPE ${trim(ex.targetRpe)}`);
  }
  if (ex.restSec > 0) parts.push(`${restClock(ex.restSec)} rest`);
  return parts.join(' · ');
}

/** The same line for screen readers ("Target: 8 to 12 reps, 2 reps in reserve, 2 minutes rest"). */
export function targetSummaryLabel(ex: TargetFields, withPlan: boolean): string {
  const parts: string[] = [];
  if (!withPlan) {
    if (ex.metric === 'weight_reps' || ex.metric === 'reps_only') parts.push(ex.repMin === ex.repMax ? `${ex.repMin} reps` : `${ex.repMin} to ${ex.repMax} reps`);
    if (ex.targetRir != null) parts.push(`${trim(ex.targetRir)} reps in reserve`);
    else if (ex.targetRpe != null) parts.push(`effort RPE ${trim(ex.targetRpe)}`);
  }
  if (ex.restSec > 0) {
    const m = Math.floor(ex.restSec / 60);
    const s = Math.round(ex.restSec % 60);
    parts.push(`${[m ? `${m} minute${m === 1 ? '' : 's'}` : '', s ? `${s} seconds` : ''].filter(Boolean).join(' ')} rest`);
  }
  return parts.length ? `Target: ${parts.join(', ')}` : '';
}

/**
 * The suggestion's headline: "Try 62.5 kg × 8", "Hold 60 kg × 6", "Try 13 reps", "Try 0:50",
 * "Deload: 54 kg × 8", "Make it harder".
 */
export function suggestionHeadline(g: DraftSuggestion, ex: Pick<DraftExercise, 'loadType' | 'unilateral' | 'metric'>, u: WeightUnit, du: DistanceUnit): string {
  if (g.action === 'harder') return 'Make it harder';
  const verb = g.action === 'deload' ? 'Deload:' : g.hold ? 'Hold' : 'Try';
  const w = g.weightKg != null && ex.loadType !== 'none' && (g.weightKg !== 0 || ex.loadType === 'total' || ex.loadType === 'stack') ? `${showWeight(g.weightKg, u)} ${loadUnitLabel(ex.loadType, u, { unilateral: ex.unilateral })}` : null;
  const amount =
    g.durationSec != null ? secondsText(g.durationSec) : g.distanceM != null ? `${showDistance(g.distanceM, du)} ${du}` : g.targetReps != null ? (w ? String(g.targetReps) : `${g.targetReps} reps`) : null;
  if (w && amount) return `${verb} ${w} ${g.durationSec != null || g.distanceM != null ? '·' : '×'} ${amount}`;
  const one = w ?? amount;
  return one ? `${verb} ${one}` : g.hold ? 'Hold last time’s numbers' : 'Suggestion';
}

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
