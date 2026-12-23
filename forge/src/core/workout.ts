/** Active-workout document model (pure; shared by the store, repositories and AI logger). */
import { uuid } from './ids';
import { alignPrevious, type PrevSet } from './training/previous';
import type { WorkoutPause } from './training/workoutTime';
import type { LoadType, SetType, Side, TrackingMetric } from './types';

export interface DraftSet {
  id: string;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  rir: number | null;
  durationSec: number | null;
  distanceM: number | null;
  resistance: number | null;
  tempo: string | null;
  rom: string | null;
  side: Side;
  completed: boolean;
  completedAt: number | null;
  /** Actual rest taken after this set (seconds), recorded when the next set starts. */
  restSec: number | null;
  targetReps: number | null;
  targetWeightKg: number | null;
  notes: string | null;
  /**
   * Unilateral sets logged per side. `reps`/`weightKg` then hold the weaker side (see
   * `sideSummary`) so analytics and PR detection keep working on one comparable number.
   * Optional so drafts saved by older versions still load.
   */
  leftReps?: number | null;
  rightReps?: number | null;
  /** Only when the two sides used different weights; otherwise `weightKg` applies to both. */
  leftWeightKg?: number | null;
  rightWeightKg?: number | null;
  /**
   * Planned targets copied from a saved workout (per-set rep range and effort). Shown as the
   * plan, never as history, and never recorded as what was done. Optional: older drafts load.
   */
  targetRepMin?: number | null;
  targetRepMax?: number | null;
  targetRir?: number | null;
  targetRpe?: number | null;
  /** Planned time / distance (saved workout, or a suggestion the lifter chose to use). Optional: older drafts load. */
  targetDurationSec?: number | null;
  targetDistanceM?: number | null;
  /** Rest after this set in seconds, when it differs from the exercise's rest (null = the exercise's). */
  restAfterSec?: number | null;
}

/** Where the "previous" numbers came from (machines and gyms differ). */
export type PreviousMatch = 'machine' | 'gym' | 'other_machine' | 'other_gym' | 'any';

/** Last performance of this exercise, snapshotted into the draft (works offline, survives reloads). */
export interface PreviousSnapshot {
  at: number;
  sessionName: string;
  match: PreviousMatch;
  equipmentId: string | null;
  sets: (PrevSet & { leftReps?: number | null; rightReps?: number | null })[];
  /**
   * Machine or cable load last done on another machine or at another gym: its weights are shown
   * for reference (and copied when "Previous" is tapped) but a tick never records them, because
   * another stack's numbers are not this one's. Optional: older drafts load as before.
   */
  otherLoad?: boolean;
}

export interface DraftExercise {
  /** exercise_log id */
  id: string;
  exerciseId: string;
  name: string;
  loadType: LoadType;
  metric: TrackingMetric;
  unilateral: boolean;
  mechanic: 'compound' | 'isolation';
  category: string;
  supersetGroup: number | null;
  restSec: number;
  warmupRestSec: number;
  /** Per-exercise rest set explicitly by the user (vs. recommended). */
  customRest: boolean;
  repMin: number;
  repMax: number;
  targetRir: number | null;
  equipmentId: string | null;
  settings: Record<string, string>;
  notes: string | null;
  sets: DraftSet[];
  /**
   * Progression suggestion shown on the card. One that keeps or lowers the load ("24 kg × 9:
   * keep the weight, one more rep") is today's target straight away: the set rows and the dock
   * show its numbers (see plannedTarget), so the card never says one thing and the rows another.
   * One that adds load (`optIn`) waits for "Use" (fills the remaining working sets' targets, see
   * applySuggestion). "Not today" hides either for this workout.
   */
  suggestion?: DraftSuggestion | null;
  /** What the lifter did with the suggestion. Optional: older drafts load. */
  suggestionStatus?: 'used' | 'dismissed' | null;
  /** Targets before "Use", so the suggestion can be taken back. */
  suggestionUndo?: SuggestionUndo[] | null;
  /** The saved workout's exercise (template_exercises.id) this fills, so a swap keeps its place. Optional: older drafts load. */
  templateExerciseId?: string | null;
  /** Movement slot from the saved workout (e.g. "upper_chest_press"). */
  slot?: string | null;
  /** The saved workout's own alternatives for this exercise (exercise ids), offered first when swapping. */
  alternatives?: string[];
  /** Swapped in during this workout: the exercise it replaced in this place. */
  replaces?: { exerciseId: string; name: string } | null;
  /** Previous performance (same machine → same gym → anywhere). Optional for older drafts. */
  previous?: PreviousSnapshot | null;
  /** Log left and right separately (unilateral exercises). */
  splitSides?: boolean;
  /** Load step for the +/- buttons and progression (machine increment, exercise setting or default). */
  incrementKg?: number | null;
  /** Name of the selected machine/equipment at this gym (display only). */
  equipmentName?: string | null;
  /**
   * The person's own setup note for this exercise at this gym (equipment_settings.notes), e.g.
   * "left-hand machine, pin behind the seat". Saved back when the workout is saved. Optional:
   * older drafts load (and leave the saved note as it is).
   */
  setupNotes?: string | null;
  /** Planned lifting tempo from the saved workout, e.g. "3-1-1-0" (display only). */
  tempo?: string | null;
  /** Planned effort on the RPE scale for the whole exercise (display only). */
  targetRpe?: number | null;
}

