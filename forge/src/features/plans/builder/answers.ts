/**
 * The plan builder's questionnaire as plain data: what each answer starts as (from the profile,
 * the training preferences and the active gym, so nothing known is asked again), how the answers
 * become the generator's input, and how they are saved back to the training preferences so the
 * next visit and other screens reuse them.
 *
 * Pure (no React, no database): the screen passes the profile in and saves what comes out.
 */
import { cleanKeys, splitKeys, type EquipmentKey } from '@/core/training/equipmentItems';
import { pickWeekdays, type GeneratedSplit, type GeneratorInput, type PlanExtras } from '@/core/training/planGenerator';
import { availableFromAccess } from '@/core/training/planResolve';
import { itemExclusions } from '@/features/plans/equipment';
import { FOCUS_AREA_INFO, type PlanEquipment, type PlanGoal, type PlanLevel, type PlanScheduleMode, type PremadePlan } from '@/core/training/planTypes';
import { EQUIPMENT, FOCUS_AREAS, type EquipmentPreference, type EquipmentType, type Experience, type FitnessGoal, type FocusArea, type FocusLevel, type MuscleId, type PrescriptionPrefs, type TrainingPrefs, type TrainingStyle, type VolumeStyle, type WarmupPref } from '@/core/types';

/** The three ways into the builder. */
export type BuilderPath = 'recommended' | 'premade' | 'scratch';

export interface BuilderAnswers {
  /** Days a week free to train (1–7; seven = hard sessions plus active recovery). */
  days: number;
  mode: PlanScheduleMode;
  /** Fixed training weekdays, 0 = Monday (calendar mode). */
  weekdays: number[];
  /** Weekdays to keep free, 0 = Monday (from the training preferences; places recovery days). */
  restDays: number[];
  /** Minutes per session. */
  minutes: number;
  goal: PlanGoal;
  level: PlanLevel;
  place: PlanEquipment;
  /** In a full gym: machines, free weights, cables or a mix. */
  style: EquipmentPreference;
  /**
   * 1.5.1: equipment kinds and specific items (leg press, pec deck, adjustable bench…) that are
   * not there. Starts from the active gym's profile. Missing (older answers): the gym's kinds.
   */
  missing?: EquipmentKey[];
  /**
   * 1.6 (TR-5): a pull-up bar at home. Home places assume there is none until the user ticks it
   * (it used to be ticked by default, so plans prescribed pull-ups the user couldn't do).
   */
  homeBar?: boolean;
  focus: Partial<Record<FocusArea, FocusLevel>>;
  lagging: FocusArea[];
  /** Exercise IDs never to put in the plan (hidden exercises are added when the plan is built). */
  avoid: string[];
  volumeStyle: VolumeStyle;
  extras: Required<PlanExtras>;
  /** Working sets per exercise (2–5); null = by experience. */
  workingSets: number | null;
  /** The 1.4 "usual rep range" (secondary lifts), kept for older saves until compound reps are chosen. */
  repRange: [number, number] | null;
  /** Reps, effort, rests and warm-ups the user chose (each missing field is automatic). */
  prescription: PrescriptionPrefs;
  split: GeneratedSplit | null;
}

/** Where a prefilled answer came from (shown next to the question). */
export type AnswerSource = 'builder' | 'profile' | 'prefs' | 'gym';

export const DAY_CHOICES = [1, 2, 3, 4, 5, 6, 7] as const;
export const MINUTE_CHOICES = [30, 45, 60, 75, 90, 120] as const;
export const SET_CHOICES = [2, 3, 4, 5] as const;
export const REP_CHOICES: readonly (readonly [number, number])[] = [
  [3, 6],
  [5, 8],
  [6, 10],
  [8, 12],
  [10, 15],
  [12, 20],
];
/** Rep ranges offered for compound lifts and for isolation work. */
export const COMPOUND_REP_CHOICES: readonly (readonly [number, number])[] = [
  [3, 5],
  [4, 6],
  [5, 8],
  [6, 8],
  [6, 10],
  [8, 12],
];
export const ISOLATION_REP_CHOICES: readonly (readonly [number, number])[] = [
  [8, 12],
  [8, 15],
  [10, 15],
  [12, 20],
  [15, 25],
];
/** Reps in reserve offered (0 = to failure). */
export const RIR_CHOICES = [0, 1, 2, 3] as const;
/** Rests offered, seconds. */
export const COMPOUND_REST_CHOICES = [90, 120, 180, 240, 300] as const;
export const ISOLATION_REST_CHOICES = [45, 60, 90, 120, 180] as const;
export const WARMUP_CHOICES: readonly WarmupPref[] = ['auto', 'compounds', 'none'];

