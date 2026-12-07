/**
 * Several goals at once: one primary goal plus up to two more.
 *
 * - The PRIMARY goal sets the nutrition strategy: deficit, surplus or maintenance, and protein.
 * - SECONDARY goals shape training suggestions (style, rep ranges, cardio, mobility) and which
 *   health features are emphasised. They never change calories on their own.
 * - Some combinations pull in opposite directions. Those are detected here and explained in
 *   plain language, with the trade-off and an optional one-tap resolution.
 *
 * Pure: no database or UI access, so every rule is unit-tested (tests/goals.test.ts).
 */
import { FITNESS_GOAL_LABELS, MAX_GOALS, WEIGHT_GOALS, type Experience, type FitnessGoal, type TrainingPrefs, type TrainingStyle } from '../types';
import { defaultStrategyForGoal, PROTEIN_G_PER_KG, STRATEGY_LABELS, type CalorieStrategy } from './targets';

export interface GoalSelection {
  primary: FitnessGoal;
  /** At most MAX_GOALS − 1, never containing the primary goal. */
  secondary: FitnessGoal[];
}

export type GoalCategory = 'body' | 'performance' | 'health';

export const GOAL_CATEGORY: Record<FitnessGoal, GoalCategory> = {
  fat_loss: 'body',
  muscle_building: 'body',
  recomposition: 'body',
  maintenance: 'body',
  strength: 'performance',
  athletic: 'performance',
  endurance: 'performance',
  cardio_fitness: 'performance',
  general_health: 'health',
  mobility: 'health',
  recovery: 'health',
  habits: 'health',
};

export const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> = { body: 'Body composition', performance: 'Performance', health: 'Health & habits' };
export const GOAL_CATEGORIES: readonly GoalCategory[] = ['body', 'performance', 'health'];

const isWeightGoal = (g: FitnessGoal) => WEIGHT_GOALS.includes(g);

/** Removes duplicates and the primary from the secondary list and keeps at most two. */
export function normalizeGoals(primary: FitnessGoal, secondary: readonly FitnessGoal[] = []): GoalSelection {
  const out: FitnessGoal[] = [];
  for (const g of secondary) if (g !== primary && !out.includes(g)) out.push(g);
  return { primary, secondary: out.slice(0, MAX_GOALS - 1) };
}

/** All selected goals, primary first. */
export const allGoals = (s: GoalSelection): FitnessGoal[] => [s.primary, ...s.secondary];

/**
 * Makes `goal` the primary goal. The previous primary moves into the secondary list (it stays
 * selected), unless that would exceed the limit, in which case the oldest secondary is dropped.
 */
export function setPrimaryGoal(s: GoalSelection, goal: FitnessGoal): GoalSelection {
  if (goal === s.primary) return s;
  const rest = s.secondary.filter((g) => g !== goal);
  const wasSelected = s.secondary.includes(goal);
  // Picking a new primary from the full list replaces the old one; promoting a secondary swaps.
  const secondary = wasSelected ? [s.primary, ...rest] : rest;
  return normalizeGoals(goal, secondary);
}

/** Adds or removes a secondary goal; adding beyond the limit is refused (`limited`). */
export function toggleSecondaryGoal(s: GoalSelection, goal: FitnessGoal): { selection: GoalSelection; limited: boolean } {
  if (goal === s.primary) return { selection: s, limited: false };
  if (s.secondary.includes(goal)) return { selection: { ...s, secondary: s.secondary.filter((g) => g !== goal) }, limited: false };
  if (s.secondary.length >= MAX_GOALS - 1) return { selection: s, limited: true };
  return { selection: { ...s, secondary: [...s.secondary, goal] }, limited: false };
}

// ───────────────────────── Conflicts ─────────────────────────

export interface GoalSuggestion {
  /** Button label, e.g. "Use body recomposition". */
  label: string;
  /** Resulting selection when the suggestion is applied. */
  selection: GoalSelection;
  /** Calorie approach that fits the combination. */
  strategy?: CalorieStrategy;
}

