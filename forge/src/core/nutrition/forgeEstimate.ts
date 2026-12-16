/**
 * The Forge estimate (1.6): maintenance energy as a continuous sum of parts, built only from
 * what the person does NOW. It replaces the classic multiplier as the default (audit NC-1 to
 * NC-5, docs/nutrition-calculations.md).
 *
 *   RMR       Mifflin–St Jeor; Katch–McArdle only with body fat 5–50 % (an estimate itself)
 *   Base      RMR × base PAL for the work day. Base PAL already holds digestion and incidental
 *             movement but NOT walking: desk = the FAO/WHO/UNU office day (36.7 ÷ 24) with its
 *             walking hour replaced by an hour at PAR 1.4 → 34.9 ÷ 24 = 1.454; the other work
 *             days add non-walking work only (+0.10 standing, +0.15 physical, +0.275 heavy)
 *   Steps     every step above a 2,500-step baseline, walking at 3.5 MET and 100 steps a
 *             minute, net of the 1.4 × RMR already in the base, ÷ 0.9 for digestion
 *   Exercise  per session type and length: (MET × 3.5 × kg ÷ 200 − 1.4 × RMR ÷ 1,440) kcal a
 *             minute ÷ 0.9, averaged over the week. Effort changes the MET of cardio only;
 *             lifting is a band (3.5–5.0 MET) whose spread goes into the range
 *
 * Nothing is counted twice: walking only through steps, work only through the base, and when
 * the step count includes workouts, walks and runs are only counted through steps.
 *
 * The defaults marked "engineering default" are Forge's assumptions, not verified constants.
 * Pure: no database, no UI.
 */
import type { OccupationType, Sex, StandardActivity } from '../types';
import { katchMcArdle, mifflinStJeor, type BmrMethod } from './rmr';

// ───────────────────────── Current activity ─────────────────────────

export const SESSION_TYPES = ['resistance', 'circuit', 'run', 'cycle', 'swim', 'sport', 'walk'] as const;
export type SessionType = (typeof SESSION_TYPES)[number];

export const CARDIO_EFFORTS = ['easy', 'moderate', 'hard'] as const;
export type CardioEffort = (typeof CARDIO_EFFORTS)[number];

export const SESSION_TYPE_LABELS: Record<SessionType, { label: string; hint: string }> = {
  resistance: { label: 'Weights', hint: 'Traditional sets with rests: free weights, machines, bodyweight' },
  circuit: { label: 'Circuits', hint: 'Circuit or conditioning work with little rest' },
  run: { label: 'Running', hint: 'Running or jogging' },
  cycle: { label: 'Cycling', hint: 'Road, trail or indoor bike' },
  swim: { label: 'Swimming', hint: 'Laps or open water' },
  sport: { label: 'Sport', hint: 'Field or court sport: football, basketball, tennis…' },
  walk: { label: 'Walking', hint: 'Walks or hikes as a workout' },
};

export const CARDIO_EFFORT_LABELS: Record<CardioEffort, { label: string; hint: string }> = {
  easy: { label: 'Easy', hint: 'You could hold a conversation' },
  moderate: { label: 'Moderate', hint: 'Breathing harder, a few words at a time' },
  hard: { label: 'Hard', hint: 'Hard to talk; intervals or racing' },
};

/** Only cardio asks for effort: a lifting session's cost depends little on how close to failure the sets are (NC-3). */
export const usesEffort = (t: SessionType): boolean => t !== 'resistance';

export interface ActivitySession {
  type: SessionType;
  /** Sessions a week now (fractions allowed, e.g. 0.5 = every other week). */
  perWeek: number;
  /** Typical length of one session, minutes. */
  minutes: number;
  /** Cardio only; null = moderate. Ignored for weights. */
  effort?: CardioEffort | null;
}

/**
 * What the person does NOW (`profile.current_activity_json`). Planned training is never stored
 * here: it is a what-if (NC-2).
 */