const validReps = (r: unknown): r is [number, number] => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(n)) && r[0] >= 1 && r[1] <= 50 && r[0] < r[1];
const validNum = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;

/** Only valid prescription fields survive (saved data may be older or hand-edited). */
export function cleanPrescription(raw: unknown): PrescriptionPrefs {
  const out: PrescriptionPrefs = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (validReps(r.compoundReps)) out.compoundReps = [r.compoundReps[0], r.compoundReps[1]];
  if (validReps(r.isolationReps)) out.isolationReps = [r.isolationReps[0], r.isolationReps[1]];
  if (validNum(r.compoundRir, 0, 5)) out.compoundRir = Math.round(r.compoundRir);
  if (validNum(r.isolationRir, 0, 5)) out.isolationRir = Math.round(r.isolationRir);
  if (validNum(r.compoundRestSec, 15, 600)) out.compoundRestSec = Math.round(r.compoundRestSec);
  if (validNum(r.isolationRestSec, 15, 600)) out.isolationRestSec = Math.round(r.isolationRestSec);
  if (r.warmups === 'none' || r.warmups === 'compounds') out.warmups = r.warmups;
  if (r.lastSetHarder === true) out.lastSetHarder = true;
  return out;
}

/** Whether anything in the prescription is set by the user (else it is all automatic). */
export const hasPrescription = (p: PrescriptionPrefs | null | undefined) => !!p && Object.keys(cleanPrescription(p)).length > 0;

/**
 * The user's example of a custom prescription, offered as a one-tap starting point (never a
 * default): two hard sets per exercise, compounds 6–8 reps and isolation 8–15, about 1 rep in
 * reserve with the last set a rep closer, longer rests, and a warm-up before each compound.
 */
export const TWO_HARD_SETS: { workingSets: number; prescription: PrescriptionPrefs } = {
  workingSets: 2,
  prescription: { compoundReps: [6, 8], isolationReps: [8, 15], compoundRir: 1, isolationRir: 1, lastSetHarder: true, compoundRestSec: 180, isolationRestSec: 120, warmups: 'compounds' },
};

/** More focus areas than this and the builder suggests picking fewer (each costs recovery and time). */
export const FOCUS_SOFT_LIMIT = 6;

const nearest = (v: number, list: readonly number[]) => list.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), list[0]!);
const clampDays = (n: number) => Math.max(1, Math.min(7, Math.round(n) || 3));
const isFocusArea = (a: unknown): a is FocusArea => typeof a === 'string' && (FOCUS_AREAS as readonly string[]).includes(a);
const GOALS: readonly PlanGoal[] = ['hypertrophy', 'strength', 'powerlifting', 'general'];
const PLACES: readonly PlanEquipment[] = ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'];

/** The goal a plan is built for, from the training style or the main fitness goal. */
export function goalFromProfile(style: TrainingStyle | undefined, goal: FitnessGoal | null | undefined): PlanGoal {
  if (style === 'hypertrophy') return 'hypertrophy';
  if (style === 'strength' || style === 'powerbuilding') return 'strength';
  if (style === 'general' || style === 'athletic' || style === 'endurance') return 'general';
  if (!goal || goal === 'muscle_building' || goal === 'recomposition' || goal === 'fat_loss') return 'hypertrophy';
  if (goal === 'strength') return 'strength';
  return 'general';
}

/** Where the user trains, from the profile's equipment answers. */
export function placeFromAccess(a: readonly string[]): PlanEquipment {
  if (!a.length || a.includes('commercial_gym') || a.includes('home_gym')) return 'gym';
  if (a.includes('machines') && !a.includes('dumbbells')) return 'machines';
  if (a.includes('dumbbells')) return 'home_dumbbell';
  if (a.includes('kettlebells') || a.includes('bands')) return 'minimal';
  return 'bodyweight';
}

/** Focus areas from the 1.4 priority muscles (each at normal priority). */
export function focusFromMuscles(muscles: readonly MuscleId[] | undefined): Partial<Record<FocusArea, FocusLevel>> {
  const out: Partial<Record<FocusArea, FocusLevel>> = {};
  for (const m of muscles ?? []) if (isFocusArea(m)) out[m] = 'priority';
  return out;
}