export interface GoalConflict {
  id: string;
  goals: [FitnessGoal, FitnessGoal];
  /** `tradeoff`: the goals compete; `overlap`: one already covers the other. */
  kind: 'tradeoff' | 'overlap';
  title: string;
  /** The trade-off in plain language. */
  message: string;
  /** What Forge does about it / what the user can do. */
  advice: string[];
  suggestion?: GoalSuggestion;
}

const has = (s: GoalSelection, g: FitnessGoal) => s.primary === g || s.secondary.includes(g);
const hasAny = (s: GoalSelection, gs: readonly FitnessGoal[]) => gs.find((g) => has(s, g)) ?? null;
const label = (g: FitnessGoal) => FITNESS_GOAL_LABELS[g].toLowerCase();

/** Replaces `drop` goals by `add` as primary (keeping any unrelated goals). */
function replaceWith(s: GoalSelection, add: FitnessGoal, drop: readonly FitnessGoal[]): GoalSelection {
  return normalizeGoals(
    add,
    allGoals(s).filter((g) => g !== add && !drop.includes(g)),
  );
}

/**
 * Goal combinations that compete, each with the trade-off explained and, where it helps, a
 * suggested resolution. Order: most important first.
 */
export function detectGoalConflicts(s: GoalSelection): GoalConflict[] {
  const out: GoalConflict[] = [];

  // Two weight goals: only one can set calories.
  if (has(s, 'fat_loss') && has(s, 'muscle_building')) {
    out.push({
      id: 'fat_loss+muscle_building',
      goals: ['fat_loss', 'muscle_building'],
      kind: 'tradeoff',
      title: 'Losing fat and building muscle at the same time',
      message:
        'Fat loss needs a calorie deficit and muscle building works best with a small surplus, so the two pull in opposite directions. Doing both at once is called body recomposition: a small deficit with high protein. It works, especially for newer lifters or after a break, but both sides progress more slowly than when you focus on one.',
      advice: [
        'Eat slightly below maintenance (about 100–200 kcal) with high protein (around 2 g per kg).',
        'Train hard with progressive overload; muscle is the signal that tells your body to keep it.',
        'Judge progress by strength and measurements as well as the scale — weight may barely move.',
      ],
      suggestion: { label: 'Use body recomposition', selection: replaceWith(s, 'recomposition', ['fat_loss', 'muscle_building']), strategy: 'recomp' },
    });
  } else {
    const weight = allGoals(s).filter(isWeightGoal);
    if (weight.length >= 2) {
      const [a, b] = [weight[0]!, weight[1]!];
      const overlap = a === 'recomposition' || b === 'recomposition';
      out.push({
        id: `${a}+${b}`,
        goals: [a, b],
        kind: overlap ? 'overlap' : 'tradeoff',
        title: overlap ? `${FITNESS_GOAL_LABELS[a]} and ${label(b)} overlap` : `Only one goal can set your calories`,
        message: overlap
          ? `Body recomposition already combines fat loss and muscle building at about the same weight. Your primary goal (${label(s.primary)}) decides the calorie target; the other mostly shapes training.`
          : `${FITNESS_GOAL_LABELS[a]} and ${label(b)} need different calorie targets. Forge uses your primary goal (${label(s.primary)}) for calories and protein.`,
        advice: [`Calories follow ${label(s.primary)}: ${STRATEGY_LABELS[defaultStrategyForGoal(s.primary)].label.toLowerCase()}.`],
      });
    }
  }

  // A deficit and maximal strength.
  if (has(s, 'fat_loss') && has(s, 'strength')) {
    const deficitPrimary = s.primary === 'fat_loss';
    out.push({
      id: 'fat_loss+strength',
      goals: ['fat_loss', 'strength'],
      kind: 'tradeoff',
      title: 'Fat loss and maximal strength',
      message:
        'Strength usually holds up in a moderate deficit, but new personal records come slower and may stall late in a diet, when energy and recovery are lower. The bigger the deficit, the bigger the cost.',
      advice: [
        'Keep the deficit moderate: about 0.5% of body weight a week or less.',
        'Keep heavy, low-rep work in every session and trim accessory volume before the main lifts.',
        'Plan a strength-focused block after the diet for new records.',
      ],
      suggestion: deficitPrimary ? { label: 'Use a mild deficit', selection: s, strategy: 'mild_deficit' } : undefined,
    });
  }

  // Interference: lots of endurance work alongside hypertrophy or strength.
  const endurance = hasAny(s, ['endurance', 'cardio_fitness']);
  const size = hasAny(s, ['muscle_building', 'recomposition']);
  if (endurance && size) {
    out.push({
      id: `${endurance}+${size}`,
      goals: [endurance, size],
      kind: 'tradeoff',
      title: `${FITNESS_GOAL_LABELS[endurance]} and ${label(size)}`,
      message:
        'High volumes of running or cycling can blunt muscle growth (the “interference effect”), mostly through extra fatigue and energy cost. Moderate cardio is fine and good for health; it is very high endurance volume that slows gains.',
      advice: [
        'Separate hard cardio and leg training by at least 6 hours, or do them on different days.',
        'Prefer cycling, rowing or incline walking to lots of running when muscle is the priority.',
        'Eat enough: a deficit on top of high endurance volume makes muscle gain much harder.',
      ],
    });
  } else if (endurance && has(s, 'strength')) {
    out.push({
      id: `${endurance}+strength`,
      goals: [endurance, 'strength'],
      kind: 'tradeoff',
      title: `${FITNESS_GOAL_LABELS[endurance]} and strength`,
      message: 'Both can improve together, but long or very hard endurance sessions leave less energy for heavy lifting, so each progresses a little more slowly than on its own.',
      advice: ['Put heavy lifting first in the week or the day, before hard cardio.', 'Keep most cardio easy (you can talk in full sentences) and add one or two harder sessions.'],
    });
  }

  // Deficits and performance.
  const perf = hasAny(s, ['endurance', 'athletic']);
  if (perf && has(s, 'fat_loss')) {
    out.push({
      id: `fat_loss+${perf}`,
      goals: ['fat_loss', perf],
      kind: 'tradeoff',
      title: `Fat loss and ${label(perf)}`,
      message: 'A large deficit lowers training quality, recovery and performance. A small deficit with carbohydrates around training protects performance while you lose fat more slowly.',
      advice: ['Keep the deficit small and eat most of your carbohydrates before and after training.', 'Avoid starting a diet right before a competition or race.'],
      suggestion: s.primary === 'fat_loss' ? { label: 'Use a mild deficit', selection: s, strategy: 'mild_deficit' } : undefined,
    });
  }

  return out;
}