export interface DraftSuggestion {
  weightKg: number | null;
  targetReps: number | null;
  reason: string;
  /** increase · add_reps · maintain · decrease · deload · harder (see core/training/progression). */
  action: string;
  durationSec?: number | null;
  distanceM?: number | null;
  /** Safety rule or struggle check that held the numbers (deload, readiness, pain, failure, struggle). */
  hold?: string | null;
  /** Offer substitutes ("See alternatives"). */
  alternatives?: boolean;
  /** The progression method used. */
  method?: string;
  /**
   * True when it adds load (more weight, or less assistance) over last time: the sets keep last
   * time's numbers until "Use". False: it is today's target without a tap. Undefined (drafts
   * saved before 1.6): treated as before, opt-in.
   */
  optIn?: boolean;
}

export interface SuggestionUndo {
  setId: string;
  targetWeightKg: number | null;
  targetReps: number | null;
  targetDurationSec: number | null;
  targetDistanceM: number | null;
}

export interface WorkoutDraft {
  id: string;
  name: string;
  templateId: string | null;
  scheduledId: string | null;
  programId: string | null;
  gymId: string | null;
  startedAt: number;
  notes: string | null;
  bodyweightKg: number | null;
  isDeload: boolean;
  exercises: DraftExercise[];
  /** Exercise the user is currently working on (for conversational logging). */
  focusExerciseId: string | null;
  /**
   * Paused stretches (core/training/workoutTime); the last one is open while paused. Paused time
   * is left out of the duration. Optional: older drafts load.
   */
  pauses?: WorkoutPause[];
  /** Logged after the fact for an earlier day ("Log a past workout"): finishing dates its sets inside an hour from the start. */
  pastLog?: boolean;
}

export function newSet(partial: Partial<DraftSet> = {}): DraftSet {
  return {
    id: uuid(),
    setType: 'normal',
    weightKg: null,
    reps: null,
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    resistance: null,
    tempo: null,
    rom: null,
    side: 'both',
    completed: false,
    completedAt: null,
    restSec: null,
    targetReps: null,
    targetWeightKg: null,
    notes: null,
    ...partial,
  };
}

export function emptyDraft(name = 'Workout', at = Date.now()): WorkoutDraft {
  return { id: uuid(), name, templateId: null, scheduledId: null, programId: null, gymId: null, startedAt: at, notes: null, bodyweightKg: null, isDeload: false, exercises: [], focusExerciseId: null };
}

export function nextSupersetGroup(d: WorkoutDraft): number {
  return Math.max(0, ...d.exercises.map((e) => e.supersetGroup ?? 0)) + 1;
}

/** True if this exercise is in a superset and is not the last member of its group. */
export function isMidSuperset(d: WorkoutDraft, exIndex: number): boolean {
  const e = d.exercises[exIndex];
  if (e?.supersetGroup == null) return false;
  const next = d.exercises[exIndex + 1];
  return next?.supersetGroup === e.supersetGroup;
}

export function draftStats(d: WorkoutDraft) {
  let sets = 0;
  let done = 0;
  for (const e of d.exercises)
    for (const s of e.sets) {
      sets++;
      if (s.completed) done++;
    }
  return { sets, done, exercises: d.exercises.length };
}

