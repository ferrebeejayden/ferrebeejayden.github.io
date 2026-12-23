/**
 * Active workout store. The draft is written to the kv table (and, on web, mirrored to
 * localStorage and IndexedDB) so a crash, force-quit, tab close or phone restart never loses a
 * workout in progress: straight away for ticks and structural changes; for typing, the browser
 * copy straight away and the database within 250 ms (`flushDraft` writes anything pending at
 * once; it runs when the app goes to the background and when the page is hidden, closed or
 * reloaded). Every mutation pushes the
 * previous draft onto an undo stack.
 */
import { create } from 'zustand';

import { alignPrevious } from '@/core/training/previous';
import { recommendRest } from '@/core/training/rest';
import { isDone } from '@/core/training/timer';
import { closePauses, defaultEnd, isPaused, loggedAfterTheFact, pausedMs, PAST_LOG_LENGTH_MS } from '@/core/training/workoutTime';
import type { SetType } from '@/core/types';
import type { DistanceUnit, WeightUnit } from '@/core/units';
import {
  applySuggestion,
  dropChainEnd,
  dropWeight,
  emptyDraft,
  hasSides,
  hasValues,
  isMidSuperset,
  isPassedWarmup,
  newSet,
  nextSupersetGroup,
  revertSuggestion,
  setDefaults,
  setFamily,
  setOrdinal,
  sideSummary,
  type DraftExercise,
  type DraftSet,
  type WorkoutDraft,
} from '@/core/workout';
import { db, hasDb } from '@/db/driver';
import { kvDelete, kvSet, parseJson } from '@/db/helpers';
import { replaceSession, saveWorkout, sessionToDraft, type SaveResult } from '@/db/repos/sessions';
import { getActiveGoal, getPreferences } from '@/db/repos/settings';
import { buildDraftExercise, currentBuildContext, draftFromTemplate, slotSettings, withEquipment, withPrevious } from '@/features/workout/build';
import { prevText } from '@/features/workout/format';
import { recordSessionSlots, swapInSavedWorkout, type SavedWorkoutSwap } from '@/features/workout/swap';
import { haptic } from '@/services/haptics';
import { unlockRestAudio } from '@/services/restAlert';

import { mirrorRead, mirrorWrite } from './mirror';
import { useRestTimer } from './timer';

const KEY = 'active_workout';
const META_KEY = 'active_workout_meta';
export const DRAFT_MIRROR_KEY = 'forge.active_workout.v1';
const UNDO_LIMIT = 40;

export interface ActiveMeta {
  /** 'edit' = editing a saved session (finish replaces it). */
  mode: 'live' | 'edit';
  /** Last action description for the undo toast. */
  lastAction: string | null;
}

/** What the web mirror holds: the draft (or null after finish/discard) and how it ended. */
interface MirrorDoc {
  draft: WorkoutDraft | null;
  mode: ActiveMeta['mode'];
  /** Set when the draft was cleared: which draft, and whether it was saved or thrown away. */
  ended?: { id: string; how: 'finished' | 'discarded' } | null;
}

/** How to treat sets already logged when replacing an exercise. */
export type ReplaceMode = 'keep' | 'move';