// ───────────────────────── What each goal does ─────────────────────────

export interface NutritionStrategy {
  strategy: CalorieStrategy;
  proteinGPerKg: number;
  /** The goal that decided it (always the primary). */
  drivenBy: FitnessGoal;
  summary: string;
}

/** Calories and protein from the PRIMARY goal (secondary goals never change them). */
export function nutritionStrategyFor(s: GoalSelection): NutritionStrategy {
  const strategy = defaultStrategyForGoal(s.primary);
  const proteinGPerKg = PROTEIN_G_PER_KG[s.primary];
  const what: Record<CalorieStrategy, string> = {
    maintenance: 'eat at maintenance',
    mild_deficit: 'a mild deficit',
    moderate_deficit: 'a moderate deficit',
    lean_bulk: 'a small surplus',
    recomp: 'slightly below maintenance',
    custom: 'your own adjustment',
  };
  return { strategy, proteinGPerKg, drivenBy: s.primary, summary: `${FITNESS_GOAL_LABELS[s.primary]}: ${what[strategy]} with ${proteinGPerKg} g of protein per kg.` };
}

/** One line per goal: how it shapes Forge (shown on the plan step and in Settings › Goals). */
export const GOAL_EFFECTS: Record<FitnessGoal, { nutrition?: string; training: string; health?: string }> = {
  fat_loss: { nutrition: 'Calorie deficit with high protein to keep muscle.', training: 'Keeps strength work heavy so muscle is kept while you lose fat.', health: 'Weight trend and weekly check-ins on Home.' },
  muscle_building: { nutrition: 'A small surplus with plenty of protein.', training: 'Hypertrophy-focused volume: 10–20 hard sets a muscle a week, 6–15 reps.' },
  recomposition: { nutrition: 'Slightly below maintenance with high protein.', training: 'Progressive overload on compound lifts with moderate volume.', health: 'Measurements and strength alongside the scale.' },
  maintenance: { nutrition: 'Calories at maintenance.', training: 'Balanced training to keep strength and fitness.' },
  strength: { training: 'Heavier, lower-rep work (3–6 reps) on the main lifts, longer rests.' },
  athletic: { training: 'Power, speed and conditioning alongside strength work.' },
  endurance: { training: 'Leaves room for endurance sessions and keeps leg volume manageable.', health: 'Cardio and resting heart rate trends.' },
  cardio_fitness: { training: 'Suggests 2–3 cardio sessions a week, mostly easy, one harder.', health: 'Cardio minutes and resting heart rate trends.' },
  general_health: { training: 'Full-body sessions with a mix of strength and cardio.', health: 'Sleep, steps and daily habits on Home.' },
  mobility: { training: 'Adds short mobility and full range-of-motion work.', health: 'A mobility habit you can tick off.' },
  recovery: { training: 'Watches weekly volume and suggests deloads when fatigue builds.', health: 'Sleep and readiness stay front and centre.' },
  habits: { training: 'Realistic weekly targets and streaks that count rest days as planned.', health: 'Daily habit check-ins and gentle reminders.' },
};