export interface CurrentActivity {
  sessions: ActivitySession[];
  /** Whether the step count already includes workouts (a watch worn during runs and walks). */
  stepsIncludeWorkouts?: boolean | null;
  /** Where the sessions came from: the person's answer or logged workouts they accepted. */
  source?: 'answer' | 'logged' | null;
  updatedAt?: number | null;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A stored current activity cleaned up (unknown types and empty rows dropped); null when not an object. */
export function normalizeCurrentActivity(raw: unknown): CurrentActivity | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { sessions?: unknown; stepsIncludeWorkouts?: unknown; source?: unknown; updatedAt?: unknown };
  const sessions: ActivitySession[] = [];
  for (const s of Array.isArray(r.sessions) ? r.sessions : []) {
    if (!s || typeof s !== 'object') continue;
    const x = s as { type?: unknown; perWeek?: unknown; minutes?: unknown; effort?: unknown };
    if (!SESSION_TYPES.includes(x.type as SessionType) || !finite(x.perWeek) || !finite(x.minutes)) continue;
    const perWeek = Math.max(0, Math.min(21, x.perWeek));
    const minutes = Math.max(0, Math.min(600, x.minutes));
    if (perWeek <= 0 || minutes <= 0) continue;
    const effort = CARDIO_EFFORTS.includes(x.effort as CardioEffort) ? (x.effort as CardioEffort) : null;
    sessions.push({ type: x.type as SessionType, perWeek, minutes, effort: usesEffort(x.type as SessionType) ? effort : null });
  }
  return {
    sessions,
    stepsIncludeWorkouts: typeof r.stepsIncludeWorkouts === 'boolean' ? r.stepsIncludeWorkouts : null,
    source: r.source === 'logged' || r.source === 'answer' ? r.source : null,
    updatedAt: finite(r.updatedAt) ? r.updatedAt : null,
  };
}

/** Sessions a week across every type. */
export const totalSessions = (a: Pick<CurrentActivity, 'sessions'> | null | undefined): number => (a?.sessions ?? []).reduce((s, x) => s + x.perWeek, 0);

/** Exercise hours a week across every type. */
export const exerciseHours = (a: Pick<CurrentActivity, 'sessions'> | null | undefined): number => (a?.sessions ?? []).reduce((s, x) => s + (x.perWeek * x.minutes) / 60, 0);

/**
 * Current activity from the fields 1.5 kept: `current_sessions_per_week` (null = unknown, never
 * the planned days) and the single session length, read as weight training (the only kind 1.5
 * asked about). Returns null when the count is unknown.
 */
export function legacyCurrentActivity(sessionsPerWeek: number | null | undefined, sessionMinutes: number | null | undefined): CurrentActivity | null {
  if (!finite(sessionsPerWeek)) return null;
  const n = Math.max(0, Math.min(14, sessionsPerWeek));
  const minutes = finite(sessionMinutes) && sessionMinutes > 0 ? sessionMinutes : 60;
  return { sessions: n > 0 ? [{ type: 'resistance', perWeek: n, minutes }] : [], stepsIncludeWorkouts: null, source: 'answer', updatedAt: null };
}

// ───────────────────────── Assumptions ─────────────────────────

export interface ForgeAssumptions {
  /** Base PAL by work day: includes digestion and incidental movement, excludes walking. */
  basePal: Record<OccupationType, number>;
  /** Steps below this are inside the base (engineering default 2,500). */
  stepBaseline: number;
  /** Walking intensity used for steps (3.5 MET at 100 steps a minute). */
  stepMet: number;
  stepsPerMinute: number;
  /** Part of resting energy already counted by the base during any activity (1.4 × RMR). */
  baselineFactor: number;
  /** Thermic effect of food added to extra activity (÷ 0.9). */
  tef: number;
  /** Weight training: a band, not a choice (traditional sets). */
  resistanceMet: { low: number; high: number };
  /** Cardio METs by effort. */
  cardioMet: Record<Exclude<SessionType, 'resistance'>, Record<CardioEffort, number>>;
  /** Steps assumed when they are not known, by work day. */
  typicalSteps: Record<OccupationType, number>;
}

/** desk = FAO/WHO/UNU office day (36.7 PAR-hours ÷ 24) with its walking hour (PAR 3.2) replaced by an hour at PAR 1.4. */
export const DESK_BASE_PAL = (36.7 - 3.2 + 1.4) / 24;

