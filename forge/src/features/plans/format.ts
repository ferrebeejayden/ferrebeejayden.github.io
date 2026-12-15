/** Labels and small helpers shared by the plan screens. */
import { WEEKDAY_SHORT } from '@/core/dates';
import { sessionStats, timedSetSec, weekOrder } from '@/core/training/planResolve';
import { LEVEL_LABELS, type ExerciseLookup, type PlanDraft, type PlanEquipment, type PlanExercise, type PlanGoal, type PlanLevel, type PlanSession, type PlanSplit, type SessionKind } from '@/core/training/planTypes';
import { estimateLabel } from '@/core/training/templateStats';
import type { EquipmentType, MuscleGroup, MuscleId } from '@/core/types';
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

/** Icon per kind of workout (library rows and section chips). */
export const KIND_ICONS: Record<SessionKind, IconName> = {
  full_body: 'body-outline',
  upper: 'arrow-up-circle-outline',
  lower: 'arrow-down-circle-outline',
  push: 'arrow-forward-circle-outline',
  pull: 'arrow-back-circle-outline',
  legs: 'footsteps-outline',
  chest_back: 'git-compare-outline',
  shoulders_arms: 'barbell-outline',
  chest: 'shield-outline',
  back: 'albums-outline',
  shoulders: 'triangle-outline',
  arms: 'fitness-outline',
  core: 'disc-outline',
  strength: 'trophy-outline',
  conditioning: 'heart-outline',
  mobility: 'leaf-outline',
  active_recovery: 'walk-outline',
};

/** Size and estimated time of a workout (time as a point and a likely range, from `sessionStats`). */
export interface SessionMeta {
  exercises: number;
  minutes: number;
  minutesLow?: number;
  minutesHigh?: number;
}

/** "50–60 min · 6 exercises · Intermediate" for a library row. */
export function sessionMetaLabel(meta: SessionMeta, level?: PlanLevel): string {
  return [meta.minutes > 0 ? estimateLabel(meta) : null, `${meta.exercises} exercise${meta.exercises === 1 ? '' : 's'}`, level ? LEVEL_LABELS[level] : null].filter(Boolean).join(' · ');
}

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

/** "3 × 8–12 reps · 2 RIR" (warm-ups noted separately); "2 RIR, last set 1" when the last set is harder. */
export function exerciseLine(e: PlanExercise, lookup: ExerciseLookup): string {
  const parts = [`${e.sets} × ${targetLabel(e, lookup)}`];
  if (e.rir != null && !timedSetSec(e, lookup, e.exerciseId)) parts.push(e.lastSetRir != null && e.lastSetRir !== e.rir && e.sets > 1 ? `${e.rir} RIR, last set ${e.lastSetRir}` : `${e.rir} RIR`);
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

/**
 * The muscles a workout trains, for the muscle map: primary = at least 3 direct working sets
 * (or the most-trained muscle), secondary = everything else it works directly or as a helper.
 */
export function sessionMuscles(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): { primary: MuscleId[]; secondary: MuscleId[] } {
  const direct = new Map<MuscleId, number>();
  const helper = new Map<MuscleId, number>();
  for (const e of s.exercises) {
    const info = lookup(e.exerciseId);
    if (!info) continue;
    for (const m of info.primary) direct.set(m, (direct.get(m) ?? 0) + e.sets);
    for (const m of info.secondary) if (!info.primary.includes(m)) helper.set(m, (helper.get(m) ?? 0) + e.sets);
  }
  const byDirect = [...direct].sort((a, b) => b[1] - a[1]);
  const primary = byDirect.filter(([, n]) => n >= 3).map(([m]) => m);
  if (!primary.length && byDirect.length) primary.push(byDirect[0]![0]);
  const secondary = [...new Set([...byDirect.map(([m]) => m), ...[...helper].sort((a, b) => b[1] - a[1]).map(([m]) => m)])].filter((m) => !primary.includes(m));
  return { primary, secondary };
}

/** Equipment a workout needs, most used first. */
export function sessionEquipment(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): EquipmentType[] {
  const n = new Map<EquipmentType, number>();
  for (const e of s.exercises) {
    const eq = lookup(e.exerciseId)?.equipment;
    if (eq) n.set(eq, (n.get(eq) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([eq]) => eq);
}