/** Muscles of the focus areas, emphasis first (kept in the 1.4 field for older screens). */
export function musclesFromFocus(focus: Partial<Record<FocusArea, FocusLevel>>): MuscleId[] {
  const areas = (Object.keys(focus) as FocusArea[]).filter(isFocusArea).sort((a, b) => (focus[a] === focus[b] ? 0 : focus[a] === 'emphasis' ? -1 : 1));
  return [...new Set(areas.flatMap((a) => FOCUS_AREA_INFO[a].muscles))];
}

/** Only known areas and levels survive (saved data may be older or hand-edited). */
export function cleanFocus(raw: unknown): Partial<Record<FocusArea, FocusLevel>> {
  const out: Partial<Record<FocusArea, FocusLevel>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const a of FOCUS_AREAS) {
    const l = (raw as Record<string, unknown>)[a];
    if (l === 'priority' || l === 'emphasis') out[a] = l;
  }
  return out;
}

const validRange = (r: unknown): r is [number, number] => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isFinite(n)) && r[0] >= 1 && r[1] <= 50 && r[0] < r[1];

/** What the profile needs to provide for the prefill. */
export interface ProfileFacts {
  training_days: readonly number[];
  session_minutes: number;
  experience: Experience;
  equipment_access: readonly string[];
  training_prefs: TrainingPrefs | null | undefined;
}

export interface Prefill {
  answers: BuilderAnswers;
  /** Which answers were already known, and from where. */
  from: Partial<Record<keyof BuilderAnswers, AnswerSource>>;
}

/**
 * Starting answers: the builder's own saved answers first (a previous visit), then the training
 * preferences, then the profile; anything unknown gets a sensible default. Rest days are stored
 * Sunday-first in the preferences and converted to Monday-first here.
 */