/**
 * Defaults. Desk base PAL is derived from FAO/WHO/UNU 2004 (chapter 5, read in full for the
 * audit); the work-day adders, the step baseline and every MET value are engineering defaults
 * (the METs follow the Compendium of Physical Activities, whose values were not re-verified).
 */
export const DEFAULT_ASSUMPTIONS: ForgeAssumptions = {
  basePal: { desk: DESK_BASE_PAL, standing: DESK_BASE_PAL + 0.1, physical: DESK_BASE_PAL + 0.15, heavy: DESK_BASE_PAL + 0.275 },
  stepBaseline: 2500,
  stepMet: 3.5,
  stepsPerMinute: 100,
  baselineFactor: 1.4,
  tef: 0.1,
  resistanceMet: { low: 3.5, high: 5.0 },
  cardioMet: {
    circuit: { easy: 4.3, moderate: 6.0, hard: 8.0 },
    run: { easy: 8.3, moderate: 9.8, hard: 11.0 },
    cycle: { easy: 5.8, moderate: 7.5, hard: 10.0 },
    swim: { easy: 5.8, moderate: 7.0, hard: 9.8 },
    sport: { easy: 6.0, moderate: 7.0, hard: 8.0 },
    walk: { easy: 3.0, moderate: 3.5, hard: 5.0 },
  },
  typicalSteps: { desk: 6000, standing: 9000, physical: 11000, heavy: 12000 },
};

/** What the person can change under "Adjust assumptions". Anything left out keeps the default. */
export interface AssumptionOverrides {
  /** Base PAL for their work day. */
  basePal?: number | null;
  stepBaseline?: number | null;
  /** One MET for weight training instead of the 3.5–5.0 band. */
  resistanceMet?: number | null;
  /** Multiplies every cardio MET (e.g. 0.9 if a watch says cardio costs less). */
  cardioScale?: number | null;
}

/** Plausible bounds for edited assumptions (outside them the default is used). */
export const ASSUMPTION_BOUNDS = { basePal: [1.3, 2.0], stepBaseline: [0, 6000], resistanceMet: [2.5, 8], cardioScale: [0.5, 1.5] } as const;

const inBounds = (v: number | null | undefined, [lo, hi]: readonly [number, number]): v is number => finite(v) && v >= lo && v <= hi;

/** Steps assumed under "Not sure", from the daily-life level picked (engineering defaults). */
export const NOT_SURE_STEPS: Record<StandardActivity, number> = { sedentary: 4000, lightly: 6500, moderately: 9000, very: 11500, extremely: 14000 };

/** Daily life only (job, steps, chores), never training: training is asked separately (NC-19). */
export const DAILY_LIFE_LABELS: Record<StandardActivity, { label: string; hint: string }> = {
  sedentary: { label: 'Mostly sitting', hint: 'Few steps; under about 5,000 a day' },
  lightly: { label: 'Some walking', hint: 'About 5,000–7,500 steps a day' },
  moderately: { label: 'On your feet often', hint: 'About 7,500–10,000 steps a day' },
  very: { label: 'On your feet most of the day', hint: 'About 10,000–12,500 steps a day' },
  extremely: { label: 'Very active day', hint: 'Physical work and lots of walking; 12,500+ steps' },
};

// ───────────────────────── Estimate ─────────────────────────

export interface ForgeInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
  bodyFatPct?: number | null;
  /** Work day; null = from the older activity answer (flagged as assumed), else desk. */
  occupation?: OccupationType | null;
  occupationFallback?: OccupationType | null;
  /** Average daily steps now (never a goal); null = not known. */
  avgSteps?: number | null;
  /** The steps come from synced device data rather than the person's answer. */
  stepsFromDevice?: boolean;
  /** Under "Not sure" about steps, the daily-life level picked instead. */
  notSureLevel?: StandardActivity | null;
  /** What the person does now; null = not known (an older profile that was never asked). */
  current: CurrentActivity | null;
  overrides?: AssumptionOverrides | null;
}

export type StepsSource = 'device' | 'answer' | 'not_sure' | 'typical';

