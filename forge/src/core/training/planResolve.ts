/**
 * Turns premade sessions and plans into editable drafts for the user's equipment, and works out
 * the numbers a plan preview shows (sets per muscle each week, session length, sessions a week).
 * Pure: callers pass an exercise lookup (the bundled library in tests, the database in the app).
 */
import { FOCUS_AREAS, type EquipmentType, type FocusArea, type MuscleGroup, type MuscleId } from '../types';
import type {
  ExerciseLookup,
  PlanAdjust,
  PlanDraft,
  PlanEquipment,
  PlanExercise,
  PlanSession,
  PremadeExercise,
  PremadePlan,
  PremadeSession,
} from './planTypes';
import { sessionDisplayName } from './planTypes';
import { areaRole, CONTRIBUTION, roleWeight } from './contribution';
import { getSlot, pickForSlot, type EquipmentFocus } from './slots';
import { durationFromSeconds, estimateDuration, estimateSeconds, muscleGroupOf, templateStats, type DurationEstimate, type StatsExercise, type TemplateStats } from './templateStats';

// ── Equipment ────────────────────────────────────────────────────────────────

/** Equipment a focus favours, best first (mirrors the order used by pickForSlot). */
export const FOCUS_EQUIPMENT: Record<EquipmentFocus, readonly EquipmentType[]> = {
  machines: ['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'assisted_machine'],
  free_weights: ['barbell', 'dumbbell', 'ez_bar', 'trap_bar', 'kettlebell', 'landmine', 'bodyweight'],
  cables: ['cable', 'machine_selectorized', 'dumbbell'],
  mixed: [],
  // Dumbbells and a bench, as the place says (bands and kettlebells are "Minimal equipment").
  home_dumbbell: ['dumbbell', 'bodyweight'],
  bodyweight: ['bodyweight', 'suspension', 'band'],
  minimal: ['dumbbell', 'band', 'bodyweight', 'kettlebell'],
};

/** Focuses that limit exercises to their equipment (the others only change the order). */
export const STRICT_FOCUS: ReadonlySet<EquipmentFocus> = new Set(['home_dumbbell', 'bodyweight', 'minimal']);

/** Machine-only training: stacks, plate-loaded machines, cables and the Smith machine. */
export const MACHINE_EQUIPMENT: ReadonlySet<EquipmentType> = new Set(['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'assisted_machine', 'cardio_machine']);

export interface EquipmentContext {
  /** Strict environment or a preference order (null = no preference). */
  focus?: EquipmentFocus | null;
  /** Equipment the user can use (null = a full gym). Bodyweight is always allowed. */
  available?: ReadonlySet<EquipmentType> | null;
  /**
   * 1.5.1: exercises that need a specific piece of kit that isn't there (a leg press, a pec deck,
   * an adjustable bench…; see core/training/equipmentItems.ts). Never chosen. Optional.
   */
  exclude?: ReadonlySet<string> | null;
}

/** Equipment the profile's "equipment access" answers stand for (null = a full gym). */
export function availableFromAccess(access: readonly string[] | null | undefined): Set<EquipmentType> | null {
  if (!access?.length || access.includes('commercial_gym')) return null;
  const map: Record<string, EquipmentType[]> = {
    home_gym: ['barbell', 'dumbbell', 'ez_bar', 'band', 'kettlebell', 'landmine'],
    dumbbells: ['dumbbell'],
    machines: ['cable', 'machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'smith_machine', 'assisted_machine'],
    kettlebells: ['kettlebell'],
    bands: ['band'],
    bodyweight: ['bodyweight', 'suspension'],
    cardio: ['cardio_machine'],
  };
  const out = new Set<EquipmentType>(['bodyweight']);
  for (const a of access) for (const e of map[a] ?? []) out.add(e);
  return out;
}

/** The context a premade plan is resolved in: its own equipment first, then the user's. */
export function contextForPlan(equipment: PlanEquipment, user: EquipmentContext = {}): EquipmentContext {
  const available = user.available ?? null;
  const exclude = user.exclude?.size ? { exclude: user.exclude } : null;
  switch (equipment) {
    case 'machines':
      return { focus: 'machines', available: available ? new Set([...MACHINE_EQUIPMENT].filter((e) => available.has(e))) : MACHINE_EQUIPMENT, ...exclude };
    case 'home_dumbbell':
    case 'minimal':
    case 'bodyweight':
      return { focus: equipment, available, ...exclude };
    default:
      return { focus: user.focus ?? null, available, ...exclude };
  }
}

/**
 * Good choices for each slot beyond its recommended list, so home, minimal-equipment and
 * bodyweight training always find a fit. Canonical library IDs (checked by tests).
 */
export const SLOT_FALLBACKS: Record<string, readonly string[]> = {
  chest_press: ['bench-press-dumbbell', 'floor-press-dumbbell', 'push-up', 'push-up-band-resisted', 'standing-chest-press-band', 'push-up-ring'],
  upper_chest_press: ['incline-press-dumbbell', 'push-up-decline'],
  chest_isolation: ['chest-fly-dumbbell', 'chest-fly-band', 'chest-fly-suspension'],
  dip: ['dip', 'dip-ring', 'bench-dip'],
  shoulder_press: ['shoulder-press-dumbbell', 'arnold-press', 'handstand-push-up-pike', 'shoulder-press-band', 'shoulder-press-kettlebell'],
  side_delts: ['lateral-raise-dumbbell', 'lateral-raise-band', 'y-raise-band'],
  rear_delts: ['rear-delt-fly-dumbbell', 'face-pull-band', 'band-pull-apart', 'rear-delt-fly-band'],
  vertical_pull: ['pull-up', 'chin-up', 'pull-up-band-assisted', 'lat-pulldown-band', 'pull-up-ring'],
  horizontal_row: ['single-arm-row-dumbbell', 'bent-over-row-dumbbell', 'inverted-row', 'inverted-row-suspension', 'bent-over-row-band', 'single-arm-row-kettlebell'],
  lat_isolation: ['pullover-dumbbell', 'straight-arm-pulldown-band'],
  traps: ['shrug-dumbbell'],
  biceps: ['biceps-curl-dumbbell', 'hammer-curl-dumbbell', 'biceps-curl-band', 'hammer-curl-band'],
  triceps: ['overhead-triceps-extension-dumbbell', 'skull-crusher-dumbbell', 'triceps-pushdown-band', 'overhead-triceps-extension-band', 'push-up-diamond', 'bench-dip'],
  forearms: ['wrist-curl-dumbbell'],
  squat: ['goblet-squat-dumbbell', 'front-squat-dumbbell', 'goblet-squat-kettlebell', 'bodyweight-squat', 'pistol-squat-assisted'],
  single_leg: ['bulgarian-split-squat-dumbbell', 'reverse-lunge-dumbbell', 'bulgarian-split-squat-bodyweight', 'split-squat-bodyweight', 'reverse-lunge-bodyweight', 'step-up-bodyweight'],
  hinge: ['romanian-deadlift-dumbbell', 'single-leg-rdl-dumbbell', 'kettlebell-swing', 'romanian-deadlift-kettlebell', 'single-leg-rdl-bodyweight', 'good-morning-band'],
  quad_isolation: ['sissy-squat', 'reverse-nordic', 'leg-extension-band'],
  hamstring_curl: ['leg-curl-dumbbell', 'nordic-curl', 'leg-curl-band'],
  glutes: ['hip-thrust-dumbbell', 'glute-bridge-dumbbell', 'hip-thrust-single-leg', 'glute-bridge', 'single-leg-glute-bridge', 'hip-thrust-band'],
  abductors: ['hip-abduction-band', 'hip-abduction-side-lying'],
  adductors: ['hip-adduction-band', 'hip-adduction-side-lying'],
  calves: ['standing-calf-raise-dumbbell-single-leg', 'standing-calf-raise-single-leg', 'standing-calf-raise-bodyweight'],
  abs_flexion: ['crunch', 'leg-raise-reverse-crunch', 'leg-raise-hanging-knee', 'leg-raise-lying'],
  core_stability: ['plank', 'dead-bug', 'side-plank', 'hollow-body-hold'],
  obliques: ['russian-twist-dumbbell', 'russian-twist', 'woodchopper-band', 'side-plank'],
  cardio: ['outdoor-run', 'walking', 'hiit-circuit', 'jump-rope', 'mountain-climber'],
};

/** Whether an exercise can be done in this context. */
export function allowedIn(id: string, ctx: EquipmentContext, lookup: ExerciseLookup): boolean {
  const info = lookup(id);
  if (!info) return false;
  if (ctx.exclude?.has(id)) return false;
  if (ctx.available && !(ctx.available.has(info.equipment) || info.equipment === 'bodyweight')) return false;
  if (ctx.focus && STRICT_FOCUS.has(ctx.focus) && !FOCUS_EQUIPMENT[ctx.focus].includes(info.equipment)) return false;
  return true;
}

const unique = (ids: readonly (string | undefined | null)[]) => [...new Set(ids.filter((x): x is string => !!x))];

/**
 * Exercises that can fill a slot here, best first. `preferred` (a premade session's choice) wins
 * unless an equipment preference ranks another kind of equipment first and it is not `fixed`.
 */
export function slotCandidates(
  slotId: string,
  ctx: EquipmentContext,
  lookup: ExerciseLookup,
  opts: { preferred?: readonly (string | undefined)[]; fixed?: boolean; exclude?: ReadonlySet<string> | null } = {},
): string[] {
  const slot = getSlot(slotId);
  const eqOf = (id: string) => lookup(id)?.equipment ?? null;
  const exclude = opts.exclude ?? undefined;
  const picked = slot ? pickForSlot(slot, eqOf, { focus: ctx.focus ?? undefined, available: ctx.available ?? null, exclude }) : [];
  const preferred = unique(opts.preferred ?? []);
  const fallback = SLOT_FALLBACKS[slotId] ?? [];
  let order: string[];
  const prefOrder = ctx.focus && !STRICT_FOCUS.has(ctx.focus) ? FOCUS_EQUIPMENT[ctx.focus] : null;
  if (opts.fixed || !prefOrder?.length) order = unique([...preferred, ...picked, ...fallback]);
  else {
    // An equipment preference (machines, free weights, cables): keep a preferred exercise only
    // when its equipment is as preferred as the best pick's.
    const rank = (id: string) => {
      const eq = eqOf(id);
      const i = eq ? prefOrder.indexOf(eq) : -1;
      return i === -1 ? prefOrder.length : i;
    };
    const best = picked.length ? rank(picked[0]!) : prefOrder.length;
    const keep = preferred.filter((id) => rank(id) <= best);
    order = unique([...keep, ...picked, ...preferred, ...fallback]);
  }
  return order.filter((id) => !exclude?.has(id) && allowedIn(id, ctx, lookup));
}

/** First candidate not used yet; candidates in `avoid` only when nothing else fits. */
export function chooseExercise(candidates: readonly string[], used: ReadonlySet<string>, avoid: ReadonlySet<string> = new Set()): string | null {
  return candidates.find((id) => !used.has(id) && !avoid.has(id)) ?? candidates.find((id) => !used.has(id)) ?? null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function applyAdjust(e: PlanExercise, isolation: boolean, adjust: PlanAdjust | undefined): PlanExercise {
  if (!adjust || (adjust.scope === 'isolation' && !isolation)) return e;
  return {
    ...e,
    sets: clamp(e.sets + (adjust.setDelta ?? 0), 1, 6),
    rir: e.rir == null ? null : clamp(e.rir + (adjust.rirDelta ?? 0), 0, 4),
  };
}

/** A premade session for this equipment context: exercises picked, duplicates avoided. */
export function resolveSession(s: PremadeSession, ctx: EquipmentContext, lookup: ExerciseLookup, opts: { adjust?: PlanAdjust; key?: string } = {}): PlanSession {
  const used = new Set<string>();
  const exercises: PlanExercise[] = [];
  for (const pe of s.exercises) {
    const candidates = slotCandidates(pe.slot, ctx, lookup, { preferred: [pe.exerciseId, ...(pe.alts ?? [])], fixed: pe.fixed });
    const id = chooseExercise(candidates, used);
    if (!id) continue;
    used.add(id);
    const { alts: _alts, fixed: _fixed, exerciseId: _pref, ...rest } = pe as PremadeExercise;
    const info = lookup(id);
    const isolation = info ? info.mechanic === 'isolation' : !getSlot(pe.slot)?.compound;
    exercises.push(applyAdjust({ ...rest, exerciseId: id }, isolation, opts.adjust));
  }
  return {
    key: opts.key ?? s.id,
    name: s.name,
    group: s.group,
    variant: s.variant ?? null,
    sourceId: s.id,
    focus: s.focus,
    category: s.category,
    notes: s.description,
    warmupNotes: s.warmupNotes ?? null,
    exercises,
  };
}

/** A premade session saved on its own ("Push" rather than "Push A"). */
export function resolveStandalone(s: PremadeSession, ctx: EquipmentContext, lookup: ExerciseLookup): PlanSession {
  return { ...resolveSession(s, ctx, lookup), name: s.title ?? sessionDisplayName(s.name, s.variant) };
}

/** A premade plan as an editable draft for the user's equipment. */
export function resolvePlan(p: PremadePlan, sessions: ReadonlyMap<string, PremadeSession>, user: EquipmentContext, lookup: ExerciseLookup): PlanDraft {
  const ctx = contextForPlan(p.equipment, user);
  const ids = unique(p.schedule);
  const resolved = ids.map((id) => {
    const s = sessions.get(id);
    if (!s) throw new Error(`Plan ${p.id} uses unknown session ${id}`);
    return resolveSession(s, ctx, lookup, { adjust: p.adjust });
  });
  return {
    sourceId: p.id,
    name: p.name,
    description: p.description,
    goal: p.goal,
    level: p.level,
    split: p.split,
    equipment: p.equipment,
    category: p.category,
    daysPerWeek: p.daysPerWeek,
    scheduleMode: p.scheduleMode,
    cycle: [...p.schedule],
    lengthWeeks: p.lengthWeeks,
    deload: p.deload ?? null,
    sessions: resolved,
  };
}

// ── Numbers for previews ─────────────────────────────────────────────────────

const TIMED = new Set(['duration', 'distance_duration', 'weight_duration']);

/** Default length of a timed set: cardio 20 min, a conditioning finisher 8 min, holds 45 s. */
export function defaultDurationSec(slot: string): number {
  return slot === 'cardio' ? 1200 : slot === 'conditioning' ? 480 : 45;
}

/** Duration per set when the exercise is timed (planks, cardio), else null. */
export function timedSetSec(e: Pick<PlanExercise, 'slot' | 'durationSec'>, lookup: ExerciseLookup, exerciseId: string): number | null {
  if (e.durationSec) return e.durationSec;
  const info = lookup(exerciseId);
  return info && TIMED.has(info.metric) ? defaultDurationSec(e.slot) : null;
}

/** Slots that are not hard sets for a muscle: cardio, conditioning, mobility and stretching. */
export const LIGHT_SLOTS: ReadonlySet<string> = new Set(['cardio', 'conditioning', 'mobility', 'stretch']);
const LIGHT_CATEGORIES: ReadonlySet<string> = new Set(['cardio', 'mobility', 'stretching']);

/** Whether an exercise is cardio, conditioning, mobility or stretching (left out of muscle volume). */
export function isLightWork(e: Pick<PlanExercise, 'slot' | 'exerciseId'>, lookup: ExerciseLookup): boolean {
  if (LIGHT_SLOTS.has(e.slot)) return true;
  const c = lookup(e.exerciseId)?.category;
  return !!c && LIGHT_CATEGORIES.has(c);
}

function statsInput(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup, opts: { skipCardio?: boolean } = {}): StatsExercise[] {
  const out: StatsExercise[] = [];
  for (const e of s.exercises) {
    const info = lookup(e.exerciseId);
    if (opts.skipCardio && isLightWork(e, lookup)) continue;
    const dur = timedSetSec(e, lookup, e.exerciseId);
    out.push({
      primary: info?.primary ?? [],
      secondary: info?.secondary ?? [],
      restSec: e.restSec,
      supersetGroup: null,
      repMin: dur ? null : e.repMin,
      repMax: dur ? null : e.repMax,
      // Cardio and conditioning pieces are timed as a whole, never doubled.
      unilateral: !!info?.unilateral && !LIGHT_SLOTS.has(e.slot),
      equipment: info?.equipment ?? null,
      sets: [
        ...Array.from({ length: e.warmups ?? 0 }, () => ({ setType: 'warmup' as const })),
        ...Array.from({ length: e.sets }, () => ({ setType: 'normal' as const, targetDurationSec: dur })),
      ],
    });
  }
  return out;
}

/** Exercises, sets, muscles and estimated minutes (with a likely range) of one session. */
export function sessionStats(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): TemplateStats {
  return templateStats(statsInput(s, lookup));
}

/** Estimated seconds of one session (unrounded; the same estimate as saved workouts use). */
export function sessionSeconds(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup, defaultRestSec = 120): number {
  return estimateSeconds(statsInput(s, lookup), defaultRestSec);
}

/** The duration estimate of one session: point and likely range (see `estimateDuration`). */
export function sessionEstimate(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup, defaultRestSec = 120): DurationEstimate {
  return estimateDuration(statsInput(s, lookup), defaultRestSec);
}

/**
 * Scheduled sessions a week (a rotation scaled to 7 days). Counts every scheduled day,
 * easy active-recovery days included; screens that talk about hard training days count
 * non-recovery sessions instead (see isRecoverySession).
 */
export function sessionsPerWeek(d: Pick<PlanDraft, 'cycle' | 'scheduleMode'>): number {
  const n = d.cycle.filter(Boolean).length;
  if (d.scheduleMode === 'calendar' || !d.cycle.length) return n;
  return (n * 7) / d.cycle.length;
}

export interface WeeklyVolume {
  /** Working sets per muscle each week: 1 for a primary muscle, 0.5 for a meaningful secondary one (core/training/contribution.ts). */
  muscles: Partial<Record<MuscleId, number>>;
  /** Direct working sets per muscle group each week, largest first. */
  groups: { group: MuscleGroup; sets: number }[];
  sessionsPerWeek: number;
}

/** Weekly volume of a plan (cardio, conditioning, mobility and stretching are left out of muscle counts). */
export function weeklyVolume(d: Pick<PlanDraft, 'cycle' | 'scheduleMode'> & { sessions: readonly Pick<PlanSession, 'key' | 'exercises'>[] }, lookup: ExerciseLookup): WeeklyVolume {
  const scale = d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1;
  const muscles: Partial<Record<MuscleId, number>> = {};
  const groups: Partial<Record<MuscleGroup, number>> = {};
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (!s) continue;
    const st = templateStats(statsInput(s, lookup, { skipCardio: true }));
    for (const [m, v] of Object.entries(st.muscleSets) as [MuscleId, number][]) muscles[m] = (muscles[m] ?? 0) + v * scale;
    for (const g of st.groups) groups[g.group] = (groups[g.group] ?? 0) + g.sets * scale;
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  for (const m of Object.keys(muscles) as MuscleId[]) muscles[m] = round(muscles[m]!);
  return {
    muscles,
    groups: (Object.entries(groups) as [MuscleGroup, number][]).map(([group, sets]) => ({ group, sets: round(sets) })).sort((a, b) => b.sets - a.sets),
    sessionsPerWeek: round(sessionsPerWeek(d)),
  };
}

/** Weekly sets for one focus area: direct work, and an estimate of work where it only helps. */
export interface AreaSets {
  area: FocusArea;
  /** Sets where one of the area's muscles does the main work (upper chest: incline pressing). */
  direct: number;
  /**
   * Half a set for each set where one of its muscles meaningfully assists ("from other lifts"; an
   * estimate: how much a helper works varies). Stabilisers, grip and bracing count nothing.
   */
  secondary: number;
  /** direct + secondary: the estimated total (shown labelled as an estimate). */
  total: number;
}

/**
 * Weekly sets for every focus area, in the order of FOCUS_AREAS, split into direct and estimated
 * secondary sets, with the contribution model's weights (core/training/contribution.ts).
 * Cardio, mobility and recovery drills are left out; a rotation is averaged over seven days.
 * Upper chest is part of the chest: its direct sets are also in the chest's.
 */
export function weeklyAreaSets(d: Pick<PlanDraft, 'cycle' | 'scheduleMode'> & { sessions: readonly Pick<PlanSession, 'key' | 'exercises'>[] }, lookup: ExerciseLookup): AreaSets[] {
  const scale = d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1;
  const direct = new Map<FocusArea, number>();
  const secondary = new Map<FocusArea, number>();
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (!s) continue;
    for (const e of s.exercises) {
      const info = lookup(e.exerciseId);
      if (!info || isLightWork(e, lookup) || !e.sets) continue;
      for (const a of FOCUS_AREAS) {
        const role = areaRole(info, a);
        if (role === 'primary') direct.set(a, (direct.get(a) ?? 0) + e.sets * roleWeight(role) * scale);
        else if (role === 'secondary') secondary.set(a, (secondary.get(a) ?? 0) + e.sets * roleWeight(role) * scale);
      }
    }
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  return FOCUS_AREAS.map((area) => {
    const d = round(direct.get(area) ?? 0);
    const s2 = round(secondary.get(area) ?? 0);
    return { area, direct: d, secondary: s2, total: round(d + s2) };
  });
}

/**
 * Weekly working sets per muscle group: a set counts 1 for a group when one of the exercise's
 * primary muscles is in it, otherwise 0.5 when a meaningful secondary muscle is (each set counts
 * once per group; stabilisers count nothing). Cardio, mobility and stretching are left out.
 */
export function weeklyGroupSets(d: Pick<PlanDraft, 'cycle' | 'scheduleMode'> & { sessions: readonly Pick<PlanSession, 'key' | 'exercises'>[] }, lookup: ExerciseLookup): Partial<Record<MuscleGroup, number>> {
  const scale = d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1;
  const out: Partial<Record<MuscleGroup, number>> = {};
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (!s) continue;
    for (const e of s.exercises) {
      if (isLightWork(e, lookup)) continue;
      const info = lookup(e.exerciseId);
      if (!info) continue;
      const direct = new Set(info.primary.map(muscleGroupOf).filter((g): g is MuscleGroup => !!g));
      const helped = new Set(info.secondary.map(muscleGroupOf).filter((g): g is MuscleGroup => !!g && !direct.has(g)));
      for (const g of direct) out[g] = (out[g] ?? 0) + e.sets * CONTRIBUTION.direct * scale;
      for (const g of helped) out[g] = (out[g] ?? 0) + e.sets * CONTRIBUTION.secondary * scale;
    }
  }
  for (const g of Object.keys(out) as MuscleGroup[]) out[g] = Math.round(out[g]! * 10) / 10;
  return out;
}

/** Working sets done in a week, each set counted once (warm-ups, mobility and recovery work left out; rotations scaled to 7 days). */
export function weeklyWorkingSets(d: Pick<PlanDraft, 'cycle' | 'scheduleMode'> & { sessions: readonly Pick<PlanSession, 'key' | 'exercises'>[] }, lookup: ExerciseLookup): number {
  const scale = d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1;
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  let n = 0;
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : null;
    if (s) for (const e of s.exercises) if (!isLightWork(e, lookup)) n += e.sets;
  }
  return Math.round(n * scale);
}

/** Areas whose weekly volume is judged against evidence-informed ranges (the larger of the listed muscles counts). */
export const VOLUME_AREAS = {
  chest: ['chest'],
  back: ['lats', 'upper_back'],
  shoulders: ['side_delts'],
  biceps: ['biceps'],
  triceps: ['triceps'],
  quads: ['quads'],
  hamstrings: ['hamstrings'],
  glutes: ['glutes'],
} as const satisfies Record<string, readonly MuscleId[]>;
export type VolumeArea = keyof typeof VOLUME_AREAS;

export function areaVolume(muscles: Partial<Record<MuscleId, number>>): Record<VolumeArea, number> {
  const out = {} as Record<VolumeArea, number>;
  for (const [a, list] of Object.entries(VOLUME_AREAS) as [VolumeArea, readonly MuscleId[]][]) out[a] = Math.max(0, ...list.map((m) => muscles[m] ?? 0));
  return out;
}

/** Typical weekly hard-set ranges per muscle for muscle growth, by experience. */
export const HYPERTROPHY_RANGES = { beginner: [6, 14], intermediate: [10, 20], advanced: [12, 24] } as const;

/**
 * Estimated minutes of a plan's sessions: the average and the longest, and the likely range
 * across them (the shortest session's low end to the longest one's high end). Active-recovery
 * days are left out when there is any other session, so they don't pull the average down.
 */
export function sessionMinutes(d: Pick<PlanDraft, 'sessions'>, lookup: ExerciseLookup): { average: number; longest: number; low: number; high: number } {
  const recovery = (s: Pick<PlanSession, 'category' | 'group'>) => s.category === 'recovery' || s.group === 'active_recovery';
  const hard = d.sessions.filter((s) => !recovery(s));
  const list = (hard.length ? hard : d.sessions).map((s) => sessionEstimate(s, lookup)).filter((e) => e.minutes > 0);
  if (!list.length) return { average: 0, longest: 0, low: 0, high: 0 };
  const avg = durationFromSeconds(list.reduce((a, e) => a + e.seconds, 0) / list.length);
  return { average: avg.minutes, longest: Math.max(...list.map((e) => e.minutes)), low: Math.min(...list.map((e) => e.low)), high: Math.max(...list.map((e) => e.high)) };
}

// ── Calendar ─────────────────────────────────────────────────────────────────

/**
 * Program day index for a Monday-first weekday (0 = Monday) when the user's week starts on
 * `weekStart` (0 = Monday … 6 = Sunday): a weekly plan's day 0 is the first day of their week.
 */
export const dayIndexForWeekday = (isoWeekday: number, weekStart: number) => (isoWeekday - weekStart + 7) % 7;

/** Monday-first weekdays in the order of the user's week. */
export const weekOrder = (weekStart: number) => Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);

/** Length of a plan in program cycles: weeks for a weekly plan, whole cycles for a rotation. */
export function cyclesFor(lengthWeeks: number, cycleDays: number, mode: 'calendar' | 'rotation'): number {
  if (mode === 'calendar' && cycleDays === 7) return lengthWeeks;
  return Math.max(1, Math.round((lengthWeeks * 7) / cycleDays));
}