/** Sets with values entered but not ticked complete (asked about on finish). */
export function incompleteFilledSets(d: WorkoutDraft): number {
  return d.exercises.reduce((n, e) => n + e.sets.filter((s) => !s.completed && hasValues(s)).length, 0);
}

export function hasValues(s: DraftSet): boolean {
  return s.reps != null || s.weightKg != null || s.durationSec != null || s.distanceM != null || s.leftReps != null || s.rightReps != null;
}

// ───────────── Set defaults, current set, sides ─────────────

/** Set families that inherit values from each other (a drop set never inherits a working weight). */
export function setFamily(t: SetType): 'warmup' | 'drop' | 'work' {
  return t === 'warmup' ? 'warmup' : t === 'drop' ? 'drop' : 'work';
}

export interface SetDefaults {
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  /** Where the weight came from, for the placeholder hint. */
  source: 'target' | 'today' | 'previous' | null;
}

/** The suggestion is in effect without a tap: it keeps or lowers the load and wasn't hidden. */
export function suggestionInEffect(e: Partial<Pick<DraftExercise, 'suggestion' | 'suggestionStatus'>>): boolean {
  const g = e.suggestion;
  if (!g || g.optIn !== false || e.suggestionStatus === 'dismissed' || e.suggestionStatus === 'used') return false;
  if (g.action === 'harder' || g.action === 'none') return false;
  return g.weightKg != null || g.targetReps != null || g.durationSec != null || g.distanceM != null;
}

export interface PlannedTarget {
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
}

/**
 * A set's target for today: what the saved workout (or "Use") put on the set, with a suggestion
 * that is in effect on top for working sets (a planned rep range keeps the reps inside it, as
 * "Use" does). Warm-ups and drop sets keep their own numbers.
 */
export function plannedTarget(ex: Partial<Pick<DraftExercise, 'suggestion' | 'suggestionStatus'>>, s: DraftSet): PlannedTarget {
  const own: PlannedTarget = { weightKg: s.targetWeightKg, reps: s.targetReps, durationSec: s.targetDurationSec ?? null, distanceM: s.targetDistanceM ?? null };
  if (setFamily(s.setType) !== 'work' || !suggestionInEffect(ex)) return own;
  const g = ex.suggestion!;
  const lo = s.targetRepMin ?? null;
  const hi = s.targetRepMax ?? null;
  const r = g.targetReps;
  return {
    weightKg: g.weightKg ?? own.weightKg,
    reps: r == null ? own.reps : Math.min(hi ?? r, Math.max(lo ?? r, r)),
    durationSec: g.durationSec ?? own.durationSec,
    distanceM: g.distanceM ?? own.distanceM,
  };
}

/**
 * What one tap on "complete" should record for an empty field, in order:
 *  1. today's last completed set of the same family, when it deviated from the plan
 *     (you went up to 62.5 on set 1 → set 2 offers 62.5), unless this set has its own,
 *     different planned target (pyramids keep their plan);
 *  2. the set's target for today (template, "Use", or a suggestion in effect: plannedTarget);
 *  3. the previous session's matching set (warm-ups matched to warm-ups); its weight only when
 *     it was the same machine or gym for machine and cable loads (see PreviousSnapshot.otherLoad);
 *  4. today's last completed set of the same family.
 */
export function setDefaults(ex: Pick<DraftExercise, 'sets' | 'previous'> & Partial<Pick<DraftExercise, 'suggestion' | 'suggestionStatus'>>, index: number): SetDefaults {
  const s = ex.sets[index];
  if (!s) return { weightKg: null, reps: null, durationSec: null, distanceM: null, source: null };
  const fam = setFamily(s.setType);
  const prev = alignPrevious(ex.sets, ex.previous?.sets ?? [])[index] ?? null;
  let earlier: DraftSet | null = null;
  for (let i = index - 1; i >= 0; i--) {
    const x = ex.sets[i];
    if (x.completed && setFamily(x.setType) === fam) {
      earlier = x;
      break;
    }
  }
  const t = plannedTarget(ex, s);
  const et = earlier ? plannedTarget(ex, earlier) : null;
  const followToday = earlier != null && earlier.weightKg != null && (t.weightKg == null || t.weightKg === et!.weightKg) && earlier.weightKg !== et!.weightKg;
  let weightKg: number | null;
  let source: SetDefaults['source'];
  if (followToday) {
    weightKg = earlier!.weightKg;
    source = 'today';
  } else if (t.weightKg != null) {
    weightKg = t.weightKg;
    source = 'target';
  } else if (prev?.weightKg != null && !ex.previous?.otherLoad) {
    weightKg = prev.weightKg;
    source = 'previous';
  } else {
    weightKg = earlier?.weightKg ?? null;
    source = weightKg != null ? 'today' : null;
  }
  return {
    weightKg,
    reps: t.reps ?? prev?.reps ?? earlier?.reps ?? null,
    durationSec: t.durationSec ?? prev?.durationSec ?? earlier?.durationSec ?? null,
    distanceM: t.distanceM ?? prev?.distanceM ?? earlier?.distanceM ?? null,
    source,
  };
}