export interface SessionCost {
  type: SessionType;
  perWeek: number;
  minutes: number;
  effort: CardioEffort | null;
  /** MET used (lifting: the middle of the band). */
  met: number;
  metLow: number;
  metHigh: number;
  /** kcal one session adds (net of the base, with digestion), at met / metLow / metHigh. */
  perSession: number;
  perSessionLow: number;
  perSessionHigh: number;
  /** Averaged over the week. */
  perDay: number;
  /** A walk or run already inside the step count: 0 here. */
  inSteps: boolean;
}

export type ForgeWarningCode = 'pal_high' | 'exercise_hours_high' | 'steps_high' | 'body_fat_ignored' | 'body_fat_estimate' | 'under_18' | 'older_adult' | 'high_bmi';

export interface ForgeWarning {
  code: ForgeWarningCode;
  /** `check`: the inputs may be wrong; `note`: how the estimate treats them. */
  level: 'check' | 'note';
  message: string;
}

export type WidenReason = 'steps_unknown' | 'training_self_reported' | 'training_unknown' | 'bmi_35' | 'age_65' | 'body_fat_outside';

export interface ForgeEstimate {
  rmr: number;
  rmrMethod: BmrMethod;
  bodyFatUsed: number | null;
  occupation: OccupationType;
  occupationAssumed: boolean;
  basePal: number;
  /** RMR × base PAL. */
  base: number;
  stepsUsed: number;
  stepsSource: StepsSource;
  stepBaseline: number;
  /** kcal for one step above the baseline (with digestion). */
  kcalPerStep: number;
  steps: number;
  sessions: SessionCost[];
  exercise: number;
  exerciseHoursPerWeek: number;
  /** Current training was never answered: counted as none, and the range reaches up to the planned sessions. */
  trainingUnknown: boolean;
  tdee: number;
  pal: number;
  /** 80 % interval. */
  range: { low: number; high: number; halfWidthPct: number };
  widenedBy: WidenReason[];
  warnings: ForgeWarning[];
  /** The assumptions actually used (defaults with any overrides). */
  assumptions: ForgeAssumptions;
  adjusted: boolean;
}

/** z for a two-sided 80 % interval. */
export const Z80 = 1.2816;

/**
 * Relative SDs behind the range (engineering defaults, audit §3.4): resting energy about 8 %
 * (Mifflin is within 10 % for most adults, Frankenfield 2005; individuals still differ), base
 * activity about 6 %. Together about 10 %, so an 80 % interval of about ±12 %.
 */
export const RMR_SD = 0.08;
export const PAL_SD = 0.06;
/** Extra width (fraction of maintenance, added to the 80 % half-width) for each widening reason. */
export const WIDEN: Record<Exclude<WidenReason, 'training_unknown'>, number> = { steps_unknown: 0.04, training_self_reported: 0.03, bmi_35: 0.03, age_65: 0.03, body_fat_outside: 0.03 };

/** Assumptions with the person's overrides (out-of-bounds edits are ignored). */
export function resolveAssumptions(occupation: OccupationType, o?: AssumptionOverrides | null): { a: ForgeAssumptions; adjusted: boolean } {
  if (!o) return { a: DEFAULT_ASSUMPTIONS, adjusted: false };
  const a: ForgeAssumptions = {
    ...DEFAULT_ASSUMPTIONS,
    basePal: { ...DEFAULT_ASSUMPTIONS.basePal },
    resistanceMet: { ...DEFAULT_ASSUMPTIONS.resistanceMet },
    cardioMet: { ...DEFAULT_ASSUMPTIONS.cardioMet },
  };
  let adjusted = false;
  if (inBounds(o.basePal, ASSUMPTION_BOUNDS.basePal)) {
    a.basePal[occupation] = o.basePal;
    adjusted = true;
  }
  if (inBounds(o.stepBaseline, ASSUMPTION_BOUNDS.stepBaseline)) {
    a.stepBaseline = o.stepBaseline;
    adjusted = true;
  }
  if (inBounds(o.resistanceMet, ASSUMPTION_BOUNDS.resistanceMet)) {
    a.resistanceMet = { low: o.resistanceMet, high: o.resistanceMet };
    adjusted = true;
  }
  if (inBounds(o.cardioScale, ASSUMPTION_BOUNDS.cardioScale) && o.cardioScale !== 1) {
    const scale = o.cardioScale;
    a.cardioMet = Object.fromEntries(
      Object.entries(DEFAULT_ASSUMPTIONS.cardioMet).map(([k, v]) => [k, { easy: v.easy * scale, moderate: v.moderate * scale, hard: v.hard * scale }]),
    ) as ForgeAssumptions['cardioMet'];
    adjusted = true;
  }
  return { a, adjusted };
}