/** Where a swap applies: this workout only, or also the saved workout it came from (same place, same settings). */
export type SwapScope = 'today' | 'workout';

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
  /**
   * Swap an exercise for another. With completed sets, `keep` leaves them on the original
   * exercise and continues with the new one for the remaining sets; `move` re-labels them as
   * the new exercise (the wrong exercise was picked). An exercise from a saved workout keeps its
   * place: the substitute takes its rep range, effort, rest, notes and remaining sets (never its
   * weights). With scope 'workout' the saved workout changes too (returned for undo).
   */
  replaceExercise: (exId: string, newExerciseId: string, mode?: ReplaceMode, scope?: SwapScope) => SavedWorkoutSwap | null;
  /** "Use": fills the remaining working sets' targets with the suggestion (undoable). */
  acceptSuggestion: (exId: string) => void;
  /** "Not today": hides the suggestion for this workout. */
  dismissSuggestion: (exId: string) => void;
  /** Takes "Use" back: earlier targets return and the suggestion shows again. */
  revertSuggestion: (exId: string) => void;
  updateExercise: (exId: string, patch: Partial<Omit<DraftExercise, 'id' | 'sets'>>) => void;
  /** Choose the machine/equipment used for an exercise (null = none): previous numbers and setup follow it. */
  setEquipment: (exId: string, equipmentId: string | null) => void;
  /** Log left and right separately for this exercise. */
  setSplitSides: (exId: string, on: boolean) => void;
  linkSuperset: (exId: string) => void;
  unlinkSuperset: (exId: string) => void;

  addSet: (exId: string, setType?: SetType) => string | null;
  setExerciseSets: (exId: string, sets: DraftSet[], label: string) => void;
  removeSet: (exId: string, setId: string) => void;
  /** Removes the last unticked set (logged sets are never removed this way). */
  removeLastSet: (exId: string) => boolean;
  duplicateSet: (exId: string, setId: string) => void;
  /**
   * Adds a drop set after the chain that `setId` starts or belongs to: about 20% lighter than the
   * last set in the chain (what was lifted, else what it would record), rounded to the load step.
   * Returns the new set's id.
   */
  addDrop: (exId: string, setId: string) => string | null;
  updateSet: (exId: string, setId: string, patch: Partial<DraftSet>) => void;
  /** Tick a set (filling empty fields from setDefaults and starting rest), or untick it (cancelling the rest it started). */
  completeSet: (exId: string, setId: string, opts?: { noTimer?: boolean }) => boolean;
  /** Quick effort logging: reps in reserve, or failure (RIR 0 + failure set). */
  setEffort: (exId: string, setId: string, effort: number | 'failure' | null) => void;
  completeAllFilled: () => number;

  /**
   * Pauses the workout (a phone call, waiting for a machine): the clock stops, paused time is
   * left out of the duration, and a running rest timer pauses too. Kept in the draft, so it
   * survives a reload or restart. Not an undo step.
   */
  pause: () => void;
  /** Resumes a paused workout (and the rest timer it paused). Ticking a set resumes too. */
  resume: () => void;

  /**
   * Saves the workout. `endedAt` is when it ended; when it's left out the workout ends now, or,
   * for one left open (core/training/workoutTime endQuestion), at its last set. Set times are
   * never rewritten, except for a workout logged for an earlier day ("Log a past workout"),
   * whose sets get plausible times within an hour of its start (as before).
   */
  finish: (opts?: { keepIncomplete?: boolean; endedAt?: number }) => SaveResult | null;
}

function persist(d: WorkoutDraft | null, mode: ActiveMeta['mode'], ended?: MirrorDoc['ended']) {
  // Anything still waiting is older than this write.
  cancelPending();
  const at = Date.now();
  if (hasDb()) {
    if (d) kvSet(KEY, d);
    else kvDelete(KEY);
  }
  mirrorWrite<MirrorDoc>(DRAFT_MIRROR_KEY, { draft: d, mode, ended: d ? null : (ended ?? null) }, at);
}

// ───────────── Debounced writes for typing ─────────────

/** Longest a typed change waits before it is written (ticks and structural changes are written at once). */
export const PERSIST_DEBOUNCE_MS = 250;

let pending: { draft: WorkoutDraft; mode: ActiveMeta['mode'] } | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function cancelPending() {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  pending = null;
}

/**
 * Typing: the browser copy (localStorage, then IndexedDB) is written on every keystroke, so a
 * crash or a killed browser straight after typing still restores what was typed (the newer copy
 * wins on restore, see chooseDraft). The database write waits: it happens once, at most
 * PERSIST_DEBOUNCE_MS after the first unsaved keystroke (the timer isn't pushed back, so steady
 * typing still saves every 250 ms). Writing the database on every keystroke as well made typing
 * slow on long workouts.
 */
function persistSoon(d: WorkoutDraft, mode: ActiveMeta['mode']) {
  pending = { draft: d, mode };
  mirrorWrite<MirrorDoc>(DRAFT_MIRROR_KEY, { draft: d, mode, ended: null }, Date.now());
  if (!pendingTimer) pendingTimer = setTimeout(flushDraft, PERSIST_DEBOUNCE_MS);
}

/** Writes a pending typed change now. Safe to call at any time; does nothing when all is saved. */
export function flushDraft(): void {
  const p = pending;
  cancelPending();
  if (p) persist(p.draft, p.mode);
}

/** True while a typed change is waiting to be written (tests, diagnostics). */
export const hasPendingDraftWrite = () => pending != null;

/**
 * Flushes on the way out of a web page: hidden (tab switch, app switch, screen lock), page hide,
 * unload and freeze. Capture listeners run before the database's own listeners on the same
 * target, so the flushed draft is part of the database's final save. Native builds flush on
 * AppState changes from the workout screen (app/workout).
 */
