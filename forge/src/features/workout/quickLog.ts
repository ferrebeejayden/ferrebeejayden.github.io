/**
 * Applies conversational-logger actions to the active workout. Only the numbers the user
 * said are recorded; anything missing triggers a clarification instead of a guess.
 */
import { parseUtterance, type LogAction } from '@/core/ai/parser';
import { LOAD_TYPE_LABELS } from '@/core/types';
import { toKg, trimNumber, fromKg } from '@/core/units';
import type { DraftExercise, DraftSet, WorkoutDraft } from '@/core/workout';
import { exerciseIndex } from '@/db/repos/exercises';
import { previousPerformance } from '@/db/repos/sessions';
import { getPreferences } from '@/db/repos/settings';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

export interface QuickLogResult {
  ok: boolean;
  message: string;
  candidates?: { id: string; name: string }[];
}

function focusExercise(d: WorkoutDraft): DraftExercise | null {
  return d.exercises.find((e) => e.id === d.focusExerciseId) ?? d.exercises.findLast((e) => e.sets.some((s) => s.completed)) ?? d.exercises[d.exercises.length - 1] ?? null;
}

/** A planned set has a weight entered (or targeted) but no reps yet and isn't complete. */
function plannedSet(e: DraftExercise): DraftSet | null {
  return e.sets.find((s) => !s.completed && s.setType !== 'warmup' && s.weightKg != null && s.reps == null) ?? null;
}

export function quickLog(text: string): QuickLogResult {
  const st = useWorkout.getState();
  const d0 = st.draft;
  if (!d0) return { ok: false, message: 'Start a workout first.' };
  const inWorkout = new Set(d0.exercises.map((e) => e.exerciseId));
  const focus0 = focusExercise(d0);
  const actions = parseUtterance(text, {
    exercises: exerciseIndex().map((e) => ({ id: e.id, name: e.name, aliases: e.aliases, inWorkout: inWorkout.has(e.id), uses: e.uses })),
    hasFocus: !!focus0,
    hasPlanned: !!(focus0 && plannedSet(focus0)),
  });
  const msgs: string[] = [];
  for (const a of actions) {
    const r = apply(a);
    if (!r.ok) return { ...r, message: [...msgs, r.message].join(' ') };
    if (r.message) msgs.push(r.message);
  }
  return { ok: true, message: msgs.join(' ') || 'Done.' };
}

