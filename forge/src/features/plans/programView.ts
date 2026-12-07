/** Read a saved training plan in the plan engine's terms (schedule cells, weekly volume). */
import type { PlanExercise, PlanSession } from '@/core/training/planTypes';
import { isRotation, type Program } from '@/db/repos/programs';
import { getTemplate, type Template } from '@/db/repos/templates';

/** A saved workout as a plan session (working sets only; warm-ups noted). */
export function templateAsSession(t: Template): PlanSession {
  const exercises: PlanExercise[] = t.exercises.map((e) => {
    const working = e.sets.filter((s) => s.setType !== 'warmup');
    return {
      slot: e.slot ?? '',
      exerciseId: e.exerciseId,
      sets: working.length,
      repMin: e.repMin,
      repMax: e.repMax,
      rir: e.targetRir,
      restSec: e.restSec ?? t.defaults?.restSec ?? 120,
      durationSec: working.find((s) => s.targetDurationSec)?.targetDurationSec ?? null,
      warmups: e.sets.length - working.length,
    };
  });
  return {
    key: t.id,
    name: t.name,
    group: t.variantGroup ?? null,
    variant: t.variantLabel ?? null,
    sourceId: t.sourceId ?? null,
    focus: '',
    category: 'hypertrophy',
    notes: t.notes,
    warmupNotes: t.warmupNotes,
    exercises,
  };
}

/**
 * The plan's cycle for a given week (week overrides applied) with each day's saved workout,
 * in the shape the plan helpers use. Rotation-like cycles (any length other than 7) scale
 * weekly volume by 7 / cycle length.
 */
export function programCycle(p: Program, week: number): { cycle: (string | null)[]; scheduleMode: 'calendar' | 'rotation'; sessions: PlanSession[] } {
  const sessions = new Map<string, PlanSession>();
  const cycle = Array.from({ length: p.cycleDays }, (_, i) => {
    const d = p.days.find((x) => x.week === week && x.dayIndex === i) ?? p.days.find((x) => x.week == null && x.dayIndex === i);
    if (!d || d.kind !== 'workout' || !d.templateId) return null;
    if (!sessions.has(d.templateId)) {
      const t = getTemplate(d.templateId);
      if (!t) return null;
      sessions.set(d.templateId, templateAsSession(t));
    }
    return d.templateId;
  });
  return { cycle, scheduleMode: isRotation(p) ? 'rotation' : 'calendar', sessions: [...sessions.values()] };
}