// ───────────── Progression suggestion: "Use" for one that adds load ─────────────

/** Sets a suggestion applies to: working sets not ticked yet (warm-ups and drop sets keep their own numbers). */
export const suggestionTargets = (e: Pick<DraftExercise, 'sets'>) => e.sets.filter((s) => !s.completed && setFamily(s.setType) === 'work');

/** True when "Use" has something to fill (a suggestion already in effect has nothing left to fill). */
export function canUseSuggestion(e: Pick<DraftExercise, 'sets' | 'suggestion'> & Partial<Pick<DraftExercise, 'suggestionStatus'>>): boolean {
  const g = e.suggestion;
  if (!g || g.action === 'harder' || g.action === 'none' || suggestionInEffect(e)) return false;
  if (g.weightKg == null && g.targetReps == null && g.durationSec == null && g.distanceM == null) return false;
  return suggestionTargets(e).length > 0;
}

/**
 * "Use": copies the suggestion into the remaining working sets' targets (a set with its own
 * planned rep range keeps the reps inside it) and remembers the old targets for undo. Returns
 * the exercise unchanged when there is nothing to fill.
 */
export function applySuggestion(e: DraftExercise): DraftExercise {
  const g = e.suggestion;
  if (!g || !canUseSuggestion(e)) return e;
  const undo: SuggestionUndo[] = [];
  const ids = new Set(suggestionTargets(e).map((s) => s.id));
  const sets = e.sets.map((s) => {
    if (!ids.has(s.id)) return s;
    undo.push({ setId: s.id, targetWeightKg: s.targetWeightKg, targetReps: s.targetReps, targetDurationSec: s.targetDurationSec ?? null, targetDistanceM: s.targetDistanceM ?? null });
    const lo = s.targetRepMin ?? null;
    const hi = s.targetRepMax ?? null;
    const r = g.targetReps;
    return {
      ...s,
      targetWeightKg: g.weightKg ?? s.targetWeightKg,
      targetReps: r == null ? s.targetReps : Math.min(hi ?? r, Math.max(lo ?? r, r)),
      targetDurationSec: g.durationSec ?? s.targetDurationSec ?? null,
      targetDistanceM: g.distanceM ?? s.targetDistanceM ?? null,
    };
  });
  return { ...e, sets, suggestionStatus: 'used', suggestionUndo: undo };
}

/** Takes "Use" back: sets not ticked yet get their earlier targets again; the suggestion shows again. */
export function revertSuggestion(e: DraftExercise): DraftExercise {
  const undo = new Map((e.suggestionUndo ?? []).map((u) => [u.setId, u]));
  const sets = e.sets.map((s) => {
    const u = undo.get(s.id);
    return u && !s.completed ? { ...s, targetWeightKg: u.targetWeightKg, targetReps: u.targetReps, targetDurationSec: u.targetDurationSec, targetDistanceM: u.targetDistanceM } : s;
  });
  return { ...e, sets, suggestionStatus: null, suggestionUndo: null };
}

/**
 * Summary reps/weight for a set logged per side: the weaker side (lower weight, then fewer
 * reps), so e1RM and PRs never overstate what both sides did. Returns null if no side is set.
 */
export function sideSummary(s: Pick<DraftSet, 'weightKg' | 'leftReps' | 'rightReps' | 'leftWeightKg' | 'rightWeightKg'>): { weightKg: number | null; reps: number | null } | null {
  const sides = [
    { w: s.leftWeightKg ?? s.weightKg, r: s.leftReps ?? null },
    { w: s.rightWeightKg ?? s.weightKg, r: s.rightReps ?? null },
  ].filter((x) => x.r != null);
  if (!sides.length) return null;
  sides.sort((a, b) => (a.w ?? 0) - (b.w ?? 0) || (a.r ?? 0) - (b.r ?? 0));
  return { weightKg: sides[0].w ?? null, reps: sides[0].r };
}