/** Body fat is used (Katch–McArdle) only inside 5–50 %. */
export const BODY_FAT_RANGE = [5, 50] as const;

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

/**
 * The Forge estimate, or null when the body measurements are missing or impossible (weight,
 * height or age not positive). Planned training never enters: pass only what is done now.
 */
export function forgeEstimate(i: ForgeInput): ForgeEstimate | null {
  if (!finite(i.weightKg) || i.weightKg <= 0 || !finite(i.heightCm) || i.heightCm <= 0 || !finite(i.age) || i.age <= 0) return null;
  const warnings: ForgeWarning[] = [];
  const widenedBy: WidenReason[] = [];

  // Resting energy.
  const bf = i.bodyFatPct;
  const bfKnown = finite(bf) && bf > 0;
  const katch = bfKnown && bf >= BODY_FAT_RANGE[0] && bf <= BODY_FAT_RANGE[1];
  const rmr = katch ? katchMcArdle(i.weightKg, bf) : mifflinStJeor(i.sex, i.weightKg, i.heightCm, i.age);
  if (bfKnown && !katch)
    warnings.push({ code: 'body_fat_ignored', level: 'check', message: `Body fat ${Math.round(bf * 10) / 10}% is outside 5–50%, so Forge uses Mifflin–St Jeor instead of lean mass.` });
  if (katch) {
    warnings.push({ code: 'body_fat_estimate', level: 'note', message: 'Resting energy uses your body fat. Scales, calipers and photos only estimate body fat, so this is an estimate too.' });
    if (bf < 10 || bf > 40) widenedBy.push('body_fat_outside');
  }

  // Work day and base.
  const occupationAssumed = i.occupation == null;
  const occupation: OccupationType = i.occupation ?? i.occupationFallback ?? 'desk';
  const { a, adjusted } = resolveAssumptions(occupation, i.overrides);
  const basePal = a.basePal[occupation];
  const base = rmr * basePal;
  const tefDiv = 1 - a.tef;
  const restPerMin = (a.baselineFactor * rmr) / 1440;
  const netPerMin = (met: number) => Math.max(0, (met * 3.5 * i.weightKg) / 200 - restPerMin);

  // Steps.
  const stepsKnown = finite(i.avgSteps) && i.avgSteps >= 0;
  const stepsSource: StepsSource = stepsKnown ? (i.stepsFromDevice ? 'device' : 'answer') : i.notSureLevel ? 'not_sure' : 'typical';
  const stepsUsed = stepsKnown ? (i.avgSteps as number) : i.notSureLevel ? NOT_SURE_STEPS[i.notSureLevel] : a.typicalSteps[occupation];
  const kcalPerStep = netPerMin(a.stepMet) / a.stepsPerMinute / tefDiv;
  const steps = Math.max(0, stepsUsed - a.stepBaseline) * kcalPerStep;
  if (!stepsKnown) widenedBy.push('steps_unknown');
  if (stepsKnown && (i.avgSteps as number) > 40000) warnings.push({ code: 'steps_high', level: 'check', message: `${n0(i.avgSteps as number)} steps a day is far above typical. Check the number.` });

  // Exercise (what is done now).
  const trainingUnknown = i.current == null;
  const inSteps = !!i.current?.stepsIncludeWorkouts;
  const sessions: SessionCost[] = (i.current?.sessions ?? []).map((s) => {
    const effort = usesEffort(s.type) ? (s.effort ?? 'moderate') : null;
    const [met, metLow, metHigh] =
      s.type === 'resistance' ? [(a.resistanceMet.low + a.resistanceMet.high) / 2, a.resistanceMet.low, a.resistanceMet.high] : (() => {
        const m = a.cardioMet[s.type][effort ?? 'moderate'];
        // Effort is known for cardio; the band is the person-to-person spread (±15 %).
        return [m, m * 0.85, m * 1.15];
      })();
    const counted = inSteps && (s.type === 'walk' || s.type === 'run');
    const cost = (m: number) => (counted ? 0 : (netPerMin(m) * s.minutes) / tefDiv);
    const perSession = cost(met);
    return { type: s.type, perWeek: s.perWeek, minutes: s.minutes, effort, met, metLow, metHigh, perSession, perSessionLow: cost(metLow), perSessionHigh: cost(metHigh), perDay: (s.perWeek * perSession) / 7, inSteps: counted };
  });
  const exercise = sessions.reduce((t, s) => t + s.perDay, 0);
  const hours = exerciseHours(i.current);
  if (sessions.length && i.current?.source !== 'logged') widenedBy.push('training_self_reported');
  if (trainingUnknown) widenedBy.push('training_unknown');

  const tdee = base + steps + exercise;
  const pal = tdee / rmr;

  // Plausibility.
  if (pal > 2.4)
    warnings.push({ code: 'pal_high', level: 'check', message: `That is ${pal.toFixed(1)} × resting energy, above the 2.4 people rarely sustain for long. Check your inputs, or enter a maintenance you know.` });
  if (hours > 20) warnings.push({ code: 'exercise_hours_high', level: 'check', message: `${Math.round(hours)} hours of exercise a week is a lot. Check the sessions and minutes.` });
  if (i.age < 18)
    warnings.push({ code: 'under_18', level: 'note', message: 'These equations were built for adults. Growing bodies need more, so treat this as a rough guide and talk to a doctor or dietitian.' });
  const bmi = i.weightKg / (i.heightCm / 100) ** 2;
  if (bmi >= 35) widenedBy.push('bmi_35');
  if (i.age >= 65) widenedBy.push('age_65');

  // Range from the parts (80 %).
  const sdRmr = RMR_SD * base;
  const sdPal = PAL_SD * base;
  const sdSteps = stepsKnown ? 0.15 * steps : 2500 * kcalPerStep;
  const sdLift = sessions.reduce((t, s) => t + (s.perWeek * (s.perSessionHigh - s.perSessionLow)) / 2 / 7 / Math.sqrt(3), 0);
  const sdBf = katch ? 21.6 * 0.04 * i.weightKg * basePal : 0;
  const sd = Math.sqrt(sdRmr ** 2 + sdPal ** 2 + sdSteps ** 2 + sdLift ** 2 + sdBf ** 2);
  const extra = widenedBy.reduce((t, r) => t + (r === 'training_unknown' ? 0 : WIDEN[r]), 0);
  const half = Z80 * sd + extra * tdee;
  const halfWidthPct = half / tdee;
  return {
    rmr,
    rmrMethod: katch ? 'katch_mcardle' : 'mifflin_st_jeor',
    bodyFatUsed: katch ? (bf as number) : null,
    occupation,
    occupationAssumed,
    basePal,
    base,
    stepsUsed,
    stepsSource,
    stepBaseline: a.stepBaseline,
    kcalPerStep,
    steps,
    sessions,
    exercise,
    exerciseHoursPerWeek: hours,
    trainingUnknown,
    tdee,
    pal,
    range: { low: tdee - half, high: tdee + half, halfWidthPct },
    widenedBy,
    warnings,
    assumptions: a,
    adjusted,
  };
}

/**
 * Upper end of the range when current training was never answered: Forge counts none, but the
 * person may already train as planned, so the range reaches up to that.
 */
export function rangeWithUnknownTraining(e: ForgeEstimate, plannedExtra: number): { low: number; high: number } {
  return { low: e.range.low, high: e.range.high + Math.max(0, plannedExtra) };
}

/** Plain-language reasons the range is wider than usual. */
export const WIDEN_TEXT: Record<WidenReason, string> = {
  steps_unknown: 'your steps are not known',
  training_self_reported: 'training is from your answer, not logged workouts',
  training_unknown: 'Forge doesn’t know how often you train now',
  bmi_35: 'equations are less certain at a BMI of 35 or more',
  age_65: 'equations are less certain from age 65',
  body_fat_outside: 'body fat outside 10–40% is hard to measure',
};