export function prefillAnswers(p: ProfileFacts, opts: { goal?: FitnessGoal | null; gymMissing?: readonly string[] | null } = {}): Prefill {
  const tp: TrainingPrefs = p.training_prefs ?? {};
  const saved = tp.planBuilder ?? {};
  const from: Prefill['from'] = {};
  const mark = <K extends keyof BuilderAnswers>(k: K, src: AnswerSource | null) => {
    if (src) from[k] = src;
  };

  const profileDays = [...new Set(p.training_days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  const days = saved.days ? clampDays(saved.days) : profileDays.length ? clampDays(profileDays.length) : 3;
  mark('days', saved.days ? 'builder' : profileDays.length ? 'profile' : null);

  const restDays = [...new Set((tp.restDays ?? []).filter((d) => d >= 0 && d <= 6).map((d) => (d + 6) % 7))].sort((a, b) => a - b);
  const savedWeekdays = (saved.weekdays ?? []).filter((d) => d >= 0 && d <= 6);
  const weekdays = savedWeekdays.length === days ? [...savedWeekdays].sort((a, b) => a - b) : pickWeekdays(days, { preferred: profileDays, restDays });
  mark('weekdays', savedWeekdays.length === days ? 'builder' : profileDays.length === days ? 'profile' : null);

  const mode: PlanScheduleMode = tp.schedule === 'rotation' ? 'rotation' : 'calendar';
  mark('mode', tp.schedule ? 'prefs' : null);

  const minutes = nearest(saved.minutes || p.session_minutes || 60, MINUTE_CHOICES);
  mark('minutes', saved.minutes ? 'builder' : p.session_minutes ? 'profile' : null);

  const goal = saved.goal && GOALS.includes(saved.goal) ? saved.goal : goalFromProfile(tp.style, opts.goal);
  mark('goal', saved.goal ? 'builder' : tp.style || opts.goal ? 'profile' : null);

  const level: PlanLevel = p.experience ?? 'beginner';
  mark('level', p.experience ? 'profile' : null);

  const place = saved.place && PLACES.includes(saved.place) ? saved.place : placeFromAccess(p.equipment_access);
  mark('place', saved.place ? 'builder' : p.equipment_access.length ? 'profile' : null);

  const style: EquipmentPreference = tp.equipmentPref ?? 'mixed';
  mark('style', tp.equipmentPref ? 'prefs' : null);

  // Specific equipment: the active gym's profile when there is one, else the last plan's answer.
  const missing = opts.gymMissing ? cleanKeys(opts.gymMissing) : saved.missing ? cleanKeys(saved.missing) : undefined;
  mark('missing', opts.gymMissing ? (missing?.length ? 'gym' : null) : saved.missing ? 'builder' : null);

  const focus = tp.focus ? cleanFocus(tp.focus) : focusFromMuscles(tp.priorityMuscles);
  mark('focus', tp.focus || tp.priorityMuscles?.length ? 'prefs' : null);
  const lagging = [...new Set((tp.lagging ?? []).filter(isFocusArea))];
  mark('lagging', tp.lagging?.length ? 'prefs' : null);
  const avoid = [...new Set((tp.avoidExercises ?? []).filter((x) => typeof x === 'string' && x))];
  mark('avoid', tp.avoidExercises?.length ? 'prefs' : null);
  const volumeStyle: VolumeStyle = tp.volumeStyle === 'lvhe' || tp.volumeStyle === 'high' ? tp.volumeStyle : 'standard';
  mark('volumeStyle', tp.volumeStyle ? 'prefs' : null);
  const extras = { cardio: !!tp.extras?.cardio, mobility: !!tp.extras?.mobility, conditioning: !!tp.extras?.conditioning };
  mark('extras', tp.extras ? 'prefs' : null);
  const workingSets = tp.workingSets && (SET_CHOICES as readonly number[]).includes(tp.workingSets) ? tp.workingSets : null;
  mark('workingSets', workingSets ? 'prefs' : null);
  const prescription = cleanPrescription(tp.prescription);
  mark('prescription', Object.keys(prescription).length ? 'prefs' : null);
  // The 1.4 rep range only matters until compound reps are chosen (which replace it).
  const repRange = !prescription.compoundReps && validRange(tp.repRange) ? ([tp.repRange[0], tp.repRange[1]] as [number, number]) : null;
  mark('repRange', repRange ? 'prefs' : null);

  return {
    answers: { days, mode, weekdays, restDays, minutes, goal, level, place, style, ...(missing ? { missing } : null), ...(saved.homeBar === true ? { homeBar: true } : null), focus, lagging, avoid, volumeStyle, extras, workingSets, repRange, prescription, split: null },
    from,
  };
}

/** Everything the plan engine can use, except the gym's equipment (bodyweight is always allowed). */
const ALL_EQUIPMENT: readonly EquipmentType[] = EQUIPMENT;

export interface InputEnv {
  /** The profile's equipment answers. */
  access: readonly string[];
  /** Exercises hidden in the library: never suggested. */
  hidden?: Iterable<string>;
  /** Equipment marked unavailable at the active gym. */
  unavailable?: readonly EquipmentType[];
}

/**
 * The answers after a change. A split picked on the split step belongs to the days and focus it
 * was picked for: changing either goes back to the suggestion, which follows the new answers
 * (1.6, TR-17; going back used to keep the old split, so a new focus was never re-suggested).
 */
export function withAnswers(prev: BuilderAnswers, patch: Partial<BuilderAnswers>): BuilderAnswers {
  const resplit = !('split' in patch) && !!prev.split && (['days', 'focus', 'lagging'] as const).some((k) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(prev[k]));
  return { ...prev, ...patch, ...(resplit ? { split: null } : null) };
}

/** Places where a pull-up bar is not assumed. */
export const HOME_PLACES: readonly PlanEquipment[] = ['home_dumbbell', 'minimal', 'bodyweight'];

/**
 * What isn't there for the plan: the answers' specific equipment, plus the pull-up bar at a home
 * place until the user ticks it. Undefined when nothing was said (older answers at a gym).
 */
export function missingFor(a: Pick<BuilderAnswers, 'place' | 'missing' | 'homeBar'>): EquipmentKey[] | undefined {
  if (!HOME_PLACES.includes(a.place)) return a.missing;
  const rest = (a.missing ?? []).filter((k) => k !== 'pullup_bar');
  return a.homeBar ? rest : [...rest, 'pullup_bar' as EquipmentKey];
}

/**
 * Equipment for the plan: the profile's kit when it describes this place, minus what isn't there
 * (the answers' specific equipment, or for older answers the active gym's missing kinds).
 */
export function availableFor(a: Pick<BuilderAnswers, 'place' | 'missing'> & Partial<Pick<BuilderAnswers, 'homeBar'>>, env: Pick<InputEnv, 'access' | 'unavailable'>): Set<EquipmentType> | null {
  const own = a.place === placeFromAccess(env.access) ? availableFromAccess(env.access) : null;
  const said = missingFor(a);
  const missing: EquipmentType[] = (said ? splitKeys(said).kinds : (env.unavailable ?? [])).filter((e) => e !== 'bodyweight');
  if (!missing.length) return own;
  const base = own ?? new Set<EquipmentType>(ALL_EQUIPMENT);
  return new Set([...base].filter((e) => !missing.includes(e)));
}

/** The generator's input for these answers. Hidden exercises join the avoid list; 1.4 priorities are not used. */
export function toGeneratorInput(a: BuilderAnswers, env: InputEnv): GeneratorInput {
  const lagging = a.lagging.filter(isFocusArea);
  return {
    daysPerWeek: clampDays(a.days),
    sessionMinutes: a.minutes,
    goal: a.goal,
    level: a.level,
    equipment: a.place,
    style: a.place === 'gym' ? a.style : null,
    available: availableFor(a, env),
    ...(missingFor(a) && itemExclusions(missingFor(a)).size ? { unavailableExercises: itemExclusions(missingFor(a)) } : null),
    focus: cleanFocus(a.focus),
    lagging: lagging.length ? lagging : null,
    avoid: new Set([...(env.hidden ?? []), ...a.avoid]),
    volumeStyle: a.volumeStyle,
    extras: { ...a.extras },
    workingSets: a.workingSets,
    repRange: a.prescription?.compoundReps ? null : a.repRange,
    prescription: hasPrescription(a.prescription) ? cleanPrescription(a.prescription) : null,
    scheduleMode: a.mode,
    weekdays: a.mode === 'calendar' && a.days < 7 ? [...a.weekdays] : null,
    restDays: a.restDays.length ? [...a.restDays] : null,
    split: a.split,
  };
}

/** A stable key for an input (sets as sorted lists), to tell when the plan must be rebuilt. */
export function inputKey(i: GeneratorInput): string {
  return JSON.stringify({
    ...i,
    available: i.available ? [...i.available].sort() : null,
    avoid: i.avoid ? [...i.avoid].sort() : null,
    unavailableExercises: i.unavailableExercises ? [...i.unavailableExercises].sort() : null,
  });
}

/**
 * The training preferences with these answers saved: focus (and the 1.4 priority muscles kept in
 * step), lagging areas, exercises to avoid, volume style, extras, equipment preference, schedule,
 * sets, reps, effort, rests and warm-ups, and the builder's own answers (days, minutes, goal, place, weekdays) that have no
 * other home. Other preferences are kept as they are. Session length and training days in the
 * profile are not changed (nutrition reads them); experience is returned for the profile.
 */
export function savedPrefs(prev: TrainingPrefs | null | undefined, a: BuilderAnswers): TrainingPrefs {
  const p: TrainingPrefs = { ...(prev ?? {}) };
  const focus = cleanFocus(a.focus);
  p.focus = focus;
  p.priorityMuscles = musclesFromFocus(focus).slice(0, 4);
  p.lagging = a.lagging.filter((x) => isFocusArea(x));
  p.avoidExercises = [...new Set(a.avoid)];
  p.volumeStyle = a.volumeStyle;
  p.extras = { cardio: a.extras.cardio, mobility: a.extras.mobility, conditioning: a.extras.conditioning };
  if (a.place === 'gym') p.equipmentPref = a.style;
  p.schedule = a.mode === 'rotation' ? 'rotation' : 'weekdays';
  if (a.workingSets) p.workingSets = a.workingSets;
  else delete p.workingSets;
  const prescription = cleanPrescription(a.prescription);
  if (Object.keys(prescription).length) p.prescription = prescription;
  else delete p.prescription;
  // Older screens read one "usual rep range": compound reps stand in for it once chosen.
  const reps = prescription.compoundReps ?? a.repRange;
  if (reps) p.repRange = [reps[0], reps[1]];
  else delete p.repRange;
  p.planBuilder = {
    ...(prev?.planBuilder ?? {}),
    days: clampDays(a.days),
    minutes: a.minutes,
    goal: a.goal,
    place: a.place,
    ...(a.mode === 'calendar' && a.days < 7 ? { weekdays: [...a.weekdays].sort((x, y) => x - y) } : null),
    ...(a.missing ? { missing: cleanKeys(a.missing) } : null),
  };
  if (a.homeBar) p.planBuilder.homeBar = true;
  else delete p.planBuilder.homeBar;
  return p;
}

/**
 * Training preferences with new sets and prescription choices (Settings › Training preferences).
 * Compound reps also stand in for the 1.4 "usual rep range"; automatic fields are removed.
 */
export function prefsWithPrescription(prev: TrainingPrefs, v: { workingSets: number | null; prescription: PrescriptionPrefs; legacyReps: [number, number] | null }): TrainingPrefs {
  const p: TrainingPrefs = { ...prev };
  if (v.workingSets) p.workingSets = v.workingSets;
  else delete p.workingSets;
  const prescription = cleanPrescription(v.prescription);
  if (Object.keys(prescription).length) p.prescription = prescription;
  else delete p.prescription;
  const reps = prescription.compoundReps ?? v.legacyReps;
  if (reps) p.repRange = [reps[0], reps[1]];
  else delete p.repRange;
  return p;
}

/** The profile change for "Remember these answers". */
export function profilePatch(prev: Pick<ProfileFacts, 'training_prefs' | 'experience'>, a: BuilderAnswers): { training_prefs: TrainingPrefs; experience: Experience } {
  return { training_prefs: savedPrefs(prev.training_prefs, a), experience: a.level };
}

/** The tap cycle on the muscle diagram: off → priority → extra emphasis → off. */
export function nextFocusLevel(l: FocusLevel | undefined): FocusLevel | undefined {
  return l === undefined ? 'priority' : l === 'priority' ? 'emphasis' : undefined;
}

/** Answers with one area moved to its next level (lagging is cleared with the area). */
export function cycleFocus(a: Pick<BuilderAnswers, 'focus' | 'lagging'>, area: FocusArea): { focus: Partial<Record<FocusArea, FocusLevel>>; lagging: FocusArea[] } {
  const next = nextFocusLevel(a.focus[area]);
  const focus = { ...a.focus };
  if (next) focus[area] = next;
  else delete focus[area];
  return { focus, lagging: next ? a.lagging : a.lagging.filter((x) => x !== area) };
}

/** Sets one area's level directly (the list's own control). */
export function setFocusLevel(a: Pick<BuilderAnswers, 'focus' | 'lagging'>, area: FocusArea, level: FocusLevel | null): { focus: Partial<Record<FocusArea, FocusLevel>>; lagging: FocusArea[] } {
  const focus = { ...a.focus };
  if (level) focus[area] = level;
  else delete focus[area];
  return { focus, lagging: level ? a.lagging : a.lagging.filter((x) => x !== area) };
}

const LEVEL_RANK: Record<PlanLevel, number> = { beginner: 0, intermediate: 1, advanced: 2 };
/** Places whose plans can be trained in each place (a full gym can do any plan). */
const PLACE_FITS: Record<PlanEquipment, readonly PlanEquipment[]> = {
  gym: ['gym', 'machines', 'home_dumbbell', 'minimal', 'bodyweight'],
  machines: ['machines'],
  home_dumbbell: ['home_dumbbell', 'bodyweight'],
  minimal: ['minimal', 'home_dumbbell', 'bodyweight'],
  bodyweight: ['bodyweight'],
};

/**
 * How well a premade plan fits the answers (days, equipment, level, goal), with plain reasons.
 * Used to order the "start from a premade plan" list; every plan stays available.
 */
export function planFit(p: Pick<PremadePlan, 'daysPerWeek' | 'equipment' | 'level' | 'goal'>, a: Pick<BuilderAnswers, 'days' | 'place' | 'level' | 'goal'>): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const dayDiff = Math.abs(p.daysPerWeek - a.days);
  if (!dayDiff) {
    score += 4;
    reasons.push(`Your ${a.days} day${a.days === 1 ? '' : 's'} a week`);
  } else score -= dayDiff * 1.5;
  if (!PLACE_FITS[a.place].includes(p.equipment)) score -= 8;
  else if (p.equipment === a.place) {
    score += 2;
    reasons.push('Your equipment');
  }
  const levelDiff = LEVEL_RANK[p.level] - LEVEL_RANK[a.level];
  if (levelDiff > 0) score -= 3 * levelDiff;
  else if (!levelDiff) {
    score += 2;
    reasons.push('Your level');
  }
  if (p.goal === a.goal) {
    score += 1;
    reasons.push('Your goal');
  }
  return { score, reasons };
}

/** Premade plans ordered by fit (ties keep library order). */
export function rankPlans<P extends Pick<PremadePlan, 'daysPerWeek' | 'equipment' | 'level' | 'goal'>>(plans: readonly P[], a: Pick<BuilderAnswers, 'days' | 'place' | 'level' | 'goal'>): { plan: P; score: number; reasons: string[] }[] {
  return plans
    .map((plan, i) => ({ plan, i, ...planFit(plan, a) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .map(({ plan, score, reasons }) => ({ plan, score, reasons }));
}