export interface GoalInfluence {
  goal: FitnessGoal;
  role: 'primary' | 'secondary';
  nutrition?: string;
  training: string;
  health?: string;
}

/** What each selected goal changes. Only the primary goal carries a nutrition line. */
export function goalInfluences(s: GoalSelection): GoalInfluence[] {
  return allGoals(s).map((goal, i) => {
    const e = GOAL_EFFECTS[goal];
    return { goal, role: i === 0 ? 'primary' : 'secondary', nutrition: i === 0 ? e.nutrition : undefined, training: e.training, health: e.health };
  });
}

/**
 * Starting training preferences for the selected goals and experience (every field can be
 * changed in Settings › Training preferences). The primary goal sets the style; a strength
 * goal next to a muscle goal makes it powerbuilding.
 */
export function suggestedTrainingPrefs(s: GoalSelection, experience: Experience): Required<Pick<TrainingPrefs, 'style' | 'workingSets' | 'repRange'>> {
  const styleFor = (g: FitnessGoal): TrainingStyle => {
    switch (g) {
      case 'strength':
        return 'strength';
      case 'muscle_building':
      case 'recomposition':
      case 'fat_loss':
        return 'hypertrophy';
      case 'athletic':
        return 'athletic';
      case 'endurance':
      case 'cardio_fitness':
        return 'endurance';
      default:
        return 'general';
    }
  };
  let style = styleFor(s.primary);
  if ((style === 'hypertrophy' && has(s, 'strength')) || (style === 'strength' && hasAny(s, ['muscle_building', 'recomposition']))) style = 'powerbuilding';
  const repRange: Record<TrainingStyle, [number, number]> = {
    strength: [3, 6],
    powerbuilding: [5, 10],
    hypertrophy: [8, 12],
    athletic: [3, 8],
    endurance: [12, 20],
    general: [8, 12],
  };
  const workingSets = experience === 'beginner' ? 2 : experience === 'advanced' ? 4 : 3;
  return { style, workingSets, repRange: repRange[style] };
}

export const TRAINING_STYLE_LABELS: Record<TrainingStyle, { label: string; hint: string }> = {
  hypertrophy: { label: 'Muscle size', hint: 'Moderate weights, 8–12 reps, more sets' },
  strength: { label: 'Strength', hint: 'Heavy weights, 3–6 reps, longer rests' },
  powerbuilding: { label: 'Powerbuilding', hint: 'Heavy main lifts plus muscle-building accessories' },
  general: { label: 'General fitness', hint: 'Balanced full-body training' },
  athletic: { label: 'Athletic', hint: 'Power, speed and conditioning' },
  endurance: { label: 'Endurance', hint: 'Higher reps, shorter rests, cardio' },
};
