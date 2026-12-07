/**
 * Muscles trained in one workout (pure). Direct sets are working sets where the muscle is a
 * primary mover; secondary sets are where it only assists. They are kept apart, never summed
 * into one number, so the heat map and the list can say which is which.
 */
import { MUSCLE_GROUPS, MUSCLE_LABELS, MUSCLES, type MuscleGroup, type MuscleId } from '@/core/types';
import { mixColor } from '@/ui/color';

/** Categories that don't count as muscle work (same rule as the analytics hard-set count). */
const NOT_MUSCLE_WORK = new Set(['cardio', 'mobility', 'stretching']);

/** Group of every muscle; the neck sits with the back (traps) since it has no group of its own. */
export const GROUP_OF: Record<MuscleId, MuscleGroup> = (() => {
  const out = {} as Record<MuscleId, MuscleGroup>;
  for (const [g, ms] of Object.entries(MUSCLE_GROUPS) as [MuscleGroup, readonly MuscleId[]][]) for (const m of ms) out[m] = g;
  for (const m of MUSCLES) out[m] ??= 'Back';
  return out;
})();

export interface MuscleWorkInput {
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  /** Completed working sets (no warm-ups); a set logged for one side counts ½. */
  sets: number;
  category?: string | null;
}

export interface MuscleWork {
  muscle: MuscleId;
  label: string;
  group: MuscleGroup;
  direct: number;
  secondary: number;
}

export interface GroupWork {
  group: MuscleGroup;
  direct: number;
  secondary: number;
}

export interface MuscleSummary {
  /** Most direct sets first, then most secondary sets. */
  muscles: MuscleWork[];
  /** Muscle groups in the same order (largest first); a group's sets are its muscles' best. */
  groups: GroupWork[];
  maxDirect: number;
}

/**
 * Sets per muscle. A group's count is the most any of its muscles got (a chest press is three
 * chest sets, not three per chest muscle), which matches how lifters count sets per body part.
 */
export function muscleWork(items: readonly MuscleWorkInput[]): MuscleSummary {
  const by = new Map<MuscleId, MuscleWork>();
  const get = (m: MuscleId) => {
    let w = by.get(m);
    if (!w) by.set(m, (w = { muscle: m, label: MUSCLE_LABELS[m], group: GROUP_OF[m], direct: 0, secondary: 0 }));
    return w;
  };
  for (const it of items) {
    if (!(it.sets > 0) || (it.category && NOT_MUSCLE_WORK.has(it.category))) continue;
    const prim = new Set(it.primary);
    for (const m of prim) get(m).direct += it.sets;
    for (const m of new Set(it.secondary)) if (!prim.has(m)) get(m).secondary += it.sets;
  }
  const muscles = [...by.values()].sort((a, b) => b.direct - a.direct || b.secondary - a.secondary || a.label.localeCompare(b.label));
  const groups = new Map<MuscleGroup, GroupWork>();
  for (const m of muscles) {
    const g = groups.get(m.group) ?? { group: m.group, direct: 0, secondary: 0 };
    g.direct = Math.max(g.direct, m.direct);
    g.secondary = Math.max(g.secondary, m.secondary);
    groups.set(m.group, g);
  }
  return {
    muscles,
    groups: [...groups.values()].sort((a, b) => b.direct - a.direct || b.secondary - a.secondary),
    maxDirect: muscles.reduce((a, m) => Math.max(a, m.direct), 0),
  };
}

/** How strongly a muscle is tinted: direct work 55–100 % (by sets), secondary-only work 30 %. */
export function heatLevel(m: Pick<MuscleWork, 'direct' | 'secondary'>, maxDirect: number): number {
  if (m.direct > 0) return 0.55 + 0.45 * Math.min(1, m.direct / Math.max(1, maxDirect));
  return m.secondary > 0 ? 0.3 : 0;
}

/** Per-muscle fills for the heat map: each muscle in its group's colour, mixed from `base`. */
export function heatFills(summary: MuscleSummary, colorOf: (g: MuscleGroup) => string, base: string): Partial<Record<MuscleId, string>> {
  const out: Partial<Record<MuscleId, string>> = {};
  for (const m of summary.muscles) {
    const t = heatLevel(m, summary.maxDirect);
    if (t > 0) out[m.muscle] = mixColor(base, colorOf(m.group), t);
  }
  return out;
}

/** "4 direct · 2 secondary" style text (sets may be halves for one-sided work). */
export function setsText(m: Pick<MuscleWork, 'direct' | 'secondary'>): string {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const parts: string[] = [];
  if (m.direct > 0) parts.push(`${n(m.direct)} direct`);
  if (m.secondary > 0) parts.push(`${n(m.secondary)} secondary`);
  return parts.join(' · ');
}
