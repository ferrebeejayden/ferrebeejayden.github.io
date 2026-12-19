/**
 * Exercise selection for generated plans (1.7): every exercise that can fill a movement slot is
 * scored, and the score's parts are kept as plain-language reasons ("Why this exercise?").
 *
 * Before 1.7 a slot took the first exercise of a hand-ranked list that the session hadn't used.
 * That list is still the starting point (`prior`: a coach's ordering, by equipment preference),
 * and these parts move an exercise up or down:
 *
 *   kept        it is in the current plan for this workout: plans keep their exercises through a
 *               training block unless the user asks for new ones (or it no longer fits); at a new
 *               block a kept lift that has stalled loses this, so a related one can replace it;
 *   locked      handled by the generator itself (a locked exercise is placed before scoring);
 *   favourite   the user starred it;
 *   history     the user has logged it (familiar lifts progress from known numbers); a lift
 *               that has stalled for a while gets no such credit, and is nudged down, but only
 *               when a new plan or a new block is built;
 *   stretch     it loads the target muscle hard at long lengths: a small tie-breaker (2 points
 *               where single trials found more growth, overhead triceps work, seated leg curls,
 *               straight-knee calf raises; 1 where it follows from the mechanics alone), as a
 *               2025 meta-analysis found only trivial average effects;
 *   stable      isolation work and beginners' accessories favour machines, cables and supported
 *               positions, which make it easier to train close to failure with less fatigue;
 *   variety     the same exercise in this slot elsewhere in the week is pushed down, so two days
 *               that train a muscle use complementary versions (flat and incline, overhead and
 *               pushdown) instead of repeats;
 *   redundancy  another version of a movement already in this workout (a dumbbell curl after a
 *               cable curl, a second seated leg curl) is pushed down, so a second exercise for a
 *               muscle trains it differently (a preacher curl, a lying leg curl, a seated calf
 *               raise after a standing one) when the equipment allows;
 *   lower back  a bent-over row next to a heavy hinge or squat day is pushed down in favour of a
 *               seated or chest-supported row, to spread lower-back fatigue (rows only).
 *
 * Pure (no database), deterministic: ties keep the prior order. The weights are deliberately
 * small next to `kept` and `favourite`, so a user's own choices win over the defaults.
 * Evidence and the reasoning behind each part: docs/training-engine.md.
 */
import type { MuscleId } from '../types';
import type { ExerciseInfo, ExerciseLookup } from './planTypes';

/** What the user's log says about one exercise (built by the caller from workout history). */
export interface ExerciseHistory {
  /** Workouts with completed working sets in the last 180 days. */
  sessions: number;
  /** Days since it was last done (null = never). */
  daysAgo: number | null;
  /**
   * Estimated one-rep max over the last workouts: `up` when the latest is clearly above the
   * earlier best, `flat` when six or more workouts over at least four weeks brought no gain.
   * Null when there isn't enough to say (or it isn't a weighted lift).
   */
  trend: 'up' | 'flat' | null;
}

/**
 * The trend of one exercise's best estimated one-rep max per workout, oldest first (see
 * `ExerciseHistory.trend`). `up`: one of the last two workouts beat every earlier one by more
 * than 1%. `flat`: six or more workouts over at least four weeks, and the last three beat
 * nothing before them.
 */
export function historyTrend(points: readonly { at: number; best: number }[]): 'up' | 'flat' | null {
  const p = points.filter((x) => x.best > 0);
  if (p.length < 3) return null;
  const before = (n: number) => Math.max(...p.slice(0, p.length - n).map((x) => x.best));
  const recent = (n: number) => Math.max(...p.slice(-n).map((x) => x.best));
  if (recent(2) > before(2) * 1.01) return 'up';
  const weeks = (p[p.length - 1]!.at - p[0]!.at) / (7 * 86_400_000);
  if (p.length >= 6 && weeks >= 4 && recent(3) <= before(3)) return 'flat';
  return null;
}

export type SelectionRole = 'main' | 'secondary' | 'accessory';

export interface SelectionPrefs {
  /** Starred exercises (preferred, never forced). */
  favorites?: ReadonlySet<string> | null;
  history?: ReadonlyMap<string, ExerciseHistory> | null;
  /** Hypertrophy plans weigh the long-length (stretch) bonus; strength plans don't. */
  hypertrophy: boolean;
  beginner: boolean;
  /**
   * 1.7: a new training block built from the current plan: a kept exercise that has stalled
   * (trend `flat`) loses its keep bonus, so a related exercise can take its place.
   */
  rotateStalled?: boolean;
}

