/**
 * Applies conversational-logger actions to the active workout. Works offline with no AI: only
 * the numbers the user said (or the values already shown for the set) are recorded; anything
 * missing triggers a clarification instead of a guess.
 */
import { parseUtterance, type LogAction } from '@/core/ai/parser';
import { LOAD_TYPE_LABELS } from '@/core/types';
import { fromKg, toKg, trimNumber } from '@/core/units';
import { currentSet, setDefaults, setFamily, setOrdinal, type DraftExercise, type DraftSet, type WorkoutDraft } from '@/core/workout';
import { exerciseIndex } from '@/db/repos/exercises';
import { getPreferences } from '@/db/repos/settings';
import { useRestTimer } from '@/state/timer';
import { useWorkout } from '@/state/workout';

export interface QuickLogResult {
  ok: boolean;
  message: string;
  candidates?: { id: string; name: string }[];
  /** Something the screen must confirm before doing (finishing the workout). */
  action?: 'finish';
}

function focusExercise(d: WorkoutDraft): DraftExercise | null {
  const f =
    d.exercises.find((e) => e.id === d.focusExerciseId) ??
    d.exercises.findLast((e) => e.sets.some((s) => s.completed)) ??
    d.exercises.find((e) => e.sets.some((s) => !s.completed)) ??
    d.exercises[d.exercises.length - 1] ??
    null;
  // Inside a superset the set being done now is on the next member, not the one just ticked.
  if (f?.supersetGroup != null) {
    const cur = currentSet(d);
    const e = cur ? d.exercises[cur.exIndex] : null;
    if (e && e.supersetGroup === f.supersetGroup) return e;
  }
  return f;
}

/** A planned set has a weight entered (or targeted) but no reps yet and isn't complete. */
function plannedSet(e: DraftExercise): DraftSet | null {
  return e.sets.find((s) => !s.completed && s.setType !== 'warmup' && s.weightKg != null && s.reps == null) ?? null;
}

/** Most recently completed set of an exercise. */
function lastDone(e: DraftExercise): DraftSet | null {
  return e.sets.filter((s) => s.completed).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))[0] ?? null;
}

const fresh = (exId: string) => useWorkout.getState().draft!.exercises.find((x) => x.id === exId)!;

export function quickLog(text: string): QuickLogResult {
  const st = useWorkout.getState();
  const d0 = st.draft;
  if (!d0) return { ok: false, message: 'Start a workout first.' };
  if (!text.trim()) return { ok: false, message: 'Say or type a set, e.g. “60 for 8”.' };
  const inWorkout = new Set(d0.exercises.map((e) => e.exerciseId));
  const focus0 = focusExercise(d0);
  const actions = parseUtterance(text, {
    // Hidden exercises stay out of matching (as in search) unless they are already in this workout.
    exercises: exerciseIndex()
      .filter((e) => !e.hidden || inWorkout.has(e.id))
      .map((e) => ({ id: e.id, name: e.name, aliases: e.aliases, inWorkout: inWorkout.has(e.id), uses: e.uses })),
    hasFocus: !!focus0,
    hasPlanned: !!(focus0 && plannedSet(focus0)),
  });
  const msgs: string[] = [];
  for (const a of actions) {
    const r = apply(a);
    if (!r.ok) return { ...r, message: [...msgs, r.message].join(' ') };
    if (r.action) return { ...r, message: [...msgs, r.message].join(' ') };
    if (r.message) msgs.push(r.message);
  }
  return { ok: true, message: msgs.join(' ') || 'Done.' };
}

