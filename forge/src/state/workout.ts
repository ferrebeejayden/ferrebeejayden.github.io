/**
 * Active workout store. The draft is written to the kv table on every change, so a crash,
 * force-quit or phone restart never loses a workout in progress. Every mutation pushes the
 * previous draft onto an undo stack.
 */
import { create } from 'zustand';

import { recommendRest } from '@/core/training/rest';
import type { SetType } from '@/core/types';
import { emptyDraft, isMidSuperset, newSet, nextSupersetGroup, type DraftExercise, type DraftSet, type WorkoutDraft } from '@/core/workout';
import { hasDb } from '@/db/driver';
import { kvDelete, kvGet, kvSet } from '@/db/helpers';
import { replaceSession, saveWorkout, sessionToDraft, type SaveResult } from '@/db/repos/sessions';
import { getActiveGoal, getPreferences } from '@/db/repos/settings';
import { buildDraftExercise, currentBuildContext, draftFromTemplate } from '@/features/workout/build';
import { haptic } from '@/services/haptics';

import { useRestTimer } from './timer';

const KEY = 'active_workout';
const UNDO_LIMIT = 40;

export interface ActiveMeta {
  /** 'edit' = editing a saved session (finish replaces it). */
  mode: 'live' | 'edit';
  /** Last action description for the undo toast. */
  lastAction: string | null;
}

interface WorkoutStore {
  draft: WorkoutDraft | null;
  meta: ActiveMeta;
  undoStack: { draft: WorkoutDraft; label: string; at: number; key?: string }[];

  hydrate: () => void;
  startEmpty: (name?: string) => void;
  startTemplate: (templateId: string, opts?: { scheduledId?: string | null; programId?: string | null; deload?: boolean; readiness?: number | null }) => boolean;
  startRepeat: (sessionId: string) => boolean;
  startEdit: (sessionId: string) => boolean;
  startDraft: (d: WorkoutDraft, mode?: ActiveMeta['mode']) => void;
  discard: () => void;
  undo: () => string | null;

  update: (patch: Partial<Pick<WorkoutDraft, 'name' | 'notes' | 'gymId' | 'bodyweightKg' | 'isDeload' | 'focusExerciseId'>>) => void;
  addExercises: (exerciseIds: string[], opts?: { asSuperset?: boolean; afterId?: string }) => string[];
  removeExercise: (exId: string) => void;
  moveExercise: (exId: string, dir: -1 | 1) => void;
  reorderExercises: (ids: string[]) => void;
  replaceExercise: (exId: string, newExerciseId: string) => void;
  updateExercise: (exId: string, patch: Partial<Omit<DraftExercise, 'id' | 'sets'>>) => void;
  linkSuperset: (exId: string) => void;
  unlinkSuperset: (exId: string) => void;

  addSet: (exId: string, setType?: SetType) => string | null;
  setExerciseSets: (exId: string, sets: DraftSet[], label: string) => void;
  removeSet: (exId: string, setId: string) => void;
  duplicateSet: (exId: string, setId: string) => void;
  updateSet: (exId: string, setId: string, patch: Partial<DraftSet>) => void;
  completeSet: (exId: string, setId: string, opts?: { noTimer?: boolean }) => boolean;
  completeAllFilled: () => number;

  finish: (opts?: { keepIncomplete?: boolean; endedAt?: number }) => SaveResult | null;
}

function persist(d: WorkoutDraft | null) {
  if (!hasDb()) return;
  if (d) kvSet(KEY, d);
  else kvDelete(KEY);
}

const mapEx = (d: WorkoutDraft, exId: string, fn: (e: DraftExercise) => DraftExercise): WorkoutDraft => ({ ...d, exercises: d.exercises.map((e) => (e.id === exId ? fn(e) : e)) });

/** Normalises superset groups so a group always has ≥2 adjacent members. */
function normaliseSupersets(d: WorkoutDraft): WorkoutDraft {
  const ex = d.exercises.map((e) => ({ ...e }));
  for (let i = 0; i < ex.length; i++) {
    const g = ex[i].supersetGroup;
    if (g == null) continue;
    const adj = ex[i - 1]?.supersetGroup === g || ex[i + 1]?.supersetGroup === g;
    if (!adj) ex[i].supersetGroup = null;
  }
  return { ...d, exercises: ex };
}