export interface SelectionContext {
  slot: string;
  role: SelectionRole;
  /** The slot's own muscles. */
  muscles: readonly MuscleId[];
  /** Whether the slot is an isolation slot. */
  isolation: boolean;
  /** Exercises this workout had in the plan being rebuilt (exercise → its slot), if any. */
  kept?: ReadonlyMap<string, string> | null;
  /** Exercises already used for this slot on other days this week. */
  usedThisWeek?: ReadonlySet<string> | null;
  /** True when the day before or after this workout has a heavy hinge or squat. */
  backLoadedNextTo?: boolean;
  /** Whether a fresh exercise is wanted (no kept plan): only then does a stalled lift lose points. */
  fresh?: boolean;
  /** 1.7: exercises already in this workout, with the slot each fills. */
  inSession?: readonly { id: string; slot?: string | null }[] | null;
}

export interface ScoredExercise {
  id: string;
  score: number;
  /** Plain reasons, strongest first (what the score is made of). */
  reasons: string[];
}

/**
 * Exercises that load the target muscle hard at long muscle lengths, with the muscle it is about.
 * A small tie-breaker only: single trials favour long-length positions for the triceps long head,
 * hamstrings and calves (`trial`), but a 2025 meta-analysis found trivial average effects, so the
 * rest (clear from the mechanics, untested) count for less. Curls are left out: the one trial
 * comparing them found no long-length advantage. Sources: docs/training-engine.md.
 */
export const STRETCH_LOADED: Readonly<Record<string, { muscle: string; how: string; trial?: true }>> = {
  // Triceps, long head overhead (Maeo et al. 2023, trial).
  'overhead-triceps-extension-cable': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  'overhead-triceps-extension-cable-single-arm': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  'overhead-triceps-extension-cable-cross-body': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  'overhead-triceps-extension-dumbbell': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  'overhead-triceps-extension-dumbbell-single-arm': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  'overhead-triceps-extension-ez-bar': { muscle: 'triceps', how: 'the overhead position stretches the long head of the triceps under load', trial: true },
  // Hamstrings, hip flexed (Maeo et al. 2021 and 2024, trials: seated beat lying leg curls).
  'leg-curl-seated': { muscle: 'hamstrings', how: 'sitting bends the hips, so the hamstrings work at longer lengths than in a lying curl', trial: true },
  'leg-curl-single-leg-seated': { muscle: 'hamstrings', how: 'sitting bends the hips, so the hamstrings work at longer lengths than in a lying curl', trial: true },
  // Chest flyes: the load is greatest with the arms open.
  'chest-fly-dumbbell': { muscle: 'chest', how: 'the load is greatest with the arms open, where the chest is stretched' },
  'chest-fly-cable': { muscle: 'chest', how: 'cables keep tension through the stretched, arms-open position' },
  'chest-fly-cable-lying': { muscle: 'chest', how: 'the load is greatest with the arms open, where the chest is stretched' },
  'incline-fly-dumbbell': { muscle: 'chest', how: 'the load is greatest with the arms open, where the upper chest is stretched' },
  'incline-fly-cable': { muscle: 'chest', how: 'cables keep tension through the stretched, arms-open position' },
  // Lats overhead.
  'pullover-dumbbell': { muscle: 'lats', how: 'it loads the lats with the arms overhead, where they are longest' },
  'pullover-cable': { muscle: 'lats', how: 'it loads the lats with the arms overhead, where they are longest' },
  'pullover-selectorized': { muscle: 'lats', how: 'it loads the lats with the arms overhead, where they are longest' },
  'pullover-ez-bar': { muscle: 'lats', how: 'it loads the lats with the arms overhead, where they are longest' },
  // Side delts from a low cable or leaning away: hardest at the bottom.
  'lateral-raise-cable-single-arm': { muscle: 'side_delts', how: 'the cable loads the side delts from the bottom of the raise, not only at the top' },
  'lateral-raise-cable-lean-away': { muscle: 'side_delts', how: 'leaning away loads the side delts from the bottom of the raise' },
  'lateral-raise-dumbbell-lean-away': { muscle: 'side_delts', how: 'leaning away loads the side delts from the bottom of the raise' },
  // Calves, straight knee, deep heel drop (Kinoshita et al. 2023, Kassiano et al. 2023, trials).
  'standing-calf-raise-selectorized': { muscle: 'calves', how: 'a straight knee and a deep heel drop load the calves on a stretch', trial: true },
  'standing-calf-raise-smith': { muscle: 'calves', how: 'a straight knee and a deep heel drop load the calves on a stretch', trial: true },
  'standing-calf-raise-single-leg': { muscle: 'calves', how: 'a straight knee and a deep heel drop load the calves on a stretch', trial: true },
  'standing-calf-raise-dumbbell-single-leg': { muscle: 'calves', how: 'a straight knee and a deep heel drop load the calves on a stretch', trial: true },
  'leg-press-calf-raise-45-degree': { muscle: 'calves', how: 'a straight knee and a deep heel drop load the calves on a stretch', trial: true },
  // Quads and glutes, deep knee and hip bend.
  'bulgarian-split-squat-dumbbell': { muscle: 'quads', how: 'the deep split position trains the quads and glutes at long lengths' },
  'bulgarian-split-squat-smith': { muscle: 'quads', how: 'the deep split position trains the quads and glutes at long lengths' },
  'pendulum-squat': { muscle: 'quads', how: 'it lets the knees travel far forward, so the quads work deep in the squat' },
  'hack-squat-plate-loaded': { muscle: 'quads', how: 'a deep, supported squat that trains the quads at long lengths' },
  'sissy-squat': { muscle: 'quads', how: 'it trains the quads with the hips open, stretching the rectus femoris' },
  'reverse-nordic': { muscle: 'quads', how: 'it trains the quads with the hips open, stretching the rectus femoris' },
  // Hamstrings and glutes in a hinge.
  'romanian-deadlift-barbell': { muscle: 'hamstrings', how: 'it loads the hamstrings and glutes on a stretch at the bottom' },
  'romanian-deadlift-dumbbell': { muscle: 'hamstrings', how: 'it loads the hamstrings and glutes on a stretch at the bottom' },
  'romanian-deadlift-smith': { muscle: 'hamstrings', how: 'it loads the hamstrings and glutes on a stretch at the bottom' },
  'stiff-leg-deadlift-barbell': { muscle: 'hamstrings', how: 'it loads the hamstrings and glutes on a stretch at the bottom' },
};