export function registerDraftFlush(win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null | undefined, doc?: (Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { visibilityState?: string }) | null): () => void {
  const onHide = () => flushDraft();
  // An options object, not `true`: some EventTarget implementations only match removal by `{ capture }`.
  const CAPTURE = { capture: true };
  const onVisibility = () => {
    if (!doc || doc.visibilityState === 'hidden') flushDraft();
  };
  win?.addEventListener('pagehide', onHide, CAPTURE);
  win?.addEventListener('beforeunload', onHide, CAPTURE);
  doc?.addEventListener('visibilitychange', onVisibility, CAPTURE);
  doc?.addEventListener('freeze', onHide, CAPTURE);
  return () => {
    win?.removeEventListener('pagehide', onHide, CAPTURE);
    win?.removeEventListener('beforeunload', onHide, CAPTURE);
    doc?.removeEventListener('visibilitychange', onVisibility, CAPTURE);
    doc?.removeEventListener('freeze', onHide, CAPTURE);
  };
}

{
  const g = globalThis as { window?: EventTarget; document?: EventTarget & { visibilityState?: string } };
  if (g.window && typeof g.window.addEventListener === 'function') registerDraftFlush(g.window, g.document ?? null);
}

/**
 * Picks the draft to restore at start-up from the database copy and the web mirror. The newer
 * one wins, except that a database draft is never dropped because of a mirror "cleared" entry
 * unless we know it was saved (its session exists) or deliberately discarded — losing a
 * workout is worse than offering one back.
 */
