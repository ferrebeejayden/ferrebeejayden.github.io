/**
 * The guided plan builder's engine: a deterministic, evidence-informed generator (no network,
 * nothing random). From days per week (1–7), session length, goal, experience, equipment, focus
 * areas, exercises to avoid, volume style, extras and schedule preferences it:
 *
 * 1. chooses a training split for the number of days (`SPLITS_BY_DAYS`, `chooseSplit`) or uses
 *    the one the user picked; seven free days become hard sessions plus active-recovery days;
 * 2. builds each session from movement slots (compound lifts first, then isolation work), with
 *    the user's focus areas earlier in the session and extra work for them;
 * 3. sets reps, reps in reserve and rest by goal, role and volume style;
 * 4. steers weekly hard sets per muscle into the usual ranges (about 10–20 for muscle growth,
 *    lower for beginners), more for focus areas, with caps per muscle and per session;
 * 5. adds the chosen extras (mobility drills first, a conditioning finisher or cardio last);
 * 6. trims or adds work so every session fits the time available;
 * 7. picks exercises for the equipment, never one the user avoids, varying A, B and C sessions;
 * 8. places sessions on fixed weekdays or in a rotation with rest days.
 *
 * The same inputs always give the same plan.
 */
import { FOCUS_AREAS, MUSCLE_LABELS, type EquipmentPreference, type EquipmentType, type FocusArea, type FocusLevel, type MovementPattern, type MuscleId, type PrescriptionPrefs, type VolumeStyle, type WarmupPref } from '../types';
import { estimateLabel, RANGE_HIGH } from './templateStats';
import { allowedIn, areaVolume, contextForPlan, HYPERTROPHY_RANGES, isLightWork, MACHINE_EQUIPMENT, sessionMinutes, sessionSeconds, slotCandidates, weeklyAreaSets, weeklyVolume, type EquipmentContext } from './planResolve';
import {
  EQUIPMENT_PLAN_LABELS,
  FOCUS_AREA_INFO,
  GOAL_LABELS,
  PRIORITY_AREAS,
  SPLIT_LABELS,
  type ExerciseInfo,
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
  type SessionKind,
} from './planTypes';
import { defaultProgression } from './planProgression';
import { rankExercises, roleReason, type ExerciseHistory } from './selection';
import { getSlot, homeSlot, type SlotId } from './slots';

/** Short pieces added to sessions on request. */
export interface PlanExtras {
  /** 10–15 minutes of steady cardio at the end of some sessions. */
  cardio?: boolean;
  /** One or two mobility drills to start each session. */
  mobility?: boolean;
  /** A short interval finisher once or twice a week. */
  conditioning?: boolean;
}

export interface GeneratorInput {
  /** Training days per week (1–7; seven = hard sessions plus active-recovery days). */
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
  /** 1.5.1: exercises that need a specific piece of kit the user doesn't have (leg press, pec deck…). Never used. */
  unavailableExercises?: ReadonlySet<string> | null;
  /** 1.4 priority areas; each becomes its focus areas at normal priority. */
  priorities?: readonly PriorityArea[] | null;
  /** Areas picked on the muscle diagram: `priority` (earlier, a few more sets) or `emphasis` (most extra sets and frequency). */
  focus?: Partial<Record<FocusArea, FocusLevel>> | null;
  /** Areas the user feels are lagging: at least `priority`, and named in the reasons. */
  lagging?: readonly FocusArea[] | null;
  /** Exercise IDs never to use (the user's avoid list plus hidden exercises). */
  avoid?: ReadonlySet<string> | null;
  /** Low volume high effort, standard (default) or higher volume. */
  volumeStyle?: VolumeStyle | null;
  extras?: PlanExtras | null;
  /** Preferred working sets per exercise (2–5); null = by experience. */
  workingSets?: number | null;
  /** Preferred rep range for most exercises (1.5; `prescription.compoundReps` replaces it). */
  repRange?: readonly [number, number] | null;
  /** 1.5.1: reps, reps in reserve, rest and warm-ups the user chose (missing = automatic). */
  prescription?: PrescriptionPrefs | null;
  scheduleMode: PlanScheduleMode;
  /** Fixed weekdays to train (0 = Monday); chosen automatically when the count does not match. */
  weekdays?: readonly number[] | null;
  /** Weekdays to keep free (0 = Monday), used when weekdays are chosen automatically. */
  restDays?: readonly number[] | null;
  /** Force a split (used when it fits the number of days; `custom` is never generated). */
  split?: PlanSplit | null;
  /** 1.7: starred exercises, preferred where they fit (never forced). */
  favorites?: ReadonlySet<string> | null;
  /** 1.7: what the user's log says about each exercise they have done (familiar lifts are preferred). */
  history?: ReadonlyMap<string, ExerciseHistory> | null;
  /**
   * 1.7: the exercises of the plan being rebuilt, by workout name ("Upper", "Push A"). They are
   * kept where they still fit, so a training block keeps its exercises when an answer changes.
   */
  keep?: Readonly<Record<string, readonly { exerciseId: string; slot: string }[]>> | null;
  /**
   * 1.7: exercises the user locked. Each is placed in the plan (in the named workout when there is
   * one, else the best day for its muscles) and never dropped to save time or volume.
   */
  locked?: readonly LockedExercise[] | null;
  /**
   * 1.7: a new training block from the current plan (`keep`): kept exercises that have stalled
   * (see `ExerciseHistory.trend`) may be replaced by a related one, and the reasons say so.
   */
  newBlock?: boolean;
}

/** 1.7: an exercise the user locked into their plans. */
export interface LockedExercise {
  exerciseId: string;
  /** The workout it belongs to ("Upper", "Push"); null = wherever it fits best. */
  session?: string | null;
}

export const DAYS_RANGE = { min: 1, max: 7 } as const;
export const MINUTES_RANGE = { min: 30, max: 120 } as const;
/** Hard sessions a week at most: seven free days always include active recovery. */
export const MAX_HARD_DAYS = 6;
/** Most working sets in one session (more adds fatigue faster than it adds growth). */
export const SESSION_SET_CAP = 25;
/** Most direct working sets for one muscle in one session. */
export const SESSION_MUSCLE_CAP = 12;

/** Splits the generator builds (`custom` is the user's own days; `powerlifting` is premade only). */
export type GeneratedSplit = Exclude<PlanSplit, 'custom' | 'powerlifting'>;

/** The splits offered for each number of days, in the order the builder lists them. */
export const SPLITS_BY_DAYS: Readonly<Record<number, readonly GeneratedSplit[]>> = {
  1: ['full_body'],
  2: ['full_body', 'upper_lower'],
  3: ['full_body', 'ppl', 'ulf'],
  4: ['upper_lower', 'ppl_upper', 'bro'],
  5: ['ul_ppl', 'pairs_ul', 'bro', 'priority'],
  6: ['ppl', 'arnold', 'upper_lower'],
  7: ['ppl', 'upper_lower', 'arnold', 'ul_ppl', 'full_body'],
};

const clampDays = (d: number) => Math.max(DAYS_RANGE.min, Math.min(DAYS_RANGE.max, Math.round(d) || 3));
const clampMinutes = (m: number) => Math.max(MINUTES_RANGE.min, Math.min(MINUTES_RANGE.max, Math.round(m) || 60));

// ── Focus areas ──────────────────────────────────────────────────────────────

const PRIORITY_TO_FOCUS: Record<PriorityArea, readonly FocusArea[]> = {
  chest: ['chest'],
  back: ['lats', 'upper_back'],
  shoulders: ['side_delts', 'rear_delts'],
  arms: ['biceps', 'triceps'],
  quads: ['quads'],
  hamstrings: ['hamstrings'],
  glutes: ['glutes'],
  calves: ['calves'],
  abs: ['abs'],
};

/** 1.4 priority areas as 1.5 focus areas at normal priority. */
export function focusFromPriorities(areas: readonly PriorityArea[] | null | undefined): Partial<Record<FocusArea, FocusLevel>> {
  const out: Partial<Record<FocusArea, FocusLevel>> = {};
  for (const a of areas ?? []) for (const f of PRIORITY_TO_FOCUS[a] ?? []) out[f] = 'priority';
  return out;
}

/**
 * Focus level per area from every form of the answer: 1.4 priorities, the 1.5 diagram and lagging
 * areas (at least priority). Extra emphasis wins over priority. In diagram order.
 */
export function resolveFocus(i: Pick<GeneratorInput, 'priorities' | 'focus' | 'lagging'>): Map<FocusArea, FocusLevel> {
  const raw: Partial<Record<FocusArea, FocusLevel>> = { ...focusFromPriorities(i.priorities) };
  for (const [a, l] of Object.entries(i.focus ?? {}) as [FocusArea, FocusLevel][]) if (l === 'emphasis' || l === 'priority') raw[a] = raw[a] === 'emphasis' ? 'emphasis' : l;
  for (const a of i.lagging ?? []) if (!raw[a]) raw[a] = 'priority';
  const out = new Map<FocusArea, FocusLevel>();
  for (const a of FOCUS_AREAS) if (raw[a]) out.set(a, raw[a]!);
  return out;
}

/** Focus weight on the lower body minus the upper body (emphasis counts double; core is neutral). */
function focusBalance(focus: ReadonlyMap<FocusArea, FocusLevel>): number {
  let n = 0;
  for (const [a, l] of focus) {
    const g = FOCUS_AREA_INFO[a].group;
    if (g === 'Core') continue;
    n += (g === 'Legs' ? 1 : -1) * (l === 'emphasis' ? 2 : 1);
  }
  return n;
}

// ── Split ────────────────────────────────────────────────────────────────────

type Kind = Exclude<SessionKind, 'core' | 'strength' | 'conditioning' | 'mobility'> | 'focus';
type Variant = 'A' | 'B' | 'C';
export interface SessionSpec {
  kind: Kind;
  variant: Variant | null;
  /**
   * 1.7: the blueprint to build from when it differs from the variant. A week with one upper
   * and one push day (upper/lower + push/pull/legs) builds them from complementary blueprints:
   * flat pressing and rows lead on the upper day, incline and overhead pressing on push day.
   */
  blueprint?: Variant;
}

const v = (kind: Kind, variant: Variant | null = null, blueprint?: Variant): SessionSpec => (blueprint ? { kind, variant, blueprint } : { kind, variant });
const AR = v('active_recovery');

/**
 * Sessions of one cycle for a split and number of days (null = that split does not fit).
 * `lowerFocus` turns the 4-day body-part split's fourth day into a lower day. Sessions keep their
 * order otherwise, so changing the focus never moves a workout to another weekday.
 */
export function sessionsFor(split: PlanSplit, days: number, mode: PlanScheduleMode = 'calendar', opts: { lowerFocus?: boolean } = {}): SessionSpec[] | null {
  const low = !!opts.lowerFocus;
  switch (split) {
    case 'full_body':
      if (days === 1) return [v('full_body')];
      if (days === 2) return [v('full_body', 'A'), v('full_body', 'B')];
      if (days === 3) return [v('full_body', 'A'), v('full_body', 'B'), v('full_body', 'C')];
      if (days === 4) return [v('full_body', 'A'), v('full_body', 'B'), v('full_body', 'A'), v('full_body', 'B')];
      if (days === 7) return [v('full_body', 'A'), AR, v('full_body', 'B'), AR, v('full_body', 'C'), AR, AR];
      return null;
    case 'upper_lower':
      if (days === 2) return [v('upper'), v('lower')];
      if (days === 4) return [v('upper', 'A'), v('lower', 'A'), v('upper', 'B'), v('lower', 'B')];
      if (days === 6 || days === 7) {
        const six = [v('upper', 'A'), v('lower', 'A'), v('upper', 'B'), v('lower', 'B'), v('upper', 'C'), v('lower', 'C')];
        return days === 7 ? [...six, AR] : six;
      }
      return null;
    case 'ulf':
      return days === 3 ? [v('upper'), v('lower'), v('full_body')] : null;
    case 'ppl':
      if (days === 3) return [v('push'), v('pull'), v('legs')];
      if (days === 6 || days === 7 || (days === 5 && mode === 'rotation')) {
        const six = [v('push', 'A'), v('pull', 'A'), v('legs', 'A'), v('push', 'B'), v('pull', 'B'), v('legs', 'B')];
        return days === 7 ? [...six, AR] : six;
      }
      return null;
    case 'ppl_upper':
      return days === 4 ? [v('push'), v('pull'), v('legs'), v('upper')] : null;
    case 'ul_ppl': {
      // 1.7: one coordinated week, not five separate workouts. The upper day leads with flat
      // pressing and a row, push day with incline and overhead pressing, pull day with a
      // vertical pull; the lower day leads with a squat and legs day with a hinge. Each muscle is
      // trained twice, from two angles, and the week's sets are shared out between the days.
      const week = [v('upper', null, 'A'), v('lower', null, 'A'), v('push', null, 'B'), v('pull', null, 'A'), v('legs', null, 'B')];
      if (days === 5) return week;
      if (days === 7) return [week[0]!, week[1]!, AR, week[2]!, week[3]!, week[4]!, AR];
      return null;
    }
    case 'pairs_ul':
      return days === 5 ? [v('chest_back'), v('shoulders_arms'), v('legs'), v('upper'), v('lower')] : null;
    case 'arnold':
      if (days === 3) return [v('chest_back'), v('shoulders_arms'), v('legs')];
      if (days === 6 || days === 7) {
        const six = [v('chest_back', 'A'), v('shoulders_arms', 'A'), v('legs', 'A'), v('chest_back', 'B'), v('shoulders_arms', 'B'), v('legs', 'B')];
        return days === 7 ? [...six, AR] : six;
      }
      return null;
    case 'bro':
      // Four days: chest with back and shoulders with arms (muscles that don't tire each other),
      // a legs day, and an upper day (or lower, when the focus is on the legs) for a second hit.
      if (days === 4) return low ? [v('legs'), v('chest_back'), v('lower'), v('shoulders_arms')] : [v('chest_back'), v('shoulders_arms'), v('legs'), v('upper')];
      // Five days: one group a day; shoulders before the rest day keeps back-day hinges away from legs.
      if (days === 5) return [v('chest'), v('back'), v('shoulders'), v('legs'), v('arms')];
      return null;
    case 'priority':
      // Upper/lower twice with a focus day in the middle, so focus areas get a third session.
      if (days === 5) return [v('upper', 'A'), v('lower', 'A'), v('focus'), v('upper', 'B'), v('lower', 'B')];
      return null;
    default:
      return null;
  }
}

/** Splits offered for a number of days, in the builder's order (a 5-day rotation adds PPL A/B). */
export function splitOptions(days: number, mode: PlanScheduleMode = 'calendar'): GeneratedSplit[] {
  const d = clampDays(days);
  const list = [...(SPLITS_BY_DAYS[d] ?? [])];
  if (d === 5 && mode === 'rotation') list.push('ppl');
  return list;
}

/** Hard (non-recovery) sessions a week for a split. */
export function hardSessions(split: PlanSplit, days: number, mode: PlanScheduleMode = 'calendar'): number {
  return (sessionsFor(split, days, mode) ?? []).filter((s) => s.kind !== 'active_recovery').length;
}

type SplitInput = Pick<GeneratorInput, 'daysPerWeek' | 'goal' | 'level' | 'sessionMinutes' | 'scheduleMode' | 'split'> & Partial<Pick<GeneratorInput, 'focus' | 'priorities' | 'lagging'>>;

/**
 * The split Forge suggests for these answers, and why (a split the user picked is kept when it
 * fits the days). `recommendSplits` marks the same split as the best fit.
 */
export function chooseSplit(i: SplitInput): { split: GeneratedSplit; reason: string } {
  const d = clampDays(i.daysPerWeek);
  const mode = i.scheduleMode;
  if (i.split && i.split !== 'custom' && i.split !== 'powerlifting' && sessionsFor(i.split, d, mode)) return { split: i.split, reason: `${SPLIT_LABELS[i.split]}, as you chose.` };
  const minutes = clampMinutes(i.sessionMinutes);
  const strength = i.goal === 'strength' || i.goal === 'powerlifting';
  const muscle = i.goal === 'hypertrophy';
  const focus = resolveFocus(i);
  const balance = focusBalance(focus);
  const upperFocus = balance < 0;
  const legFocus = [...focus.keys()].some((a) => FOCUS_AREA_INFO[a].group === 'Legs');
  const upperAreas = [...focus.keys()].filter((a) => FOCUS_AREA_INFO[a].group !== 'Legs' && FOCUS_AREA_INFO[a].group !== 'Core' && !(a === 'upper_chest' && focus.has('chest'))).length;
  const strongFocus = [...focus.values()].includes('emphasis') || !!i.lagging?.length;
  const pick = (split: GeneratedSplit, reason: string) => ({ split, reason });
  switch (d) {
    case 1:
      return pick('full_body', 'With one day a week, a full-body session trains every major muscle.');
    case 2:
      return pick('full_body', 'With two days, full-body sessions train every muscle twice a week.');
    case 3:
      if (i.level === 'beginner') return pick('full_body', 'Three full-body sessions train each muscle three times a week and practise the main lifts often, which suits beginners.');
      if (!muscle) return pick('full_body', strength ? 'Three full-body sessions practise the main lifts three times a week, which suits strength.' : 'Three full-body sessions keep every muscle trained often with moderate effort.');
      // 1.6: longer sessions no longer switch to push/pull/legs. It trains each muscle once a
      // week, and one leg day can't hold the minimum for quads and hamstrings now that squats
      // no longer count as hamstring work. Push/pull/legs is still there to pick by hand.
      return pick('ulf', 'Upper, lower and full-body days train each muscle twice a week in sessions that fit your time.');
    case 4:
      // 1.6 (TR-2): one upper-body focus area keeps upper/lower. Push/pull/legs + upper trains
      // the legs once a week, so a single focus area used to halve leg work; that focus now gets
      // its extra sets inside the same split. Two or more upper-body areas (chest and upper chest
      // count as one) and no leg focus still switch, and the plan states what the legs lose.
      // The body-part split is no longer suggested for long sessions: its one leg day can't hold
      // an advanced lifter's minimum for quads and hamstrings. Both stay there to pick by hand.
      if (i.level === 'beginner' || !muscle) return pick('upper_lower', 'Four days fit upper/lower: each muscle twice a week with a day to recover in between.');
      if (upperFocus && !legFocus && upperAreas >= 2)
        return pick('ppl_upper', `Your focus is on ${upperAreas} upper-body areas: push, pull and legs plus an upper day train chest, back, shoulders and arms twice a week. Legs train once a week instead of twice.`);
      return pick('upper_lower', 'Four days fit upper/lower: each muscle twice a week with a day to recover in between.');
    case 5:
      if (i.level === 'beginner' || !muscle) return pick('ul_ppl', 'Five days combine upper/lower with push/pull/legs, so every muscle is trained about twice a week.');
      if (strongFocus) return pick('priority', 'You marked muscles for extra emphasis: upper and lower days twice plus a focus day trains them three times a week.');
      if (mode === 'rotation') return pick('ppl', 'A push/pull/legs rotation with a rest day after every three sessions averages about five sessions a week.');
      if (i.level === 'advanced' && minutes >= 60 && upperFocus) return pick('pairs_ul', 'Paired upper-body days plus upper and lower days give your upper-body focus more work while legs still train twice.');
      return pick('ul_ppl', 'Five days combine upper/lower with push/pull/legs, so every muscle is trained about twice a week.');
    case 6:
      if (i.level === 'beginner' || strength || i.goal === 'general') return pick('upper_lower', 'Six days run upper/lower three times: each muscle three times a week with moderate sessions.');
      if (i.level === 'advanced' && upperFocus) return pick('arnold', 'Your experience and upper-body focus suit the Arnold split: chest with back, shoulders with arms, then legs, twice a week.');
      return pick('ppl', 'Six days run push/pull/legs twice, so each muscle is trained twice a week with A and B variations.');
    default:
      if (i.level === 'beginner' || i.goal === 'general')
        return pick('full_body', 'Seven free days: three full-body sessions with active-recovery days between. Seven hard sessions a week would leave no time to recover.');
      if (i.level === 'intermediate') return pick('ul_ppl', 'Seven free days: five hard sessions and two active-recovery days. Seven hard sessions a week would leave no time to recover.');
      if (strength) return pick('upper_lower', 'Seven free days: upper/lower three times and one active-recovery day. Seven hard sessions a week would leave no time to recover.');
      return pick('ppl', 'Seven free days: push/pull/legs twice and one active-recovery day. Seven hard sessions a week would leave no time to recover.');
  }
}

// ── Blueprints ───────────────────────────────────────────────────────────────

type Role = 'main' | 'secondary' | 'accessory' | 'extra';
type LiftRole = Exclude<Role, 'extra'>;
interface BlueSlot {
  slot: SlotId;
  role: LiftRole;
  optional?: boolean;
}
const b = (slot: SlotId, role: LiftRole, optional = false): BlueSlot => ({ slot, role, optional });

interface BlueprintSet {
  A: BlueSlot[];
  B?: BlueSlot[];
  C?: BlueSlot[];
  /** A session that stands alone (one full-body day a week, the full-body day of U/L/F). */
  one?: BlueSlot[];
}