function apply(a: LogAction): QuickLogResult {
  const st = useWorkout.getState();
  const prefs = getPreferences();
  const u = prefs.unit_weight;
  const d = st.draft!;
  const fmt = (kg: number | null) => (kg == null ? 'bodyweight' : `${trimNumber(fromKg(kg, u), 2)} ${u}`);
  switch (a.type) {
    case 'clarify':
      return { ok: false, message: a.question };
    case 'undo': {
      const l = st.undo();
      return { ok: true, message: l ? `Undid: ${l}.` : 'Nothing to undo.' };
    }
    case 'select_exercise': {
      if (!a.exerciseId) return { ok: false, message: `Which exercise did you mean by “${a.query}”?`, candidates: a.candidates };
      const existing = d.exercises.find((e) => e.exerciseId === a.exerciseId && e.sets.some((s) => !s.completed)) ?? d.exercises.find((e) => e.exerciseId === a.exerciseId);
      if (existing) {
        st.update({ focusExerciseId: existing.id });
        return { ok: true, message: `${existing.name}:` };
      }
      const [id] = st.addExercises([a.exerciseId]);
      const added = useWorkout.getState().draft?.exercises.find((e) => e.id === id);
      return { ok: true, message: added ? `Added ${added.name}.` : '' };
    }
    case 'rest':
      useRestTimer.getState().start(a.sec, { label: 'Rest' });
      return { ok: true, message: `Rest timer ${Math.floor(a.sec / 60)}:${String(a.sec % 60).padStart(2, '0')}.` };
    case 'note': {
      const e = focusExercise(d);
      if (!e) {
        st.update({ notes: [d.notes, a.text].filter(Boolean).join('\n') });
        return { ok: true, message: 'Added a workout note.' };
      }
      st.updateExercise(e.id, { notes: [e.notes, a.text].filter(Boolean).join('\n') });
      return { ok: true, message: `Note added to ${e.name}.` };
    }
    case 'log_set':
    case 'plan_set':
    case 'complete_planned': {
      let e = focusExercise(d);
      if (!e) return { ok: false, message: 'Which exercise? Say its name first.' };
      // Per-side / per-dumbbell hint switches the entry convention if nothing is logged yet.
      const hint = a.type === 'complete_planned' ? null : a.loadHint;
      if (hint && hint !== e.loadType && !e.sets.some((s) => s.completed)) {
        st.updateExercise(e.id, { loadType: hint });
        e = { ...e, loadType: hint };
      }
      const kg = a.type === 'complete_planned' ? null : a.weight == null ? null : toKg(a.weight, a.unit ?? u);

      if (a.type === 'plan_set') {
        const target = e.sets.find((s) => !s.completed && s.setType !== 'warmup') ?? null;
        const setId = target?.id ?? st.addSet(e.id, 'normal');
        if (!setId) return { ok: false, message: 'Couldn’t add a set.' };
        st.updateSet(e.id, setId, { weightKg: kg ?? target?.weightKg ?? null, reps: null, targetReps: a.repMax ?? a.repMin ?? target?.targetReps ?? null });
        if (a.repMin && a.repMax) st.updateExercise(e.id, { repMin: Math.min(a.repMin, a.repMax), repMax: Math.max(a.repMin, a.repMax) });
        return { ok: true, message: `Next set: ${fmt(kg ?? target?.weightKg ?? null)}${a.repMin && a.repMax ? `, aiming for ${a.repMin}–${a.repMax}` : ''}. Say “got 7” when done.` };
      }

      if (a.type === 'complete_planned') {
        const ex = useWorkout.getState().draft!.exercises.find((x) => x.id === e!.id)!;
        const p = plannedSet(ex) ?? ex.sets.find((s) => !s.completed && s.setType !== 'warmup' && (s.weightKg ?? s.targetWeightKg) != null) ?? null;
        if (!p) return { ok: false, message: 'What weight was that? e.g. “70 for 7”.' };
        st.updateSet(ex.id, p.id, { reps: a.reps, rir: a.rir, rpe: a.rpe, weightKg: p.weightKg ?? p.targetWeightKg });
        useWorkout.getState().completeSet(ex.id, p.id);
        return { ok: true, message: `Logged ${fmt(p.weightKg ?? p.targetWeightKg)} × ${a.reps} on ${ex.name}.` };
      }

      // log_set
      if (a.bodyweight || kg == null) {
        if (e.metric === 'weight_reps' && e.loadType !== 'none' && e.loadType !== 'bodyweight_added' && !a.bodyweight) return { ok: false, message: `What weight for ${e.name}? (${LOAD_TYPE_LABELS[e.loadType].toLowerCase()})` };
      }
      const setType = a.setType ?? resolveType(e, kg);
      const ex = useWorkout.getState().draft!.exercises.find((x) => x.id === e!.id)!;
      const slot = ex.sets.find((s) => !s.completed && (setType === 'warmup' ? s.setType === 'warmup' : s.setType !== 'warmup')) ?? null;
      const setId = slot?.id ?? st.addSet(ex.id, setType === 'warmup' ? 'warmup' : setType);
      if (!setId) return { ok: false, message: 'Couldn’t add a set.' };
      st.updateSet(ex.id, setId, { setType, weightKg: a.bodyweight ? null : kg, reps: a.reps, rir: a.rir, rpe: a.rpe, side: a.side ?? 'both', durationSec: a.durationSec });
      useWorkout.getState().completeSet(ex.id, setId);
      const typeLabel = setType === 'warmup' ? 'warm-up ' : setType !== 'normal' ? `${setType.replace('_', '-')} ` : '';
      return { ok: true, message: `Logged ${typeLabel}${fmt(a.bodyweight ? null : kg)}${a.reps != null ? ` × ${a.reps}` : ''}${e.loadType === 'per_side' ? ' per side' : ''}.` };
    }
  }
}

/** Unspecified type: a lighter set after warm-ups (before any working set) stays a warm-up. */
function resolveType(e: DraftExercise, kg: number | null): DraftSet['setType'] {
  const done = e.sets.filter((s) => s.completed);
  const warmDone = done.some((s) => s.setType === 'warmup');
  const workDone = done.some((s) => s.setType !== 'warmup');
  if (!warmDone || workDone || kg == null) return 'normal';
  const ref = e.suggestion?.weightKg ?? e.sets.find((s) => s.setType !== 'warmup')?.targetWeightKg ?? previousPerformance(e.exerciseId)?.sets.find((s) => s.set_type !== 'warmup')?.weight_kg ?? null;
  return ref != null && kg < ref * 0.9 ? 'warmup' : 'normal';
}
