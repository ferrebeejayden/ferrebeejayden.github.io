/**
 * The guided plan builder's engine: a deterministic, evidence-informed generator (no AI, no
 * network). From days per week, session length, goal, experience, equipment, priorities and
 * schedule preferences it:
 *
 * 1. chooses a training split (2 days → full body; 3 → full body or push/pull/legs; 4 →
 *    upper/lower; 5 → upper/lower + PPL, or a PPL A/B rotation; 6 → PPL twice);
 * 2. builds each session from movement slots (compound lifts first, then isolation work);
 * 3. sets reps, reps in reserve and rest by goal and role (main lift, secondary, accessory);
 * 4. steers weekly hard sets per muscle into the usual ranges (about 10–20 for muscle growth,
 *    lower for beginners), with more for priority muscles;
 * 5. trims or adds work so every session fits the time available;
 * 6. picks exercises for the equipment, varying A and B sessions;
 * 7. places sessions on fixed weekdays or in a rotation with rest days.
 *
 * The same inputs always give the same plan.
 */
import type { EquipmentPreference, EquipmentType, MuscleId } from '../types';
import { areaVolume, contextForPlan, HYPERTROPHY_RANGES, sessionSeconds, slotCandidates, weeklyVolume, type EquipmentContext } from './planResolve';
import {
  EQUIPMENT_PLAN_LABELS,
  GOAL_LABELS,
  PRIORITY_AREAS,
  SPLIT_LABELS,
  type ExerciseLookup,
  type PlanDraft,
  type PlanEquipment,
  type PlanExercise,
  type PlanGoal,
  type PlanLevel,
  type PlanScheduleMode,
  type PlanSession,
  type PlanSplit,
  type PriorityArea,
} from './planTypes';
import { getSlot, type SlotId } from './slots';

export interface GeneratorInput {
  /** Training days per week (2–6). */
  daysPerWeek: number;
  /** Time available per session, minutes. */
  sessionMinutes: number;
  goal: PlanGoal;
  level: PlanLevel;
  /** Where the user trains. */
  equipment: PlanEquipment;
  /** In a full gym: machines, free weights, cables or a mix. */
  style?: EquipmentPreference | null;
  /** Equipment the user has (null = everything for the chosen place). */
  available?: ReadonlySet<EquipmentType> | null;
  priorities?: readonly PriorityArea[];
  /** Preferred working sets per exercise (2–5); null = by experience. */
  workingSets?: number | null;
  /** Preferred rep range for most exercises. */
  repRange?: readonly [number, number] | null;
  scheduleMode: PlanScheduleMode;
  /** Fixed weekdays to train (0 = Monday); chosen automatically when the count does not match. */
  weekdays?: readonly number[] | null;
  /** Weekdays to keep free (0 = Monday), used when weekdays are chosen automatically. */
  restDays?: readonly number[] | null;
  /** Force a split (when it suits the number of days). */
  split?: PlanSplit | null;
}

export const DAYS_RANGE = { min: 2, max: 6 } as const;
export const MINUTES_RANGE = { min: 30, max: 120 } as const;

// ── Split ────────────────────────────────────────────────────────────────────

type Kind = 'full_body' | 'upper' | 'lower' | 'push' | 'pull' | 'legs';
interface SessionSpec {
  kind: Kind;
  variant: 'A' | 'B' | 'C' | null;
}

const v = (kind: Kind, variant: SessionSpec['variant'] = null): SessionSpec => ({ kind, variant });

/** Sessions of one cycle for a split and number of days (null = that split does not fit). */
export function sessionsFor(split: PlanSplit, days: number, mode: PlanScheduleMode = 'calendar'): SessionSpec[] | null {
  switch (split) {
    case 'full_body':
      if (days === 1) return [v('full_body')];
      if (days === 2) return [v('full_body', 'A'), v('full_body', 'B')];
      if (days === 3) return [v('full_body', 'A'), v('full_body', 'B'), v('full_body', 'C')];
      if (days === 4) return [v('full_body', 'A'), v('full_body', 'B'), v('full_body', 'A'), v('full_body', 'B')];
      return null;
    case 'upper_lower':
      if (days === 2) return [v('upper'), v('lower')];
      if (days === 4) return [v('upper', 'A'), v('lower', 'A'), v('upper', 'B'), v('lower', 'B')];
      return null;
    case 'ppl':
      if (days === 3) return [v('push'), v('pull'), v('legs')];
      if (days === 6 || (days === 5 && mode === 'rotation')) return [v('push', 'A'), v('pull', 'A'), v('legs', 'A'), v('push', 'B'), v('pull', 'B'), v('legs', 'B')];
      return null;
    case 'ul_ppl':
      if (days === 5) return [v('upper'), v('lower'), v('push'), v('pull'), v('legs')];
      return null;
    default:
      return null;
  }
}