function apply(a: LogAction): QuickLogResult {
  const st = useWorkout.getState();
  const prefs = getPreferences();
  const u = prefs.unit_weight;
  const d = st.draft!;
  const fmt = (kg: number | null, e?: DraftExercise) => (kg == null || (kg === 0 && (e?.loadType === 'bodyweight_added' || e?.loadType === 'assisted')) ? 'bodyweight' : `${trimNumber(fromKg(kg, u), 2)} ${u}`);
  const setName = (e: DraftExercise, setId: string) => {
    const o = setOrdinal(
      e,
      e.sets.findIndex((s) => s.id === setId),
    );
    return `${o.warmup ? 'warm-up' : 'set'} ${o.n} of ${o.of}`;
  };
  switch (a.type) {
    case 'clarify':
      return { ok: false, message: a.question };
    case 'undo': {
      const l = st.undo();
      return { ok: true, message: l ? `Undid: ${l}.` : 'Nothing to undo.' };
    }
    case 'finish':
      return d.exercises.some((e) => e.sets.some((s) => s.completed))
        ? { ok: true, message: 'Finish the workout?', action: 'finish' }
        : { ok: false, message: 'No sets are ticked yet — log a set first, or discard the workout from the menu.' };
    case 'skip_rest': {
      const had = !!useRestTimer.getState().timer;
      useRestTimer.getState().skip();
      return { ok: true, message: had ? 'Rest skipped.' : 'No rest timer running.' };
    }
    case 'navigate': {
      if (!d.exercises.length) return { ok: false, message: 'Add an exercise first.' };
      const cur = focusExercise(d);
      const i = cur ? d.exercises.findIndex((e) => e.id === cur.id) : -1;
      const j = i + a.dir;
      if (j < 0 || j >= d.exercises.length) return { ok: false, message: a.dir > 0 ? 'That’s the last exercise. Say “add” plus a name, e.g. “add lat pulldown”, or “finish workout”.' : 'That’s the first exercise.' };
      const next = d.exercises[j];
      st.update({ focusExerciseId: next.id });
      const k = next.sets.findIndex((s) => !s.completed);
      return { ok: true, message: `Now: ${next.name}${k >= 0 ? ` · ${setName(next, next.sets[k].id)}` : ' · all sets done'}.` };
    }
    case 'add_set': {
      const e = focusExercise(d);
      if (!e) return { ok: false, message: 'Which exercise? Say its name first.' };
      const id = st.addSet(e.id, a.setType ?? 'normal');
      if (!id) return { ok: false, message: 'Couldn’t add a set.' };
      st.update({ focusExerciseId: e.id });
      return { ok: true, message: `Added ${setName(fresh(e.id), id)} to ${e.name}.` };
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
      if (a.sec <= 0 || a.sec > 3600) return { ok: false, message: 'Rest between 1 second and 60 minutes, e.g. “rest 2 min”.' };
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
    case 'mark_last': {
      const e = focusExercise(d);
      const s = e ? lastDone(e) : null;
      if (!e || !s) return { ok: false, message: 'No set is ticked yet — log it with the effort, e.g. “60 for 8 to failure”.' };
      if (a.setType === 'failure' || a.rir === 0) st.setEffort(e.id, s.id, 'failure');
      else if (a.rir != null) st.setEffort(e.id, s.id, a.rir);
      if (a.rpe != null) st.updateSet(e.id, s.id, { rpe: a.rpe });
      if (a.setType && a.setType !== 'failure') st.updateSet(e.id, s.id, { setType: a.setType });
      const what = a.setType === 'failure' || a.rir === 0 ? 'to failure' : a.rir != null ? `RIR ${a.rir}` : a.rpe != null ? `RPE ${a.rpe}` : (a.setType ?? '').replace('_', '-');
      return { ok: true, message: `Marked ${setName(fresh(e.id), s.id)} on ${e.name} as ${what}.` };
    }
    case 'repeat_last': {
      const e = focusExercise(d);
      const s = e ? lastDone(e) : null;
      if (!e || !s) return { ok: false, message: 'Nothing to repeat yet — log the first set, e.g. “60 for 8”.' };
      const fam = setFamily(s.setType);
      const slot = e.sets.find((x) => !x.completed && setFamily(x.setType) === fam) ?? null;
      const setId = slot?.id ?? st.addSet(e.id, s.setType === 'failure' ? 'normal' : s.setType);
      if (!setId) return { ok: false, message: 'Couldn’t add a set.' };
      st.updateSet(e.id, setId, {
        weightKg: s.weightKg,
        reps: s.reps,
        durationSec: s.durationSec,
        distanceM: s.distanceM,
        leftReps: s.leftReps ?? null,
        rightReps: s.rightReps ?? null,
        leftWeightKg: s.leftWeightKg ?? null,
        rightWeightKg: s.rightWeightKg ?? null,
      });
      if (!useWorkout.getState().completeSet(e.id, setId)) return { ok: false, message: 'Couldn’t log that set.' };
      return { ok: true, message: `Logged ${fmt(s.weightKg, e)}${s.reps != null ? ` × ${s.reps}` : ''} again (${setName(fresh(e.id), setId)}).` };
    }
    case 'log_set':
    case 'plan_set':
    case 'complete_planned': {
      let e = focusExercise(d);
      if (!e) return { ok: false, message: 'Which exercise? Say its name first.' };
      // Per-side / per-dumbbell / added-weight hint switches the entry convention if nothing is logged yet.
      const hint = a.type === 'complete_planned' ? null : a.loadHint;
      if (hint && hint !== e.loadType && !e.sets.some((s) => s.completed) && (hint !== 'bodyweight_added' || e.loadType === 'none')) {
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
        const ex = fresh(e.id);
        if (a.reps == null) {
          // "done": tick the highlighted current set with what it shows.
          const cur = currentSet(useWorkout.getState().draft!);
          if (!cur) return { ok: false, message: 'Every set is ticked. Say “add a set”, add an exercise, or “finish workout”.' };
          const target = useWorkout.getState().draft!.exercises[cur.exIndex];
          if (!useWorkout.getState().completeSet(target.id, cur.setId)) return { ok: false, message: `What did you lift on ${target.name}? e.g. “60 for 8”.` };
          const s = fresh(target.id).sets[cur.setIndex];
          return { ok: true, message: `Logged ${fmt(s.weightKg)}${s.reps != null ? ` × ${s.reps}` : ''} on ${target.name} (${setName(fresh(target.id), cur.setId)}).` };
        }
        const p = plannedSet(ex) ?? ex.sets.find((s) => !s.completed && s.setType !== 'warmup' && (s.weightKg ?? s.targetWeightKg) != null) ?? null;
        if (!p) return { ok: false, message: 'What weight was that? e.g. “70 for 7”.' };
        st.updateSet(ex.id, p.id, { reps: a.reps, rir: a.rir, rpe: a.rpe, weightKg: p.weightKg ?? p.targetWeightKg });
        useWorkout.getState().completeSet(ex.id, p.id);
        return { ok: true, message: `Logged ${fmt(p.weightKg ?? p.targetWeightKg)} × ${a.reps} on ${ex.name}.` };
      }

      // log_set
      const setType = a.setType ?? resolveType(e, kg);
      const ex = fresh(e.id);
      const slotIndex = ex.sets.findIndex((s) => !s.completed && (setType === 'warmup' ? s.setType === 'warmup' : s.setType !== 'warmup'));
      const weighted = e.metric === 'weight_reps' && e.loadType !== 'none' && e.loadType !== 'bodyweight_added' && e.loadType !== 'assisted';
      // “Bodyweight 12” on an added-weight/assisted exercise = nothing added (0, so it isn't refilled from the last set).
      let weightKg = a.bodyweight ? (e.loadType === 'bodyweight_added' || e.loadType === 'assisted' ? 0 : null) : kg;
      if (weightKg == null && !a.bodyweight && weighted) {
        // "8 reps": use the weight the set already shows (typed, planned or last time).
        weightKg = slotIndex >= 0 ? (ex.sets[slotIndex].weightKg ?? setDefaults(ex, slotIndex).weightKg) : (lastDone(ex)?.weightKg ?? null);
        if (weightKg == null) return { ok: false, message: `What weight for ${e.name}? (${LOAD_TYPE_LABELS[e.loadType].toLowerCase()}) e.g. “60 for ${a.reps ?? 8}”.` };
      }
      const setId = slotIndex >= 0 ? ex.sets[slotIndex].id : st.addSet(ex.id, setType === 'warmup' ? 'warmup' : setType);
      if (!setId) return { ok: false, message: 'Couldn’t add a set.' };
      const sides = a.leftReps != null || a.rightReps != null;
      if (sides && !ex.splitSides) st.setSplitSides(ex.id, true);
      st.updateSet(ex.id, setId, {
        setType,
        weightKg,
        reps: a.reps,
        rir: a.rir,
        rpe: a.rpe,
        side: a.side ?? 'both',
        durationSec: a.durationSec,
        ...(sides ? { leftReps: a.leftReps ?? null, rightReps: a.rightReps ?? null } : null),
      });
      if (!useWorkout.getState().completeSet(ex.id, setId)) return { ok: false, message: 'Couldn’t log that — it needs reps (and a weight).' };
      const typeLabel = setType === 'warmup' ? 'warm-up ' : setType !== 'normal' ? `${setType.replace('_', '-')} ` : '';
      const repsText = sides ? ` × L ${a.leftReps ?? '–'} / R ${a.rightReps ?? '–'}` : a.reps != null ? ` × ${a.reps}` : '';
      return {
        ok: true,
        message: `Logged ${typeLabel}${fmt(weightKg, e)}${repsText}${e.loadType === 'per_side' ? ' per side' : e.loadType === 'per_dumbbell' && !e.unilateral ? ' each' : ''} (${setName(fresh(ex.id), setId)}).`,
      };
    }
  }
}

/** Unspecified type: a lighter set after warm-ups (before any working set) stays a warm-up. */
function resolveType(e: DraftExercise, kg: number | null): DraftSet['setType'] {
  const done = e.sets.filter((s) => s.completed);
  const warmDone = done.some((s) => s.setType === 'warmup');
  const workDone = done.some((s) => s.setType !== 'warmup');
  if (!warmDone || workDone || kg == null) return 'normal';
  const ref = e.suggestion?.weightKg ?? e.sets.find((s) => s.setType !== 'warmup')?.targetWeightKg ?? e.previous?.sets.find((s) => s.setType !== 'warmup')?.weightKg ?? null;
  return ref != null && kg < ref * 0.9 ? 'warmup' : 'normal';
}