export function chooseDraft(
  fromDb: { savedAt: number; draft: WorkoutDraft | null; mode: ActiveMeta['mode'] } | null,
  mirror: { savedAt: number; value: MirrorDoc } | null,
  sessionExists: (id: string) => boolean,
): { draft: WorkoutDraft | null; mode: ActiveMeta['mode']; source: 'db' | 'mirror' | 'none' } {
  const dbDraft = fromDb?.draft ?? null;
  const m = mirror?.value ?? null;
  const mirrorNewer = !!mirror && (!fromDb || mirror.savedAt > fromDb.savedAt);
  if (mirrorNewer && m?.draft) return { draft: m.draft, mode: m.mode ?? 'live', source: 'mirror' };
  if (mirrorNewer && m && !m.draft && dbDraft) {
    const same = m.ended?.id === dbDraft.id;
    if (same && m.ended?.how === 'discarded') return { draft: null, mode: 'live', source: 'mirror' };
    if (fromDb?.mode !== 'edit' && sessionExists(dbDraft.id)) return { draft: null, mode: 'live', source: 'mirror' };
    if (fromDb?.mode === 'edit' && same) return { draft: null, mode: 'live', source: 'mirror' };
  }
  if (dbDraft && fromDb?.mode !== 'edit' && sessionExists(dbDraft.id)) return { draft: null, mode: 'live', source: 'db' };
  return dbDraft ? { draft: dbDraft, mode: fromDb?.mode ?? 'live', source: 'db' } : { draft: null, mode: 'live', source: 'none' };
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

/** Values a tick records: what was typed, else the defaults shown as placeholders. */
export function filledSet(ex: DraftExercise, index: number): DraftSet {
  const s = ex.sets[index];
  const def = setDefaults(ex, index);
  const out: DraftSet = {
    ...s,
    weightKg: s.weightKg ?? def.weightKg,
    reps: s.reps ?? def.reps,
    durationSec: s.durationSec ?? (ex.metric === 'duration' || ex.metric === 'weight_duration' || ex.metric === 'distance_duration' ? def.durationSec : null),
    distanceM: s.distanceM ?? (ex.metric === 'distance_duration' || ex.metric === 'weight_distance' ? def.distanceM : null),
  };
  if (ex.splitSides && (ex.metric === 'weight_reps' || ex.metric === 'reps_only')) {
    // One side typed → the other side did the same unless told otherwise.
    const l = s.leftReps ?? s.rightReps ?? out.reps;
    const r = s.rightReps ?? s.leftReps ?? out.reps;
    out.leftReps = l;
    out.rightReps = r;
    out.reps = sideSummary(out)?.reps ?? out.reps;
  }
  return out;
}

/** Whether a set has what its metric needs to be ticked. */
export function canComplete(ex: DraftExercise, s: DraftSet): boolean {
  const needsWeight = ex.metric === 'weight_reps' || ex.metric === 'weight_duration' || ex.metric === 'weight_distance';
  const needsReps = ex.metric === 'weight_reps' || ex.metric === 'reps_only';
  const weightOptional = ex.loadType === 'bodyweight_added' || ex.loadType === 'none' || ex.loadType === 'assisted';
  if (needsReps && s.reps == null && !hasSides(s)) return false;
  if (needsWeight && s.weightKg == null && !weightOptional) return false;
  if ((ex.metric === 'duration' || ex.metric === 'weight_duration' || ex.metric === 'distance_duration') && s.durationSec == null && s.distanceM == null) return false;
  return true;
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
    // Keyed changes are typing (a field edited keystroke by keystroke): written within 250 ms.
    // Everything else (ticks, adding or removing sets and exercises, swaps) is written now.
    if (key) persistSoon(next, get().meta.mode);
    else persist(next, get().meta.mode);
  };

  const begin = (d: WorkoutDraft, mode: ActiveMeta['mode'] = 'live') => {
    set({ draft: d, undoStack: [], meta: { mode, lastAction: null } });
    persist(d, mode);
    if (hasDb()) kvSet(META_KEY, { mode });
  };

  /** Cancels the rest timer if it was started by one of these sets (after untick / undo). */
  const cancelTimerFor = (setIds: Set<string>) => {
    const t = useRestTimer.getState().timer;
    if (t?.setId && setIds.has(t.setId)) useRestTimer.getState().skip();
  };

  return {
    draft: null,
    meta: { mode: 'live', lastAction: null },
    undoStack: [],

    hydrate: () => {
      const row = hasDb() ? db().get<{ value: string; updated_at: number }>('SELECT value, updated_at FROM kv WHERE key = ?', [KEY]) : undefined;
      const metaRow = hasDb() ? db().get<{ value: string }>('SELECT value FROM kv WHERE key = ?', [META_KEY]) : undefined;
      const dbMode = parseJson<{ mode: ActiveMeta['mode'] }>(metaRow?.value, { mode: 'live' }).mode;
      const fromDb = row ? { savedAt: row.updated_at, draft: parseJson<WorkoutDraft | null>(row.value, null), mode: dbMode } : null;
      const mirror = mirrorRead<MirrorDoc>(DRAFT_MIRROR_KEY);
      const exists = (id: string) => (hasDb() ? !!db().get('SELECT id FROM workout_sessions WHERE id = ? AND deleted_at IS NULL', [id]) : false);
      const pick = chooseDraft(fromDb, mirror, exists);
      let d = pick.draft;
      // Drafts saved by older versions have no previous-performance snapshot.
      if (d && hasDb() && d.exercises.some((e) => e.previous === undefined)) d = withPrevious(d);
      set({ draft: d, meta: { mode: pick.mode, lastAction: null }, undoStack: [] });
      // Bring both copies in line with what was restored.
      if (pick.source === 'mirror' || d !== pick.draft || (pick.source === 'db' && !d && row)) {
        persist(d, pick.mode, mirror?.value.ended);
        if (hasDb()) kvSet(META_KEY, { mode: pick.mode });
      } else if (d) mirrorWrite<MirrorDoc>(DRAFT_MIRROR_KEY, { draft: d, mode: pick.mode }, row?.updated_at ?? Date.now());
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
        return {
          ...b,
          supersetGroup: e.supersetGroup,
          splitSides: b.splitSides || e.splitSides,
          sets: e.sets.map((s, i) => ({ ...newSet({ setType: s.setType, side: s.side }), targetWeightKg: b.sets[i]?.targetWeightKg ?? s.weightKg, targetReps: b.sets[i]?.targetReps ?? s.reps })),
        };
      });
      begin(d);
      return true;
    },

    startEdit: (sessionId) => {
      const d = sessionToDraft(sessionId, 'edit');
      if (!d) return false;
      begin(withPrevious(d, { before: d.startedAt }), 'edit');
      return true;
    },

    startDraft: (d, mode = 'live') => begin(d, mode),

    discard: () => {
      const id = get().draft?.id;
      set({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
      persist(null, 'live', id ? { id, how: 'discarded' } : null);
      useRestTimer.getState().skip();
    },

    undo: () => {
      const st = get().undoStack;
      const last = st[st.length - 1];
      if (!last) return null;
      const cur = get().draft;
      // Pausing is a fact about time, not an edit: undo never takes a pause (or a resume) back.
      const restored = cur && (cur.pauses ?? last.draft.pauses) ? { ...last.draft, pauses: cur.pauses } : last.draft;
      set({ draft: restored, undoStack: st.slice(0, -1) });
      persist(restored, get().meta.mode);
      // Undoing a completion also stops the rest it started.
      if (cur) {
        const undone = new Set<string>();
        const was = new Map(last.draft.exercises.flatMap((e) => e.sets.map((s) => [s.id, s.completed] as const)));
        for (const e of cur.exercises) for (const s of e.sets) if (s.completed && !was.get(s.id)) undone.add(s.id);
        cancelTimerFor(undone);
      }
      haptic('light');
      return last.label;
    },

    update: (patch) => {
      const gymChanged = patch.gymId !== undefined && patch.gymId !== get().draft?.gymId;
      commit(
        'Edit workout',
        (d) => {
          let next = { ...d, ...patch };
          if (gymChanged && hasDb()) {
            // Machines and previous numbers are per gym: re-pick them for exercises not started yet.
            const ctx = { ...currentBuildContext(), gymId: next.gymId };
            next = withPrevious({ ...next, exercises: next.exercises.map((e) => (e.sets.some((s) => s.completed) ? e : withEquipment(e, undefined, ctx))) });
          }
          return next;
        },
        gymChanged ? undefined : `workout:${Object.keys(patch).sort().join(',')}`,
      );
    },

    addExercises: (ids, opts = {}) => {
      const ctx = currentBuildContext({ gymId: get().draft?.gymId ?? currentBuildContext().gymId });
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

    replaceExercise: (exId, newExerciseId, mode = 'keep', scope = 'today') => {
      const d0 = get().draft;
      const old0 = d0?.exercises.find((e) => e.id === exId);
      if (!d0 || !old0) return null;
      const ctx = currentBuildContext({ gymId: d0.gymId ?? null });
      // From a saved workout: the substitute takes this place's settings and remaining sets.
      const place = slotSettings(old0);
      const b = buildDraftExercise(newExerciseId, ctx, place ? { ...place, exerciseId: newExerciseId } : null);
      if (!b) return null;
      // The exercise first planned here (a swap of a swap still points at it; swapping back clears it).
      const replaces = newExerciseId === old0.exerciseId ? (old0.replaces ?? null) : old0.replaces?.exerciseId === newExerciseId ? null : (old0.replaces ?? { exerciseId: old0.exerciseId, name: old0.name });
      const placed: Partial<DraftExercise> = {
        templateExerciseId: old0.templateExerciseId ?? null,
        slot: old0.slot ?? null,
        alternatives: [...new Set([...(old0.alternatives ?? []), ...(replaces ? [replaces.exerciseId] : [])])].filter((a) => a !== newExerciseId),
        replaces,
      };
      commit(`Replace with ${b.name}`, (d) => {
        const i = d.exercises.findIndex((e) => e.id === exId);
        const old = d.exercises[i];
        if (!old) return null;
        const done = old.sets.filter((s) => s.completed);
        // Planned structure for the new exercise: from a saved workout, the place's remaining
        // sets with their planned ranges (already in b); otherwise the old one's unticked sets
        // (types kept) with targets from the new exercise's own history.
        const plan = (sets: DraftSet[]) => {
          if (place) return b.sets;
          const out = sets.map((s, k) => newSet({ setType: s.setType, side: s.side, targetReps: b.sets[k]?.targetReps ?? null, targetWeightKg: b.sets[k]?.targetWeightKg ?? null }));
          return out.length ? out : b.sets;
        };
        if (!done.length) {
          const exercises = [...d.exercises];
          exercises[i] = { ...b, ...placed, id: old.id, supersetGroup: old.supersetGroup, sets: plan(old.sets) };
          return { ...d, exercises, focusExerciseId: old.id };
        }
        if (mode === 'move') {
          // Same sets, other exercise: logged values move over as they are.
          const exercises = [...d.exercises];
          exercises[i] = { ...b, ...placed, id: old.id, supersetGroup: old.supersetGroup, loadType: old.loadType, sets: old.sets };
          return { ...d, exercises, focusExerciseId: old.id };
        }
        // keep: the original keeps what was done; the replacement takes the remaining sets.
        const rest = old.sets.filter((s) => !s.completed);
        const kept: DraftExercise = { ...old, sets: done };
        const fresh: DraftExercise = { ...b, ...placed, supersetGroup: old.supersetGroup, sets: plan(rest.length ? rest : [newSet()]) };
        const exercises = [...d.exercises];
        exercises.splice(i, 1, kept, fresh);
        return normaliseSupersets({ ...d, exercises, focusExerciseId: fresh.id });
      });
      // "Also change <workout>": the saved workout's exercise in this place, settings kept.
      if (scope === 'workout' && d0.templateId && old0.templateExerciseId && get().meta.mode !== 'edit') return swapInSavedWorkout(d0.templateId, old0.templateExerciseId, newExerciseId);
      return null;
    },

    acceptSuggestion: (exId) => {
      const e = get().draft?.exercises.find((x) => x.id === exId);
      if (!e?.suggestion) return;
      commit('Use suggestion', (d) => mapEx(d, exId, applySuggestion));
      haptic('selection');
    },

    dismissSuggestion: (exId) => commit('Hide suggestion', (d) => mapEx(d, exId, (e) => ({ ...revertSuggestion(e), suggestionStatus: 'dismissed' }))),

    revertSuggestion: (exId) => commit('Undo suggestion', (d) => mapEx(d, exId, revertSuggestion)),

    updateExercise: (exId, patch) => commit('Edit exercise', (d) => mapEx(d, exId, (e) => ({ ...e, ...patch })), `${exId}:${Object.keys(patch).sort().join(',')}`),

    setEquipment: (exId, equipmentId) =>
      commit(equipmentId ? 'Choose machine' : 'Clear machine', (d) => {
        const ctx = { ...currentBuildContext(), gymId: d.gymId };
        return mapEx(d, exId, (e) => withEquipment(e, equipmentId, ctx, get().meta.mode === 'edit' ? d.startedAt : undefined));
      }),

    setSplitSides: (exId, on) =>
      commit(on ? 'Log sides separately' : 'Log sides together', (d) =>
        mapEx(d, exId, (e) => ({
          ...e,
          splitSides: on,
          // Turning it off folds unticked per-side entries back into one number.
          sets: on ? e.sets : e.sets.map((s) => (s.completed || !hasSides(s) ? s : { ...s, reps: sideSummary(s)?.reps ?? s.reps, leftReps: null, rightReps: null, leftWeightKg: null, rightWeightKg: null })),
        })),
      ),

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
          const same = [...e.sets].reverse().find((s) => s.setType === setType) ?? (setFamily(setType) === 'work' ? [...e.sets].reverse().find((s) => setFamily(s.setType) === 'work') : undefined);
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

    removeSet: (exId, setId) => {
      cancelTimerFor(new Set([setId]));
      commit('Delete set', (d) => mapEx(d, exId, (e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) })));
    },

    removeLastSet: (exId) => {
      const e = get().draft?.exercises.find((x) => x.id === exId);
      const last = e ? [...e.sets].reverse().find((s) => !s.completed) : undefined;
      if (!e || !last) return false;
      commit('Remove set', (d) => mapEx(d, exId, (x) => ({ ...x, sets: x.sets.filter((s) => s.id !== last.id) })));
      return true;
    },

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

    addDrop: (exId, setId) => {
      let id: string | null = null;
      commit('Add drop set', (d) =>
        mapEx(d, exId, (e) => {
          const at = e.sets.findIndex((s) => s.id === setId);
          if (at < 0) return e;
          const end = dropChainEnd(e.sets, at);
          const from = e.sets[end];
          const kg = from.weightKg ?? filledSet(e, end).weightKg;
          const s = newSet({ setType: 'drop', side: from.side, targetWeightKg: dropWeight(kg, e.incrementKg) });
          id = s.id;
          const sets = [...e.sets];
          sets.splice(end + 1, 0, s);
          return { ...e, sets };
        }),
      );
      haptic('selection');
      return id;
    },

    updateSet: (exId, setId, patch) => commit('Edit set', (d) => mapEx(d, exId, (e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })), `${setId}:${Object.keys(patch).sort().join(',')}`),

    completeSet: (exId, setId, opts = {}) => {
      const d = get().draft;
      if (!d) return false;
      const exIndex = d.exercises.findIndex((e) => e.id === exId);
      const ex = d.exercises[exIndex];
      const setIndex = ex?.sets.findIndex((x) => x.id === setId) ?? -1;
      const s = ex?.sets[setIndex];
      if (!ex || !s) return false;

      if (s.completed) {
        // One-tap undo of an accidental tick: untick, forget the rest it recorded on the
        // previous set, and stop the rest timer it started.
        const at = s.completedAt;
        commit('Uncheck set', (dd) => {
          let next = mapEx(dd, exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === setId ? { ...x, completed: false, completedAt: null } : x)) }));
          if (at) {
            let prev: { exId: string; set: DraftSet } | null = null;
            for (const e of next.exercises) for (const x of e.sets) if (x.completed && x.completedAt && x.completedAt < at && (!prev || x.completedAt > prev.set.completedAt!)) prev = { exId: e.id, set: x };
            if (prev && prev.set.restSec === Math.round((at - prev.set.completedAt! - pausedMs(dd.pauses, prev.set.completedAt!, at)) / 1000))
              next = mapEx(next, prev.exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === prev!.set.id ? { ...x, restSec: null } : x)) }));
          }
          return next;
        });
        cancelTimerFor(new Set([setId]));
        haptic('light');
        return false;
      }

      // Fill empty inputs from what the placeholders showed (target → today → previous).
      const filled = filledSet(ex, setIndex);
      if (!canComplete(ex, filled)) {
        haptic('warning');
        return false;
      }
      unlockRestAudio(); // Tap = user gesture: lets the end-of-rest beep play on mobile browsers.
      // Ticking a set while paused means training again: the workout resumes first.
      if (isPaused(d)) get().resume();
      const t = Date.now();
      // Record rest taken after the previously completed set (any exercise), paused time left out.
      let prevDone: { exId: string; setId: string; at: number } | null = null;
      for (const e of d.exercises) for (const x of e.sets) if (x.completed && x.completedAt && (!prevDone || x.completedAt > prevDone.at)) prevDone = { exId: e.id, setId: x.id, at: x.completedAt };
      const rested = prevDone ? t - prevDone.at - pausedMs(get().draft?.pauses, prevDone.at, t) : 0;

      commit('Complete set', (dd) => {
        let next = mapEx(dd, exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === setId ? { ...filled, completed: true, completedAt: t } : x)) }));
        if (prevDone && rested < 30 * 60 * 1000) {
          const rest = Math.round(rested / 1000);
          next = mapEx(next, prevDone.exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === prevDone!.setId && x.restSec == null ? { ...x, restSec: rest } : x)) }));
        }
        return { ...next, focusExerciseId: exId };
      });
      haptic('success');

      if (!opts.noTimer && hasDb()) {
        const prefs = getPreferences();
        if (prefs.auto_rest_timer) {
          const rec = restFor(ex, filled, isMidSuperset(d, exIndex));
          const nextUp = nextSetLabel(get().draft!, exId, setId, { weight: prefs.unit_weight, distance: prefs.unit_distance });
          useRestTimer.getState().start(rec.seconds, { label: ex.name, exerciseLogId: exId, setId, reason: nextUp ?? rec.reason });
        }
      }
      return true;
    },

    setEffort: (exId, setId, effort) => {
      const d = get().draft;
      const ex = d?.exercises.find((e) => e.id === exId);
      const s = ex?.sets.find((x) => x.id === setId);
      if (!d || !ex || !s) return;
      const failure = effort === 'failure';
      const rir = failure ? 0 : effort;
      const setType: SetType = failure ? (s.setType === 'warmup' ? s.setType : 'failure') : s.setType === 'failure' ? 'normal' : s.setType;
      commit('Log effort', (dd) => mapEx(dd, exId, (e) => ({ ...e, sets: e.sets.map((x) => (x.id === setId ? { ...x, rir, rpe: null, setType } : x)) })));
      haptic('selection');
      // A harder set than planned earns a little more rest (smart rest only).
      const timer = useRestTimer.getState().timer;
      if (s.completed && timer?.setId === setId && timer.pausedRemainingMs == null && Date.now() < timer.endsAt && hasDb() && getPreferences().rest_strategy === 'smart') {
        const exIndex = d.exercises.findIndex((e) => e.id === exId);
        const before = restFor(ex, s, isMidSuperset(d, exIndex)).seconds;
        const after = restFor(ex, { ...s, rir, rpe: null, setType }, isMidSuperset(d, exIndex)).seconds;
        if (after !== before) useRestTimer.getState().adjust(after - before);
      }
    },

    completeAllFilled: () => {
      let n = 0;
      commit('Complete sets', (d) => ({
        ...d,
        exercises: d.exercises.map((e) => ({
          ...e,
          sets: e.sets.map((s, i) => {
            if (s.completed || !hasValues(s)) return s;
            n++;
            return { ...filledSet(e, i), completed: true, completedAt: Date.now() };
          }),
        })),
      }));
      return n;
    },

    pause: () => {
      const d = get().draft;
      if (!d || isPaused(d) || get().meta.mode === 'edit') return;
      const t = Date.now();
      const rt = useRestTimer.getState();
      const rest = !!rt.timer && rt.timer.pausedRemainingMs == null && !isDone(rt.timer, t);
      if (rest) rt.pause();
      const next = { ...d, pauses: [...(d.pauses ?? []), { from: t, to: null, ...(rest ? { rest: true } : null) }] };
      set({ draft: next });
      persist(next, get().meta.mode);
      haptic('selection');
    },

    resume: () => {
      const d = get().draft;
      if (!d || !isPaused(d)) return;
      const t = Date.now();
      const open = d.pauses![d.pauses!.length - 1]!;
      const next = { ...d, pauses: closePauses(d.pauses, t) };
      set({ draft: next });
      persist(next, get().meta.mode);
      if (open.rest) useRestTimer.getState().resume();
      haptic('selection');
    },

    finish: (opts = {}) => {
      const d = get().draft;
      if (!d) return null;
      const edit = get().meta.mode === 'edit';
      const t = Date.now();
      // A workout logged for an earlier day gets plausible set times inside the session (as in
      // 1.7.0). Every other workout keeps its real set times: one left open ends at its last set
      // unless the person said otherwise (the Finish sheet asks; core/training/workoutTime).
      const pastLog = !edit && loggedAfterTheFact(d, t);
      const endedAt = opts.endedAt ?? (pastLog ? d.startedAt + PAST_LOG_LENGTH_MS : edit ? t : defaultEnd(d, t));
      let doc: WorkoutDraft = { ...d, pauses: closePauses(d.pauses, endedAt) };
      if (pastLog) {
        let i = 0;
        doc = { ...doc, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.completed ? { ...s, completedAt: Math.min(endedAt, d.startedAt + ++i * 120 * 1000), restSec: null } : s)) })) };
      } else if (!edit && d.exercises.some((e) => e.sets.some((s) => s.completed && s.completedAt != null && s.completedAt > endedAt))) {
        // An end chosen before some ticks (sets ticked later, at home): those sets end with the workout.
        doc = { ...doc, exercises: doc.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.completed && s.completedAt != null && s.completedAt > endedAt ? { ...s, completedAt: Math.max(d.startedAt, endedAt) } : s)) })) };
      }
      const res = get().meta.mode === 'edit' ? replaceSession(doc, endedAt) : saveWorkout(doc, { endedAt, keepIncomplete: opts.keepIncomplete });
      // Swaps made in places of a saved workout, so "Update a saved workout" can keep them in place.
      if (res && get().meta.mode !== 'edit') recordSessionSlots(res.sessionId, doc);
      set({ draft: null, undoStack: [], meta: { mode: 'live', lastAction: null } });
      persist(null, 'live', { id: d.id, how: 'finished' });
      useRestTimer.getState().skip();
      return res;
    },
  };
});