/** Splits offered for a number of days (first = recommended for most people). */
export function splitOptions(days: number, mode: PlanScheduleMode = 'calendar'): PlanSplit[] {
  return (['full_body', 'upper_lower', 'ppl', 'ul_ppl'] as PlanSplit[]).filter((s) => sessionsFor(s, days, mode));
}

/** The split Forge recommends, and why. */
export function chooseSplit(i: Pick<GeneratorInput, 'daysPerWeek' | 'goal' | 'level' | 'sessionMinutes' | 'scheduleMode' | 'split'>): { split: PlanSplit; reason: string } {
  const d = clampDays(i.daysPerWeek);
  if (i.split && sessionsFor(i.split, d, i.scheduleMode)) return { split: i.split, reason: `${SPLIT_LABELS[i.split]}, as you chose.` };
  const strength = i.goal === 'strength' || i.goal === 'powerlifting';
  if (d <= 2) return { split: 'full_body', reason: 'With two days, full-body sessions train every muscle twice a week.' };
  if (d === 3) {
    if (i.goal === 'hypertrophy' && i.level !== 'beginner' && i.sessionMinutes >= 60 && !strength)
      return { split: 'ppl', reason: 'Three longer sessions suit push, pull and legs: one focus per day with plenty of work for each muscle.' };
    return { split: 'full_body', reason: 'Three full-body sessions train each muscle three times a week, which suits beginners and strength work.' };
  }
  if (d === 4) return { split: 'upper_lower', reason: 'Four days fit upper/lower: each muscle twice a week with a day to recover in between.' };
  if (d === 5) {
    if (i.scheduleMode === 'rotation' && i.goal === 'hypertrophy' && i.level !== 'beginner')
      return { split: 'ppl', reason: 'A push/pull/legs rotation with a rest day after every three sessions averages about five sessions a week.' };
    return { split: 'ul_ppl', reason: 'Five days combine upper/lower with push/pull/legs, so every muscle is trained about twice a week.' };
  }
  return { split: 'ppl', reason: 'Six days run push/pull/legs twice, so each muscle is trained twice a week with A and B variations.' };
}

const clampDays = (d: number) => Math.max(DAYS_RANGE.min, Math.min(DAYS_RANGE.max, Math.round(d)));

// ── Blueprints ───────────────────────────────────────────────────────────────

type Role = 'main' | 'secondary' | 'accessory';
interface BlueSlot {
  slot: SlotId;
  role: Role;
  optional?: boolean;
}
const b = (slot: SlotId, role: Role, optional = false): BlueSlot => ({ slot, role, optional });

