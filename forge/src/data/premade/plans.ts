/**
 * Premade training plans. Each plan places premade sessions (./sessions.ts) on a weekly
 * calendar (seven days from Monday) or in a rotation that repeats whatever the weekday.
 * Weekly volumes are checked by tests against evidence-informed ranges (about 10–20 hard sets
 * per muscle a week for muscle growth, less for beginners). Copying a plan creates the user's
 * own saved workouts and a draft training plan they can change freely.
 */
import type { PlanSplit, PremadePlan } from '@/core/training/planTypes';

const DELOAD = { note: 'About half the sets at the same weights or ~10% lighter. Same exercises, easy effort, to recover before the next block.' };

export const PREMADE_PLANS: PremadePlan[] = [
  {
    id: 'ppl-3',
    name: 'Push Pull Legs · 3 days',
    description: 'The classic split, once a week: pushing muscles Monday, pulling Wednesday, legs Friday.',
    highlights: ['Each session has one clear focus', 'Plenty of recovery between sessions', 'Easy to move to six days later'],
    split: 'ppl',
    daysPerWeek: 3,
    level: 'beginner',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['push-a', null, 'pull-a', null, 'legs-a', null, null],
  },
  {
    id: 'ppl-6',
    name: 'Push Pull Legs · 6 days',
    description: 'Push, pull and legs twice a week with A and B variations, Sunday off.',
    highlights: ['Every muscle trained twice a week', 'A/B variations for variety', 'About 12–18 hard sets per muscle a week'],
    split: 'ppl',
    daysPerWeek: 6,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['push-a', 'pull-a', 'legs-a', 'push-b', 'pull-b', 'legs-b', null],
    deload: DELOAD,
  },
  {
    id: 'upper-lower-4',
    name: 'Upper / Lower · 4 days',
    description: 'Upper body and lower body twice a week: heavier A days, higher-rep B days.',
    highlights: ['Twice-weekly frequency in four sessions', 'Strength and size together', 'Fits a Mon–Tue, Thu–Fri week'],
    split: 'upper_lower',
    daysPerWeek: 4,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['upper-a', 'lower-a', null, 'upper-b', 'lower-b', null, null],
    deload: DELOAD,
  },
  {
    id: 'full-body-2',
    name: 'Full Body · 2 days',
    description: 'Two whole-body sessions a week for a busy schedule, with one extra set on every exercise.',
    highlights: ['Only two sessions a week', 'Every muscle trained twice', 'Good for maintaining or starting out'],
    split: 'full_body',
    daysPerWeek: 2,
    level: 'beginner',
    goal: 'general',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['full-body-a', null, null, 'full-body-b', null, null, null],
    adjust: { setDelta: 1, scope: 'all' },
  },
  {
    id: 'full-body-3',
    name: 'Full Body · 3 days',
    description: 'Three different whole-body sessions on Monday, Wednesday and Friday.',
    highlights: ['Each muscle three times a week', 'Short, balanced sessions', 'A proven start for new lifters'],
    split: 'full_body',
    daysPerWeek: 3,
    level: 'beginner',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['full-body-a', null, 'full-body-b', null, 'full-body-c', null, null],
  },
  {
    id: 'arnold',
    name: 'Arnold split',
    description: 'Chest & back, shoulders & arms, then legs, twice a week. High volume for experienced lifters.',
    highlights: ['Opposing muscles trained together', 'Lots of arm and shoulder work', 'Six sessions a week'],
    split: 'arnold',
    daysPerWeek: 6,
    level: 'advanced',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 6,
    scheduleMode: 'calendar',
    schedule: ['arnold-chest-back', 'arnold-shoulders-arms', 'legs-a', 'arnold-chest-back', 'arnold-shoulders-arms', 'legs-b', null],
    deload: DELOAD,
  },
  {
    id: 'bro',
    name: 'Body-part split',
    description: 'One muscle group a day: chest, back, shoulders, arms and legs, weekends off.',
    highlights: ['A long, focused session per muscle', 'Simple to follow', 'Pairs well with a fixed work week'],
    split: 'bro',
    daysPerWeek: 5,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['bro-chest', 'bro-back', 'bro-shoulders', 'bro-arms', 'bro-legs', null, null],
    deload: DELOAD,
  },
  {
    id: 'ul-ppl',
    name: 'Upper / Lower + PPL',
    description: 'Upper and lower on Monday and Tuesday, then push, pull and legs from Thursday.',
    highlights: ['Five sessions, twice-weekly frequency', 'Mixes heavier and lighter days', 'Wednesday and Sunday off'],
    split: 'ul_ppl',
    daysPerWeek: 5,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['upper-a', 'lower-a', null, 'push-b', 'pull-b', 'legs-b', null],
    deload: DELOAD,
  },
  {
    id: 'beginner-hypertrophy',
    name: 'Beginner hypertrophy',
    description: 'Two machine-friendly full-body sessions in a rotation: A, rest, B, rest, and repeat.',
    highlights: ['Learn the main movements safely', 'Train whenever suits; the plan just moves on', 'About 3–4 sessions a week'],
    split: 'full_body',
    daysPerWeek: 3,
    level: 'beginner',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'rotation',
    schedule: ['foundation-a', null, 'foundation-b', null],
  },
  {
    id: 'intermediate-hypertrophy',
    name: 'Intermediate hypertrophy',
    description: 'Push, pull, legs, rest; then the B versions and another rest day. The rotation ignores the weekday.',
    highlights: ['About five sessions a week', 'A rest day after every three sessions', 'Never miss a day: just do the next one'],
    split: 'ppl',
    daysPerWeek: 5,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'rotation',
    schedule: ['push-a', 'pull-a', 'legs-a', null, 'push-b', 'pull-b', 'legs-b', null],
    deload: DELOAD,
  },
  {
    id: 'advanced-hypertrophy',
    name: 'Advanced hypertrophy',
    description: 'Push, pull and legs twice a week with an extra set and closer-to-failure effort on isolation work.',
    highlights: ['Upper end of productive volume', 'Isolation sets taken to 0–1 reps in reserve', 'Short block, then a deload'],
    split: 'ppl',
    daysPerWeek: 6,
    level: 'advanced',
    goal: 'hypertrophy',
    equipment: 'gym',
    category: 'hypertrophy',
    lengthWeeks: 6,
    scheduleMode: 'calendar',
    schedule: ['push-a', 'pull-a', 'legs-a', 'push-b', 'pull-b', 'legs-b', null],
    deload: DELOAD,
    adjust: { setDelta: 1, rirDelta: -1, scope: 'isolation' },
  },
  {
    id: 'strength',
    name: 'Strength foundations',
    description: 'Three full-body sessions built around heavy squats, bench, deadlifts and overhead press.',
    highlights: ['Main lifts at 3–5 reps with long rest', 'Accessories to stay balanced', 'Add weight when every set is done'],
    split: 'full_body',
    daysPerWeek: 3,
    level: 'intermediate',
    goal: 'strength',
    equipment: 'gym',
    category: 'strength',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['strength-a', null, 'strength-b', null, 'strength-c', null, null],
    deload: DELOAD,
  },
  {
    id: 'powerlifting',
    name: 'Powerlifting',
    description: 'Squat, bench and deadlift days plus a second bench session, with supporting accessories.',
    highlights: ['Competition lifts trained heavy', 'Bench twice a week', 'Paused variations for technique'],
    split: 'powerlifting',
    daysPerWeek: 4,
    level: 'advanced',
    goal: 'powerlifting',
    equipment: 'gym',
    category: 'strength',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['pl-squat', 'pl-bench', null, 'pl-deadlift', 'pl-bench-volume', null, null],
    deload: DELOAD,
  },
  {
    id: 'home-dumbbell',
    name: 'Home dumbbell',
    description: 'Three full-body sessions with a pair of dumbbells, your bodyweight and an optional bench.',
    highlights: ['No gym needed', 'Every muscle three times a week', 'Swaps in floor presses and push-ups if needed'],
    split: 'full_body',
    daysPerWeek: 3,
    level: 'beginner',
    goal: 'hypertrophy',
    equipment: 'home_dumbbell',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['home-a', null, 'home-b', null, 'home-c', null, null],
  },
  {
    id: 'machine-only',
    name: 'Machine-only Upper / Lower',
    description: 'The Upper / Lower plan with every exercise on a machine, cable or Smith machine.',
    highlights: ['No barbell technique to learn', 'Stable and easy to push close to failure', 'Great in busy commercial gyms'],
    split: 'upper_lower',
    daysPerWeek: 4,
    level: 'intermediate',
    goal: 'hypertrophy',
    equipment: 'machines',
    category: 'hypertrophy',
    lengthWeeks: 7,
    scheduleMode: 'calendar',
    schedule: ['upper-a', 'lower-a', null, 'upper-b', 'lower-b', null, null],
    deload: DELOAD,
  },
  {
    id: 'minimal',
    name: 'Minimal equipment',
    description: 'Upper and lower sessions with dumbbells, resistance bands and your bodyweight.',
    highlights: ['A pair of dumbbells and a band', 'Four short sessions a week', 'Works in a hotel room'],
    split: 'upper_lower',
    daysPerWeek: 4,
    level: 'beginner',
    goal: 'general',
    equipment: 'minimal',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['minimal-upper', 'minimal-lower', null, 'minimal-upper', 'minimal-lower', null, null],
  },
  {
    id: 'bodyweight',
    name: 'Bodyweight',
    description: 'Upper and lower sessions with push-ups, pull-ups, split squats and Nordic curls.',
    highlights: ['A pull-up bar is the only kit', 'Harder variations as you improve', 'Four sessions a week'],
    split: 'upper_lower',
    daysPerWeek: 4,
    level: 'beginner',
    goal: 'general',
    equipment: 'bodyweight',
    category: 'hypertrophy',
    lengthWeeks: 8,
    scheduleMode: 'calendar',
    schedule: ['bw-upper', 'bw-lower', null, 'bw-upper', 'bw-lower', null, null],
  },
];