/** Equipment that holds the body or the path steady. */
const STABLE: ReadonlySet<string> = new Set(['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts', 'cable', 'smith_machine', 'assisted_machine']);
const SUPPORTED_ROW = /chest-supported|seal-row|t-bar-row-chest-supported|seated-cable-row|low-row|^row-selectorized/;
const UNSUPPORTED_ROW = /^bent-over-row|pendlay|kroc|gorilla/;

export const isStretchLoaded = (id: string) => id in STRETCH_LOADED;

/**
 * Exercises that are versions of one movement: the same family, with two exceptions where the
 * position changes which muscle does the work. Leg curls by hip position (seated curls train the
 * hamstrings longer than lying ones); calf raises by knee angle (straight-knee standing and leg
 * press raises train the gastrocnemius, bent-knee seated raises mostly the soleus).
 */
export function movementKey(info: Pick<ExerciseInfo, 'id' | 'family'> | null): string | null {
  const fam = info?.family;
  if (!fam) return null;
  if (fam === 'leg-curl') return /seated/.test(info.id) ? 'leg-curl-seated' : /standing/.test(info.id) ? 'leg-curl-standing' : 'leg-curl-lying';
  if (/calf-raise/.test(fam)) return /seated/.test(fam) ? 'calf-raise-bent-knee' : 'calf-raise-straight-knee';
  return fam;
}
export const isStable = (info: Pick<ExerciseInfo, 'equipment' | 'id'> | null) => !!info && (STABLE.has(info.equipment) || SUPPORTED_ROW.test(info.id));

const MUSCLE_WORDS: Readonly<Record<string, string>> = { side_delts: 'side delts', rear_delts: 'rear delts', front_delts: 'front delts', upper_back: 'upper back' };
const word = (m: string) => MUSCLE_WORDS[m] ?? m;