/** True when a set has per-side reps. */
export const hasSides = (s: Pick<DraftSet, 'leftReps' | 'rightReps'>) => s.leftReps != null || s.rightReps != null;

export interface SetRef {
  exId: string;
  setId: string;
  exIndex: number;
  setIndex: number;
}

/**
 * Whether set `k` is a warm-up the lifter has already gone past: a working set after it is done
 * (or is `doneId`, the set being ticked now). Warm-ups left unticked then are behind them, not
 * next; "Next: Bench · Warm-up 1" after logging Set 1 was wrong.
 */
export function isPassedWarmup(sets: readonly Pick<DraftSet, 'id' | 'setType' | 'completed'>[], k: number, doneId?: string): boolean {
  if (sets[k]?.setType !== 'warmup') return false;
  for (let j = k + 1; j < sets.length; j++) if (sets[j].setType !== 'warmup' && (sets[j].completed || sets[j].id === doneId)) return true;
  return false;
}

/**
 * The set the lifter is on now: the first unticked set of the focused exercise; when that
 * exercise is done, the next exercise with work left (the next member first inside a
 * superset); otherwise the first unticked set anywhere.
 */
export function currentSet(d: WorkoutDraft): SetRef | null {
  const ex = d.exercises;
  const first = (i: number): SetRef | null => {
    const k = ex[i]?.sets.findIndex((s, j) => !s.completed && !isPassedWarmup(ex[i].sets, j)) ?? -1;
    return k >= 0 ? { exId: ex[i].id, setId: ex[i].sets[k].id, exIndex: i, setIndex: k } : null;
  };
  const fi = ex.findIndex((e) => e.id === d.focusExerciseId);
  if (fi >= 0) {
    const g = ex[fi].supersetGroup;
    if (g != null) {
      // Superset: alternate — the next member after the one just worked, wrapping round.
      const members = ex.map((e, i) => (e.supersetGroup === g ? i : -1)).filter((i) => i >= 0);
      const lastDone = Math.max(...ex[fi].sets.map((s) => s.completedAt ?? 0));
      const pos = members.indexOf(fi);
      if (lastDone > 0) {
        for (let k = 1; k <= members.length; k++) {
          const r = first(members[(pos + k) % members.length]);
          if (r) return r;
        }
      } else {
        const r = first(fi);
        if (r) return r;
      }
    } else {
      const r = first(fi);
      if (r) return r;
    }
    for (let i = fi + 1; i < ex.length; i++) {
      const r = first(i);
      if (r) return r;
    }
  }
  for (let i = 0; i < ex.length; i++) {
    const r = first(i);
    if (r) return r;
  }
  return null;
}

// ───────────── Drop sets ─────────────

/**
 * The next drop's weight: about 20% lighter than the set it drops from, rounded down to the
 * load step and always at least one step lighter. Null when there is nothing to drop from
 * (no weight, or already at the lightest step).
 */
export function dropWeight(fromKg: number | null | undefined, stepKg: number | null | undefined): number | null {
  if (fromKg == null || !(fromKg > 0)) return null;
  const step = stepKg && stepKg > 0 ? stepKg : 0;
  let w = fromKg * 0.8;
  if (step) w = Math.floor(w / step + 1e-9) * step;
  if (step && w > fromKg - step) w = fromKg - step;
  w = Math.round(w * 1000) / 1000;
  return w > 0 ? w : null;
}

/** Index of the last set in the drop chain that starts at `index` (the set itself when no drop follows). */
export function dropChainEnd(sets: readonly Pick<DraftSet, 'setType'>[], index: number): number {
  let k = index;
  while (sets[k + 1]?.setType === 'drop') k++;
  return k;
}

/** Working-set ordinal (warm-ups excluded) and count, for "Set 2 of 3". */
export function setOrdinal(e: Pick<DraftExercise, 'sets'>, setIndex: number): { n: number; of: number; warmup: boolean } {
  const s = e.sets[setIndex];
  const warm = s?.setType === 'warmup';
  const same = e.sets.filter((x) => (x.setType === 'warmup') === warm);
  return { n: same.indexOf(s) + 1, of: same.length, warmup: warm };
}