/** Slots per session kind and variant, most important first. */
const BLUEPRINTS: Record<Kind, Record<'A' | 'B' | 'C', BlueSlot[]>> = {
  full_body: {
    A: [b('squat', 'main'), b('chest_press', 'main'), b('horizontal_row', 'secondary'), b('hamstring_curl', 'accessory'), b('side_delts', 'accessory'), b('triceps', 'accessory', true), b('calves', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('vertical_pull', 'main'), b('upper_chest_press', 'secondary'), b('single_leg', 'accessory'), b('biceps', 'accessory'), b('rear_delts', 'accessory', true), b('side_delts', 'accessory', true), b('core_stability', 'accessory', true)],
    C: [b('squat', 'main'), b('shoulder_press', 'secondary'), b('horizontal_row', 'secondary'), b('chest_isolation', 'accessory'), b('hamstring_curl', 'accessory'), b('biceps', 'accessory', true), b('triceps', 'accessory', true), b('calves', 'accessory', true)],
  },
  upper: {
    A: [b('chest_press', 'main'), b('horizontal_row', 'main'), b('upper_chest_press', 'secondary'), b('vertical_pull', 'secondary'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('rear_delts', 'accessory', true), b('chest_isolation', 'accessory', true)],
    B: [b('shoulder_press', 'main'), b('vertical_pull', 'main'), b('chest_press', 'secondary'), b('horizontal_row', 'secondary'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('lat_isolation', 'accessory', true), b('rear_delts', 'accessory', true)],
    C: [],
  },
  lower: {
    A: [b('squat', 'main'), b('hinge', 'secondary'), b('hamstring_curl', 'accessory'), b('quad_isolation', 'accessory'), b('calves', 'accessory'), b('single_leg', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('squat', 'secondary'), b('glutes', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('quad_isolation', 'accessory', true), b('core_stability', 'accessory', true)],
    C: [],
  },
  push: {
    A: [b('chest_press', 'main'), b('upper_chest_press', 'secondary'), b('shoulder_press', 'secondary'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('chest_isolation', 'accessory', true), b('dip', 'accessory', true)],
    B: [b('upper_chest_press', 'main'), b('shoulder_press', 'secondary'), b('chest_press', 'secondary'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('chest_isolation', 'accessory', true), b('dip', 'accessory', true)],
    C: [],
  },
  pull: {
    A: [b('vertical_pull', 'main'), b('horizontal_row', 'secondary'), b('rear_delts', 'accessory'), b('biceps', 'accessory'), b('lat_isolation', 'accessory', true), b('traps', 'accessory', true)],
    B: [b('horizontal_row', 'main'), b('vertical_pull', 'secondary'), b('rear_delts', 'accessory'), b('biceps', 'accessory'), b('lat_isolation', 'accessory', true), b('traps', 'accessory', true)],
    C: [],
  },
  legs: {
    A: [b('squat', 'main'), b('hinge', 'secondary'), b('quad_isolation', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('single_leg', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('squat', 'secondary'), b('single_leg', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('glutes', 'accessory', true), b('quad_isolation', 'accessory', true)],
    C: [],
  },
};

const KIND_INFO: Record<Kind, { name: string; group: string; focus: string; areas: readonly PriorityArea[] }> = {
  full_body: { name: 'Full Body', group: 'full-body', focus: 'Whole body', areas: ['chest', 'back', 'shoulders', 'arms', 'quads', 'hamstrings', 'glutes', 'calves', 'abs'] },
  upper: { name: 'Upper', group: 'upper', focus: 'Chest, back, shoulders & arms', areas: ['chest', 'back', 'shoulders', 'arms'] },
  lower: { name: 'Lower', group: 'lower', focus: 'Quads, hamstrings, glutes & calves', areas: ['quads', 'hamstrings', 'glutes', 'calves', 'abs'] },
  push: { name: 'Push', group: 'push', focus: 'Chest, shoulders & triceps', areas: ['chest', 'shoulders', 'arms'] },
  pull: { name: 'Pull', group: 'pull', focus: 'Back, rear delts & biceps', areas: ['back', 'shoulders', 'arms'] },
  legs: { name: 'Legs', group: 'legs', focus: 'Quads, hamstrings, glutes & calves', areas: ['quads', 'hamstrings', 'glutes', 'calves', 'abs'] },
};

/** The isolation slot that adds work for a priority area. */
const AREA_SLOTS: Record<PriorityArea, SlotId[]> = {
  chest: ['chest_isolation'],
  back: ['lat_isolation'],
  shoulders: ['side_delts'],
  arms: ['biceps', 'triceps'],
  quads: ['quad_isolation'],
  hamstrings: ['hamstring_curl'],
  glutes: ['glutes'],
  calves: ['calves'],
  abs: ['abs_flexion'],
};

/** Which areas a slot works directly. */
function areasOfSlot(slot: string): PriorityArea[] {
  const s = getSlot(slot);
  if (!s) return [];
  return (Object.keys(PRIORITY_AREAS) as PriorityArea[]).filter((a) => (PRIORITY_AREAS[a].muscles as readonly MuscleId[]).some((m) => s.primary.includes(m)));
}

// ── Prescription ─────────────────────────────────────────────────────────────

interface Prescription {
  repMin: number;
  repMax: number;
  rir: number;
  restSec: number;
}

function prescribe(goal: PlanGoal, level: PlanLevel, role: Role, slot: SlotId, repRange: readonly [number, number] | null | undefined): Prescription {
  const s = getSlot(slot)!;
  const compound = s.compound;
  if (goal === 'strength' || goal === 'powerlifting') {
    if (role === 'main') return { repMin: 3, repMax: 5, rir: 2, restSec: 240 };
    if (role === 'secondary') return { repMin: 5, repMax: 8, rir: 2, restSec: 180 };
    return { repMin: compound ? 8 : Math.max(8, s.repMin), repMax: compound ? 12 : Math.max(12, s.repMax), rir: 2, restSec: compound ? 120 : 75 };
  }
  if (goal === 'general') {
    const rir = level === 'beginner' ? 3 : 2;
    if (role === 'main') return { repMin: 8, repMax: 12, rir, restSec: 150 };
    if (role === 'secondary') return { repMin: repRange?.[0] ?? 10, repMax: repRange?.[1] ?? 12, rir, restSec: 120 };
    return { repMin: Math.max(10, s.repMin), repMax: Math.max(15, s.repMax), rir: 2, restSec: compound ? 90 : 60 };
  }
  // Hypertrophy.
  const rir = { beginner: [3, 2, 2], intermediate: [2, 2, 1], advanced: [2, 1, 1] }[level][role === 'main' ? 0 : role === 'secondary' ? 1 : 2]!;
  if (role === 'main') return { repMin: 6, repMax: 10, rir, restSec: 180 };
  if (role === 'secondary') return { repMin: repRange?.[0] ?? 8, repMax: repRange?.[1] ?? 12, rir, restSec: 150 };
  return { repMin: compound ? 8 : Math.max(10, s.repMin), repMax: compound ? 12 : Math.max(15, s.repMax), rir, restSec: compound ? 120 : Math.min(90, s.restSec) };
}

function baseSets(goal: PlanGoal, level: PlanLevel, role: Role, pref: number | null | undefined): number {
  const strength = goal === 'strength' || goal === 'powerlifting';
  if (pref) {
    const p = Math.max(2, Math.min(5, Math.round(pref)));
    return role === 'main' && strength ? Math.max(p, 3) : p;
  }
  if (strength) return role === 'main' ? (level === 'beginner' ? 3 : 4) : role === 'secondary' ? 3 : 2;
  if (level === 'beginner') return role === 'accessory' ? 2 : 3;
  if (level === 'advanced') return role === 'main' ? 4 : 3;
  return 3;
}

// ── Building ─────────────────────────────────────────────────────────────────

interface Item extends PlanExercise {
  role: Role;
  optional: boolean;
  priority: boolean;
}

interface Work {
  spec: SessionSpec;
  key: string;
  items: Item[];
  /** Optional slots not used yet (added when time allows). */
  spare: BlueSlot[];
}

const DEFAULT_WEEKDAYS: Record<number, number[]> = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

/**
 * Training weekdays (0 = Monday): the user's own when they fit, the usual pattern when it avoids
 * their rest days, otherwise the best-spread choice among the days left.
 */
export function pickWeekdays(days: number, opts: { preferred?: readonly number[] | null; restDays?: readonly number[] | null } = {}): number[] {
  const rest = new Set(opts.restDays ?? []);
  const pref = [...new Set(opts.preferred ?? [])].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (pref.length === days) return pref;
  const def = DEFAULT_WEEKDAYS[days] ?? DEFAULT_WEEKDAYS[3]!;
  if (!def.some((d) => rest.has(d))) return def;
  const allowed = [0, 1, 2, 3, 4, 5, 6].filter((d) => !rest.has(d));
  if (allowed.length < days) return def; // Not enough free days: rest preferences can't all be kept.
  // Best spread: fewest back-to-back days (runs wrap into next week), Sunday rest preferred.
  let best: number[] = [];
  let bestScore = Infinity;
  const choose = (start: number, picked: number[]) => {
    if (picked.length === days) {
      const set = new Set(picked);
      let score = picked.includes(6) ? 0.5 : 0;
      for (const d of picked) if (set.has((d + 1) % 7)) score += 1;
      if (score < bestScore) {
        bestScore = score;
        best = [...picked];
      }
      return;
    }
    for (let i = start; i < allowed.length; i++) choose(i + 1, [...picked, allowed[i]!]);
  };
  choose(0, []);
  return best;
}

/** Rotation cycle: `n` sessions (by index) with rest days spread so the cycle averages about `days` a week. */
export function rotationCycle(n: number, days: number): (number | null)[] {
  const rests = Math.max(0, Math.round((n * (7 - days)) / days));
  const out: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    out.push(i);
    const after = Math.floor(((i + 1) * rests) / n) - Math.floor((i * rests) / n);
    for (let k = 0; k < after; k++) out.push(null);
  }
  return out;
}

function makeItem(slot: SlotId, role: Role, optional: boolean, priority: boolean, exerciseId: string, i: GeneratorInput, lookup: ExerciseLookup): Item {
  const rx = prescribe(i.goal, i.level, role, slot, i.repRange);
  const info = lookup(exerciseId);
  const timed = info && (info.metric === 'duration' || info.metric === 'distance_duration' || info.metric === 'weight_duration');
  let sets = baseSets(i.goal, i.level, role, i.workingSets);
  if (priority && role === 'accessory') sets = Math.min(5, sets + 1);
  // Bodyweight reps (push-ups, pull-ups) need a wider range: load can't be added in small steps.
  const repMax = info?.metric === 'reps_only' ? Math.max(rx.repMax, 15) : rx.repMax;
  return {
    slot,
    exerciseId,
    sets,
    repMin: timed ? null : rx.repMin,
    repMax: timed ? null : repMax,
    rir: timed ? null : rx.rir,
    restSec: rx.restSec,
    durationSec: timed ? (slot === 'cardio' ? 1200 : 45) : null,
    warmups: 0,
    role,
    optional,
    priority,
  };
}

function secondsOf(w: Work, lookup: ExerciseLookup): number {
  return sessionSeconds({ exercises: w.items }, lookup);
}

/** Reduce a session until it fits `budget` seconds, least important work first. */
function fit(w: Work, budget: number, lookup: ExerciseLookup) {
  const over = () => secondsOf(w, lookup) > budget;
  const less = (x: Item) => ({ ...x, sets: x.sets - 1 });
  // Priority work (the user's chosen muscles) is the last thing to go at every stage.
  const steps: (() => boolean)[] = [
    // 1. Optional extras that are not a priority, latest first.
    () => dropLast(w, (x) => x.optional && !x.priority),
    // 2. Fewer warm-ups beyond the first exercise.
    () => trim(w, (x, i) => i > 0 && (x.warmups ?? 0) > 0, (x) => ({ ...x, warmups: 0 })),
    // 3. Accessories down to 2 sets and 60 s rests, secondary lifts down to 2 sets.
    () => trim(w, (x) => x.role === 'accessory' && !x.priority && x.sets > 2, less),
    () => trim(w, (x) => x.role === 'accessory' && x.restSec > 60, (x) => ({ ...x, restSec: 60 })),
    () => trim(w, (x) => x.role === 'accessory' && x.priority && x.sets > 3, less),
    () => trim(w, (x) => x.role === 'secondary' && !x.priority && x.sets > 2, less),
    // 4. Drop accessories (keep three exercises), priority ones last.
    () => w.items.length > 3 && dropLast(w, (x) => x.role === 'accessory' && !x.priority),
    () => dropLast(w, (x) => x.optional),
    () => trim(w, (x) => x.role === 'accessory' && x.sets > 2, less),
    () => w.items.length > 3 && dropLast(w, (x) => x.role === 'accessory'),
    () => trim(w, (x) => x.role === 'secondary' && x.sets > 2, less),
    // 5. Shorter rests on the bigger lifts.
    () => trim(w, (x) => x.role === 'secondary' && x.restSec > 120, (x) => ({ ...x, restSec: 120 })),
    () => trim(w, (x) => x.role === 'main' && x.restSec > 150, (x) => ({ ...x, restSec: x.restSec >= 240 ? 180 : 150 })),
    // 6. Fewer warm-ups on the first lift, then main lifts down to 2 sets.
    () => trim(w, (x) => (x.warmups ?? 0) > 1, (x) => ({ ...x, warmups: 1 })),
    () => trim(w, (x) => x.role === 'main' && x.sets > 2, less),
    // 7. Last resort: fewer exercises (keep two).
    () => w.items.length > 2 && dropLast(w, (x) => x.role !== 'main'),
  ];
  for (const step of steps) {
    while (over() && step()) {
      /* keep applying this step */
    }
    if (!over()) return;
  }
}

function dropLast(w: Work, pred: (x: Item) => boolean): boolean {
  for (let i = w.items.length - 1; i >= 0; i--)
    if (pred(w.items[i]!)) {
      const [x] = w.items.splice(i, 1);
      if (x!.optional) w.spare.push({ slot: x!.slot as SlotId, role: x!.role, optional: true });
      return true;
    }
  return false;
}

/** Applies `fn` to the last matching item (one change per call). */
function trim(w: Work, pred: (x: Item, i: number) => boolean, fn: (x: Item) => Item): boolean {
  for (let i = w.items.length - 1; i >= 0; i--)
    if (pred(w.items[i]!, i)) {
      w.items[i] = fn(w.items[i]!);
      return true;
    }
  return false;
}

/** Weekly volume target per area: the usual range for the goal and level, more for priorities. */
function volumeRange(goal: PlanGoal, level: PlanLevel): readonly [number, number] {
  if (goal === 'hypertrophy') return HYPERTROPHY_RANGES[level];
  if (goal === 'general') return level === 'beginner' ? [4, 12] : [6, 14];
  return level === 'advanced' ? [8, 16] : [6, 14];
}

/** Areas whose weekly minimum is enforced for everyone (smaller muscles get indirect work). */
const CORE_AREAS: readonly PriorityArea[] = ['chest', 'back', 'quads', 'hamstrings'];

function areaSets(muscles: Partial<Record<MuscleId, number>>, area: PriorityArea): number {
  if (area === 'arms') return Math.min(muscles.biceps ?? 0, muscles.triceps ?? 0);
  if (area === 'shoulders') return muscles.side_delts ?? 0;
  if (area === 'abs') return muscles.abs ?? 0;
  return Math.max(0, ...(PRIORITY_AREAS[area].muscles as readonly MuscleId[]).map((m) => muscles[m] ?? 0));
}

/** The muscles to add work for when an area is short (arms: whichever of biceps/triceps is lower). */
function musclesToRaise(muscles: Partial<Record<MuscleId, number>>, area: PriorityArea): MuscleId[] {
  if (area === 'arms') return (muscles.biceps ?? 0) <= (muscles.triceps ?? 0) ? ['biceps'] : ['triceps'];
  if (area === 'shoulders') return ['side_delts'];
  return [...(PRIORITY_AREAS[area].muscles as readonly MuscleId[])];
}

export function generatePlan(input: GeneratorInput, lookup: ExerciseLookup): PlanDraft {
  const i: GeneratorInput = { ...input, daysPerWeek: clampDays(input.daysPerWeek), sessionMinutes: Math.max(MINUTES_RANGE.min, Math.min(MINUTES_RANGE.max, Math.round(input.sessionMinutes))) };
  const { split, reason: splitReason } = chooseSplit(i);
  const specs = sessionsFor(split, i.daysPerWeek, i.scheduleMode)!;
  const priorities = new Set(i.priorities ?? []);
  const strength = i.goal === 'strength' || i.goal === 'powerlifting';

  // Equipment: the place first, then the user's own kit; a gym "style" orders the choices.
  const user: EquipmentContext = { focus: i.equipment === 'gym' && i.style && i.style !== 'mixed' ? i.style : null, available: i.available ?? null };
  const ctx = contextForPlan(i.equipment, user);
  // Heavy main lifts for strength goals favour free weights when there's no other preference.
  const mainCtx: EquipmentContext = strength && i.equipment === 'gym' && !ctx.focus ? { ...ctx, focus: 'free_weights' } : ctx;

  // Unique sessions (a 4-day full-body plan repeats A and B).
  const unique: SessionSpec[] = [];
  for (const s of specs) if (!unique.some((u) => u.kind === s.kind && u.variant === s.variant)) unique.push(s);
  const keyOf = (s: SessionSpec) => `${KIND_INFO[s.kind].group}${s.variant ? `-${s.variant.toLowerCase()}` : ''}`;

  // 1. Sessions from blueprints, exercises picked per slot (A and B vary their choices).
  const usedBySlot = new Map<string, Set<string>>();
  const works: Work[] = unique.map((spec) => {
    const bp = BLUEPRINTS[spec.kind][spec.variant ?? 'A'];
    const items: Item[] = [];
    const spare: BlueSlot[] = [];
    const used = new Set<string>();
    const add = (bs: BlueSlot, priority: boolean) => {
      const c = slotCandidates(bs.slot, bs.role === 'main' ? mainCtx : ctx, lookup);
      // Strength: keep the same main lifts all week so they progress. Otherwise vary A/B/C.
      const avoid = strength && bs.role === 'main' ? new Set<string>() : (usedBySlot.get(bs.slot) ?? new Set<string>());
      const id = c.find((x) => !used.has(x) && !avoid.has(x)) ?? c.find((x) => !used.has(x));
      if (!id) return;
      used.add(id);
      usedBySlot.set(bs.slot, new Set([...(usedBySlot.get(bs.slot) ?? []), id]));
      items.push(makeItem(bs.slot, bs.role, !!bs.optional, priority, id, i, lookup));
    };
    for (const bs of bp) {
      const prio = areasOfSlot(bs.slot).some((a) => priorities.has(a));
      if (bs.optional && !prio) spare.push(bs);
      else add(bs, prio && bs.role === 'accessory');
    }
    // Priority areas this session trains but has no direct exercise for: add one.
    for (const a of KIND_INFO[spec.kind].areas)
      if (priorities.has(a))
        for (const slot of AREA_SLOTS[a]) if (!items.some((x) => x.slot === slot) && !(a === 'arms' && spec.kind === 'push' && slot === 'biceps') && !(a === 'arms' && spec.kind === 'pull' && slot === 'triceps')) add(b(slot, 'accessory', true), true);
    // Warm-ups before the first heavy lift (not for bodyweight movements).
    const first = items[0];
    if (first && first.role === 'main' && lookup(first.exerciseId)?.equipment !== 'bodyweight') first.warmups = strength ? (i.level === 'beginner' ? 2 : 3) : i.level === 'beginner' ? 1 : 2;
    return { spec, key: keyOf(spec), items, spare };
  });

  // 2. Weekly volume: raise areas below their range (priorities to the upper half), trim above.
  const [lo, hi] = volumeRange(i.goal, i.level);
  const cycleKeys = specs.map(keyOf);
  const volume = () => {
    const muscles: Partial<Record<MuscleId, number>> = {};
    for (const k of cycleKeys) {
      const w = works.find((x) => x.key === k)!;
      const vol = weeklyVolume({ cycle: [k], scheduleMode: 'calendar', sessions: [{ key: k, exercises: w.items }] }, lookup).muscles;
      for (const [m, n] of Object.entries(vol) as [MuscleId, number][]) muscles[m] = (muscles[m] ?? 0) + n;
    }
    return muscles;
  };
  const counts = (x: Item, ms: readonly MuscleId[]) => getSlot(x.slot)?.primary.some((m) => ms.includes(m)) ?? false;
  for (let guard = 0; guard < 80; guard++) {
    const m = volume();
    let changed = false;
    for (const a of Object.keys(PRIORITY_AREAS) as PriorityArea[]) {
      const prio = priorities.has(a);
      const target = prio ? Math.min(hi, lo + 4) : CORE_AREAS.includes(a) ? lo : 0;
      const cap = prio ? hi + 4 : hi;
      const have = areaSets(m, a);
      if (have < target) {
        const ms = musclesToRaise(m, a);
        // Add a set where it costs least: accessories, then secondary lifts, fewest sets first.
        const cands = works.flatMap((w) => w.items.filter((x) => counts(x, ms) && x.sets < 5 && x.role !== 'main' && !x.durationSec)).sort((p, q) => p.sets - q.sets || (p.role === 'accessory' ? 0 : 1) - (q.role === 'accessory' ? 0 : 1));
        const pick = cands[0];
        if (pick) {
          pick.sets += 1;
          changed = true;
          break;
        }
      } else if (have > cap) {
        const ms = musclesToRaise(m, a);
        const hits = (x: Item) => counts(x, ms) && !x.durationSec && (prio || !x.priority);
        // Take sets from accessories, then secondary lifts (never below 2), then drop an accessory.
        const bySets = (role: Role) =>
          works
            .flatMap((w) => w.items.filter((x) => hits(x) && x.sets > 2 && x.role === role))
            .sort((p, q) => q.sets - p.sets)[0];
        const pick = bySets('accessory') ?? bySets('secondary');
        if (pick) {
          pick.sets -= 1;
          changed = true;
          break;
        }
        const w = works.find((x) => x.items.length > 4 && x.items.some((y) => hits(y) && y.role === 'accessory'));
        if (w) {
          const at = w.items.map((y) => hits(y) && y.role === 'accessory').lastIndexOf(true);
          w.items.splice(at, 1);
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }

  // 3. Fit each session to the time available, then use spare time for optional work (unless
  //    it would push a muscle past its weekly range).
  const budget = i.sessionMinutes * 60;
  const areaIds = Object.keys(PRIORITY_AREAS) as PriorityArea[];
  const capOf = (a: PriorityArea) => (priorities.has(a) ? hi + 4 : hi);
  for (const w of works) {
    fit(w, budget, lookup);
    const used = new Set(w.items.map((x) => x.exerciseId));
    for (const bs of [...w.spare]) {
      const c = slotCandidates(bs.slot, ctx, lookup);
      const avoid = usedBySlot.get(bs.slot) ?? new Set<string>();
      const id = c.find((x) => !used.has(x) && !avoid.has(x)) ?? c.find((x) => !used.has(x));
      if (!id) continue;
      const item = makeItem(bs.slot, bs.role, true, false, id, i, lookup);
      const before = volume();
      w.items.push(item);
      const after = volume();
      const tooMuch = areaIds.some((a) => areaSets(after, a) > capOf(a) && areaSets(after, a) > areaSets(before, a));
      if (tooMuch || secondsOf(w, lookup) > budget) w.items.pop();
      else {
        used.add(id);
        w.spare = w.spare.filter((x) => x !== bs);
      }
    }
  }

  // 4. Sessions and schedule.
  const sessions: PlanSession[] = works.map((w) => ({
    key: w.key,
    name: `${KIND_INFO[w.spec.kind].name}${w.spec.variant ? ` ${w.spec.variant}` : ''}`,
    group: KIND_INFO[w.spec.kind].group,
    variant: w.spec.variant,
    sourceId: null,
    focus: KIND_INFO[w.spec.kind].focus,
    category: strength ? 'strength' : 'hypertrophy',
    notes: null,
    warmupNotes: null,
    exercises: w.items.map(({ role: _r, optional: _o, priority: _p, ...e }) => e),
  }));

  let cycle: (string | null)[];
  let scheduleReason: string;
  if (i.scheduleMode === 'rotation') {
    cycle = rotationCycle(specs.length, i.daysPerWeek).map((x) => (x == null ? null : cycleKeys[x]!));
    scheduleReason = `A ${cycle.length}-day rotation: ${cycle.filter(Boolean).length} sessions and ${cycle.filter((x) => !x).length} rest day${cycle.filter((x) => !x).length === 1 ? '' : 's'}, repeating whatever the weekday. Miss a day and the plan simply waits.`;
  } else {
    const days = pickWeekdays(i.daysPerWeek, { preferred: i.weekdays, restDays: i.restDays });
    cycle = Array.from({ length: 7 }, () => null);
    days.slice(0, specs.length).forEach((d, n) => (cycle[d] = cycleKeys[n]!));
    scheduleReason = 'Fixed weekdays: each session keeps its day, with rest days between where possible.';
  }

  const lengthWeeks = i.level === 'beginner' ? 8 : i.level === 'intermediate' ? 7 : 6;
  const draft: PlanDraft = {
    sourceId: 'custom',
    name: `${SPLIT_LABELS[split]} · ${i.daysPerWeek} days`,
    description: `${GOAL_LABELS[i.goal]} · ${EQUIPMENT_PLAN_LABELS[i.equipment]} · about ${i.sessionMinutes} min a session`,
    goal: i.goal,
    level: i.level,
    split,
    equipment: i.equipment,
    category: strength ? 'strength' : 'hypertrophy',
    daysPerWeek: i.daysPerWeek,
    scheduleMode: i.scheduleMode,
    cycle,
    lengthWeeks,
    deload: i.level === 'beginner' ? null : { note: 'About half the sets at the same weights or ~10% lighter, to recover before the next block.' },
    sessions,
  };
  const area = areaVolume(weeklyVolume(draft, lookup).muscles);
  const pr = [...priorities].map((a) => PRIORITY_AREAS[a].label.toLowerCase());
  draft.reasons = [
    splitReason,
    `${i.goal === 'hypertrophy' ? 'Muscle growth' : strength ? 'Strength' : 'General fitness'}: about ${lo}–${hi} hard sets per muscle a week for your experience${pr.length ? `, with extra work for ${listJoin(pr)}` : ''}. Chest gets ${round(area.chest)}, back ${round(area.back)} and quads ${round(area.quads)}.`,
    `Every session is planned to fit about ${i.sessionMinutes} minutes, rest included.`,
    scheduleReason,
  ];
  const short = CORE_AREAS.filter((a) => areaSets(weeklyVolume(draft, lookup).muscles, a) < lo - 0.5);
  if (short.length)
    draft.reasons.push(
      `With this much time, ${listJoin(short.map((a) => PRIORITY_AREAS[a].label.toLowerCase()))} get${short.length === 1 ? 's' : ''} fewer than ${lo} sets a week. Longer sessions or another training day would add more.`,
    );
  return draft;
}

const round = (n: number) => String(Math.round(n));
const listJoin = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
