/** Labels and small helpers shared by the plan screens. */
import { WEEKDAY_SHORT } from '@/core/dates';
import { sessionStats, timedSetSec, weekOrder } from '@/core/training/planResolve';
import type { ExerciseLookup, PlanDraft, PlanEquipment, PlanExercise, PlanGoal, PlanSession, PlanSplit } from '@/core/training/planTypes';
import type { MuscleGroup } from '@/core/types';
import type { IconName } from '@/ui/primitives';
import type { Palette, TrainingCategory } from '@/ui/tokens';

export const SPLIT_ICONS: Record<PlanSplit, IconName> = {
  full_body: 'body-outline',
  upper_lower: 'swap-vertical-outline',
  ppl: 'barbell-outline',
  ul_ppl: 'git-merge-outline',
  arnold: 'trophy-outline',
  bro: 'grid-outline',
  powerlifting: 'podium-outline',
  ulf: 'layers-outline',
  ppl_upper: 'add-circle-outline',
  pairs_ul: 'albums-outline',
  custom: 'create-outline',
  priority: 'star-outline',
};

export const EQUIPMENT_ICONS: Record<PlanEquipment, IconName> = {
  gym: 'barbell-outline',
  machines: 'cog-outline',
  home_dumbbell: 'home-outline',
  minimal: 'bandage-outline',
  bodyweight: 'accessibility-outline',
};

export const GOAL_ICONS: Record<PlanGoal, IconName> = {
  hypertrophy: 'fitness-outline',
  strength: 'trending-up-outline',
  powerlifting: 'podium-outline',
  general: 'heart-outline',
};

/** Card colour for a plan or session category (theme token). */
export const categoryColor = (c: Palette, category: TrainingCategory) => c.category[category] ?? c.accent;

/** "8–12 reps", "10 reps", "45 s", "20 min". */
export function targetLabel(e: Pick<PlanExercise, 'repMin' | 'repMax' | 'slot' | 'durationSec' | 'exerciseId'>, lookup: ExerciseLookup): string {
  const dur = timedSetSec(e, lookup, e.exerciseId);
  if (dur) return dur >= 120 ? `${Math.round(dur / 60)} min` : `${dur} s`;
  if (e.repMin == null && e.repMax == null) return 'reps';
  if (e.repMin == null || e.repMax == null || e.repMin === e.repMax) return `${e.repMin ?? e.repMax} reps`;
  return `${e.repMin}–${e.repMax} reps`;
}

/** "3 × 8–12 reps · 2 RIR" (warm-ups noted separately). */
export function exerciseLine(e: PlanExercise, lookup: ExerciseLookup): string {
  const parts = [`${e.sets} × ${targetLabel(e, lookup)}`];
  if (e.rir != null && !timedSetSec(e, lookup, e.exerciseId)) parts.push(`${e.rir} RIR`);
  if (e.warmups) parts.push(`${e.warmups} warm-up${e.warmups > 1 ? 's' : ''}`);
  return parts.join(' · ');
}

export const restLabel = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} rest` : `${sec} s rest`);

/** Main muscle group of a session (for its colour in the schedule). */
export function sessionGroup(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): MuscleGroup | null {
  return sessionStats(s, lookup).groups[0]?.group ?? null;
}

export interface DayCell {
  /** Day position in the draft's cycle. */
  index: number;
  /** "Mon" or "Day 3". */
  label: string;
  session: PlanSession | null;
}

/**
 * The draft's cycle as display cells: a weekly plan in the order of the user's week (Monday-
 * first data, shown from their first weekday); a rotation in cycle order.
 */
export function dayCells(d: Pick<PlanDraft, 'cycle' | 'scheduleMode' | 'sessions'>, weekStart: number): DayCell[] {
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  const at = (i: number) => {
    const k = d.cycle[i];
    return (k && byKey.get(k)) || null;
  };
  if (d.scheduleMode === 'calendar' && d.cycle.length === 7) return weekOrder(weekStart).map((iso) => ({ index: iso, label: WEEKDAY_SHORT[iso]!, session: at(iso) }));
  return d.cycle.map((_, i) => ({ index: i, label: `Day ${i + 1}`, session: at(i) }));
}

/** "Mon, Thu" or "Days 1 and 5": where a session falls in the cycle. */
export function daysOf(key: string, cells: readonly DayCell[]): string {
  const list = cells.filter((x) => x.session?.key === key).map((x) => x.label);
  if (!list.length) return 'Not scheduled';
  return list.join(', ');
}

/** "4 a week" or "≈4.4 a week" for a rotation. */
export function perWeekLabel(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? `${r}` : `≈${r}`;
}