/** Slots per session kind and variant, most important first. */
const BLUEPRINTS: Record<Exclude<Kind, 'focus' | 'active_recovery'>, BlueprintSet> = {
  full_body: {
    A: [b('squat', 'main'), b('chest_press', 'main'), b('horizontal_row', 'secondary'), b('hamstring_curl', 'accessory'), b('side_delts', 'accessory'), b('triceps', 'accessory', true), b('calves', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('vertical_pull', 'main'), b('upper_chest_press', 'secondary'), b('single_leg', 'accessory'), b('biceps', 'accessory'), b('rear_delts', 'accessory', true), b('side_delts', 'accessory', true), b('core_stability', 'accessory', true)],
    C: [b('squat', 'main'), b('shoulder_press', 'secondary'), b('horizontal_row', 'secondary'), b('chest_isolation', 'accessory'), b('hamstring_curl', 'accessory'), b('biceps', 'accessory', true), b('triceps', 'accessory', true), b('calves', 'accessory', true)],
    one: [b('squat', 'main'), b('chest_press', 'main'), b('horizontal_row', 'secondary'), b('hinge', 'secondary'), b('vertical_pull', 'secondary', true), b('side_delts', 'accessory'), b('biceps', 'accessory', true), b('triceps', 'accessory', true), b('calves', 'accessory', true), b('abs_flexion', 'accessory', true)],
  },
  upper: {
    A: [b('chest_press', 'main'), b('horizontal_row', 'main'), b('upper_chest_press', 'secondary'), b('vertical_pull', 'secondary'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('rear_delts', 'accessory', true), b('chest_isolation', 'accessory', true)],
    B: [b('shoulder_press', 'main'), b('vertical_pull', 'main'), b('chest_press', 'secondary'), b('horizontal_row', 'secondary'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('lat_isolation', 'accessory', true), b('rear_delts', 'accessory', true)],
    C: [b('upper_chest_press', 'main'), b('horizontal_row', 'main'), b('vertical_pull', 'secondary', true), b('dip', 'secondary', true), b('rear_delts', 'accessory'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('biceps', 'accessory', true), b('chest_isolation', 'accessory', true)],
  },
  lower: {
    A: [b('squat', 'main'), b('hinge', 'secondary'), b('hamstring_curl', 'accessory'), b('quad_isolation', 'accessory'), b('calves', 'accessory'), b('single_leg', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('squat', 'secondary'), b('glutes', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('quad_isolation', 'accessory', true), b('core_stability', 'accessory', true)],
    C: [b('squat', 'main'), b('glutes', 'secondary'), b('single_leg', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('quad_isolation', 'accessory', true), b('lower_back', 'accessory', true), b('abs_flexion', 'accessory', true)],
  },
  push: {
    A: [b('chest_press', 'main'), b('upper_chest_press', 'secondary'), b('shoulder_press', 'secondary'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('chest_isolation', 'accessory', true), b('dip', 'accessory', true)],
    B: [b('upper_chest_press', 'main'), b('shoulder_press', 'secondary'), b('chest_press', 'secondary'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('chest_isolation', 'accessory', true), b('dip', 'accessory', true)],
    C: [b('shoulder_press', 'main'), b('chest_press', 'secondary'), b('upper_chest_press', 'secondary', true), b('side_delts', 'accessory'), b('chest_isolation', 'accessory'), b('triceps', 'accessory'), b('dip', 'accessory', true)],
  },
  pull: {
    A: [b('vertical_pull', 'main'), b('horizontal_row', 'secondary'), b('rear_delts', 'accessory'), b('biceps', 'accessory'), b('lat_isolation', 'accessory', true), b('traps', 'accessory', true)],
    B: [b('horizontal_row', 'main'), b('vertical_pull', 'secondary'), b('rear_delts', 'accessory'), b('biceps', 'accessory'), b('lat_isolation', 'accessory', true), b('traps', 'accessory', true)],
    C: [b('vertical_pull', 'main'), b('horizontal_row', 'secondary'), b('lat_isolation', 'accessory'), b('rear_delts', 'accessory'), b('biceps', 'accessory'), b('traps', 'accessory', true), b('lower_back', 'accessory', true)],
  },
  legs: {
    A: [b('squat', 'main'), b('hinge', 'secondary'), b('quad_isolation', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('single_leg', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('hinge', 'main'), b('squat', 'secondary'), b('single_leg', 'accessory'), b('hamstring_curl', 'accessory'), b('calves', 'accessory'), b('glutes', 'accessory', true), b('quad_isolation', 'accessory', true)],
    C: [b('squat', 'main'), b('glutes', 'secondary'), b('hamstring_curl', 'accessory'), b('quad_isolation', 'accessory'), b('single_leg', 'accessory'), b('calves', 'accessory'), b('abs_flexion', 'accessory', true)],
  },
  chest_back: {
    A: [b('chest_press', 'main'), b('horizontal_row', 'main'), b('upper_chest_press', 'secondary'), b('vertical_pull', 'secondary'), b('chest_isolation', 'accessory'), b('lat_isolation', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('upper_chest_press', 'main'), b('vertical_pull', 'main'), b('chest_press', 'secondary'), b('horizontal_row', 'secondary'), b('lat_isolation', 'accessory'), b('chest_isolation', 'accessory', true), b('core_stability', 'accessory', true)],
    C: [b('chest_press', 'main'), b('vertical_pull', 'main'), b('upper_chest_press', 'secondary'), b('horizontal_row', 'secondary'), b('lat_isolation', 'accessory'), b('dip', 'accessory', true), b('traps', 'accessory', true)],
  },
  shoulders_arms: {
    A: [b('shoulder_press', 'main'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('rear_delts', 'accessory'), b('biceps', 'accessory', true), b('triceps', 'accessory', true), b('forearms', 'accessory', true)],
    B: [b('shoulder_press', 'main'), b('side_delts', 'accessory'), b('triceps', 'accessory'), b('biceps', 'accessory'), b('rear_delts', 'accessory'), b('triceps', 'accessory', true), b('traps', 'accessory', true)],
    C: [b('shoulder_press', 'main'), b('rear_delts', 'accessory'), b('side_delts', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('forearms', 'accessory', true)],
  },
  chest: {
    A: [b('chest_press', 'main'), b('upper_chest_press', 'secondary'), b('dip', 'secondary', true), b('chest_isolation', 'accessory'), b('triceps', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('upper_chest_press', 'main'), b('chest_press', 'secondary'), b('chest_isolation', 'accessory'), b('dip', 'accessory', true), b('abs_flexion', 'accessory', true)],
  },
  back: {
    A: [b('vertical_pull', 'main'), b('horizontal_row', 'secondary'), b('horizontal_row', 'accessory'), b('lat_isolation', 'accessory'), b('rear_delts', 'accessory', true), b('lower_back', 'accessory', true)],
    B: [b('horizontal_row', 'main'), b('vertical_pull', 'secondary'), b('lat_isolation', 'accessory'), b('rear_delts', 'accessory'), b('traps', 'accessory', true), b('lower_back', 'accessory', true)],
  },
  shoulders: {
    A: [b('shoulder_press', 'main'), b('side_delts', 'accessory'), b('rear_delts', 'accessory'), b('side_delts', 'accessory', true), b('traps', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('shoulder_press', 'main'), b('rear_delts', 'accessory'), b('side_delts', 'accessory'), b('traps', 'accessory'), b('core_stability', 'accessory', true)],
  },
  arms: {
    A: [b('biceps', 'accessory'), b('triceps', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('forearms', 'accessory', true), b('abs_flexion', 'accessory', true)],
    B: [b('triceps', 'accessory'), b('biceps', 'accessory'), b('triceps', 'accessory'), b('biceps', 'accessory'), b('forearms', 'accessory', true)],
  },
};

interface KindInfo {
  name: string;
  group: string;
  focus: string;
  /** The premade session kind that can fill this session (null = generated only). */
  kind: SessionKind | null;
  /** Body region, for warm-up drills. */
  region: 'upper' | 'lower' | 'full';
}

const KIND_INFO: Record<Kind, KindInfo> = {
  full_body: { name: 'Full Body', group: 'full-body', focus: 'Whole body', kind: 'full_body', region: 'full' },
  upper: { name: 'Upper', group: 'upper', focus: 'Chest, back, shoulders & arms', kind: 'upper', region: 'upper' },
  lower: { name: 'Lower', group: 'lower', focus: 'Quads, hamstrings, glutes & calves', kind: 'lower', region: 'lower' },
  push: { name: 'Push', group: 'push', focus: 'Chest, shoulders & triceps', kind: 'push', region: 'upper' },
  pull: { name: 'Pull', group: 'pull', focus: 'Back, rear delts & biceps', kind: 'pull', region: 'upper' },
  legs: { name: 'Legs', group: 'legs', focus: 'Quads, hamstrings, glutes & calves', kind: 'legs', region: 'lower' },
  chest_back: { name: 'Chest & Back', group: 'chest_back', focus: 'Chest, lats & upper back', kind: 'chest_back', region: 'upper' },
  shoulders_arms: { name: 'Shoulders & Arms', group: 'shoulders_arms', focus: 'Delts, biceps & triceps', kind: 'shoulders_arms', region: 'upper' },
  chest: { name: 'Chest', group: 'chest', focus: 'Chest from flat, incline and fly angles', kind: 'chest', region: 'upper' },
  back: { name: 'Back', group: 'back', focus: 'Lats, upper back & rear delts', kind: 'back', region: 'upper' },
  shoulders: { name: 'Shoulders', group: 'shoulders', focus: 'Front, side and rear delts & traps', kind: 'shoulders', region: 'upper' },
  arms: { name: 'Arms', group: 'arms', focus: 'Biceps, triceps & forearms', kind: 'arms', region: 'upper' },
  focus: { name: 'Focus', group: 'focus', focus: 'Your focus areas', kind: null, region: 'full' },
  active_recovery: { name: 'Active Recovery', group: 'active_recovery', focus: 'Easy cardio, mobility & stretching', kind: 'active_recovery', region: 'full' },
};

/** The premade session kind a generated session's group stands for (to offer other versions). */
export function sessionKindOf(group: string | null | undefined): SessionKind | null {
  if (!group) return null;
  for (const k of Object.values(KIND_INFO)) if (k.group === group) return k.kind;
  return null;
}

/** Whether a session is a light day (active recovery), never counted as a hard session. */
export const isRecoverySession = (s: Pick<PlanSession, 'category' | 'group'>) => s.category === 'recovery' || s.group === 'active_recovery';

const UPPER_KINDS: readonly Kind[] = ['upper', 'push', 'pull', 'chest_back', 'shoulders_arms', 'chest', 'back', 'shoulders', 'arms'];
const LOWER_KINDS: readonly Kind[] = ['lower', 'legs'];

/**
 * Sessions that train each focus area as a matter of course (`native`), and sessions that can take
 * one more exercise for it when it has extra emphasis (`extra`, for a further day a week).
 */
const HOSTS: Record<FocusArea, { native: readonly Kind[]; extra: readonly Kind[] }> = {
  upper_chest: { native: ['full_body', 'upper', 'push', 'chest_back', 'chest'], extra: ['shoulders_arms', 'shoulders'] },
  chest: { native: ['full_body', 'upper', 'push', 'chest_back', 'chest'], extra: ['shoulders_arms', 'shoulders', 'arms'] },
  front_delts: { native: ['upper', 'push', 'shoulders_arms', 'shoulders'], extra: ['full_body', 'chest_back', 'chest'] },
  side_delts: { native: ['full_body', 'upper', 'push', 'shoulders_arms', 'shoulders'], extra: ['pull', 'chest_back', 'back', 'arms', 'legs', 'lower'] },
  rear_delts: { native: ['full_body', 'upper', 'pull', 'shoulders_arms', 'shoulders', 'back'], extra: ['push', 'chest_back', 'arms', 'legs', 'lower'] },
  triceps: { native: ['full_body', 'upper', 'push', 'shoulders_arms', 'arms'], extra: ['chest', 'chest_back', 'pull', 'legs', 'lower'] },
  biceps: { native: ['full_body', 'upper', 'pull', 'shoulders_arms', 'arms'], extra: ['back', 'chest_back', 'push', 'legs', 'lower'] },
  forearms: { native: ['pull', 'arms', 'shoulders_arms', 'back'], extra: ['upper', 'full_body', 'legs', 'lower'] },
  lats: { native: ['full_body', 'upper', 'pull', 'chest_back', 'back'], extra: ['shoulders_arms', 'arms', 'push'] },
  upper_back: { native: ['full_body', 'upper', 'pull', 'chest_back', 'back'], extra: ['shoulders_arms', 'shoulders', 'push'] },
  traps: { native: ['pull', 'back', 'shoulders', 'shoulders_arms'], extra: ['upper', 'full_body', 'legs', 'lower'] },
  lower_back: { native: ['lower', 'legs', 'back'], extra: ['full_body', 'pull', 'upper'] },
  abs: { native: ['full_body', ...LOWER_KINDS], extra: UPPER_KINDS },
  obliques: { native: ['full_body', ...LOWER_KINDS], extra: UPPER_KINDS },
  quads: { native: ['full_body', ...LOWER_KINDS], extra: ['upper', 'push'] },
  hamstrings: { native: ['full_body', ...LOWER_KINDS], extra: ['upper', 'pull'] },
  glutes: { native: ['full_body', ...LOWER_KINDS], extra: ['upper', 'pull'] },
  calves: { native: ['full_body', ...LOWER_KINDS], extra: UPPER_KINDS },
};

/** The slot added to a session to give a focus area direct work it lacks. */
const ADD_SLOT: Record<FocusArea, SlotId> = {
  upper_chest: 'upper_chest_press',
  chest: 'chest_isolation',
  front_delts: 'shoulder_press',
  side_delts: 'side_delts',
  rear_delts: 'rear_delts',
  triceps: 'triceps',
  biceps: 'biceps',
  forearms: 'forearms',
  lats: 'lat_isolation',
  upper_back: 'horizontal_row',
  traps: 'traps',
  lower_back: 'lower_back',
  abs: 'abs_flexion',
  obliques: 'obliques',
  quads: 'quad_isolation',
  hamstrings: 'hamstring_curl',
  glutes: 'glutes',
  calves: 'calves',
};

/** Slots a focus day uses for an area, most useful first. */
const FOCUS_DAY_SLOTS: Record<FocusArea, readonly SlotId[]> = {
  upper_chest: ['upper_chest_press', 'chest_isolation'],
  chest: ['chest_press', 'chest_isolation'],
  front_delts: ['shoulder_press'],
  side_delts: ['side_delts', 'side_delts'],
  rear_delts: ['rear_delts'],
  triceps: ['triceps', 'triceps'],
  biceps: ['biceps', 'biceps'],
  forearms: ['forearms'],
  lats: ['vertical_pull', 'lat_isolation'],
  upper_back: ['horizontal_row', 'rear_delts'],
  traps: ['traps'],
  lower_back: ['lower_back'],
  abs: ['abs_flexion', 'core_stability'],
  obliques: ['obliques'],
  quads: ['squat', 'quad_isolation'],
  hamstrings: ['hinge', 'hamstring_curl'],
  glutes: ['glutes', 'single_leg'],
  calves: ['calves'],
};

/** What a focus day trains when no area is chosen (or to fill a short day). */
const DEFAULT_FOCUS_UPPER: readonly FocusArea[] = ['upper_chest', 'side_delts', 'biceps', 'triceps'];
const DEFAULT_FOCUS_LOWER: readonly FocusArea[] = ['glutes', 'hamstrings', 'calves', 'abs'];

/**
 * Slots that a related slot fills when nothing in the user's equipment can do the movement
 * (1.6, TR-6): without a pull-up bar, band or pulldown, a pullover or another row trains the lats.
 */
const STAND_INS: Partial<Record<SlotId, readonly SlotId[]>> = {
  vertical_pull: ['lat_isolation', 'horizontal_row'],
};

/** Other slots that can stand in when every exercise for a slot is avoided. */
const SLOT_ALTERNATES: Partial<Record<SlotId, readonly SlotId[]>> = {
  chest_press: ['upper_chest_press', 'dip'],
  upper_chest_press: ['chest_press'],
  chest_isolation: ['upper_chest_press', 'chest_press'],
  dip: ['triceps', 'chest_press'],
  shoulder_press: ['side_delts', 'upper_chest_press'],
  side_delts: ['shoulder_press'],
  rear_delts: ['horizontal_row'],
  vertical_pull: ['lat_isolation', 'horizontal_row'],
  horizontal_row: ['vertical_pull'],
  lat_isolation: ['vertical_pull'],
  traps: ['horizontal_row'],
  biceps: ['forearms'],
  triceps: ['dip'],
  forearms: ['biceps'],
  squat: ['single_leg', 'quad_isolation'],
  single_leg: ['squat'],
  hinge: ['glutes', 'hamstring_curl'],
  quad_isolation: ['single_leg', 'squat'],
  hamstring_curl: ['hinge'],
  glutes: ['hinge', 'single_leg'],
  abs_flexion: ['core_stability'],
  core_stability: ['abs_flexion'],
  obliques: ['core_stability'],
  lower_back: ['hinge'],
  cardio: ['conditioning'],
  conditioning: ['cardio'],
  mobility: ['stretch'],
  stretch: ['mobility'],
};

/** Warm-up drills by body region (canonical IDs, best first). */
const MOBILITY_FOR: Record<KindInfo['region'], readonly string[]> = {
  lower: ['hip-90-90-switch', 'spiderman-lunge-worlds-greatest', 'ankle-mobility-knee-to-wall', 'deep-squat-hold'],
  upper: ['thoracic-rotation-open-book', 'shoulder-pass-through-band', 'cat-cow', 'inchworm'],
  full: ['spiderman-lunge-worlds-greatest', 'thoracic-rotation-open-book', 'hip-90-90-switch', 'cat-cow'],
};
const RECOVERY_CARDIO = ['walking', 'stationary-bike', 'elliptical', 'treadmill-incline-walk'];
const RECOVERY_MOBILITY = ['spiderman-lunge-worlds-greatest', 'thoracic-rotation-open-book', 'cat-cow', 'hip-90-90-switch'];
const RECOVERY_STRETCH = ['hip-flexor-stretch-half-kneeling', 'hamstring-stretch-lying-strap', 'chest-stretch-doorway', 'glute-stretch-figure-four', 'back-stretch-childs-pose'];
const EXTRA_CARDIO = ['stationary-bike', 'treadmill-incline-walk', 'elliptical', 'rowing-machine', 'walking'];
const FINISHER = ['rowing-machine', 'stationary-bike-air-bike', 'hiit-battle-ropes', 'mountain-climber', 'hiit-jumping-jacks', 'jump-rope'];

/** Focus areas a slot trains directly (upper chest only through incline pressing). */
function areasOfSlot(slot: string): FocusArea[] {
  const s = getSlot(slot);
  if (!s) return [];
  return FOCUS_AREAS.filter((a) => (a === 'upper_chest' ? slot === 'upper_chest_press' : FOCUS_AREA_INFO[a].muscles.some((m) => s.primary.includes(m))));
}

/** Focus areas an exercise trains directly (upper chest only through incline pressing). */
function areasOfExercise(info: ExerciseInfo | null): FocusArea[] {
  if (!info) return [];
  return FOCUS_AREAS.filter((a) => (a === 'upper_chest' ? info.pattern === 'incline_push' : FOCUS_AREA_INFO[a].muscles.some((m) => info.primary.includes(m))));
}

// ── Prescription ─────────────────────────────────────────────────────────────

interface Prescription {
  repMin: number;
  repMax: number;
  rir: number;
  restSec: number;
}

function prescribe(goal: PlanGoal, level: PlanLevel, role: LiftRole, slot: SlotId, repRange: readonly [number, number] | null | undefined): Prescription {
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

function baseSets(goal: PlanGoal, level: PlanLevel, role: LiftRole, pref: number | null | undefined): number {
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

/** Barbell-type equipment: heavy compound lifts on it are never planned to failure. */
const BARBELL_LIKE: ReadonlySet<EquipmentType> = new Set(['barbell', 'trap_bar', 'smith_machine', 'ez_bar', 'landmine']);

/**
 * Reps in reserve for low-volume high-effort work: isolation 0 (1 for beginners), machine and
 * cable compounds 1, free-weight compounds 1, and heavy barbell compounds 2 as a main lift and
 * never less than 1 (no planned failure on squats, deadlifts or bench presses).
 */
function lvheRir(info: ExerciseInfo | null, role: LiftRole, slotCompound: boolean, level: PlanLevel): number {
  const compound = info ? info.mechanic === 'compound' : slotCompound;
  if (!compound) return level === 'beginner' ? 1 : 0;
  if (info && BARBELL_LIKE.has(info.equipment)) return role === 'main' ? 2 : 1;
  if (info && MACHINE_EQUIPMENT.has(info.equipment)) return 1;
  return 1;
}

/** Weekly hard sets per muscle: the usual range for the goal and level. */
function volumeRange(goal: PlanGoal, level: PlanLevel): readonly [number, number] {
  if (goal === 'hypertrophy') return HYPERTROPHY_RANGES[level];
  if (goal === 'general') return level === 'beginner' ? [4, 12] : [6, 14];
  return level === 'advanced' ? [8, 16] : [6, 14];
}

interface VolumeTargets {
  lo: number;
  hi: number;
  /** Minimum for smaller muscles that also get work from compound lifts (side delts, arms, glutes). */
  minor: number;
  priority: { target: number; cap: number };
  emphasis: { target: number; cap: number };
}

/** Weekly targets for the volume style: low volume aims low, higher volume toward the top. */
export function volumeTargets(goal: PlanGoal, level: PlanLevel, style: VolumeStyle = 'standard'): VolumeTargets {
  const [lo0, hi0] = volumeRange(goal, level);
  let lo: number = lo0;
  let hi: number = hi0;
  if (style === 'lvhe') {
    lo = Math.max(4, Math.round(lo0 * 0.6));
    hi = Math.round(lo0 + (hi0 - lo0) * 0.4);
  } else if (style === 'high') {
    lo = Math.round(lo0 + (hi0 - lo0) * 0.5);
  }
  return {
    lo,
    hi,
    minor: Math.round(lo * 0.6),
    priority: { target: Math.min(hi, lo + 4), cap: hi + 2 },
    emphasis: { target: Math.min(hi + 4, lo + 8), cap: hi + 4 },
  };
}

// ── Workload budget ──────────────────────────────────────────────────────────

/**
 * The overall workload a plan is built within: working sets per session and per week, how many
 * exercises a session holds, how many exercises may train the same muscle in one session, and
 * how many direct sets one muscle gets in a session. Muscle targets, focus areas and spare time
 * all share it, so a plan never grows past it however many muscles are prioritised.
 */
export interface WorkloadBudget {
  /** Most working sets in one session (also limited by the time available). */
  sessionSets: number;
  /** Most working sets in a week. */
  weeklySets: number;
  /** Most lifting exercises in one session (warm-up drills, cardio and finishers not counted). */
  sessionExercises: number;
  /** Most exercises that train one muscle directly in one session (upper chest counts as chest). */
  movementsPerMuscle: number;
  /** Most direct working sets for one muscle in one session. */
  muscleSetsPerSession: number;
}

/**
 * Working sets a session holds at the standard volume, by experience and minutes (interpolated).
 * About 12 at an hour for beginners, who are still learning the lifts and recover from less;
 * 16–17 for intermediate and advanced lifters. These sit inside what the duration estimate fits
 * in the same time with the usual rests, so time and recovery agree.
 */
const SESSION_SETS: Record<PlanLevel, readonly (readonly [number, number])[]> = {
  beginner: [
    [30, 7],
    [45, 10],
    [60, 12],
    [75, 14],
    [90, 16],
    [120, 18],
  ],
  intermediate: [
    [30, 8],
    [45, 12],
    [60, 16],
    [75, 19],
    [90, 21],
    [120, 23],
  ],
  advanced: [
    [30, 9],
    [45, 13],
    [60, 17],
    [75, 20],
    [90, 23],
    [120, 25],
  ],
};
/**
 * Working sets a week at the standard volume. With about 6–14 sets per muscle for beginners,
 * 10–20 for intermediates and 12–24 for advanced lifters, spread over roughly eight muscle
 * areas that share compound sets, these totals keep every muscle in range without stacking the
 * top of every range at once.
 */
const WEEKLY_SETS: Record<PlanLevel, number> = { beginner: 60, intermediate: 90, advanced: 110 };
/** Low volume keeps about two thirds of the work, higher volume about a fifth to a quarter more. */
const STYLE_FACTOR: Record<VolumeStyle, { session: number; weekly: number }> = { lvhe: { session: 0.7, weekly: 0.65 }, standard: { session: 1, weekly: 1 }, high: { session: 1.2, weekly: 1.25 } };

function interpolate(table: readonly (readonly [number, number])[], x: number): number {
  if (x <= table[0]![0]) return table[0]![1];
  for (let k = 1; k < table.length; k++) {
    const [x1, y1] = table[k]!;
    const [x0, y0] = table[k - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1]![1];
}

/** The workload budget for experience, session length, volume style and hard sessions a week. */
export function workloadBudget(i: { level: PlanLevel; sessionMinutes: number; volumeStyle?: VolumeStyle | null; hardDays: number }): WorkloadBudget {
  const style = STYLE_FACTOR[i.volumeStyle ?? 'standard'];
  const minutes = clampMinutes(i.sessionMinutes);
  const days = Math.max(1, Math.round(i.hardDays));
  const weeklySets = Math.round(WEEKLY_SETS[i.level] * style.weekly);
  const perSession = Math.round(interpolate(SESSION_SETS[i.level], minutes) * style.session);
  // Many days: the week's total is shared out, but a session never drops below a useful size.
  const sessionSets = Math.min(SESSION_SET_CAP, perSession, Math.max(6, Math.floor(weeklySets / days)));
  const maxExercises = { beginner: 6, intermediate: 7, advanced: 8 }[i.level];
  return {
    sessionSets,
    weeklySets,
    sessionExercises: Math.max(3, Math.min(maxExercises, Math.floor(sessionSets / 2))),
    movementsPerMuscle: i.level === 'beginner' ? 2 : 3,
    muscleSetsPerSession: { beginner: 8, intermediate: 10, advanced: i.volumeStyle === 'high' ? SESSION_MUSCLE_CAP : 11 }[i.level],
  };
}

/** Muscles a compound needs to hold steady, by its pattern: their isolation work waits until after it. */
const HOLDS: Partial<Record<MuscleId, readonly MovementPattern[]>> = {
  calves: ['squat', 'lunge'],
  forearms: ['hinge', 'horizontal_pull', 'vertical_pull', 'carry'],
  abs: ['squat', 'hinge'],
  obliques: ['squat', 'hinge'],
};

/** Muscles that are co-movers in compound lifts: not counted when limiting exercises per muscle. */
const REDUNDANCY_EXEMPT: ReadonlySet<MuscleId> = new Set(['glutes', 'upper_back', 'traps', 'forearms', 'lower_back', 'adductors', 'abductors', 'hip_flexors', 'neck']);

/**
 * Body-weight movements a beginner usually can't do for the planned reps yet (strict pull-ups,
 * chin-ups and dips, pistols, nordics, handstand work, one-arm variations). Beginners get a
 * pulldown, an assisted or band version, or failing that the lowering-only version.
 */
const BEGINNER_HARD_PATTERNS: ReadonlySet<string> = new Set(['vertical_pull', 'decline_push', 'vertical_push']);
export function hardForBeginners(info: ExerciseInfo | null): boolean {
  if (!info) return false;
  if (info.equipment !== 'bodyweight' && info.equipment !== 'suspension') return false;
  if (/eccentric|scapular|assisted|negative|band|box|incline|knee|pike/.test(info.id)) return false;
  if (BEGINNER_HARD_PATTERNS.has(info.pattern)) return true;
  return /pistol|nordic|archer|one-arm|muscle-up|handstand|planche|dragon-flag|l-sit/.test(info.id);
}
/** The lowering-only version a beginner can do when nothing easier fits the equipment. */
const BEGINNER_STEP_DOWN: Readonly<Record<string, string>> = {
  'pull-up': 'pull-up-eccentric',
  'pull-up-wide-grip': 'pull-up-eccentric',
  'pull-up-neutral-grip': 'pull-up-eccentric',
  'pull-up-ring': 'pull-up-eccentric',
  'chin-up': 'chin-up-eccentric',
  dip: 'dip-eccentric',
  'dip-chest': 'dip-eccentric',
  'dip-ring': 'dip-eccentric',
  'nordic-curl': 'nordic-curl-eccentric',
  'handstand-push-up-wall': 'handstand-push-up-eccentric',
};

/**
 * Compound lifts that are heavy and unsupported: free weights on a squat, hinge, lunge, press or
 * bent-over row. Failing a rep there means a bar or dumbbells over the body, so they are never
 * planned closer than 1 rep in reserve (2 for beginners). Machines, the Smith machine's
 * safeties, cables and body-weight work can go closer.
 */
const HEAVY_PATTERNS: ReadonlySet<string> = new Set(['squat', 'hinge', 'lunge', 'horizontal_push', 'incline_push', 'decline_push', 'vertical_push', 'horizontal_pull']);
const FREE_WEIGHTS: ReadonlySet<EquipmentType> = new Set(['barbell', 'trap_bar', 'ez_bar', 'landmine', 'dumbbell', 'kettlebell']);
export function heavyUnsupported(info: ExerciseInfo | null): boolean {
  return !!info && info.mechanic === 'compound' && FREE_WEIGHTS.has(info.equipment) && HEAVY_PATTERNS.has(info.pattern);
}
/** The fewest reps in reserve an exercise is planned with, by experience. */
export function rirFloor(info: ExerciseInfo | null, level: PlanLevel): number {
  return heavyUnsupported(info) ? (level === 'beginner' ? 2 : 1) : 0;
}

/** Lowering-only versions and nordic curls: a few slow, hard reps. */
const SLOW_REPS = /eccentric|negative|^nordic-curl/;
/** Body-weight lifts most people can do only for a handful of reps (pull-ups, dips, pistols…). */
const HARD_BODYWEIGHT_PATTERNS: ReadonlySet<string> = new Set(['vertical_pull', 'decline_push', 'vertical_push']);
const HARD_BODYWEIGHT = /pistol|archer|one-arm|muscle-up|handstand|planche|dragon-flag|l-sit|reverse-nordic/;

/**
 * Rep range for reps-only (body-weight) work, 1.6 (TR-8). It used to be widened to 15 reps for
 * everything, which gave "Pull-Up 4×3–15" on a strength plan and 10–15 nordic curls. Now:
 * lowering-only versions and nordic curls 3–6; strength main lifts 3–6 and secondary lifts 5–8
 * (add load or a harder version past the top); hard body-weight lifts at most 12; easier ones
 * (push-ups, inverted rows, lunges, calf raises) up to 15, because body weight can't be
 * adjusted in small steps.
 */
export function repsOnlyRange(info: Pick<ExerciseInfo, 'id' | 'pattern'>, goal: PlanGoal, role: LiftRole, rx: Pick<Prescription, 'repMin' | 'repMax'>): [number, number] {
  if (SLOW_REPS.test(info.id)) return [3, 6];
  const strength = goal === 'strength' || goal === 'powerlifting';
  if (strength && role === 'main') return [3, 6];
  if (strength && role === 'secondary') return [5, 8];
  if (HARD_BODYWEIGHT_PATTERNS.has(info.pattern) || HARD_BODYWEIGHT.test(info.id)) return [Math.min(rx.repMin, 8), Math.max(Math.min(rx.repMax, 12), rx.repMin + 4)];
  return [rx.repMin, Math.max(rx.repMax, 15)];
}

// ── Building ─────────────────────────────────────────────────────────────────

type ExtraKind = 'mobility' | 'stretch' | 'cardio' | 'conditioning';

interface Item extends PlanExercise {
  role: Role;
  optional: boolean;
  /** The strongest focus level among the areas it trains (null = not a focus exercise). */
  focus: FocusLevel | null;
  extra: ExtraKind | null;
  /** Extra emphasis work on a day that doesn't usually train the area (done last). */
  bonus?: boolean;
  /**
   * 1.6 (TR-7, TR-20): the week's only direct exercise for a small muscle (side or rear delts,
   * arms; calves and abs on short plans). Kept through the usual time trims, before warm-ups
   * and main-lift sets are cut.
   */
  cover?: boolean;
  /** 1.7: locked by the user: never dropped (sets may still change). */
  locked?: boolean;
}

interface Work {
  spec: SessionSpec;
  key: string;
  items: Item[];
  /** Optional slots not used yet (added when time allows). */
  spare: BlueSlot[];
  /** Exercises already in this session. */
  used: Set<string>;
  recovery: boolean;
  /** Indices of the cycle where this session falls. */
  positions: number[];
  /** Focus day: the areas it trains. */
  focusAreas?: FocusArea[];
  /** An extra the user asked for had to be left out to fit the time (spare time is not refilled with lifting). */
  lostExtra?: boolean;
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

const isTimedInfo = (info: ExerciseInfo | null) => !!info && (info.metric === 'duration' || info.metric === 'distance_duration' || info.metric === 'weight_duration');
const lifting = (w: Work) => w.items.filter((x) => !x.extra);
const EMPTY: ReadonlySet<string> = new Set();
const LEVEL_RANK: Record<FocusLevel, number> = { emphasis: 0, priority: 1 };
const stronger = (a: FocusLevel | null, b: FocusLevel | null): FocusLevel | null => (!a ? b : !b ? a : LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);

/** Movement patterns that share warm-up sets: one ramp-up covers the pattern for the session. */
const WARMUP_GROUP: Partial<Record<string, string>> = {
  squat: 'knee',
  lunge: 'knee',
  hinge: 'hip',
  hip_extension: 'hip',
  horizontal_push: 'press',
  incline_push: 'press',
  decline_push: 'press',
  vertical_push: 'press',
  horizontal_pull: 'pull',
  vertical_pull: 'pull',
};

/** Sets a week a focus area gains at least over the same answers without focus areas. */
const FOCUS_GAIN = 2;

/** Extras are only left out when the session would run more than this over its time (estimates are rough). */
const EXTRA_SLACK_SEC = 60;

/**
 * Reduce a session until it fits `budget` seconds, least important work first. Warm-ups the user
 * asked for on every compound, and rests they chose themselves, are kept until late.
 *
 * 1.6: `room(x, n)` says whether taking `n` sets from `x` keeps every muscle it trains at or above
 * its floor (its weekly minimum, or what a focus area must keep), and `score(x)` how far above
 * its floors it is. Work with room to spare goes first (the most room first, other work before
 * focus work); then rests are shortened; only then does anything drop below a floor. Cover
 * work (a small muscle's only direct exercise of the week) is kept until rests are shortened.
 */
function fit(w: Work, budget: number, lookup: ExerciseLookup, opts: { keepWarmups?: boolean; restLocked?: (x: Item) => boolean; room?: (x: Item, sets: number) => boolean; score?: (x: Item) => number; mainsBeforeCover?: boolean } = {}) {
  const free = (x: Item) => !opts.restLocked?.(x);
  const over = () => sessionSeconds({ exercises: w.items }, lookup) > budget;
  const wayOver = () => sessionSeconds({ exercises: w.items }, lookup) > budget + EXTRA_SLACK_SEC;
  const dropExtra = (kind: ExtraKind) => wayOver() && dropLast(w, (x) => x.extra === kind) && (w.lostExtra = true);
  const less = (x: Item) => ({ ...x, sets: x.sets - 1 });
  const lifts = () => lifting(w).length;
  const score = opts.score ?? (() => 0);
  const room = opts.room ?? ((x: Item) => !x.focus);
  /** One set less on the matching item with the most room (the latest on a tie). */
  const cut = (pred: (x: Item) => boolean) => trimBest(w, pred, less, score);
  /** Leave out the matching item with the most room beyond its own sets. */
  const drop = (pred: (x: Item) => boolean) => dropBest(w, pred, (x) => score(x) - x.sets);
  const lift = (x: Item) => !x.extra;
  const later = (x: Item, i: number) => lift(x) && i > firstLift(w) && (x.warmups ?? 0) > 0;
  const steps: (() => boolean)[] = [
    // 0. Shorter extras: cardio to 10 minutes, one warm-up drill.
    () =>
      trim(
        w,
        (x) => x.extra === 'cardio' && (x.durationSec ?? 0) > 600,
        (x) => ({ ...x, durationSec: 600 }),
      ),
    () => lifts() > 0 && w.items.filter((x) => x.extra === 'mobility').length > 1 && dropLast(w, (x) => x.extra === 'mobility'),
    // 1. Optional work its muscles can spare (not focus or cover work).
    () => drop((x) => lift(x) && x.optional && !x.focus && !x.cover && room(x, x.sets)),
    // 2. One ramp set (not two) before later lifts.
    () =>
      !opts.keepWarmups &&
      trim(
        w,
        (x, i) => later(x, i) && (x.warmups ?? 0) > 1,
        (x) => ({ ...x, warmups: 1 }),
      ),
    // 3. Sets its muscles can spare, down to 2 (other work, then focus work); 60 s rests on accessories.
    () => cut((x) => lift(x) && x.role !== 'main' && !x.focus && !x.cover && x.sets > 2 && room(x, 1)),
    () =>
      trim(
        w,
        (x) => x.role === 'accessory' && x.restSec > 60 && free(x),
        (x) => ({ ...x, restSec: 60 }),
      ),
    () => cut((x) => lift(x) && x.role !== 'main' && !!x.focus && x.sets > 2 && room(x, 1)),
    // 4. Exercises their muscles can spare (keep three).
    () => lifts() > 3 && drop((x) => lift(x) && x.role !== 'main' && !x.focus && !x.cover && room(x, x.sets)),
    () => lifts() > 3 && drop((x) => lift(x) && x.role !== 'main' && !x.cover && room(x, x.sets)),
    // 5. Shorter rests on the bigger lifts.
    () =>
      trim(
        w,
        (x) => x.role === 'secondary' && x.restSec > 120 && free(x),
        (x) => ({ ...x, restSec: 120 }),
      ),
    () =>
      trim(
        w,
        (x) => x.role === 'main' && x.restSec > 150 && free(x),
        (x) => ({ ...x, restSec: x.restSec >= 240 ? 180 : 150 }),
      ),
    // 6. On muscle-building plans, a fourth set of a main lift goes before a small muscle's only
    //    direct exercise (1.6). Then cover work, ramp sets before later lifts and the first
    //    lift's second ramp set.
    () => !!opts.mainsBeforeCover && w.items.some((x) => x.cover && !x.focus) && cut((x) => lift(x) && x.role === 'main' && !x.focus && x.sets > 3),
    () => lifts() > 2 && dropLast(w, (x) => !!x.cover && !x.focus),
    () =>
      !opts.keepWarmups &&
      trim(
        w,
        (x, i) => later(x, i),
        (x) => ({ ...x, warmups: 0 }),
      ),
    // 7. Now below the floors: sets (other work first, then focus), then exercises.
    () => cut((x) => lift(x) && x.role !== 'main' && !x.focus && x.sets > 2),
    () => cut((x) => lift(x) && x.role !== 'main' && x.sets > 2),
    () => lifts() > 3 && drop((x) => lift(x) && x.role !== 'main' && !x.focus),
    () => lifts() > 3 && drop((x) => lift(x) && x.role !== 'main'),
    // 8. Fewer warm-ups, then main lifts down to 2 sets.
    () =>
      trim(
        w,
        (x, i) => later(x, i),
        (x) => ({ ...x, warmups: 0 }),
      ),
    () =>
      trim(
        w,
        (x) => (x.warmups ?? 0) > 1,
        (x) => ({ ...x, warmups: 1 }),
      ),
    () => cut((x) => x.role === 'main' && x.sets > 2),
    // 9. Fewer exercises (keep two lifts), then the extras (only when clearly over).
    () => lifts() > 2 && drop((x) => lift(x) && x.role !== 'main'),
    () => dropExtra('conditioning'),
    () => dropExtra('cardio'),
    () => lifts() > 0 && dropExtra('mobility'),
  ];
  for (const step of steps) {
    while (over() && step()) {
      /* keep applying this step */
    }
    if (!over()) return;
  }
}

const firstLift = (w: Work) => w.items.findIndex((x) => !x.extra);

/** 1.7: the plan's session length from the estimates, as the plan screens show it ("45–60 min"). */
function minutesText(sessions: readonly PlanSession[], lookup: ExerciseLookup): string | null {
  const m = sessionMinutes({ sessions: [...sessions] }, lookup);
  return m.average ? estimateLabel({ minutes: m.average, low: m.low, high: m.high }) : null;
}

/** 1.7: the movement slot a locked exercise fills. */
function slotOfLocked(info: ExerciseInfo): SlotId {
  return homeSlot(info) ?? 'chest_press';
}

/** Drops the matching item with the highest score (the latest on a tie). */
function dropBest(w: Work, pred: (x: Item) => boolean, score: (x: Item) => number): boolean {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = w.items.length - 1; i >= 0; i--) {
    const x = w.items[i]!;
    if (x.locked || !pred(x)) continue;
    const sc = score(x);
    if (best < 0 || sc > bestScore) {
      best = i;
      bestScore = sc;
    }
  }
  if (best < 0) return false;
  const target = w.items[best]!;
  return dropLast(w, (x) => x === target);
}

/** Applies `fn` to the matching item with the highest score (the latest on a tie). */
function trimBest(w: Work, pred: (x: Item, i: number) => boolean, fn: (x: Item) => Item, score: (x: Item) => number): boolean {
  let best = -1;
  let bestScore = -Infinity;
  for (let i = w.items.length - 1; i >= 0; i--) {
    const x = w.items[i]!;
    if (!pred(x, i)) continue;
    const sc = score(x);
    if (best < 0 || sc > bestScore) {
      best = i;
      bestScore = sc;
    }
  }
  if (best < 0) return false;
  w.items[best] = fn(w.items[best]!);
  return true;
}

function dropLast(w: Work, pred: (x: Item) => boolean): boolean {
  for (let i = w.items.length - 1; i >= 0; i--)
    if (!w.items[i]!.locked && pred(w.items[i]!)) {
      const [x] = w.items.splice(i, 1);
      w.used.delete(x!.exerciseId);
      // Dropped lifts can come back if time allows later: required ones are tried first.
      if (!x!.extra && x!.role !== 'extra') {
        const back: BlueSlot = { slot: x!.slot as SlotId, role: x!.role, optional: true };
        if (x!.optional) w.spare.push(back);
        else w.spare.unshift(back);
      }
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

/** One weekly volume check: a muscle area, its target and its cap. */
interface Check {
  area: string;
  muscles: readonly MuscleId[];
  /** Upper chest: only incline pressing counts. */
  incline?: boolean;
  target: number;
  cap: number;
  /** How far spare time may take the area (between target and cap, by volume style). */
  fill: number;
  level: FocusLevel | null;
  /** Focus areas: the weekly sets the area had before its focus bonus (to share room fairly). */
  from?: number;
  /**
   * 1.6: what trimming for time may not take the area below. Minimums: their target, or what the
   * same answers without focus areas give when that is lower (time already limits it). Focus
   * areas: two sets a week above that plan (the least a focus must gain). Others: 0.
   */
  floor: number;
}

/** A note about an exercise the user avoids (for the reasons). */
interface AvoidNote {
  session: string;
  slot: string;
  /** The stand-in exercise (null = the slot was left out). */
  replacement: string | null;
}

export function generatePlan(input: GeneratorInput, lookup: ExerciseLookup): PlanDraft {
  const i: GeneratorInput = { ...input, daysPerWeek: clampDays(input.daysPerWeek), sessionMinutes: clampMinutes(input.sessionMinutes) };
  const focus = resolveFocus(i);
  const lowerFocus = focusBalance(focus) > 0;
  const { split, reason: splitReason } = chooseSplit(i);
  const specs = sessionsFor(split, i.daysPerWeek, i.scheduleMode, { lowerFocus })!;
  const strength = i.goal === 'strength' || i.goal === 'powerlifting';
  const style: VolumeStyle = i.volumeStyle ?? 'standard';
  const avoid: ReadonlySet<string> = i.avoid ?? EMPTY;
  const extras = i.extras ?? {};
  const T = volumeTargets(i.goal, i.level, style);
  const P: PrescriptionPrefs = i.prescription ?? {};
  const beginner = i.level === 'beginner';
  // 1.6 (TR-1, TR-3): the same answers without focus areas. Each focus area must gain on it and
  // never lose ground; other muscles keep what it gives them where they can; the reasons describe
  // the difference.
  const baseline = focus.size ? generatePlan({ ...input, focus: null, priorities: null, lagging: null }, lookup) : null;
  const baseVol = baseline ? weeklyVolume(baseline, lookup).muscles : null;
  const baseAreas = baseline ? new Map(weeklyAreaSets(baseline, lookup).map((x) => [x.area, x])) : null;
  /** In the baseline, per session: where each area's first direct exercise sits among the lifts (1 = first). */
  const baseFirst = new Map<string, Map<FocusArea, number>>();
  /** In the baseline, per area: sessions a week with direct work, and direct exercises a week. */
  const baseCount = new Map<FocusArea, { days: number; exercises: number }>();
  if (baseline) {
    const scale = baseline.scheduleMode === 'rotation' && baseline.cycle.length ? 7 / baseline.cycle.length : 1;
    for (const s of baseline.sessions) {
      const first = new Map<FocusArea, number>();
      s.exercises.filter((e) => !isLightWork(e, lookup)).forEach((e, n) => {
        for (const a of areasOfExercise(lookup(e.exerciseId))) if (!first.has(a)) first.set(a, n + 1);
      });
      baseFirst.set(s.key, first);
    }
    for (const a of FOCUS_AREAS) {
      let days = 0;
      let exercises = 0;
      for (const k of baseline.cycle) {
        const s = k ? baseline.sessions.find((x) => x.key === k) : null;
        if (!s || s.category === 'recovery') continue;
        const n = s.exercises.filter((e) => !isLightWork(e, lookup) && areasOfExercise(lookup(e.exerciseId)).includes(a)).length;
        if (n) days += scale;
        exercises += n * scale;
      }
      baseCount.set(a, { days, exercises });
    }
  }
  /** Exercises whose chosen effort was raised to the safety limit (named in the reasons). */
  const clampedRir = new Set<string>();
  /** Sets per exercise at most: the user's own number, else spread extra volume over more exercises rather than piling it on one. */
  const perExerciseMax = (role: Role) => (i.workingSets ? Math.max(2, Math.min(5, Math.round(i.workingSets))) : style === 'lvhe' ? (role === 'main' ? 3 : 2) : style === 'high' ? (beginner ? 4 : 5) : beginner ? 3 : 4);

  // Equipment: the place first, then the user's own kit; a gym "style" orders the choices.
  const user: EquipmentContext = { focus: i.equipment === 'gym' && i.style && i.style !== 'mixed' ? i.style : null, available: i.available ?? null, exclude: i.unavailableExercises ?? null };
  const ctx = contextForPlan(i.equipment, user);
  // Heavy main lifts for strength goals favour free weights when there's no other preference.
  const mainCtx: EquipmentContext = strength && i.equipment === 'gym' && !ctx.focus ? { ...ctx, focus: 'free_weights' } : ctx;

  // Unique sessions (a 4-day full-body plan repeats A and B; seven days repeat active recovery).
  const unique: SessionSpec[] = [];
  for (const s of specs) if (!unique.some((u) => u.kind === s.kind && u.variant === s.variant)) unique.push(s);
  const keyOf = (s: SessionSpec) => `${KIND_INFO[s.kind].group}${s.variant ? `-${s.variant.toLowerCase()}` : ''}`;
  const cycleKeys = specs.map(keyOf);
  const recoveryKey = keyOf(AR);

  // 0. Schedule first, so extra focus work can go on the day furthest from the area's other days.
  let cycle: (string | null)[];
  let scheduleReason: string;
  const hardIdx = specs.map((s, n) => (s.kind === 'active_recovery' ? -1 : n)).filter((n) => n >= 0);
  if (i.scheduleMode === 'rotation') {
    cycle = i.daysPerWeek === 7 ? [...cycleKeys] : rotationCycle(specs.length, i.daysPerWeek).map((x) => (x == null ? null : cycleKeys[x]!));
    const rests = cycle.filter((x) => !x).length;
    scheduleReason = rests
      ? `A ${cycle.length}-day rotation: ${cycle.filter(Boolean).length} sessions and ${rests} rest day${rests === 1 ? '' : 's'}, repeating whatever the weekday. Miss a day and the plan simply waits.`
      : `A ${cycle.length}-day rotation that repeats whatever the weekday. Miss a day and the plan simply waits.`;
  } else if (i.daysPerWeek === 7) {
    const days = pickWeekdays(hardIdx.length, { restDays: i.restDays });
    cycle = Array.from({ length: 7 }, () => recoveryKey);
    hardIdx.forEach((si, n) => (cycle[days[n]!] = cycleKeys[si]!));
    scheduleReason = 'Fixed weekdays: hard sessions keep their days and active-recovery days fill the rest, on your rest days where you chose them.';
  } else {
    const days = pickWeekdays(i.daysPerWeek, { preferred: i.weekdays, restDays: i.restDays });
    cycle = Array.from({ length: 7 }, () => null);
    days.slice(0, specs.length).forEach((d, n) => (cycle[d] = cycleKeys[n]!));
    scheduleReason = 'Fixed weekdays: each session keeps its day, with rest days between where possible.';
  }
  const positionsOf = (key: string) => cycle.map((k, n) => (k === key ? n : -1)).filter((n) => n >= 0);
  // Hard sessions a week (a rotation scaled to seven days): the workload budget is shared over them.
  const hardPerWeek = (cycle.filter((k) => k && k !== recoveryKey).length * 7) / (i.scheduleMode === 'rotation' && cycle.length ? cycle.length : 7);
  const B = workloadBudget({ level: i.level, sessionMinutes: i.sessionMinutes, volumeStyle: style, hardDays: hardPerWeek });
  // A focus muscle may take a little more in one session: a set more for a priority, two for extra emphasis.
  const muscleCap = (m: MuscleId) => B.muscleSetsPerSession + Math.max(0, ...[...focus].filter(([a]) => FOCUS_AREA_INFO[a].muscles.includes(m)).map(([, l]) => (l === 'emphasis' ? 2 : 1)));

  // Exercise choice: the slot's best fit for the equipment, never an avoided exercise, varying
  // A/B/C sessions. When every choice is avoided, a related slot stands in (or the slot is dropped).
  // Beginners get pulldowns, assisted or lowering-only versions instead of strict pull-ups and dips.
  const usedBySlot = new Map<string, Set<string>>();
  const avoidedHits = new Set<string>();
  const avoidNotes: AvoidNote[] = [];
  /** Slots nothing in the user's equipment can fill, and what stood in (1.6, TR-6). */
  const standInNotes: AvoidNote[] = [];
  const steppedDown = new Set<string>();
  /** Hard bodyweight lifts a beginner's choices left out (named in the reasons when one would have been used). */
  const heldBack = new Set<string>();
  const forLevel = (cands: string[], used: ReadonlySet<string>): string[] => {
    if (!beginner) return cands;
    const easy = cands.filter((id) => !hardForBeginners(lookup(id)));
    if (easy.some((id) => !used.has(id))) return easy;
    const out: string[] = [...easy];
    for (const id of cands) {
      if (!hardForBeginners(lookup(id))) continue;
      const down = BEGINNER_STEP_DOWN[id];
      if (down && lookup(down) && !avoid.has(down) && !out.includes(down)) {
        out.push(down);
        steppedDown.add(id);
      }
    }
    return out;
  };
  // 1.7: candidates are scored (selection.ts): the plan being rebuilt, stars, history, long-length
  // work, stable setups for isolation, variety across the week and lower-back fatigue next to
  // leg days. The winning reasons become the exercise's "Why this exercise?" lines.
  const selPrefs = { favorites: i.favorites ?? null, history: i.history ?? null, hypertrophy: i.goal === 'hypertrophy', beginner, rotateStalled: !!i.newBlock };
  const keepBySession = new Map<string, Map<string, string>>(Object.entries(i.keep ?? {}).map(([name, list]) => [name, new Map(list.map((x) => [x.exerciseId, x.slot]))]));
  // A workout keeps the exercises of the workout with its name; else of the ones with its name
  // apart from the variant ("Upper" from "Upper A" and "Upper B"); else of the whole plan (a new
  // split: Push, Pull and Legs keep what Upper and Lower used).
  const plainName = (n: string) => n.replace(/\s+[A-Z]$/, '').trim().toLowerCase();
  const merged = (list: Map<string, string>[]) => (list.length ? new Map(list.flatMap((m) => [...m])) : null);
  const keptCache = new Map<string, Map<string, string> | null>();
  const keptFor = (name: string): Map<string, string> | null => {
    if (!keepBySession.size) return null;
    if (!keptCache.has(name))
      keptCache.set(
        name,
        keepBySession.get(name) ?? merged([...keepBySession].filter(([n]) => plainName(n) === plainName(name)).map(([, m]) => m)) ?? merged([...keepBySession.values()]),
      );
    return keptCache.get(name)!;
  };
  const heavyLegKeys = new Set(specs.filter((sp) => sp.kind === 'lower' || sp.kind === 'legs' || sp.kind === 'full_body').map((sp) => keyOf(sp)));
  const backNear = (w: Pick<Work, 'positions' | 'key'>) =>
    !heavyLegKeys.has(w.key) && w.positions.some((p) => [p - 1, p + 1].some((q) => heavyLegKeys.has(cycle[(q + cycle.length) % cycle.length] ?? '')));
  /** The reasons each picked exercise won, by session key and exercise. */
  const pickWhy = new Map<string, string[]>();
  const pick = (list: readonly string[], used: ReadonlySet<string>, slot: string, variety: ReadonlySet<string>, w?: Work | null, role?: LiftRole, prefs: typeof selPrefs = selPrefs): string | null => {
    const cands = list.filter((id) => !used.has(id));
    if (!cands.length) return null;
    const g = getSlot(slot);
    const ranked = rankExercises(
      cands,
      {
        slot,
        role: role ?? (g?.compound ? 'secondary' : 'accessory'),
        muscles: g?.primary ?? [],
        isolation: !g?.compound,
        kept: w ? keptFor(sessionName(w)) : null,
        usedThisWeek: variety,
        backLoadedNextTo: w ? backNear(w) : false,
        fresh: !i.keep,
        inSession: w ? w.items.filter((x) => !x.extra).map((x) => ({ id: x.exerciseId, slot: x.slot })) : [...used].map((id) => ({ id })),
      },
      prefs,
      lookup,
    );
    const top = ranked[0]!;
    if (w) pickWhy.set(`${w.key}|${top.id}`, top.reasons);
    return top.id;
  };
  const choose = (slot: SlotId, used: ReadonlySet<string>, c: EquipmentContext, opts: { variety?: boolean; preferred?: readonly string[]; fits?: (id: string) => boolean; w?: Work | null; role?: LiftRole } = {}): string | null => {
    const variety = opts.variety === false ? EMPTY : (usedBySlot.get(slot) ?? EMPTY);
    const fitted = (list: string[]) => (opts.fits ? list.filter(opts.fits) : list);
    const fitting = (list: string[]) => forLevel(fitted(list), used);
    if (avoid.size) {
      const natural = pick(fitting(slotCandidates(slot, c, lookup, { preferred: opts.preferred })), used, slot, variety);
      if (natural && avoid.has(natural)) avoidedHits.add(natural);
    }
    const list = slotCandidates(slot, c, lookup, { preferred: opts.preferred, exclude: avoid });
    if (beginner) {
      // The pick a non-beginner would get: a strict pull-up or dip held back is named in the reasons.
      const natural = pick(fitted(list), used, slot, variety, null, opts.role, { ...selPrefs, beginner: false });
      if (natural && hardForBeginners(lookup(natural))) heldBack.add(natural);
    }
    return pick(fitting(list), used, slot, variety, opts.w, opts.role);
  };
  /**
   * Whether an exercise keeps a session within its exercises-per-muscle limit (upper-chest
   * pressing counts as chest; glutes, upper back and other co-movers are not limited).
   */
  const movementsOf = (w: Pick<Work, 'items'>, m: MuscleId) => w.items.filter((x) => !x.extra && (lookup(x.exerciseId)?.primary ?? []).includes(m)).length;
  /**
   * Exercises one muscle may have in a session. 1.6: smaller muscles (delts, arms, calves) two,
   * unless they are a focus area; a third lateral raise adds little that a set more wouldn't.
   */
  const SMALL_MUSCLES: ReadonlySet<MuscleId> = new Set(['front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'calves']);
  const focusMuscle = (m: MuscleId) => [...focus.keys()].some((a) => FOCUS_AREA_INFO[a].muscles.includes(m));
  const movementLimit = (m: MuscleId) => (SMALL_MUSCLES.has(m) && !focusMuscle(m) ? Math.min(2, B.movementsPerMuscle) : B.movementsPerMuscle);
  const fitsSession = (w: Pick<Work, 'items'>) => (id: string) => (lookup(id)?.primary ?? []).every((m) => REDUNDANCY_EXEMPT.has(m) || movementsOf(w, m) < movementLimit(m));
  /** Whether a slot's own muscles still have room in a session (else the slot is left out, not filled with an odd stand-in). */
  const slotFits = (w: Pick<Work, 'items'>, slot: SlotId) => {
    const own = getSlot(slot)?.primary ?? [];
    // 1.7: a slot that only trains a co-mover (a hip thrust for the glutes) is left out once two
    // exercises in the session already train it as a main muscle (a hinge and a split squat):
    // a third adds fatigue, not a new stimulus. A glute focus lifts the limit.
    const target = own[0];
    if (target && own.every((m) => REDUNDANCY_EXEMPT.has(m)) && movementsOf(w, target) >= (focusMuscle(target) ? B.movementsPerMuscle : 2)) return false;
    return own.every((m) => REDUNDANCY_EXEMPT.has(m) || movementsOf(w, m) < movementLimit(m));
  };
  const remember = (slot: string, id: string) => usedBySlot.set(slot, new Set([...(usedBySlot.get(slot) ?? []), id]));

  const makeItem = (slot: SlotId, role: LiftRole, optional: boolean, level: FocusLevel | null, exerciseId: string): Item => {
    const info = lookup(exerciseId);
    const timed = isTimedInfo(info);
    // Compound or isolation by the movement it fills (a face pull fills a rear-delt slot).
    const compound = !!getSlot(slot)?.compound;
    const customReps = compound ? P.compoundReps : P.isolationReps;
    const rx = prescribe(i.goal, i.level, role, slot, P.compoundReps ? null : i.repRange);
    let sets = baseSets(i.goal, i.level, role, i.workingSets);
    if (level && role === 'accessory' && !i.workingSets) sets = Math.min(perExerciseMax(role), sets + 1);
    let rir = rx.rir;
    if (style === 'lvhe') {
      // Low volume: two hard sets per exercise (three on an advanced lifter's main lift).
      if (!i.workingSets) sets = role === 'main' && i.level === 'advanced' ? 3 : 2;
      rir = lvheRir(info, role, compound, i.level);
    }
    const customRir = compound ? P.compoundRir : P.isolationRir;
    if (customRir != null) rir = Math.max(0, Math.min(5, Math.round(customRir)));
    // Beginners' automatic effort: compounds at least 2 reps in reserve, isolation at least 1.
    else if (i.level === 'beginner') rir = Math.max(rir, compound ? 2 : 1);
    const floor = rirFloor(info, i.level);
    if (rir < floor) {
      if (customRir != null) clampedRir.add(exerciseId);
      rir = floor;
    }
    // Reps-only body-weight work gets its own range (1.6, TR-8): load can't be added in small steps.
    const [repMin, repMax] = customReps ? [customReps[0], customReps[1]] : info?.metric === 'reps_only' ? repsOnlyRange(info, i.goal, role, rx) : [rx.repMin, rx.repMax];
    const restSec = (compound ? P.compoundRestSec : P.isolationRestSec) ?? rx.restSec;
    const lastSetRir = P.lastSetHarder && !timed && sets > 1 && rir - 1 >= floor ? rir - 1 : null;
    return {
      slot,
      exerciseId,
      sets,
      repMin: timed ? null : repMin,
      repMax: timed ? null : repMax,
      rir: timed ? null : rir,
      ...(lastSetRir != null ? { lastSetRir } : null),
      restSec,
      durationSec: timed ? 45 : null,
      warmups: 0,
      progression: defaultProgression(info, { goal: i.goal, level: i.level, role }),
      role,
      optional,
      focus: level,
      extra: null,
    };
  };

  const makeExtra = (kind: ExtraKind, exerciseId: string, opts: { minutes?: number } = {}): Item => {
    const info = lookup(exerciseId);
    const timed = isTimedInfo(info);
    const base = { exerciseId, role: 'extra' as const, optional: false, focus: null, extra: kind, warmups: 0, rir: null };
    switch (kind) {
      case 'cardio':
        return { ...base, slot: 'cardio', sets: 1, repMin: null, repMax: null, restSec: 0, durationSec: (opts.minutes ?? 15) * 60, notes: 'Easy to moderate pace: you can still talk in short sentences.' };
      case 'conditioning':
        return timed
          ? { ...base, slot: 'conditioning', sets: 1, repMin: null, repMax: null, restSec: 0, durationSec: 480, notes: 'Intervals: 20 s hard, 40 s easy, for 8 minutes.' }
          : { ...base, slot: 'conditioning', sets: 4, repMin: 8, repMax: 12, restSec: 45, durationSec: null, notes: 'Fast but controlled reps; rest 45 s between rounds.' };
      case 'mobility':
        return timed
          ? { ...base, slot: 'mobility', sets: 1, repMin: null, repMax: null, restSec: 15, durationSec: 45, notes: null }
          : { ...base, slot: 'mobility', sets: 1, repMin: 6, repMax: 10, restSec: 15, durationSec: null, notes: 'Slow and controlled, each side.' };
      default:
        return { ...base, slot: 'stretch', sets: 2, repMin: null, repMax: null, restSec: 15, durationSec: timed ? 30 : null, notes: 'Hold gently, each side. Breathe out into the stretch.' };
    }
  };

  const sessionName = (w: Work) => `${KIND_INFO[w.spec.kind].name}${w.spec.variant ? ` ${w.spec.variant}` : ''}`;

  /**
   * Adds an exercise for a slot (or a stand-in when the user avoids every choice). Nothing is
   * added when the session already has enough exercises for the muscles it trains.
   */
  const add = (w: Work, bs: BlueSlot, level: FocusLevel | null): Item | null => {
    const c = bs.role === 'main' ? mainCtx : ctx;
    const variety = !(strength && bs.role === 'main');
    if (!slotFits(w, bs.slot)) return null;
    const fits = fitsSession(w);
    let slot = bs.slot;
    let id = choose(slot, w.used, c, { variety, fits, w, role: bs.role });
    if (!id && avoid.size && slotCandidates(slot, c, lookup).some((x) => !w.used.has(x) && fits(x))) {
      // Every fitting exercise is one the user avoids.
      if (!bs.optional)
        for (const alt of SLOT_ALTERNATES[slot] ?? []) {
          id = choose(alt, w.used, c, { variety, fits, w, role: bs.role });
          if (id) {
            slot = alt;
            break;
          }
        }
      avoidNotes.push({ session: sessionName(w), slot: bs.slot, replacement: id });
    }
    let role = bs.role;
    if (!id && !bs.optional && STAND_INS[slot] && !slotCandidates(slot, c, lookup).length) {
      // 1.6 (TR-6): nothing in the user's equipment does this movement (no pull-up bar, band or
      // pulldown for a vertical pull). A related slot stands in, and the reasons say so.
      for (const alt of STAND_INS[slot]!) {
        id = choose(alt, w.used, c, { variety, fits, w, role: bs.role });
        if (id) {
          slot = alt;
          // A pullover is isolation work: it never takes a main lift's heavy rep range.
          if (role === 'main' && !getSlot(alt)?.compound) role = 'secondary';
          break;
        }
      }
      standInNotes.push({ session: sessionName(w), slot: bs.slot, replacement: id });
    }
    if (!id) return null;
    w.used.add(id);
    remember(slot, id);
    const item = makeItem(slot, role, !!bs.optional, level, id);
    w.items.push(item);
    return item;
  };

  /** The strongest focus level among the areas a slot trains. */
  const focusOfSlot = (slot: string): FocusLevel | null => areasOfSlot(slot).reduce<FocusLevel | null>((l, a) => stronger(l, focus.get(a) ?? null), null);
  // 1.6 (TR-4): an exercise is focus work only for the muscles it trains itself (a chest dip in
  // the dip slot is chest work, not triceps work because the slot lists both).
  const focusOfItem = (x: Item): FocusLevel | null => (x.extra ? null : areasOfExercise(lookup(x.exerciseId)).reduce<FocusLevel | null>((l, a) => stronger(l, focus.get(a) ?? null), null));
  const trainsArea = (x: Item, a: FocusArea) => !x.extra && areasOfExercise(lookup(x.exerciseId)).includes(a);

  /** Slots for a focus day: the chosen areas (emphasis first), topped up to a full session. */
  const focusDay = (): { slots: BlueSlot[]; areas: FocusArea[] } => {
    const chosen = [...focus.entries()].sort((p, q) => LEVEL_RANK[p[1]] - LEVEL_RANK[q[1]]).map(([a]) => a);
    const areas = chosen.slice(0, 4);
    const fill = chosen.length ? 3 : 4;
    for (const a of lowerFocus ? DEFAULT_FOCUS_LOWER : DEFAULT_FOCUS_UPPER) if (areas.length < fill && !areas.includes(a)) areas.push(a);
    const slots: SlotId[] = [];
    for (const a of areas) for (const s of FOCUS_DAY_SLOTS[a]) if (slots.length < 7 && (slots.filter((x) => x === s).length < FOCUS_DAY_SLOTS[a].filter((x) => x === s).length)) slots.push(s);
    const compound = slots.filter((s) => getSlot(s)!.compound);
    const iso = slots.filter((s) => !getSlot(s)!.compound);
    const out = [...compound.map((s, n) => b(s, n === 0 ? 'main' : 'secondary')), ...iso.map((s) => b(s, 'accessory'))];
    return { slots: out, areas };
  };

  // 1. Sessions from blueprints, focus work added where it fits, exercises picked per slot.
  const works: Work[] = unique.map((spec) => {
    const key = keyOf(spec);
    const w: Work = { spec, key, items: [], spare: [], used: new Set(), recovery: spec.kind === 'active_recovery', positions: positionsOf(key) };
    if (w.recovery) {
      // A light day: an easy walk or ride, two mobility drills and two stretches. No hard sets.
      const walk = choose('cardio', w.used, ctx, { preferred: RECOVERY_CARDIO, variety: false });
      if (walk) {
        w.used.add(walk);
        w.items.push(makeExtra('cardio', walk, { minutes: 20 }));
        w.items[w.items.length - 1]!.notes = 'Easy pace: you should feel better at the end than at the start.';
      }
      for (const [kind, preferred] of [
        ['mobility', RECOVERY_MOBILITY],
        ['mobility', RECOVERY_MOBILITY],
        ['stretch', RECOVERY_STRETCH],
        ['stretch', RECOVERY_STRETCH],
      ] as const) {
        const id = choose(kind, w.used, ctx, { preferred, variety: false });
        if (!id) continue;
        w.used.add(id);
        w.items.push(makeExtra(kind, id));
      }
      return w;
    }
    let bp: BlueSlot[];
    if (spec.kind === 'focus') {
      const fd = focusDay();
      bp = fd.slots;
      w.focusAreas = fd.areas;
    } else {
      const set = BLUEPRINTS[spec.kind as keyof typeof BLUEPRINTS];
      const which = spec.blueprint ?? spec.variant;
      bp = which ? (set[which] ?? set.A) : (set.one ?? set.A);
    }
    for (const bs of bp) {
      const level = focusOfSlot(bs.slot);
      if (bs.optional && !level) w.spare.push(bs);
      else add(w, bs, level);
    }
    // Focus areas this session hosts but has no direct exercise for: add one.
    if (spec.kind !== 'focus')
      for (const [a, level] of focus) {
        if (!HOSTS[a].native.includes(spec.kind) || w.items.some((x) => trainsArea(x, a))) continue;
        // Upper chest: incline instead of flat pressing rather than a second press.
        const flat = a === 'upper_chest' && !strength ? w.items.findIndex((x) => x.slot === 'chest_press') : -1;
        if (flat >= 0) {
          const old = w.items[flat]!;
          const id = choose('upper_chest_press', w.used, old.role === 'main' ? mainCtx : ctx, { w, role: old.role as LiftRole });
          if (id) {
            w.used.delete(old.exerciseId);
            w.used.add(id);
            remember('upper_chest_press', id);
            w.items[flat] = makeItem('upper_chest_press', old.role as LiftRole, old.optional, stronger(level, old.focus), id);
            continue;
          }
        }
        const slot = ADD_SLOT[a];
        add(w, b(slot, getSlot(slot)!.compound ? 'secondary' : 'accessory', true), level);
      }
    return w;
  });
  const hard = works.filter((w) => !w.recovery);

  // 1b. Extra emphasis: one more session a week for the area where the split has room, on the
  //     day furthest from the sessions that already train it.
  const extraDays = new Map<FocusArea, string>();
  const L = cycle.length;
  const gap = (p: number, q: number) => Math.min(Math.abs(p - q), L - Math.abs(p - q));
  for (const [a, level] of focus) {
    if (level !== 'emphasis') continue;
    const has = (w: Work) => w.items.some((x) => trainsArea(x, a));
    const native = hard.filter(has).flatMap((w) => w.positions);
    const cands = hard.filter((w) => !has(w) && HOSTS[a].extra.includes(w.spec.kind));
    let best: Work | null = null;
    let bestGap = -1;
    for (const w of cands) {
      const g = native.length ? Math.min(...w.positions.flatMap((p) => native.map((q) => gap(p, q)))) : L;
      if (g > bestGap) {
        best = w;
        bestGap = g;
      }
    }
    // Big muscles need about 48 hours; small ones (delts, arms, calves, core) recover sooner.
    const small = ['side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'traps', 'calves', 'abs', 'obliques'].includes(a);
    if (!best || (bestGap < 2 && !small)) continue;
    const slot = ADD_SLOT[a];
    const item = add(best, b(slot, getSlot(slot)!.compound ? 'secondary' : 'accessory', true), 'emphasis');
    if (item) {
      item.bonus = true;
      extraDays.set(a, sessionName(best));
    }
  }

  // 1c. Exercises the user locked (1.7). Each stays in the plan: where it already is, in the
  //     workout the user named, or in the session that trains its muscles, in place of the
  //     unlocked exercise for the same movement (keeping that one's role and sets). Locked items
  //     are never dropped by the trims below, though their sets may still change.
  const lockNotes: string[] = [];
  const lockedPlaced: { name: string; session: string }[] = [];
  for (const lk of i.locked ?? []) {
    const info = lookup(lk.exerciseId);
    if (!info) continue;
    if (avoid.has(info.id)) {
      lockNotes.push(`${info.name} is locked but also on your avoid list, so it was left out.`);
      continue;
    }
    if (!allowedIn(info.id, ctx, lookup)) {
      lockNotes.push(`${info.name} is locked but needs equipment this plan doesn't use, so it was left out.`);
      continue;
    }
    const want = lk.session?.trim().toLowerCase();
    const named = want ? hard.filter((w) => sessionName(w).toLowerCase() === want || KIND_INFO[w.spec.kind].name.toLowerCase() === want) : [];
    const pool = named.length ? named : hard;
    const there = pool.filter((w) => w.items.some((x) => x.exerciseId === info.id));
    if (there.length) {
      for (const w of there)
        for (const x of w.items)
          if (x.exerciseId === info.id) {
            x.locked = true;
            pickWhy.set(`${w.key}|${info.id}`, ['Locked by you.', ...(pickWhy.get(`${w.key}|${info.id}`) ?? [])]);
          }
      lockedPlaced.push({ name: info.name, session: sessionName(there[0]!) });
      continue;
    }
    const slot = slotOfLocked(info);
    const areas = areasOfExercise(info);
    const host =
      // The named workout; else one that already has this movement; else one that trains the area.
      named[0] ??
      pool.find((w) => w.items.some((x) => x.slot === slot && !x.locked && !x.extra)) ??
      pool.find((w) => areas.some((a) => HOSTS[a].native.includes(w.spec.kind))) ??
      pool.find((w) => areas.some((a) => HOSTS[a].extra.includes(w.spec.kind))) ??
      pool[0];
    if (!host) continue;
    const at = host.items.findIndex((x) => x.slot === slot && !x.locked && !x.extra);
    const old = at >= 0 ? host.items[at]! : null;
    const role: LiftRole = old ? (old.role as LiftRole) : getSlot(slot)?.compound ? 'secondary' : 'accessory';
    const item = makeItem(slot, role, false, old?.focus ?? null, info.id);
    item.locked = true;
    if (old) {
      item.sets = old.sets;
      host.used.delete(old.exerciseId);
      host.items[at] = item;
    } else host.items.push(item);
    host.used.add(info.id);
    remember(slot, info.id);
    pickWhy.set(`${host.key}|${info.id}`, ['Locked by you.']);
    lockedPlaced.push({ name: info.name, session: sessionName(host) });
  }

  // 2. Order (1.6, TR-1 and TR-4). Main lifts first; a loaded focus compound may lead instead
  //    (upper chest → incline press first). Then focus work, extra emphasis before priority and
  //    compounds before isolation, ahead of the other secondary lifts; then the rest. One rule
  //    overrides the order: an isolation exercise never comes before a compound that still needs
  //    that muscle (triceps work after the presses, curls after the pulldowns, lateral raises after
  //    an overhead press). Such a compound is brought forward instead, so focus work stays early.
  //    Strength plans keep their main lifts first.
  const comp = (x: Item) => !!getSlot(x.slot)?.compound;
  /** A loaded lift: body-weight and reps-only movements never lead ahead of a loaded press. */
  const loadedLift = (x: Item) => {
    const info = lookup(x.exerciseId);
    return !!info && info.equipment !== 'bodyweight' && info.equipment !== 'suspension' && info.metric === 'weight_reps';
  };
  const musclesOf = (x: Item) => {
    const info = lookup(x.exerciseId);
    return info ? [...info.primary, ...info.secondary].filter((m) => !REDUNDANCY_EXEMPT.has(m)) : [];
  };
  /**
   * Whether compound `c` uses a muscle isolation `x` trains (so `x` waits until after it). That
   * includes a muscle the compound needs to hold steady: calf raises wait for squats and lunges,
   * grip work for pulls and hinges, ab work for squats and hinges.
   */
  const needs = (c: Item, x: Item) => {
    if (!comp(c) || comp(x)) return false;
    const target = lookup(x.exerciseId)?.primary ?? [];
    const pattern = lookup(c.exerciseId)?.pattern;
    return target.some((m) => (!REDUNDANCY_EXEMPT.has(m) && musclesOf(c).includes(m)) || (!!pattern && !!HOLDS[m]?.includes(pattern)));
  };
  const arrange = (w: Work) => {
    const bonus = lifting(w).filter((x) => x.bonus);
    const lifts = lifting(w)
      .filter((x) => !x.bonus)
      .map((x) => ({ ...x, focus: focusOfItem(x) }));
    if (!strength && w.spec.kind !== 'focus') {
      const rank = (x: Item) => [x.focus ? LEVEL_RANK[x.focus] : 9, trainsArea(x, 'upper_chest') && focus.has('upper_chest') ? 0 : 1, x.role === 'main' ? 0 : x.role === 'secondary' ? 1 : 2];
      const anyLoadedMain = lifts.some((y) => y.role === 'main' && loadedLift(y));
      const cands = lifts
        .map((x, n) => ({ x, n }))
        .filter(({ x }) => x.focus && comp(x) && (loadedLift(x) || !anyLoadedMain))
        .sort((p, q) => {
          const a = rank(p.x);
          const c = rank(q.x);
          return a[0]! - c[0]! || a[1]! - c[1]! || a[2]! - c[2]! || p.n - q.n;
        });
      const lead = cands[0];
      if (lead && lead.n !== 0) {
        if (lead.x.role !== 'main') {
          const group = getSlot(lead.x.slot)?.group;
          const same = lifts.findIndex((y) => y.role === 'main' && getSlot(y.slot)?.group === group);
          if (same >= 0) lifts[same] = { ...makeItem(lifts[same]!.slot as SlotId, 'secondary', lifts[same]!.optional, lifts[same]!.focus, lifts[same]!.exerciseId), cover: lifts[same]!.cover, locked: lifts[same]!.locked };
          lifts[lead.n] = { ...makeItem(lead.x.slot as SlotId, 'main', lead.x.optional, lead.x.focus, lead.x.exerciseId), cover: lead.x.cover, locked: lead.x.locked };
        }
        const [l] = lifts.splice(lead.n, 1);
        lifts.unshift(l!);
      }
    }
    const mains = lifts.filter((x) => x.role === 'main');
    const rest = lifts.filter((x) => x.role !== 'main');
    const plain = rest.filter((x) => !x.focus);
    const rankOf = (x: Item) => (x.focus === 'emphasis' ? 0 : 2) + (comp(x) ? 0 : 1);
    const focused = rest.filter((x) => x.focus).sort((p, q) => rankOf(p) - rankOf(q));
    const ordered: Item[] = [...mains];
    const pending = [...focused, ...plain.filter((x) => x.role === 'secondary'), ...plain.filter((x) => x.role !== 'secondary')];
    const place = (x: Item) => {
      const at = pending.indexOf(x);
      if (at < 0) return;
      pending.splice(at, 1);
      // Compounds that still need this muscle go first.
      for (const c of pending.filter((y) => needs(y, x))) place(c);
      ordered.push(x);
    };
    // Focus work in turn. An area's first exercise must not come later than in the plan without
    // focus areas, so the one due soonest goes first (then extra emphasis before priority,
    // compounds before isolation, and whatever needs the fewest compounds brought forward).
    const due = baseFirst.get(w.key);
    const deadline = (x: Item) =>
      Math.min(Infinity, ...areasOfExercise(lookup(x.exerciseId)).filter((a) => focus.has(a) && !ordered.some((y) => trainsArea(y, a))).map((a) => due?.get(a) ?? Infinity));
    const cost = (x: Item) => pending.filter((y) => y !== x && needs(y, x)).length;
    for (let next = pending.filter((x) => x.focus); next.length; next = pending.filter((x) => x.focus)) {
      const pick = next.map((x, n) => ({ x, n, d: deadline(x), r: rankOf(x), c: cost(x) })).sort((p, q) => p.d - q.d || p.r - q.r || p.c - q.c || p.n - q.n)[0]!;
      place(pick.x);
    }
    while (pending.length) place(pending[0]!);
    // Extra emphasis on a day that doesn't usually train the area stays last, after its compounds too.
    w.items = [...w.items.filter((x) => x.extra === 'mobility'), ...ordered, ...bonus, ...w.items.filter((x) => x.extra && x.extra !== 'mobility')];
  };
  for (const w of hard) arrange(w);

  // 3. Weekly volume: raise areas below their target, trim above their cap, all within the
  //    workload budget (sets per session and per week, exercises per session, sets per muscle in
  //    a session). Focus areas that find no room take a set from work that is above its target.
  const volume = () => {
    const muscles: Partial<Record<MuscleId, number>> = {};
    for (const k of cycle) {
      const w = k ? works.find((x) => x.key === k) : null;
      if (!w || w.recovery) continue;
      const vol = weeklyVolume({ cycle: [k], scheduleMode: 'calendar', sessions: [{ key: k!, exercises: w.items }] }, lookup).muscles;
      for (const [m, n] of Object.entries(vol) as [MuscleId, number][]) muscles[m] = (muscles[m] ?? 0) + n;
    }
    const scale = i.scheduleMode === 'rotation' && cycle.length ? 7 / cycle.length : 1;
    if (scale !== 1) for (const m of Object.keys(muscles) as MuscleId[]) muscles[m] = muscles[m]! * scale;
    return muscles;
  };
  const occurrences = (w: Work) => (i.scheduleMode === 'rotation' && cycle.length ? (w.positions.length * 7) / cycle.length : w.positions.length);
  const inclineSets = () => hard.reduce((n, w) => n + w.items.filter((x) => trainsArea(x, 'upper_chest')).reduce((m, x) => m + x.sets, 0) * occurrences(w), 0);
  const primaryOf = (x: Item) => (x.extra ? [] : (lookup(x.exerciseId)?.primary ?? []));
  const direct = (w: Work, m: MuscleId) => w.items.reduce((n, x) => n + (primaryOf(x).includes(m) ? x.sets : 0), 0);
  const total = (w: Work) => lifting(w).reduce((n, x) => n + x.sets, 0);
  const weekTotal = () => hard.reduce((n, w) => n + total(w) * occurrences(w), 0);
  const maxSets = (x: Item) => perExerciseMax(x.role);
  // Two sets is the least an exercise gets: below that, leaving the exercise out is the better trade.
  const setFloor = 2;
  /** Room for one more set of `x` in session `w`: session, muscle and weekly budgets. */
  const roomFor = (w: Work, x: Item) => total(w) < B.sessionSets && weekTotal() + occurrences(w) <= B.weeklySets && primaryOf(x).every((m) => direct(w, m) < muscleCap(m));

  const checks: Check[] = [];
  const levelTarget = (l: FocusLevel) => (l === 'emphasis' ? T.emphasis : T.priority);
  // Where spare time may take an area: standard volume about a third of the way into the usual
  // range (focus areas to their target), higher volume up to the cap, low volume only its target.
  const fillLevel = (target: number, cap: number, level: FocusLevel | null, minor = false) =>
    style === 'lvhe' ? target : style === 'high' ? cap : level ? target : Math.max(target, minor ? T.minor : Math.round(T.lo + (T.hi - T.lo) * 0.3));
  // Upper chest is part of the chest: its incline work aims at about half a focus area's sets.
  // When the chest is a focus too, the chest's own target already covers it (counted once): the
  // upper-chest choice then changes which presses are used and their order, not the total.
  // A focus area aims above what it starts with (priority about 3 sets a week more, extra emphasis
  // about 6), at least its level's target and never past its cap.
  const start = volume();
  const FOCUS_BONUS: Record<FocusLevel, number> = { priority: 3, emphasis: 6 };
  /** What the plan without focus areas gives an area (null for that plan itself). */
  const before = (incline: boolean, muscles: readonly MuscleId[]) => (!baseVol ? null : incline ? (baseAreas?.get('upper_chest')?.direct ?? 0) : Math.max(0, ...muscles.map((x) => baseVol[x] ?? 0)));
  for (const [a, l] of focus) {
    if (a === 'upper_chest' && focus.has('chest')) continue;
    const t = levelTarget(l);
    const incline = a === 'upper_chest';
    const muscles = FOCUS_AREA_INFO[a].muscles;
    const now = incline ? inclineSets() : Math.max(0, ...muscles.map((x) => start[x] ?? 0));
    const was = before(incline, muscles) ?? now;
    const base = incline ? Math.ceil(t.target / 2) : t.target;
    // 1.6: measured from the plan without focus areas (not from this plan's first draft, which
    // already holds the focus exercises), so extra emphasis aims higher than priority.
    const target = Math.min(t.cap, Math.max(base, Math.ceil(was + (incline ? Math.ceil(FOCUS_BONUS[l] / 2) : FOCUS_BONUS[l]))));
    checks.push({ area: a, muscles, incline, target, cap: t.cap, fill: target, level: l, from: now, floor: Math.min(target, was + FOCUS_GAIN) });
  }
  // Minimums. 1.6: front and rear delts and calves joined the list (they are major areas in the
  // volume breakdown); like the arms they get a smaller minimum, as compound lifts train them too.
  const majors: [string, MuscleId[], number, boolean][] = [
    ['chest', ['chest'], T.lo, false],
    ['back', ['lats', 'upper_back'], T.lo, false],
    ['quads', ['quads'], T.lo, false],
    ['hamstrings', ['hamstrings'], T.lo, false],
    ['front_delts', ['front_delts'], T.minor, true],
    ['side_delts', ['side_delts'], T.minor, true],
    ['rear_delts', ['rear_delts'], T.minor, true],
    ['biceps', ['biceps'], T.minor, true],
    ['triceps', ['triceps'], T.minor, true],
    ['glutes', ['glutes'], T.minor, true],
    ['calves', ['calves'], T.minor, true],
  ];
  for (const [area, muscles, target, minor] of majors)
    if (!checks.some((c) => !c.incline && c.muscles.some((m) => muscles.includes(m))))
      checks.push({ area, muscles, target, cap: T.hi, fill: fillLevel(target, T.hi, null, minor), level: null, floor: Math.min(target, before(false, muscles) ?? target) });
  // Everything else is only capped; core work (trained alongside everything) stays at the low end.
  const core = (a: FocusArea) => FOCUS_AREA_INFO[a].group === 'Core';
  for (const a of FOCUS_AREAS)
    if (a !== 'upper_chest' && !checks.some((c) => !c.incline && c.muscles.some((m) => FOCUS_AREA_INFO[a].muscles.includes(m)))) {
      const cap = core(a) ? T.lo : T.hi;
      checks.push({ area: a, muscles: FOCUS_AREA_INFO[a].muscles, target: 0, cap, fill: fillLevel(0, cap, null, true), level: null, floor: 0 });
    }
  // A focus cap also lifts the cap of any check sharing its muscles (lats emphasis vs "back").
  for (const c of checks) for (const f of checks) if (f.level && !f.incline && f.muscles.some((m) => c.muscles.includes(m))) c.cap = Math.max(c.cap, f.cap);
  const measure = (m: Partial<Record<MuscleId, number>>, c: Check) => (c.incline ? inclineSets() : Math.max(0, ...c.muscles.map((x) => m[x] ?? 0)));
  const raises = (x: Item, c: Check) => !x.extra && !x.durationSec && (c.incline ? trainsArea(x, 'upper_chest') : primaryOf(x).some((m) => c.muscles.includes(m)));
  /** How far above its target the tightest area an exercise trains would be after giving `perWeek` sets (negative: below). */
  const surplus = (x: Item, perWeek: number, m: Partial<Record<MuscleId, number>>) => Math.min(Infinity, ...checks.filter((c) => raises(x, c)).map((c) => measure(m, c) - perWeek - c.target));
  /** Like `surplus`, against each area's floor (what trimming may not go below). */
  const slack = (x: Item, perWeek: number, m: Partial<Record<MuscleId, number>>) => Math.min(Infinity, ...checks.filter((c) => raises(x, c)).map((c) => measure(m, c) - perWeek - c.floor));
  /** Whether taking `perWeek` sets a week from `x` keeps every area it trains at or above its floor. */
  const canGive = (x: Item, perWeek: number, m: Partial<Record<MuscleId, number>>) => slack(x, perWeek, m) >= 0;
  /** The user chose their sets per exercise: sessions keep that number and hold fewer exercises instead. */
  const keepSets = !!i.workingSets;

  /**
   * Keep every session within its budget: sets per muscle, total working sets and exercises.
   * Sets and exercises come first from work whose muscles stay at or above their floors (the one
   * with the most room first, other work before focus work), and only then from anything else.
   */
  const capSession = (w: Work) => {
    const occ = occurrences(w);
    for (let guard = 0; guard < 80; guard++) {
      const over = (Object.keys(PRIORITY_MUSCLES) as MuscleId[]).find((m) => direct(w, m) > muscleCap(m));
      const tooMany = total(w) > B.sessionSets;
      const tooLong = lifting(w).length > B.sessionExercises;
      if (!over && !tooMany && !tooLong) return;
      const m = volume();
      const hits = (x: Item) => !x.extra && (over ? primaryOf(x).includes(over) : true);
      const roomAfterDrop = (x: Item) => slack(x, x.sets * occ, m);
      /** The exercise to leave out: room to spare first (other work before focus), else the least harm. */
      const dropPick = (pred: (x: Item) => boolean) => {
        const pool = lifting(w).filter((x) => hits(x) && x.role !== 'main' && pred(x));
        const best = (list: Item[]) => list.sort((p, q) => roomAfterDrop(q) - roomAfterDrop(p) || (p.role === 'accessory' ? 0 : 1) - (q.role === 'accessory' ? 0 : 1))[0];
        return best(pool.filter((x) => !x.focus && !x.cover && roomAfterDrop(x) >= 0)) ?? best(pool.filter((x) => roomAfterDrop(x) >= 0)) ?? best(pool.filter((x) => !x.focus && !x.cover)) ?? best(pool.filter((x) => !x.focus)) ?? best(pool);
      };
      const dropIt = (x: Item | undefined) => !!x && dropLast(w, (y) => y === x);
      // With the user's own sets per exercise, an exercise goes before its sets are cut.
      if (keepSets && lifting(w).length > 3 && dropIt(dropPick(() => true))) continue;
      if (!over && !tooMany) {
        // Too many exercises: the one whose muscles can best spare it goes.
        if (!dropIt(dropPick(() => true))) return;
        continue;
      }
      // One set less: from work with room to spare (other work before focus work), then from
      // focus work beyond three sets, then from anything that can lose a set.
      const reducible = lifting(w).filter((x) => hits(x) && x.role !== 'main' && x.sets > setFloor);
      const byRoom = (list: Item[]) => list.sort((p, q) => slack(q, occ, m) - slack(p, occ, m) || q.sets - p.sets)[0];
      const pick =
        byRoom(reducible.filter((x) => !x.focus && slack(x, occ, m) >= 0)) ??
        byRoom(reducible.filter((x) => !!x.focus && slack(x, occ, m) >= 0)) ??
        byRoom(reducible.filter((x) => !!x.focus && x.sets > 3)) ??
        byRoom(reducible.filter((x) => !x.focus));
      if (pick) {
        pick.sets -= 1;
        continue;
      }
      if (dropIt(dropPick(() => true))) continue;
      const focusPick = byRoom(reducible);
      if (focusPick) {
        focusPick.sets -= 1;
        continue;
      }
      // Only main lifts left: trim their sets, never below two.
      const main = lifting(w)
        .filter((x) => hits(x) && x.sets > 2)
        .sort((p, q) => q.sets - p.sets)[0];
      if (!main) return;
      main.sets -= 1;
    }
  };
  for (const w of hard) capSession(w);

  /** Adds an optional slot (left out so far) that trains a check's area, where a session has room. */
  const activate = (c: Check): boolean => {
    for (const w of hard)
      for (const bs of w.spare) {
        const slot = getSlot(bs.slot);
        if (!slot || (c.incline ? bs.slot !== 'upper_chest_press' : !slot.primary.some((m) => c.muscles.includes(m)))) continue;
        if (lifting(w).length >= B.sessionExercises || total(w) + 2 > B.sessionSets || weekTotal() + 2 * occurrences(w) > B.weeklySets) continue;
        if (slot.primary.some((m) => direct(w, m) + 2 > muscleCap(m))) continue;
        w.spare = w.spare.filter((x) => x !== bs);
        const item = add(w, bs, focusOfSlot(bs.slot));
        if (item) {
          item.sets = Math.min(item.sets, 2);
          capSession(w);
          arrange(w);
          return true;
        }
      }
    // 1.6: no optional slot left for it. A session that trains the area as a matter of course
    // takes one more exercise for it (the least loaded session first): a second hamstring
    // exercise on a legs day, say, now that squats no longer count for the hamstrings.
    const fs = slotsFor(c);
    if (fs)
      for (const w of [...hard].sort((p, q) => total(p) - total(q))) {
        if (!(HOSTS[fs.area].native.includes(w.spec.kind) || w.focusAreas?.includes(fs.area))) continue;
        if (lifting(w).length >= B.sessionExercises || total(w) + 2 > B.sessionSets || weekTotal() + 2 * occurrences(w) > B.weeklySets) continue;
        for (const slot of fs.slots) {
          const sl = getSlot(slot);
          if (!sl || sl.primary.some((m) => direct(w, m) + 2 > muscleCap(m))) continue;
          const item = add(w, b(slot, sl.compound ? 'secondary' : 'accessory', true), focusOfSlot(slot));
          if (!item) continue;
          item.sets = 2;
          capSession(w);
          arrange(w);
          if (w.items.some((x) => x.exerciseId === item.exerciseId)) return true;
        }
      }
    return false;
  };
  /** Slots that add direct work for a check's area, most useful first. */
  function slotsFor(c: Check): { area: FocusArea; slots: SlotId[] } | null {
    const a: FocusArea | null = c.incline ? 'upper_chest' : c.area === 'back' ? 'lats' : (FOCUS_AREAS as readonly string[]).includes(c.area) ? (c.area as FocusArea) : null;
    if (!a) return null;
    const list: SlotId[] = c.area === 'back' ? ['horizontal_row', 'vertical_pull', 'lat_isolation'] : [ADD_SLOT[a], ...FOCUS_DAY_SLOTS[a]];
    return { area: a, slots: [...new Set(list)] };
  }

  /**
   * How far above target the areas `donors` train (and `taker` doesn't) stay after each donor gives
   * one set in a session that happens `occ` times a week; negative means one would drop below.
   * Moving a set between two exercises for the same muscle (a fly to an incline press) costs the
   * muscle nothing.
   */
  const giveRoom = (donors: Item[], taker: Item, occ: number, m: Partial<Record<MuscleId, number>>) =>
    Math.min(Infinity, ...checks.filter((c) => !raises(taker, c) && donors.some((d) => raises(d, c))).map((c) => measure(m, c) - occ * donors.filter((d) => raises(d, c)).length - c.target));
  const canDonate = (y: Item, c: Check) => y.role !== 'main' && !raises(y, c) && y.sets > (keepSets ? maxSets(y) : setFloor);
  const byRoom = (taker: Item, occ: number, m: Partial<Record<MuscleId, number>>) => (p: Item, q: Item) =>
    giveRoom([q], taker, occ, m) - giveRoom([p], taker, occ, m) || q.sets - p.sets || (p.role === 'accessory' ? 0 : 1) - (q.role === 'accessory' ? 0 : 1);
  const note = (c: Check, donors: Item[], taker: Item, sets: number) =>
    moved.push({ to: c.area, from: [...new Set(donors.flatMap((d) => checks.filter((x) => !x.incline && raises(d, x) && !raises(taker, x)).map((x) => x.area)))], sets });
  /** Muscles `taker` trains that `donor` doesn't stay within their sets-per-session limit. */
  const muscleRoom = (w: Work, taker: Item, donor: Item, extra = 0) => primaryOf(taker).every((mm) => primaryOf(donor).includes(mm) || direct(w, mm) + extra <= muscleCap(mm));

  /**
   * An area with no room left in the budget: move a set to it from other work in the same session
   * whose areas stay at or above their targets (the furthest above gives first), or add an
   * optional exercise for it paid for by two such sets. This is how a focus area grows without
   * the week growing, and how a muscle short of its minimum gets there.
   */
  const redistribute = (c: Check, m: Partial<Record<MuscleId, number>>): boolean => {
    for (const w of hard) {
      const occ = occurrences(w);
      const takers = w.items.filter((x) => raises(x, c) && x.sets < maxSets(x)).sort((p, q) => (p.role === 'main' ? 1 : 0) - (q.role === 'main' ? 1 : 0) || p.sets - q.sets);
      for (const t of takers) {
        const donor = lifting(w)
          .filter((y) => y !== t && canDonate(y, c) && giveRoom([y], t, occ, m) >= 0 && muscleRoom(w, t, y, 1))
          .sort(byRoom(t, occ, m))[0];
        if (!donor) continue;
        donor.sets -= 1;
        t.sets += 1;
        note(c, [donor], t, occ);
        return true;
      }
    }
    for (const w of hard) {
      if (lifting(w).length >= B.sessionExercises) continue;
      const occ = occurrences(w);
      for (const bs of w.spare) {
        const slot = getSlot(bs.slot);
        if (!slot || (c.incline ? bs.slot !== 'upper_chest_press' : !slot.primary.some((mm) => c.muscles.includes(mm)))) continue;
        const items = [...w.items];
        const used = new Set(w.used);
        const t = add(w, bs, focusOfSlot(bs.slot));
        if (!t) continue;
        t.sets = 2;
        const pool = lifting(w)
          .filter((y) => y !== t && canDonate(y, c) && muscleRoom(w, t, y))
          .sort(byRoom(t, occ, m));
        // Two sets: both from one exercise when it has them to spare, else one each from two.
        const pair = pool.find((y) => y.sets - 2 >= (keepSets ? maxSets(y) : setFloor) && giveRoom([y, y], t, occ, m) >= 0)
          ? [pool.find((y) => y.sets - 2 >= (keepSets ? maxSets(y) : setFloor) && giveRoom([y, y], t, occ, m) >= 0)!, null]
          : pool.length > 1 && giveRoom(pool.slice(0, 2), t, occ, m) >= 0
            ? [pool[0]!, pool[1]!]
            : null;
        if (!pair || !primaryOf(t).every((mm) => direct(w, mm) <= muscleCap(mm))) {
          w.items = items;
          w.used = used;
          continue;
        }
        const [d1, d2] = pair;
        d1!.sets -= d2 ? 1 : 2;
        if (d2) d2.sets -= 1;
        w.spare = w.spare.filter((x) => x !== bs);
        note(c, d2 ? [d1!, d2] : [d1!], t, 2 * occ);
        arrange(w);
        return true;
      }
    }
    // Last, for a focus area: an accessory whose areas stay at their targets without it makes way,
    // its sets going to the focus.
    if (c.level)
      for (const w of hard) {
        if (lifting(w).length <= 3) continue;
        const occ = occurrences(w);
        const takers = w.items.filter((x) => raises(x, c) && x.sets < maxSets(x)).sort((p, q) => (p.role === 'main' ? 1 : 0) - (q.role === 'main' ? 1 : 0) || p.sets - q.sets);
        const t = takers[0];
        if (!t) continue;
        const donor = lifting(w)
          .filter(
            (y) =>
              y !== t &&
              y.role === 'accessory' &&
              !y.focus &&
              !raises(y, c) &&
              giveRoom(
                Array.from({ length: y.sets }, () => y),
                t,
                occ,
                m,
              ) >= 0,
          )
          .sort(byRoom(t, occ, m))[0];
        if (!donor) continue;
        let left = donor.sets;
        dropLast(w, (x) => x === donor);
        for (const x of takers)
          while (left > 0 && x.sets < maxSets(x) && primaryOf(x).every((mm) => direct(w, mm) < muscleCap(mm))) {
            x.sets += 1;
            left -= 1;
          }
        note(c, [donor], t, (donor.sets - left) * occ);
        arrange(w);
        return true;
      }
    return false;
  };
  /** Sets a week moved to an area from others (explained in the reasons). */
  const moved: { to: string; from: string[]; sets: number }[] = [];

  // Every area's minimum comes first, then the focus areas (which may take from others' surplus).
  // Focus areas take turns: the one that has closed the least of its gap goes first (extra
  // emphasis before priority on a tie), so with several focus areas each gets a share of the room
  // instead of the first few in diagram order taking all of it.
  const minimums = checks.filter((c) => !c.level);
  const focusChecks = checks.filter((c) => c.level);
  for (let guard = 0; guard < 200; guard++) {
    const m = volume();
    const share = (c: Check) => (measure(m, c) - (c.from ?? 0)) / Math.max(1, c.target - (c.from ?? 0));
    // 1.6: the big muscles' minimums first, and among them the one furthest below its minimum
    // (relative to it), so one muscle does not take a whole session's room before the next is
    // looked at (quads, then hamstrings).
    const big = (c: Check) => (c.target >= T.lo ? 0 : 1);
    const short = (c: Check) => (c.target ? measure(m, c) / c.target : Infinity);
    const ordered = [...[...minimums].sort((p, q) => big(p) - big(q) || short(p) - short(q)), ...[...focusChecks].sort((p, q) => share(p) - share(q) || LEVEL_RANK[p.level!] - LEVEL_RANK[q.level!])];
    let changed = false;
    for (const c of ordered) {
      const have = measure(m, c);
      if (have < c.target) {
        // Add a set where it costs least: accessories, then secondary lifts, fewest sets first.
        const cands = hard
          .flatMap((w) => w.items.filter((x) => raises(x, c) && x.sets < maxSets(x) && x.role !== 'main' && roomFor(w, x)))
          .sort((p, q) => p.sets - q.sets || (p.role === 'accessory' ? 0 : 1) - (q.role === 'accessory' ? 0 : 1));
        const pick = cands[0];
        if (pick && pick.sets < 3) {
          pick.sets += 1;
          changed = true;
          break;
        }
        // An exercise already at 3+ sets: first use an optional slot that trains the area.
        if (activate(c)) {
          changed = true;
          break;
        }
        if (pick) {
          pick.sets += 1;
          changed = true;
          break;
        }
        // Focus areas may add a set to a main lift, or take one from work above its target.
        const main = c.level ? hard.flatMap((w) => w.items.filter((x) => raises(x, c) && x.role === 'main' && x.sets < Math.min(4, maxSets(x) + 1) && roomFor(w, x))).sort((p, q) => p.sets - q.sets)[0] : undefined;
        if (main) {
          main.sets += 1;
          changed = true;
          break;
        }
        if (redistribute(c, m)) {
          changed = true;
          break;
        }
      } else if (have > c.cap) {
        const hits = (x: Item) => raises(x, c) && (c.level || !x.focus);
        // Take sets from accessories, then secondary lifts (never below 2), then drop an accessory.
        const bySets = (role: Role) => hard.flatMap((w) => w.items.filter((x) => hits(x) && x.sets > 2 && x.role === role)).sort((p, q) => q.sets - p.sets)[0];
        const pick = bySets('accessory') ?? bySets('secondary') ?? bySets('main');
        if (pick) {
          pick.sets -= 1;
          changed = true;
          break;
        }
        const w = hard.find((x) => lifting(x).length > 3 && x.items.some((y) => hits(y) && y.role === 'accessory'));
        if (w) {
          dropLast(w, (y) => hits(y) && y.role === 'accessory');
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }

  // 3b. Cover (1.6, TR-7, TR-20): side and rear delts, biceps and triceps get at least one direct
  //     exercise a week (short or casual plans: calves and abs too), when the workload budget has
  //     room. Presses and pulls train them only as helpers. Room in a full session comes from work
  //     whose muscles stay at or above their floors; casual plans may also take a main lift from
  //     three sets to two. Time decides later: cover work is kept through the usual trims, until
  //     rests have been shortened.
  // Rear delts come last: every row and pull already trains them as a helper.
  const coverAreas: FocusArea[] = ['side_delts', 'biceps', 'triceps', 'rear_delts'];
  const casual = i.goal === 'general' || i.sessionMinutes <= 45 || hardPerWeek <= 2;
  if (casual) coverAreas.push('calves', 'abs');
  /**
   * Frees `sets` working sets (and an exercise place when the session is full), or changes nothing.
   * `focusToo`: focus work may give as well (its gains are checked again in step 5b).
   */
  const makeRoom = (w: Work, sets: number, mainsToo: boolean, focusToo = false): boolean => {
    const occ = occurrences(w);
    const saved = { items: w.items.map((x) => ({ ...x })), used: new Set(w.used), spare: [...w.spare] };
    const undo = () => {
      w.items = saved.items;
      w.used = saved.used;
      w.spare = saved.spare;
      return false;
    };
    const may = (x: Item) => (focusToo || !x.focus) && !x.cover;
    /** Leaves out the non-main exercise its muscles can spare most easily (at least `min` sets). */
    const dropOne = (min: number) => {
      const m = volume();
      const out = lifting(w)
        .filter((x) => x.role !== 'main' && may(x) && x.sets >= min && canGive(x, x.sets * occ, m))
        .sort((p, q) => (p.focus ? 1 : 0) - (q.focus ? 1 : 0) || slack(q, q.sets * occ, m) - slack(p, p.sets * occ, m))[0];
      return !!out && dropLast(w, (y) => y === out);
    };
    if (lifting(w).length >= B.sessionExercises && !dropOne(0)) return undo();
    for (let short = total(w) + sets - B.sessionSets; short > 0; short--) {
      const m = volume();
      const d = lifting(w)
        .filter((x) => (x.role !== 'main' || mainsToo) && may(x) && x.sets > setFloor && canGive(x, occ, m))
        .sort((p, q) => (p.focus ? 1 : 0) - (q.focus ? 1 : 0) || slack(q, occ, m) - slack(p, occ, m) || (p.role === 'main' ? 1 : 0) - (q.role === 'main' ? 1 : 0))[0];
      if (d) d.sets -= 1;
      // No set to spare: a whole exercise its muscles can spare makes the room instead.
      else if (dropOne(Math.min(short, setFloor))) short = total(w) + sets - B.sessionSets + 1;
      else return undo();
    }
    return true;
  };
  for (const a of coverAreas) {
    const direct = hard.flatMap((w) => w.items.filter((x) => trainsArea(x, a)).map((x) => ({ w, x })));
    if (direct.length) {
      // Already trained directly: one of those exercises is kept like cover work, so trimming for
      // time can't leave the area without any direct exercise.
      if (!direct.some((d) => d.x.cover)) direct.sort((p, q) => total(p.w) - total(q.w))[0]!.x.cover = true;
      continue;
    }
    const slot = ADD_SLOT[a];
    const hosts = hard.filter((w) => HOSTS[a].native.includes(w.spec.kind) || w.focusAreas?.includes(a)).sort((p, q) => total(p) - total(q));
    for (const w of hosts) {
      if (weekTotal() + 2 * occurrences(w) > B.weeklySets) break;
      if (!slotFits(w, slot) || !choose(slot, w.used, ctx, { fits: fitsSession(w) })) continue;
      // Focus work gives only when nothing else can: the cover minimum comes before focus extras.
      if (!makeRoom(w, 2, i.goal === 'general') && !makeRoom(w, 2, i.goal === 'general', true)) continue;
      const item = add(w, b(slot, 'accessory', true), focus.get(a) ?? null);
      if (!item) continue;
      item.sets = 2;
      item.cover = true;
      arrange(w);
      break;
    }
  }

  // 4. Extras: mobility drills to start, a conditioning finisher and cardio to finish.
  const byPreference = [...hard].sort((p, q) => (KIND_INFO[p.spec.kind].region === 'lower' ? 1 : 0) - (KIND_INFO[q.spec.kind].region === 'lower' ? 1 : 0) || Math.min(...p.positions) - Math.min(...q.positions));
  const pickSessions = (count: number, avoidWith?: ExtraKind) => {
    const out: Work[] = [];
    let n = 0;
    const order = avoidWith ? [...byPreference.filter((w) => !w.items.some((x) => x.extra === avoidWith)), ...byPreference.filter((w) => w.items.some((x) => x.extra === avoidWith))] : byPreference;
    for (const w of order) {
      if (n >= count) break;
      out.push(w);
      n += w.positions.length;
    }
    return out;
  };
  const hardDays = hard.reduce((n, w) => n + w.positions.length, 0);
  if (extras.mobility)
    for (const w of hard) {
      const drills: Item[] = [];
      for (let k = 0; k < (i.sessionMinutes >= 60 ? 2 : 1); k++) {
        const id = choose('mobility', w.used, ctx, { preferred: MOBILITY_FOR[KIND_INFO[w.spec.kind].region], variety: false });
        if (!id) break;
        w.used.add(id);
        drills.push(makeExtra('mobility', id));
      }
      w.items = [...drills, ...w.items];
    }
  if (extras.conditioning)
    for (const w of pickSessions(hardDays >= 4 ? 2 : 1)) {
      const cands = slotCandidates('conditioning', ctx, lookup, { preferred: FINISHER, exclude: avoid }).filter((x) => !w.used.has(x));
      const id = cands.find((x) => isTimedInfo(lookup(x))) ?? cands[0] ?? choose('cardio', w.used, ctx, { preferred: EXTRA_CARDIO, variety: false });
      if (!id) continue;
      w.used.add(id);
      w.items.push(makeExtra('conditioning', id));
    }
  if (extras.cardio)
    for (const w of pickSessions(Math.max(1, Math.min(3, Math.ceil(hardDays / 2))), 'conditioning')) {
      const id = choose('cardio', w.used, ctx, { preferred: EXTRA_CARDIO, variety: false });
      if (!id) continue;
      w.used.add(id);
      w.items.push(makeExtra('cardio', id, { minutes: w.items.some((x) => x.extra === 'conditioning') ? 10 : 15 }));
    }

  // 5. Warm-up sets, then fit each session to the time available (the same estimate every
  //    screen shows), then use spare time for optional work an area still needs, within the
  //    workload budget and never past a muscle's weekly cap.
  // Every screen shows a likely range whose top end is RANGE_HIGH × the estimate, rounded to 5
  // minutes. Fit to that top end, not the middle: a 75-minute choice must not read "70–85 min".
  // (The top end stays within 5 minutes of the time chosen; for 60 minutes or less the plain
  // time is already the tighter limit.)
  const budget = Math.min(i.sessionMinutes * 60, Math.floor(((i.sessionMinutes + 7.5) / RANGE_HIGH) * 60) - 1);
  const capChecks = checks.filter((c) => !c.incline);
  const warmPref: WarmupPref = P.warmups ?? 'auto';
  const restLocked = (x: Item) => (getSlot(x.slot)?.compound ? P.compoundRestSec : P.isolationRestSec) != null;
  for (const w of hard) {
    // Warm-up sets (1.6, TR-9): ramp sets before the first loaded compound of each movement
    // pattern (squat, hinge, press, pull), not only before the session's first lift. The first
    // gets the usual 1–3; a later pattern gets one (two before a strength plan's main lift).
    // Body-weight lifts get none. With "every compound", one before each later loaded compound.
    for (const x of w.items) if (!x.extra) x.warmups = 0;
    if (warmPref !== 'none') {
      const warmed = new Set<string>();
      for (const x of lifting(w)) {
        const info = lookup(x.exerciseId);
        const group = info ? (WARMUP_GROUP[info.pattern] ?? (warmPref === 'compounds' ? info.pattern : undefined)) : undefined;
        if (!info || !group || !comp(x) || info.equipment === 'bodyweight' || info.equipment === 'suspension' || info.metric !== 'weight_reps') continue;
        const firstOne = warmed.size === 0;
        if (warmed.has(group) && warmPref !== 'compounds') continue;
        warmed.add(group);
        x.warmups = firstOne ? (strength ? (beginner ? 2 : 3) : beginner ? 1 : 2) : strength && x.role === 'main' ? 2 : 1;
      }
    }
    const occ = occurrences(w);
    fit(w, budget, lookup, {
      keepWarmups: warmPref === 'compounds',
      restLocked,
      room: (x, n) => canGive(x, n * occ, volume()),
      score: (x) => slack(x, 0, volume()),
      mainsBeforeCover: i.goal === 'hypertrophy',
    });
    // Time freed by leaving out a requested extra is not given to more lifting.
    if (w.lostExtra) continue;
    // 1.6: spare time goes first to the areas furthest below their target (a second hamstring
    // exercise before a third quad one), including an area's usual exercise when no optional
    // slot trains it.
    const gapOf = (slot: SlotId) => {
      const sl = getSlot(slot);
      if (!sl) return -Infinity;
      const m = volume();
      return Math.max(-Infinity, ...capChecks.filter((ch) => sl.primary.some((mm) => ch.muscles.includes(mm))).map((ch) => ch.target - measure(m, ch)));
    };
    const extraSlots: BlueSlot[] = [];
    for (const ch of capChecks) {
      const a: FocusArea | null = ch.area === 'back' ? 'lats' : (FOCUS_AREAS as readonly string[]).includes(ch.area) ? (ch.area as FocusArea) : null;
      if (!a || !ch.target || measure(volume(), ch) >= ch.target || !HOSTS[a].native.includes(w.spec.kind)) continue;
      const slot = ADD_SLOT[a];
      if (!w.spare.some((x) => x.slot === slot) && !extraSlots.some((x) => x.slot === slot)) extraSlots.push({ slot, role: 'accessory', optional: true });
    }
    const spareOrder = [...w.spare, ...extraSlots].map((bs, n) => ({ bs, n, gap: gapOf(bs.slot) })).sort((p, q) => (q.gap > 0 ? q.gap : 0) - (p.gap > 0 ? p.gap : 0) || p.n - q.n);
    for (const { bs } of spareOrder) {
      if (lifting(w).length >= B.sessionExercises) break;
      if (!slotFits(w, bs.slot)) continue;
      const fits = fitsSession(w);
      const c = forLevel(slotCandidates(bs.slot, ctx, lookup, { exclude: avoid }).filter(fits), w.used);
      const id = pick(c, w.used, bs.slot, usedBySlot.get(bs.slot) ?? EMPTY, w, bs.role);
      if (!id) continue;
      const item = makeItem(bs.slot, bs.role, true, null, id);
      const before = volume();
      const lifts = lifting(w);
      // A compound lift goes before the isolation work (a split squat before the calf raise,
      // a row before the curl); isolation work goes last.
      const firstIso = getSlot(bs.slot)?.compound ? lifts.findIndex((x) => !getSlot(x.slot)?.compound) : -1;
      const at = firstIso >= 0 ? w.items.indexOf(lifts[firstIso]!) : w.items.indexOf(lifts[lifts.length - 1]!) + 1;
      w.items.splice(at, 0, item);
      // Try the usual sets, then two sets if that is what fits.
      const sizes = style === 'lvhe' || item.sets <= 2 ? [item.sets] : [item.sets, 2];
      let kept = false;
      for (const n of sizes) {
        item.sets = n;
        const after = volume();
        const tooMuch = capChecks.some((ch) => measure(after, ch) > ch.cap && measure(after, ch) > measure(before, ch));
        // Only add work an area still needs (up to its fill level for this volume style).
        const needed = capChecks.some((ch) => raises(item, ch) && measure(before, ch) < ch.fill);
        const over = total(w) > B.sessionSets || weekTotal() > B.weeklySets || primaryOf(item).some((m) => direct(w, m) > muscleCap(m));
        if (!tooMuch && needed && !over && sessionSeconds({ exercises: w.items }, lookup) <= budget) {
          kept = true;
          break;
        }
      }
      if (!kept) w.items.splice(at, 1);
      else {
        w.used.add(id);
        remember(bs.slot, id);
        w.spare = w.spare.filter((x) => x !== bs);
      }
    }
  }


  // 5b. Every focus area gains on the plan without focus areas (1.6, TR-1), in at least two of:
  //     two more sets a week (direct sets plus half the sets where it helps, or direct sets alone), one more training
  //     day, an earlier place in a session, one more exercise a week. It is never placed later.
  //     The ordering above handles the place. Here a focus area short of two takes one more set,
  //     then one more exercise (on a day without it first, so it gains a day too), paid for by
  //     work whose areas stay at or above their floors, within the workload budget and the time.
  //     A change that costs another focus area one of its gains is undone. Chest and upper chest
  //     count as one area when both are chosen.
  const addedDays = new Map<FocusArea, string>();
  type Gain = { sets: boolean; day: boolean; exercise: boolean; earlier: boolean; later: boolean; count: number; gain: number };
  const firstAt = (w: Work, a: FocusArea) => {
    const n = lifting(w).findIndex((x) => trainsArea(x, a));
    return n < 0 ? null : n + 1;
  };
  const gainOf = (a: FocusArea, m: Partial<Record<MuscleId, number>>): Gain => {
    const incline = a === 'upper_chest';
    const muscles = FOCUS_AREA_INFO[a].muscles;
    const now = incline ? inclineSets() : Math.max(0, ...muscles.map((x) => m[x] ?? 0));
    const was = before(incline, muscles) ?? now;
    let days = 0;
    let exercises = 0;
    let directNow = 0;
    let earlier = false;
    let later = false;
    for (const w of hard) {
      const n = lifting(w).filter((x) => trainsArea(x, a)).length;
      directNow += lifting(w).reduce((t, x) => t + (trainsArea(x, a) && !x.durationSec ? x.sets : 0), 0) * occurrences(w);
      if (n) days += occurrences(w);
      exercises += n * occurrences(w);
      const f = firstAt(w, a);
      const bf = baseFirst.get(w.key)?.get(a);
      if (f != null && bf != null) {
        if (f < bf) earlier = true;
        if (f > bf) later = true;
      }
    }
    const b = baseCount.get(a) ?? { days: 0, exercises: 0 };
    // Two more sets a week: counting half sets where it helps, or direct sets alone (a focus that
    // moves work from a helper lift to direct work has gained, though the half sets drop).
    const directWas = baseAreas?.get(a)?.direct ?? directNow;
    const sets = now - was >= FOCUS_GAIN - 0.01 || directNow - directWas >= FOCUS_GAIN - 0.01;
    const day = days >= b.days + 0.99;
    const exercise = exercises >= b.exercises + 0.99;
    return { sets, day, exercise, earlier, later, count: [sets, day, exercise, earlier].filter(Boolean).length, gain: now - was };
  };
  const focusList = [...focus.keys()].filter((a) => !(a === 'upper_chest' && focus.has('chest')));
  const gains = () => {
    const m = volume();
    return new Map(focusList.map((a) => [a, gainOf(a, m)] as const));
  };
  if (baseline && focusList.length) {
    const snapshot = () => ({ moved: moved.length, works: hard.map((w) => ({ w, items: [...w.items], sets: w.items.map((x) => x.sets), used: new Set(w.used), spare: [...w.spare] })) });
    const restore = (s: ReturnType<typeof snapshot>) => {
      moved.length = s.moved;
      for (const x of s.works) {
        x.w.items = x.items;
        x.items.forEach((y, n) => (y.sets = x.sets[n]!));
        x.w.used = x.used;
        x.w.spare = x.spare;
      }
    };
    const fitsBudget = (w: Work) =>
      total(w) <= B.sessionSets &&
      lifting(w).length <= B.sessionExercises &&
      weekTotal() <= B.weeklySets &&
      (Object.keys(PRIORITY_MUSCLES) as MuscleId[]).every((m) => direct(w, m) <= muscleCap(m)) &&
      sessionSeconds({ exercises: w.items }, lookup) <= budget;
    /** Whether a change helped `a` without costing another focus area a gain or a place. */
    const better = (a: FocusArea, prev: Map<FocusArea, Gain>) => {
      const now = gains();
      const g = now.get(a)!;
      const p = prev.get(a)!;
      if (g.later && !p.later) return false;
      if (!(g.count > p.count || (!p.sets && g.gain > p.gain + 0.01))) return false;
      for (const [o, x] of now) {
        if (o === a) continue;
        const q = prev.get(o)!;
        if (x.count < Math.min(q.count, 2) || (x.later && !q.later)) return false;
      }
      return true;
    };
    /**
     * One set from other work in `w` whose areas keep their floors (other work before focus work).
     * When none can, a set from a smaller muscle's accessory (calves, delts, arms, glutes, down to
     * two sets): a focus area outranks a small muscle's minimum, and the reasons name the cost.
     */
    const smallOnly = (y: Item) => !y.focus && !y.cover && y.role === 'accessory' && checks.filter((c) => raises(y, c)).every((c) => !c.level && c.target < T.lo);
    const takeSet = (w: Work, a: FocusArea, keep: Item | null): boolean => {
      if (keepSets) return false;
      const occ = occurrences(w);
      const m = volume();
      const pool = lifting(w).filter((y) => y !== keep && !trainsArea(y, a) && y.sets > (y.role === 'main' ? 3 : setFloor));
      // 1.7: last, another focus area's accessory above two sets: `better` undoes the change if
      // that area loses one of its gains, so focus areas share the session instead of one taking it.
      const g = gains();
      const surplus = (y: Item) => Math.min(...FOCUS_AREAS.filter((o) => o !== a && focus.has(o) && trainsArea(y, o)).map((o) => (g.get(o)?.count ?? 0) * 10 + (g.get(o)?.gain ?? 0)));
      const d =
        pool
          .filter((y) => canGive(y, occ, m))
          .sort((p, q) => (p.focus ? 1 : 0) - (q.focus ? 1 : 0) || slack(q, occ, m) - slack(p, occ, m) || (p.role === 'main' ? 1 : 0) - (q.role === 'main' ? 1 : 0))[0] ??
        pool.filter(smallOnly).sort((p, q) => slack(q, occ, m) - slack(p, occ, m))[0] ??
        pool.filter((y) => y.focus && y.role === 'accessory').sort((p, q) => surplus(q) - surplus(p) || q.sets - p.sets)[0];
      if (!d) return false;
      d.sets -= 1;
      moved.push({ to: a, from: [...new Set(checks.filter((c) => !c.incline && raises(d, c)).map((c) => c.area))], sets: occ });
      return true;
    };
    const addSet = (a: FocusArea): boolean => {
      if (keepSets) return false;
      const takers = hard
        .flatMap((w) => lifting(w).map((x, n) => ({ w, n, x })))
        .filter(({ x }) => trainsArea(x, a) && x.sets < maxSets(x))
        .sort((p, q) => (p.x.role === 'main' ? 1 : 0) - (q.x.role === 'main' ? 1 : 0) || p.x.sets - q.x.sets);
      for (const { w, x } of takers) {
        const prev = gains();
        const snap = snapshot();
        x.sets += 1;
        let ok = fitsBudget(w);
        for (let n = 0; !ok && n < 2 && takeSet(w, a, x); n++) ok = fitsBudget(w);
        if (ok && better(a, prev)) return true;
        restore(snap);
      }
      return false;
    };
    const SMALL: ReadonlySet<FocusArea> = new Set(['side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'traps', 'calves', 'abs', 'obliques']);
    const addExercise = (a: FocusArea): boolean => {
      const slot = ADD_SLOT[a];
      const has = (w: Work) => lifting(w).some((x) => trainsArea(x, a));
      const native = (w: Work) => HOSTS[a].native.includes(w.spec.kind) || !!w.focusAreas?.includes(a);
      const hosts = hard
        .filter((w) => native(w) || (SMALL.has(a) && HOSTS[a].extra.includes(w.spec.kind)))
        .sort((p, q) => (has(p) ? 1 : 0) - (has(q) ? 1 : 0) || (native(p) ? 0 : 1) - (native(q) ? 0 : 1) || total(p) - total(q));
      for (const w of hosts) {
        if (!slotFits(w, slot)) continue;
        const prev = gains();
        const snap = snapshot();
        const occ = occurrences(w);
        const newDay = !has(w);
        if (lifting(w).length >= B.sessionExercises) {
          const m = volume();
          const out = lifting(w)
            .filter((x) => x.role !== 'main' && !x.focus && !x.cover && !trainsArea(x, a) && canGive(x, x.sets * occ, m))
            .sort((p, q) => slack(q, q.sets * occ, m) - slack(p, p.sets * occ, m))[0];
          if (!out || !dropLast(w, (y) => y === out)) {
            restore(snap);
            continue;
          }
        }
        const item = add(w, b(slot, getSlot(slot)!.compound ? 'secondary' : 'accessory', true), focus.get(a) ?? null);
        if (!item) {
          restore(snap);
          continue;
        }
        item.sets = 2;
        // On a day that doesn't usually train the area it goes last, like extra emphasis.
        if (!native(w)) item.bonus = true;
        arrange(w);
        let ok = fitsBudget(w);
        for (let n = 0; !ok && n < 3 && takeSet(w, a, null); n++) ok = fitsBudget(w);
        // Still no room: the area's own exercises in the session pay (its sets spread over one
        // more exercise), never below two sets each.
        for (let n = 0; !ok && n < 3; n++) {
          const own = lifting(w)
            .filter((y) => y !== item && y.role !== 'main' && trainsArea(y, a) && y.sets > setFloor)
            .sort((p, q) => q.sets - p.sets)[0];
          if (!own) break;
          own.sets -= 1;
          ok = fitsBudget(w);
        }
        if (ok && better(a, prev)) {
          if (newDay) addedDays.set(a, sessionName(w));
          return true;
        }
        restore(snap);
      }
      return false;
    };
    for (let pass = 0; pass < 2; pass++)
      for (const a of focusList)
        for (let guard = 0; guard < 6; guard++) {
          const g = gains().get(a)!;
          if (g.count >= 2) break;
          if (!g.sets && addSet(a)) continue;
          if ((!g.exercise || !g.day) && addExercise(a)) continue;
          break;
        }
  }
  // 6. Sessions.
  // 1.7: "Why this exercise?": the lift's job in the session, what made it win its slot, and how
  // it fits the week (a focus area, the week's only direct work, the other day for the muscle).
  const muscleWord = (m: MuscleId) => MUSCLE_LABELS[m].toLowerCase();
  const daysTraining = (m: MuscleId) => hard.filter((v) => v.items.some((y) => !y.extra && (lookup(y.exerciseId)?.primary ?? []).includes(m)));
  const whyOf = (w: Work, x: Item): string[] | null => {
    const info = x.extra || w.recovery ? null : lookup(x.exerciseId);
    if (!info) return null;
    const out: string[] = [];
    if (x.locked) out.push('Locked by you: rebuilding the plan keeps it.');
    out.push(roleReason(x.role as LiftRole, info.primary, !getSlot(x.slot)?.compound));
    const mine = areasOfExercise(info).filter((a) => focus.has(a));
    const label = (a: FocusArea) => FOCUS_AREA_INFO[a].label.toLowerCase();
    if (mine.length && x.bonus) out.push(`A second weekly session for your ${label(mine[0]!)} focus, on the day furthest from its other sessions.`);
    else if (mine.length) out.push(`Extra work for your ${listJoin(mine.map(label))} ${mine.some((a) => focus.get(a) === 'emphasis') ? 'emphasis' : 'priority'}.`);
    // Same reading of "direct" as the line about the muscle's days below: any exercise with the
    // muscle among its main muscles (a seated row trains the upper back as well as the lats).
    const only = info.primary[0] && hard.reduce((n, v) => n + v.items.filter((y) => !y.extra && (lookup(y.exerciseId)?.primary ?? []).includes(info.primary[0]!)).length, 0) === 1;
    if (only && info.primary[0]) out.push(`The week's only direct ${muscleWord(info.primary[0])} exercise${x.cover ? ', so it stays even when time is short' : ''}.`);
    out.push(...(pickWhy.get(`${w.key}|${x.exerciseId}`) ?? []).filter((t) => t !== 'Locked by you.').slice(0, 2));
    // The week as one program: the first lift for a muscle in a session names its other days.
    const m = info.primary[0];
    if (m && x.role !== 'accessory' && w.items.find((y) => !y.extra && (lookup(y.exerciseId)?.primary ?? []).includes(m)) === x) {
      const others = daysTraining(m).filter((v) => v !== w);
      const days = daysTraining(m).reduce((n, v) => n + Math.max(1, v.positions.length), 0);
      if (others.length && days >= 2) {
        const lift = (v: Work) => v.items.find((y) => !y.extra && (lookup(y.exerciseId)?.primary ?? []).includes(m));
        const named = others.slice(0, 2).map((v) => `${sessionName(v)} (${lookup(lift(v)!.exerciseId)?.name ?? lift(v)!.exerciseId})`);
        out.push(`${MUSCLE_LABELS[m]} work is spread over ${days} days a week: here and on ${listJoin(named)}.`);
      }
    }
    return out.slice(0, 4);
  };
  const category = strength ? 'strength' : 'hypertrophy';
  const sessions: PlanSession[] = works.map((w) => {
    const focusText = w.focusAreas ? listJoin(w.focusAreas.map((a, n) => (n ? FOCUS_AREA_INFO[a].label.toLowerCase() : FOCUS_AREA_INFO[a].label)), ' & ') : KIND_INFO[w.spec.kind].focus;
    return {
      key: w.key,
      name: sessionName(w),
      group: KIND_INFO[w.spec.kind].group,
      variant: w.spec.variant,
      sourceId: null,
      focus: focusText,
      category: w.recovery ? 'recovery' : category,
      notes: w.recovery
        ? 'A light day to recover: an easy walk or ride, then mobility and stretching. No hard sets.'
        : w.focusAreas
          ? `Extra work for ${listJoin(w.focusAreas.map((a) => FOCUS_AREA_INFO[a].label.toLowerCase()))}, trained fresh.`
          : null,
      warmupNotes: null,
      exercises: w.items.map((x) => {
        const { role: _r, optional: _o, focus: _f, extra: _e, bonus: _b, cover: _c, locked, ...e } = x;
        const why = whyOf(w, x);
        return { ...e, ...(why ? { why } : null), ...(locked ? { locked: true } : null) };
      }),
    };
  });

  const lengthWeeks = i.level === 'beginner' ? 8 : i.level === 'intermediate' ? 7 : 6;
  const draft: PlanDraft = {
    sourceId: 'custom',
    name: `${SPLIT_LABELS[split]} · ${i.daysPerWeek} day${i.daysPerWeek === 1 ? '' : 's'}`,
    // 1.7: the time the sessions are estimated to take, not the time asked for.
    description: `${GOAL_LABELS[i.goal]} · ${EQUIPMENT_PLAN_LABELS[i.equipment]} · ${minutesText(sessions, lookup) ?? `about ${i.sessionMinutes} min`} a session`,
    goal: i.goal,
    level: i.level,
    split,
    equipment: i.equipment,
    category,
    daysPerWeek: i.daysPerWeek,
    scheduleMode: i.scheduleMode,
    cycle,
    lengthWeeks,
    deload: i.level === 'beginner' ? null : { note: 'About half the sets at the same weights or ~10% lighter, to recover before the next block.' },
    sessions,
  };

  // 7. Reasons, in plain words.
  const vol = weeklyVolume(draft, lookup).muscles;
  const area = areaVolume(vol);
  const styleWord = style === 'lvhe' ? ' (low volume)' : style === 'high' ? ' (higher volume)' : '';
  const est = sessionMinutes(draft, lookup);
  const weekSets = Math.round(weekTotal());
  const sessionMax = Math.max(0, ...hard.map(total));
  const range = est.low && est.high ? (est.low === est.high ? `about ${est.high}` : `about ${est.low}–${est.high}`) : `about ${est.average}`;
  // Time is what limits the plan when the longest session nearly fills it.
  const timeBound = est.high >= i.sessionMinutes - 5;
  draft.reasons = [
    splitReason,
    `${i.goal === 'hypertrophy' ? 'Muscle growth' : strength ? 'Strength' : 'General fitness'}: about ${T.lo}–${T.hi} hard sets per muscle a week for your experience${styleWord}. Chest gets ${round(area.chest)}, back ${round(area.back)} and quads ${round(area.quads)}.`,
    `Workload: ${weekSets} working sets a week, at most ${sessionMax} in a session. The budget for your experience and volume choice is up to ${B.weeklySets} a week and ${B.sessionSets} a session, so focus areas and spare time share it rather than adding to it.`,
    timeBound || est.high === 0
      ? `Sessions take ${range} minutes with warm-ups and rests, planned to fit your ${i.sessionMinutes}.`
      : `Sessions take ${range} minutes with warm-ups and rests, less than your ${i.sessionMinutes}: ${weekSets} hard sets a week is plenty to grow on at your experience, and more would add fatigue faster than results.`,
    scheduleReason,
  ];
  // 1.6: a session well short of the time chosen, in a plan where others fill it, is explained.
  if (timeBound) {
    const shortOnes = draft.sessions.filter((s) => !isRecoverySession(s) && draft.cycle.includes(s.key) && sessionSeconds(s, lookup) / 60 < i.sessionMinutes - 10);
    if (shortOnes.length) {
      const mins = Math.round(Math.max(...shortOnes.map((s) => sessionSeconds(s, lookup))) / 300) * 5;
      draft.reasons.push(
        `${listJoin(shortOnes.map((s) => s.name))} ${shortOnes.length === 1 ? 'is' : 'are'} shorter, about ${mins} minutes${shortOnes.length === 1 ? '' : ' at most'}: ${style === 'lvhe' ? 'low volume means fewer sets, each a hard one' : `the muscles ${shortOnes.length === 1 ? 'it trains' : 'they train'} already get their sets for the week`}. Add an exercise in the editor if you'd like to fill the time.`,
      );
    }
  }
  const recoveryDays = cycle.filter((k) => k === recoveryKey).length;
  if (recoveryDays)
    draft.reasons.push(
      `${hardDays} hard session${hardDays === 1 ? '' : 's'} and ${recoveryDays} active-recovery day${recoveryDays === 1 ? '' : 's'} a week: an easy walk or ride, mobility and stretching, never counted as hard training.${splitReason.includes('Seven hard sessions') ? '' : ' Seven hard sessions a week would leave no time to recover.'}`,
    );

  // Focus areas: weekly sets and sessions a week with direct work.
  const sessionsTraining = (a: FocusArea) => {
    const n = hard.filter((w) => w.items.some((x) => trainsArea(x, a))).reduce((s, w) => s + occurrences(w), 0);
    return Math.round(n * 10) / 10;
  };
  // The same numbers as the plan's weekly breakdown: direct sets, then the estimated half sets from
  // exercises where the muscle only helps (presses for side delts, rows for biceps).
  const areaSets = new Map(weeklyAreaSets(draft, lookup).map((x) => [x.area, x]));
  const finalGains = baseline ? gains() : null;
  /** What a focus area gains on the plan without focus areas, in words (only what is true). */
  const gainWords = (a: FocusArea) => {
    const g = finalGains?.get(a === 'upper_chest' && focus.has('chest') ? 'chest' : a);
    if (!g) return '';
    const parts: string[] = [];
    if (g.gain >= 1) parts.push(`${round(g.gain)} more set${round(g.gain) === '1' ? '' : 's'}`);
    if (g.day) parts.push('one more day');
    if (g.exercise && !g.day) parts.push('one more exercise');
    if (g.earlier) parts.push('earlier in the session');
    return parts.length ? `: ${listJoin(parts)} than without a focus` : '';
  };
  const describe = (a: FocusArea) => {
    const x = areaSets.get(a);
    const extra = x && x.secondary >= 1 ? `, about ${round(x.direct + x.secondary)} in total` : '';
    return `${FOCUS_AREA_INFO[a].label.toLowerCase()} ${round(x?.direct ?? 0)} direct sets a week${extra} over ${times(sessionsTraining(a))}${gainWords(a)}`;
  };
  const lagging = new Set(i.lagging ?? []);
  const emphasised = [...focus].filter(([, l]) => l === 'emphasis').map(([a]) => a);
  const prioritised = [...focus].filter(([a, l]) => l === 'priority' && !lagging.has(a)).map(([a]) => a);
  if (emphasised.length) {
    const extra = emphasised.filter((a) => extraDays.has(a)).map((a) => `${FOCUS_AREA_INFO[a].label.toLowerCase()} on ${extraDays.get(a)}`);
    draft.reasons.push(`Extra emphasis (the most extra sets): ${emphasised.map(describe).join('; ')}.${extra.length ? ` An extra exercise adds a further day: ${listJoin(extra)}.` : ''}`);
  }
  if (prioritised.length) draft.reasons.push(`Priority (a few extra sets, trained before other accessories): ${prioritised.map(describe).join('; ')}.`);
  if (lagging.size) {
    const list = [...lagging].filter((a) => focus.has(a));
    if (list.length) draft.reasons.push(`Marked as lagging, so treated as a priority: ${list.map(describe).join('; ')}.`);
  }
  const label = (a: string) => (FOCUS_AREA_INFO[a as FocusArea]?.label ?? PRIORITY_AREAS[a as keyof typeof PRIORITY_AREAS]?.label ?? a.replace(/_/g, ' ')).toLowerCase();
  if (focus.size) {
    // Sets moved from other areas, summed per focus area.
    const shiftsBy = new Map<string, { sets: number; from: Set<string> }>();
    for (const mv of moved) {
      const g = shiftsBy.get(mv.to) ?? { sets: 0, from: new Set<string>() };
      g.sets += mv.sets;
      for (const f of mv.from) g.from.add(f);
      shiftsBy.set(mv.to, g);
    }
    // Only moves toward a focus area: the volume loop also moves sets to keep minimums (glutes,
    // calves), and listing those here read as if they were focus areas.
    const shifts = [...shiftsBy].filter(([a, g]) => g.sets >= 1 && focus.has(a as FocusArea)).map(([a, g]) => `${round(g.sets)} to ${label(a)}${g.from.size ? ` from ${listJoin([...g.from].map(label))}` : ''}`);
    draft.reasons.push(
      shifts.length
        ? `Focus areas get their extra sets by moving them, not by making the week longer: ${listJoin(shifts)} (sets a week).`
        : 'Focus areas get their extra sets within the same weekly workload.',
    );
    // Chest and upper chest are one muscle: counted once.
    const distinct = [...focus.keys()].filter((a) => !(a === 'upper_chest' && focus.has('chest'))).length;
    if (distinct >= 5)
      draft.reasons.push(
        `You chose ${distinct} focus areas. The extra work is shared between them, so each gets less than it would as one of two or three; prioritising everything is close to prioritising nothing. It works, but fewer focus areas would get more from it.`,
      );
    // 1.6 (TR-3): the difference from the plan without focus areas, measured, not assumed.
    if (baseline) {
      // A split change is stated with what the legs lose.
      if (baseline.split !== split) {
        const legDays = (d: PlanDraft) =>
          d.cycle.filter((k) => {
            const ss = k ? d.sessions.find((x) => x.key === k) : null;
            return !!ss && ss.exercises.some((e) => !isLightWork(e, lookup) && areasOfExercise(lookup(e.exerciseId)).some((a) => a === 'quads' || a === 'hamstrings'));
          }).length;
        const was = legDays(baseline);
        const now = legDays(draft);
        draft.reasons.push(
          `Your focus areas change the split from ${SPLIT_LABELS[baseline.split as GeneratedSplit] ?? baseline.split} to ${SPLIT_LABELS[split]}${now !== was ? `: legs go from ${was} day${was === 1 ? '' : 's'} a week to ${now}` : ''}. You can keep ${SPLIT_LABELS[baseline.split as GeneratedSplit] ?? baseline.split} by picking it.`,
        );
      }
      // Every other area that loses two sets a week or more is named, with the numbers.
      const before2 = new Map(weeklyAreaSets(baseline, lookup).map((x) => [x.area, x.total]));
      const losers = FOCUS_AREAS.filter((a) => !focus.has(a) && !(a === 'upper_chest' && focus.has('chest')) && (before2.get(a) ?? 0) - (areaSets.get(a)?.total ?? 0) >= 2 - 1e-9);
      if (losers.length)
        draft.reasons.push(
          `To make room, ${losers.length === 1 ? 'one area gets' : 'these areas get'} fewer sets a week than without focus areas (counting half sets where a muscle helps): ${listJoin(losers.map((a) => `${label(a)} ${fmt1(before2.get(a) ?? 0)} → ${fmt1(areaSets.get(a)?.total ?? 0)}`))}.`,
        );
      // A focus area that still gains on fewer than two counts is named, not glossed over.
      const thin = focusList.filter((a) => (finalGains?.get(a)?.count ?? 0) < 2);
      if (thin.length) {
        const names = listJoin(thin.map(label));
        draft.reasons.push(
          `${names.charAt(0).toUpperCase()}${names.slice(1)} ${thin.length === 1 ? 'gains' : 'gain'} little on the plan without focus areas: the sessions are full with the other focus areas and every main muscle's minimum. Fewer focus areas, longer sessions or another training day would make room.`,
        );
      }
    }
  }
  if (focus.size && split === 'priority') {
    const fw = works.find((w) => w.focusAreas);
    if (fw) draft.reasons.push(`The focus day trains ${listJoin(fw.focusAreas!.map((a) => FOCUS_AREA_INFO[a].label.toLowerCase()))} fresh, a third time each week.`);
  }

  // Exercises to avoid.
  if (avoidedHits.size) {
    const names = [...avoidedHits].map((id) => lookup(id)?.name ?? id);
    draft.reasons.push(`Left out ${names.length === 1 ? 'an exercise' : `${names.length} exercises`} you avoid (${listJoin(names.slice(0, 3))}${names.length > 3 ? ` and ${names.length - 3} more` : ''}); the next best fit takes each spot.`);
  }
  const notes = new Map<string, AvoidNote>();
  for (const n of avoidNotes) notes.set(`${n.session}|${n.slot}`, n);
  for (const n of notes.values()) {
    const label = getSlot(n.slot)?.label.toLowerCase() ?? n.slot;
    draft.reasons.push(
      n.replacement
        ? `Every ${label} you could do here is on your avoid list, so ${lookup(n.replacement)?.name ?? n.replacement} takes its place in ${n.session}.`
        : `Every ${label} you could do here is on your avoid list, so ${n.session} leaves it out.`,
    );
  }

  // Movements the equipment can't do (1.6, TR-6).
  const standIns = new Map<string, string[]>();
  const leftOut = new Set<string>();
  for (const n of standInNotes) {
    const label = getSlot(n.slot)?.label.toLowerCase() ?? n.slot;
    if (!n.replacement) leftOut.add(label);
    else {
      const name = lookup(n.replacement)?.name ?? n.replacement;
      const list = standIns.get(label) ?? [];
      if (!list.includes(name)) list.push(name);
      standIns.set(label, list);
    }
  }
  for (const [label, names] of standIns) draft.reasons.push(`No pull-up bar or pulldown here, so ${listJoin(names)} ${names.length === 1 ? 'stands' : 'stand'} in for the ${label}.`);
  for (const label of leftOut) if (!standIns.has(label)) draft.reasons.push(`No pull-up bar or pulldown here, and nothing else fits, so no session has a ${label}.`);

  // Volume style, effort and the user's own preferences.
  if (style === 'lvhe')
    draft.reasons.push(
      `Low volume: about 2 hard sets per exercise${i.level === 'advanced' ? ' (3 on main lifts)' : ''} and fewer exercises, so every set can be a hard one. ${P.compoundRir != null || P.isolationRir != null ? 'Effort follows your preferences.' : 'Low volume, high effort by default: 0–1 reps in reserve on machines and isolation work, while heavy barbell lifts stop 1–2 reps short, for safety.'}`,
    );
  if (style === 'high') draft.reasons.push(`Higher volume: more sets toward the top of the usual range, up to ${B.sessionSets} working sets in a session and ${B.weeklySets} a week.`);
  const prefParts: string[] = [];
  if (i.workingSets) prefParts.push(`${i.workingSets} working set${i.workingSets === 1 ? '' : 's'} per exercise`);
  const repsText = (r: [number, number] | undefined, rirN: number | undefined, kind: string) =>
    r || rirN != null ? `${kind}${r ? ` ${r[0]}–${r[1]} reps` : ''}${rirN != null ? ` at ${rirN} rep${rirN === 1 ? '' : 's'} in reserve` : ''}` : null;
  for (const t of [repsText(P.compoundReps, P.compoundRir, 'compounds'), repsText(P.isolationReps, P.isolationRir, 'isolation')]) if (t) prefParts.push(t);
  if (P.lastSetHarder) prefParts.push('the last set one rep closer to failure');
  const restText = (sec: number | undefined, kind: string) => (sec != null ? `${sec >= 120 ? `${Math.round((sec / 60) * 2) / 2} min` : `${sec} s`} rests on ${kind}` : null);
  for (const t of [restText(P.compoundRestSec, 'compounds'), restText(P.isolationRestSec, 'isolation')]) if (t) prefParts.push(t);
  if (P.warmups === 'none') prefParts.push('no planned warm-up sets');
  if (P.warmups === 'compounds') prefParts.push('a warm-up set before every loaded compound');
  if (prefParts.length) draft.reasons.push(`Your training preferences: ${listJoin(prefParts)}.`);
  const clamped = [...clampedRir].filter((id) => hard.some((w) => w.items.some((x) => x.exerciseId === id)));
  if (clamped.length) {
    const names = clamped.map((id) => lookup(id)?.name ?? id);
    draft.reasons.push(
      `${names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : listJoin(names)} stay${names.length === 1 ? 's' : ''} at least ${beginner ? 2 : 1} rep${beginner ? 's' : ''} short of failure, not the effort you chose: a heavy free-weight lift with no safety catch is where form breaks down near failure, for little extra growth. Machines, cables and isolation work take your setting as it is.`,
    );
  }
  const heldOut = [...heldBack].filter((id) => !hard.some((w) => w.items.some((x) => x.exerciseId === id)));
  if (beginner && heldOut.length) {
    const names = [...new Set(heldOut.map((id) => lookup(id)?.name ?? id))];
    draft.reasons.push(
      `As a beginner you get pulldowns, machines and assisted or lowering-only versions instead of the full ${listJoin(names.slice(0, 2).map((n) => n.toLowerCase()))}: they train the same muscles while you build the strength for the harder lift.`,
    );
  }
  const countDays = (pred: (x: Item) => boolean) => hard.filter((w) => w.items.some(pred)).reduce((n, w) => n + w.positions.length, 0);
  if (extras.mobility) {
    const n = countDays((x) => x.extra === 'mobility');
    if (n) draft.reasons.push(`Mobility: ${i.sessionMinutes >= 60 ? 'one or two drills' : 'a drill'} to warm up at the start of ${n === hardDays ? 'every session' : `${n} sessions a week`}.`);
  }
  if (extras.conditioning) {
    const n = countDays((x) => x.extra === 'conditioning');
    draft.reasons.push(n ? `Conditioning: a short interval finisher ${n === 1 ? 'once' : `${n} times`} a week, after the lifting.` : 'Conditioning: no session has time for a finisher. Longer sessions would make room.');
  }
  if (extras.cardio) {
    const n = countDays((x) => x.extra === 'cardio');
    draft.reasons.push(n ? `Cardio: 10–15 minutes at an easy to moderate pace at the end of ${n} session${n === 1 ? '' : 's'} a week.` : 'Cardio: no session has time for it. Longer sessions would make room.');
  }

  // 1.6 (TR-3): the smaller major areas are named too when they end below their minimum, and the
  // arms and delts when no session has time for a direct exercise for them.
  // Named below the area's minimum (half a set of leeway), and always below the coverage line
  // the plan is checked against: 4 sets a week for beginners, 6 otherwise, x0.7 on low volume.
  const coverLine = Math.round((beginner ? 4 : 6) * (style === 'lvhe' ? 0.7 : 1));
  const smallLine = Math.max(T.minor - 0.5, coverLine);
  const smallShort = (['front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'glutes', 'calves'] as const).filter((a) => !focus.has(a) && (areaSets.get(a)?.total ?? 0) < smallLine - 1e-9);
  if (smallShort.length)
    draft.reasons.push(
      `${listJoin(smallShort.map((a) => FOCUS_AREA_INFO[a].label.toLowerCase())).replace(/^./, (c) => c.toUpperCase())} get fewer than ${Math.max(T.minor, coverLine)} sets a week, counting half sets from lifts where they help. ${timeBound ? 'Longer sessions or another training day would add more.' : 'The higher volume setting would add more.'}`,
    );
  const noDirect = coverAreas.filter((a) => (a === 'side_delts' || a === 'rear_delts' || a === 'biceps' || a === 'triceps') && !hard.some((w) => w.items.some((x) => trainsArea(x, a))));
  if (noDirect.length)
    draft.reasons.push(
      `No session has room for a direct ${listJoin(noDirect.map((a) => FOCUS_AREA_INFO[a].label.toLowerCase()))} exercise within your time and set budget; presses and pulls train ${noDirect.length === 1 ? 'it' : 'them'} as helpers.`,
    );
  const short = (['chest', 'back', 'quads', 'hamstrings'] as const).filter((a) => areaSetsOf(vol, a) < T.lo - 0.5);
  if (short.length) {
    const names = listJoin(short.map((a) => PRIORITY_AREAS[a].label.toLowerCase()));
    const get = `get${short.length === 1 && !PRIORITY_AREAS[short[0]!].label.endsWith('s') ? 's' : ''} fewer than ${T.lo} sets a week`;
    draft.reasons.push(
      i.workingSets
        ? `With ${i.workingSets} set${i.workingSets === 1 ? '' : 's'} per exercise, ${names} ${get}. More sets per exercise, longer sessions or another training day would add more.`
        : timeBound
          ? `With this much time, ${names} ${get}. Longer sessions or another training day would add more.`
          : `Within the weekly workload, ${names} ${get}. The higher volume setting would add more.`,
    );
  }
  // 1.7: what was kept, locked or changed from the plan being rebuilt.
  const inPlan = (id: string) => hard.some((w) => w.items.some((x) => x.exerciseId === id));
  const keptIds = [...new Set([...keepBySession.values()].flatMap((m) => [...m.keys()]))];
  const keptCount = keptIds.filter(inPlan).length;
  if (keptIds.length && keptCount)
    draft.reasons.push(
      `${keptCount} of your ${keptIds.length} current exercises stay in the plan, so you keep building on the same numbers. Exercises change only where your answers need it${i.newBlock ? ' or a lift has stopped improving' : ''}.`,
    );
  const rotated = i.newBlock ? keptIds.filter((id) => !inPlan(id) && i.history?.get(id)?.trend === 'flat').map((id) => ({ id })) : [];
  if (rotated.length) {
    const names = [...new Set(rotated.map((k) => lookup(k.id)?.name ?? k.id))];
    draft.reasons.push(`${listJoin(names.slice(0, 3))} ${names.length === 1 ? 'has' : 'have'} stopped improving over your recent workouts, so a related exercise takes ${names.length === 1 ? 'its' : 'their'} place for this block.`);
  }
  if (lockedPlaced.length) draft.reasons.push(`Locked by you: ${listJoin(lockedPlaced.map((x) => `${x.name} (${x.session})`))}. Rebuilding the plan keeps ${lockedPlaced.length === 1 ? 'it' : 'them'}.`);
  draft.reasons.push(...lockNotes);
  return draft;
}

/** Muscles the per-session cap applies to. */
const PRIORITY_MUSCLES: Partial<Record<MuscleId, true>> = Object.fromEntries(FOCUS_AREAS.flatMap((a) => FOCUS_AREA_INFO[a].muscles).map((m) => [m, true]));

function areaSetsOf(muscles: Partial<Record<MuscleId, number>>, area: 'chest' | 'back' | 'quads' | 'hamstrings'): number {
  if (area === 'back') return Math.max(muscles.lats ?? 0, muscles.upper_back ?? 0);
  return muscles[area] ?? 0;
}

const round = (n: number) => String(Math.round(n));
const fmt1 = (n: number) => String(Math.round(n * 10) / 10);
const times = (n: number) => (n === 1 ? 'one session' : `${Number.isInteger(n) ? n : n.toFixed(1)} sessions`);
/** "a, b and c". */
export const listJoin = (xs: readonly string[], last = ' and ') => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')}${last}${xs[xs.length - 1]}`);