export const useWorkout = create<WorkoutStore>((set, get) => {
  /** Apply a mutation with undo + persistence. */
  const commit = (label: string, fn: (d: WorkoutDraft) => WorkoutDraft | null, key?: string) => {
    const cur = get().draft;
    if (!cur) return;
    const next = fn(cur);
    if (!next || next === cur) return;
    const t = Date.now();
    const st = get().undoStack;
    const top = st[st.length - 1];
    // Typing into one field coalesces into a single undo step.
    const undoStack = key && top?.key === key && t - top.at < 4000 ? [...st.slice(0, -1), { ...top, at: t }] : [...st, { draft: cur, label, at: t, key }].slice(-UNDO_LIMIT);
    set({ draft: next, undoStack, meta: { ...get().meta, lastAction: label } });
    persist(next);
  };

  const begin = (d: WorkoutDraft, mode: ActiveMeta['mode'] = 'live') => {
    set({ draft: d, undoStack: [], meta: { mode, lastAction: null } });
    persist(d);
    if (hasDb()) kvSet('active_workout_meta', { mode });
  };

  return {
    draft: null,
    meta: { mode: 'live', lastAction: null },
    undoStack: [],

    hydrate: () => {
      const d = kvGet<WorkoutDraft | null>(KEY, null);
      const m = kvGet<{ mode: ActiveMeta['mode'] }>('active_workout_meta', { mode: 'live' });
      set({ draft: d, meta: { mode: m.mode, lastAction: null }, undoStack: [] });
    },

    startEmpty: (name) => {
      const ctx = currentBuildContext();
      const d = emptyDraft(name ?? defaultWorkoutName());
      d.gymId = ctx.gymId;
      begin(d);
    },

    startTemplate: (templateId, opts = {}) => {
      const ctx = currentBuildContext({ deload: opts.deload, readiness: opts.readiness });
      const d = draftFromTemplate(templateId, ctx);
      if (!d) return false;
      d.scheduledId = opts.scheduledId ?? null;
      d.programId = opts.programId ?? null;
      begin(d);
      return true;
    },

    startRepeat: (sessionId) => {
      const src = sessionToDraft(sessionId, 'repeat');
      if (!src) return false;
      // Rebuild each exercise so targets come from the latest performance, keeping the structure.
      const ctx = currentBuildContext();
      const d = { ...src, gymId: ctx.gymId };
      d.exercises = src.exercises.map((e) => {
        const b = buildDraftExercise(e.exerciseId, ctx);
        if (!b) return e;
        return { ...b, supersetGroup: e.supersetGroup, sets: e.sets.map((s, i) => ({ ...newSet({ setType: s.setType, side: s.side }), targetWeightKg: b.sets[i]?.targetWeightKg ?? s.weightKg, targetReps: b.sets[i]?.targetReps ?? s.reps })) };
      });
      begin(d);
      return true;
    },

    startEdit: (sessionId) => {
      const d = sessionToDraft(sessionId, 'edit');
      if (!d) return false;
      begin(d, 'edit');
      return true;
    },

    startDraft: (d, mode = 'live') => begin(d, mode),

    discard: () => {
      set({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
      persist(null);
      useRestTimer.getState().skip();
    },

    undo: () => {
      const st = get().undoStack;
      const last = st[st.length - 1];
      if (!last) return null;
      set({ draft: last.draft, undoStack: st.slice(0, -1) });
      persist(last.draft);
      haptic('light');
      return last.label;
    },

    update: (patch) => commit('Edit workout', (d) => ({ ...d, ...patch }), `workout:${Object.keys(patch).sort().join(',')}`),

    addExercises: (ids, opts = {}) => {
      const ctx = currentBuildContext();
      const built = ids.map((id) => buildDraftExercise(id, ctx)).filter((e): e is DraftExercise => !!e);
      if (!built.length) return [];
      commit(built.length > 1 ? `Add ${built.length} exercises` : `Add ${built[0].name}`, (d) => {
        const group = opts.asSuperset && built.length > 1 ? nextSupersetGroup(d) : null;
        const items = built.map((e) => ({ ...e, supersetGroup: group }));
        const exercises = [...d.exercises];
        const at = opts.afterId ? exercises.findIndex((e) => e.id === opts.afterId) + 1 : exercises.length;
        exercises.splice(at > 0 ? at : exercises.length, 0, ...items);
        return { ...d, exercises, focusExerciseId: items[0].id };
      });
      return built.map((e) => e.id);
    },

    removeExercise: (exId) => commit('Remove exercise', (d) => normaliseSupersets({ ...d, exercises: d.exercises.filter((e) => e.id !== exId) })),

    moveExercise: (exId, dir) =>
      commit('Reorder', (d) => {
        const i = d.exercises.findIndex((e) => e.id === exId);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= d.exercises.length) return null;
        const ex = [...d.exercises];
        [ex[i], ex[j]] = [ex[j], ex[i]];
        return normaliseSupersets({ ...d, exercises: ex });
      }),

    reorderExercises: (ids) =>
      commit('Reorder', (d) => {
        const byId = new Map(d.exercises.map((e) => [e.id, e]));
        const ex = ids.map((id) => byId.get(id)).filter((e): e is DraftExercise => !!e);
        for (const e of d.exercises) if (!ids.includes(e.id)) ex.push(e);
        return normaliseSupersets({ ...d, exercises: ex });
      }),

    replaceExercise: (exId, newExerciseId) => {
      const b = buildDraftExercise(newExerciseId, currentBuildContext());
      if (!b) return;
      commit(`Replace with ${b.name}`, (d) =>
        mapEx(d, exId, (old) => {
          // Keep logged sets' structure; completed sets of the old exercise are kept only if
          // nothing was completed (replacing mid-way discards nothing silently: the UI warns).
          const sets = old.sets.map((s, i) => newSet({ setType: s.setType, targetReps: b.sets[i]?.targetReps ?? null, targetWeightKg: b.sets[i]?.targetWeightKg ?? null }));
          return { ...b, id: old.id, supersetGroup: old.supersetGroup, sets: sets.length ? sets : b.sets };
        }),
      );
    },

    updateExercise: (exId, patch) => commit('Edit exercise', (d) => mapEx(d, exId, (e) => ({ ...e, ...patch })), `${exId}:${Object.keys(patch).sort().join(',')}`),

    linkSuperset: (exId) =>
      commit('Superset', (d) => {
        const i = d.exercises.findIndex((e) => e.id === exId);
        const next = d.exercises[i + 1];
        if (i < 0 || !next) return null;
        const g = d.exercises[i].supersetGroup ?? next.supersetGroup ?? nextSupersetGroup(d);
        const ex = d.exercises.map((e, k) => (k === i || k === i + 1 || (e.supersetGroup != null && e.supersetGroup === next.supersetGroup) ? { ...e, supersetGroup: g } : e));
        return { ...d, exercises: ex };
      }),

    unlinkSuperset: (exId) => commit('Remove superset', (d) => normaliseSupersets(mapEx(d, exId, (e) => ({ ...e, supersetGroup: null })))),

    addSet: (exId, setType = 'normal') => {
      let id: string | null = null;
      commit('Add set', (d) =>
        mapEx(d, exId, (e) => {
          const same = [...e.sets].reverse().find((s) => s.setType === setType) ?? e.sets[e.sets.length - 1];
          const s = newSet({
            setType,
            side: same?.side ?? 'both',
            targetWeightKg: same ? (same.weightKg ?? same.targetWeightKg) : null,
            targetReps: same ? (same.reps ?? same.targetReps) : null,
          });
          id = s.id;
          // Warm-ups go before the first working set.
          if (setType === 'warmup') {
            const firstWork = e.sets.findIndex((x) => x.setType !== 'warmup');
            const sets = [...e.sets];
            sets.splice(firstWork < 0 ? sets.length : firstWork, 0, s);
            return { ...e, sets };
          }
          return { ...e, sets: [...e.sets, s] };
        }),
      );
      return id;
    },

    setExerciseSets: (exId, sets, label) => commit(label, (d) => mapEx(d, exId, (e) => ({ ...e, sets }))),

    removeSet: (exId, setId) => commit('Delete set', (d) => mapEx(d, exId, (e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) }))),

    duplicateSet: (exId, setId) =>
      commit('Duplicate set', (d) =>
        mapEx(d, exId, (e) => {
          const i = e.sets.findIndex((s) => s.id === setId);
          if (i < 0) return e;
          const src = e.sets[i];
          const sets = [...e.sets];
          sets.splice(i + 1, 0, newSet({ ...src, id: undefined as never, completed: false, completedAt: null, restSec: null, targetWeightKg: src.weightKg ?? src.targetWeightKg, targetReps: src.reps ?? src.targetReps }));
          return { ...e, sets };
        }),
      ),

    updateSet: (exId, setId, patch) =>
      commit(
        'Edit set',
        (d) => mapEx(d, exId, (e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })),
        `${setId}:${Object.keys(patch).sort().join(',')}`,
      ),

    completeSet: (exId, setId, opts = {}) => {
      const d = get().draft;
      if (!d) return false;
      const exIndex = d.exercises.findIndex((e) => e.id === exId);
      const ex = d.exercises[exIndex];
      const s = ex?.sets.find((x) => x.id === setId);
      if (!ex || !s) return false;

      if (s.completed) {
        commit('Uncheck set', (dd) => mapEx(dd, exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === setId ? { ...x, completed: false, completedAt: null } : x)) })));
        return false;
      }

      // Fill empty inputs from targets (what the placeholder showed).
      const filled: DraftSet = {
        ...s,
        weightKg: s.weightKg ?? s.targetWeightKg,
        reps: s.reps ?? s.targetReps,
      };
      const needsWeight = ex.metric === 'weight_reps' || ex.metric === 'weight_duration' || ex.metric === 'weight_distance';
      const needsReps = ex.metric === 'weight_reps' || ex.metric === 'reps_only';
      if ((needsReps && filled.reps == null) || (needsWeight && filled.weightKg == null && ex.loadType !== 'bodyweight_added' && ex.loadType !== 'none') || (ex.metric === 'duration' && filled.durationSec == null)) {
        haptic('warning');
        return false;
      }
      const t = Date.now();
      // Record rest taken after the previously completed set (any exercise).
      let prevDone: { exId: string; setId: string; at: number } | null = null;
      for (const e of d.exercises) for (const x of e.sets) if (x.completed && x.completedAt && (!prevDone || x.completedAt > prevDone.at)) prevDone = { exId: e.id, setId: x.id, at: x.completedAt };

      commit('Complete set', (dd) => {
        let next = mapEx(dd, exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === setId ? { ...filled, completed: true, completedAt: t } : x)) }));
        if (prevDone && t - prevDone.at < 30 * 60 * 1000) {
          const rest = Math.round((t - prevDone.at) / 1000);
          next = mapEx(next, prevDone.exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === prevDone!.setId && x.restSec == null ? { ...x, restSec: rest } : x)) }));
        }
        return { ...next, focusExerciseId: exId };
      });
      haptic('success');

      if (!opts.noTimer && hasDb()) {
        const prefs = getPreferences();
        if (prefs.auto_rest_timer) {
          const rec = recommendRest({
            setType: filled.setType,
            mechanic: ex.mechanic,
            repMax: ex.repMax,
            category: ex.category,
            rir: filled.rir,
            rpe: filled.rpe,
            goal: getActiveGoal()?.type ?? null,
            customSec: filled.setType === 'warmup' ? ex.warmupRestSec : ex.customRest ? ex.restSec : null,
            defaultSec: prefs.default_rest_sec,
            warmupSec: ex.warmupRestSec ?? prefs.warmup_rest_sec,
            midSuperset: isMidSuperset(d, exIndex),
            strategy: prefs.rest_strategy,
          });
          const nextUp = nextSetLabel(get().draft!, exId, setId);
          useRestTimer.getState().start(rec.seconds, { label: ex.name, exerciseLogId: exId, setId, reason: nextUp ?? rec.reason });
        }
      }
      return true;
    },

    completeAllFilled: () => {
      let n = 0;
      commit('Complete sets', (d) => ({
        ...d,
        exercises: d.exercises.map((e) => ({
          ...e,
          sets: e.sets.map((s) => {
            if (s.completed || (s.reps == null && s.weightKg == null && s.durationSec == null)) return s;
            n++;
            return { ...s, completed: true, completedAt: Date.now() };
          }),
        })),
      }));
      return n;
    },

    finish: (opts = {}) => {
      const d = get().draft;
      if (!d) return null;
      // Back-dated workouts (logged after the fact) get plausible set times inside the session.
      const backdated = Date.now() - d.startedAt > 12 * 3600 * 1000;
      const endedAt = opts.endedAt ?? (backdated ? d.startedAt + 3600 * 1000 : Date.now());
      let doc = d;
      if (backdated && get().meta.mode !== 'edit') {
        let i = 0;
        doc = { ...d, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.completed ? { ...s, completedAt: Math.min(endedAt, d.startedAt + ++i * 120 * 1000), restSec: null } : s)) })) };
      }
      const res = get().meta.mode === 'edit' ? replaceSession(doc, endedAt) : saveWorkout(doc, { endedAt, keepIncomplete: opts.keepIncomplete });
      set({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
      persist(null);
      useRestTimer.getState().skip();
      return res;
    },
  };
});

/** "Next: Incline Press · Set 3" for the rest timer subtitle. */
function nextSetLabel(d: WorkoutDraft, exId: string, setId: string): string | null {
  const i = d.exercises.findIndex((e) => e.id === exId);
  const ex = d.exercises[i];
  const group = ex?.supersetGroup;
  // In a superset the next exercise in the group comes first.
  const order: DraftExercise[] = group != null ? [...d.exercises.slice(i + 1).filter((e) => e.supersetGroup === group), ...d.exercises.filter((e) => e.supersetGroup === group)] : [ex, ...d.exercises.slice(i + 1)];
  for (const e of order) {
    const k = e.sets.findIndex((s) => !s.completed && s.id !== setId);
    if (k >= 0) return `Next: ${e.name} · Set ${k + 1}`;
  }
  return null;
}

export function defaultWorkoutName(at = new Date()): string {
  const h = at.getHours();
  const part = h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : 'Evening';
  return `${part} Workout`;
}

export const selectDraft = (s: WorkoutStore) => s.draft;