/** Scores candidates for one slot (best first; ties keep `candidates` order). */
export function rankExercises(candidates: readonly string[], ctx: SelectionContext, prefs: SelectionPrefs, lookup: ExerciseLookup): ScoredExercise[] {
  const n = Math.max(6, candidates.length);
  const scored = candidates.map((id, idx): ScoredExercise & { idx: number } => {
    const info = lookup(id);
    const parts: { pts: number; why: string | null }[] = [];
    // A coach's starting order: 6 points for the first choice, less down the list.
    parts.push({ pts: 6 * (1 - idx / n), why: null });
    const keptSlot = ctx.kept?.get(id);
    const h = prefs.history?.get(id);
    const rotate = keptSlot != null && !!prefs.rotateStalled && h?.trend === 'flat';
    if (keptSlot != null && !rotate) parts.push({ pts: keptSlot === ctx.slot ? 30 : 15, why: 'Kept from your current plan, so you keep building on the same numbers.' });
    if (prefs.favorites?.has(id)) parts.push({ pts: 6, why: 'One of your starred exercises.' });
    // A lift that has stalled, when a new plan or block is built: no credit for being familiar,
    // and a small push down, so a related exercise can take over for a while.
    const stalled = h?.trend === 'flat' && ((ctx.fresh && keptSlot == null) || rotate);
    if (h && h.sessions > 0 && !stalled) {
      const pts = Math.min(4, h.sessions / 2) + (h.daysAgo != null && h.daysAgo <= 60 ? 1 : 0) + (h.trend === 'up' ? 1 : 0);
      parts.push({
        pts,
        why:
          h.trend === 'up'
            ? `You've logged it ${h.sessions} time${h.sessions === 1 ? '' : 's'} recently and it's still going up: worth keeping.`
            : `You've logged it ${h.sessions} time${h.sessions === 1 ? '' : 's'} recently, so your next weights are known.`,
      });
    }
    if (stalled) parts.push({ pts: -2, why: null });
    const stretch = STRETCH_LOADED[id];
    if (stretch && prefs.hypertrophy) parts.push({ pts: stretch.trial ? 2 : 1, why: `Long-length work: ${stretch.how}.` });
    if (info && isStable(info) && (ctx.isolation || (prefs.beginner && ctx.role !== 'main'))) parts.push({ pts: 1, why: ctx.isolation ? 'Stable machine or cable setup: easy to push close to failure safely.' : null });
    if (ctx.usedThisWeek?.has(id)) parts.push({ pts: -8, why: null });
    // Redundancy within the workout: another version of a movement already filling this slot
    // gives way (a push-up for chest and a decline push-up for upper chest are different jobs).
    const key = movementKey(info);
    const others = (ctx.inSession ?? []).filter((x) => x.id !== id && (x.slot == null || x.slot === ctx.slot));
    if (key && others.some((x) => movementKey(lookup(x.id)) === key)) parts.push({ pts: -3, why: null });
    else if (key) {
      const pair = others.find((x) => x.slot === ctx.slot);
      const name = pair && lookup(pair.id)?.name;
      if (name) parts.push({ pts: 0, why: `A different movement from the ${name} in this workout, so the two complement each other.` });
    }
    // Rows only: the lower back holds an unsupported row, not a fly or a raise.
    if (ctx.backLoadedNextTo && info?.pattern === 'horizontal_pull') {
      if (SUPPORTED_ROW.test(id)) parts.push({ pts: 2, why: 'A supported row (seated or chest-down), so your lower back stays fresh for the heavy leg day next to it.' });
      else if (UNSUPPORTED_ROW.test(id)) parts.push({ pts: -3, why: null });
    }
    const score = parts.reduce((t, p) => t + p.pts, 0);
    const reasons = parts.filter((p) => p.why && p.pts >= 0).sort((a, b) => b.pts - a.pts).map((p) => p.why!);
    return { id, score, reasons, idx };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map(({ idx: _i, ...s }) => s);
}

/** What a slot role means in a workout (the first "why" line). */
export function roleReason(role: SelectionRole, muscles: readonly MuscleId[], isolation: boolean): string {
  const m = muscles.map(word).join(' and ');
  if (role === 'main') return `Main lift for ${m}: a heavy compound done first, while you're fresh.`;
  if (role === 'secondary') return isolation ? `Second exercise for ${m}, after the heavy work.` : `Second compound for ${m}: lighter and done after the main lift.`;
  return isolation ? `Isolation work for ${m}: direct work after the compound lifts, so those aren't weakened first.` : `Extra compound work for ${m}.`;
}