export const PREMADE_PLAN_MAP: ReadonlyMap<string, PremadePlan> = new Map(PREMADE_PLANS.map((p) => [p.id, p]));
export const getPremadePlan = (id: string): PremadePlan | null => PREMADE_PLAN_MAP.get(id) ?? null;

/** The "Custom" entry: opens the guided plan builder instead of a premade plan. */
export const CUSTOM_PLAN = {
  id: 'custom',
  name: 'Custom',
  description: 'Answer a few questions about your week, goals and equipment, and Forge builds a plan around them.',
} as const;

/** Library filters. `?category=` links from the Training tab use these values. */
export type PlanFilterKey = 'split' | 'days' | 'level' | 'equipment' | 'goal';
export interface PlanFilters {
  split?: PlanSplit | null;
  days?: number | null;
  level?: PremadePlan['level'] | null;
  equipment?: PremadePlan['equipment'] | null;
  goal?: PremadePlan['goal'] | null;
}

/** Filters a `?category=` link stands for (unknown values are ignored). */
export function filtersForCategory(category: string | null | undefined): PlanFilters {
  if (!category) return {};
  const c = category.toLowerCase().replace(/-/g, '_');
  const splits: Record<string, PlanSplit> = { ppl: 'ppl', push_pull_legs: 'ppl', upper_lower: 'upper_lower', full_body: 'full_body', arnold: 'arnold', bro: 'bro', body_part: 'bro', hybrid: 'ul_ppl', ul_ppl: 'ul_ppl', powerlifting: 'powerlifting' };
  if (splits[c]) return { split: splits[c] };
  if (c === 'home_dumbbell' || c === 'home' || c === 'dumbbell') return { equipment: 'home_dumbbell' };
  if (c === 'machines' || c === 'machine' || c === 'machine_only') return { equipment: 'machines' };
  if (c === 'minimal') return { equipment: 'minimal' };
  if (c === 'bodyweight' || c === 'calisthenics') return { equipment: 'bodyweight' };
  if (c === 'gym') return { equipment: 'gym' };
  if (c === 'strength') return { goal: 'strength' };
  if (c === 'hypertrophy' || c === 'muscle') return { goal: 'hypertrophy' };
  if (c === 'general') return { goal: 'general' };
  if (c === 'beginner' || c === 'intermediate' || c === 'advanced') return { level: c };
  return {};
}

export function matchesFilters(p: PremadePlan, f: PlanFilters): boolean {
  if (f.split && p.split !== f.split && !(f.split === 'upper_lower' && p.split === 'ul_ppl') && !(f.split === 'ppl' && p.split === 'ul_ppl')) return false;
  if (f.days && p.daysPerWeek !== f.days) return false;
  if (f.level && p.level !== f.level) return false;
  if (f.equipment && p.equipment !== f.equipment) return false;
  if (f.goal && p.goal !== f.goal && !(f.goal === 'strength' && p.goal === 'powerlifting')) return false;
  return true;
}