function restFor(ex: DraftExercise, s: DraftSet, midSuperset: boolean) {
  const prefs = getPreferences();
  // "Rest after this set" chosen on the set itself wins (supersets still move straight on).
  if (s.restAfterSec != null && !midSuperset) return { seconds: s.restAfterSec, reason: 'Your rest for this set.' };
  return recommendRest({
    setType: s.setType,
    mechanic: ex.mechanic,
    repMax: ex.repMax,
    category: ex.category,
    rir: s.rir,
    rpe: s.rpe,
    goal: getActiveGoal()?.type ?? null,
    customSec: s.setType === 'warmup' ? ex.warmupRestSec : ex.customRest ? ex.restSec : null,
    defaultSec: prefs.default_rest_sec,
    warmupSec: ex.warmupRestSec ?? prefs.warmup_rest_sec,
    midSuperset,
    strategy: prefs.rest_strategy,
  });
}

/**
 * "Next: Incline Press · Set 3 · last 24 × 8" for the rest timer subtitle (and the lock screen):
 * where to go next and, when there is one, what that set was last time, so the numbers for the
 * next set are in view while resting. `units` leaves the last-time part out when not given.
 */
export function nextSetLabel(d: WorkoutDraft, exId: string, setId: string, units?: { weight: WeightUnit; distance: DistanceUnit }): string | null {
  const i = d.exercises.findIndex((e) => e.id === exId);
  const ex = d.exercises[i];
  const group = ex?.supersetGroup;
  // In a superset the next exercise in the group comes first.
  const order: DraftExercise[] = group != null ? [...d.exercises.slice(i + 1).filter((e) => e.supersetGroup === group), ...d.exercises.filter((e) => e.supersetGroup === group)] : [ex, ...d.exercises.slice(i + 1)];
  for (const e of order) {
    const k = e.sets.findIndex((s, j) => !s.completed && s.id !== setId && !isPassedWarmup(e.sets, j, setId));
    if (k >= 0) {
      const o = setOrdinal(e, k);
      const prev = units ? alignPrevious(e.sets, e.previous?.sets ?? [])[k] : null;
      const last = prev ? prevText(prev, e.metric, units!.weight, units!.distance) : null;
      const where = e.previous?.match === 'other_gym' ? ' (other gym)' : e.previous?.match === 'other_machine' ? ' (other machine)' : '';
      return `Next: ${e.name} · ${o.warmup ? 'Warm-up' : 'Set'} ${o.n}${last && last !== '—' ? ` · last ${last}${where}` : ''}`;
    }
  }
  return null;
}

export function defaultWorkoutName(at = new Date()): string {
  const h = at.getHours();
  const part = h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : 'Evening';
  return `${part} Workout`;
}

export const selectDraft = (s: WorkoutStore) => s.draft;
