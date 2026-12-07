/**
 * Proposed actions from the assistant. The model can only *propose*; each action is validated
 * here, shown to the user as a card, and applied only when the user taps Apply. Unsafe or
 * malformed proposals are rejected with a reason instead of being "fixed" silently.
 */
import { ACTION_TYPES, type ActionType } from '@shared/aiTools';

import { dayKey, diffDays, hmToMinutes, today } from '@/core/dates';
import { nightFromClock } from '@/core/health/sleep';
import { MIN_KCAL } from '@/core/nutrition/targets';
import { SET_TYPES, type SetType } from '@/core/types';
import { fromKg, toKg, toM, toMl, trimNumber, type WeightUnit } from '@/core/units';
import { newSet } from '@/core/workout';
import { logMeasurement } from '@/db/repos/body';
import { logSleep, logWater, saveCardio } from '@/db/repos/health';
import { deleteEntry, getFood, logFood, quickAdd } from '@/db/repos/nutrition';
import { remove } from '@/db/helpers';
import { deleteTemplate, listTemplates, saveTemplate } from '@/db/repos/templates';
import { scheduleWorkout } from '@/db/repos/programs';
import { getPreferences, getProfile } from '@/db/repos/settings';
import { saveTargets } from '@/features/nutrition/plan';
import { useWorkout } from '@/state/workout';

import { resolveExercise } from './tools';

export interface ProposedAction {
  key: string;
  type: ActionType;
  title: string;
  detail: string;
  /** Set when the proposal cannot be applied (shown instead of the Apply button). */
  invalid?: string;
  estimated?: boolean;
  apply: () => ApplyResult;
}

/** What an applied action wrote, so it can be undone. Serializable: it is stored with the conversation. */
export type UndoRef = { table: string; id: string } | { set: { exId: string; setId: string } };

export interface ApplyResult {
  message: string;
  undo: UndoRef | null;
}

type A = Record<string, unknown>;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

function invalid(type: ActionType, title: string, reason: string): Omit<ProposedAction, 'key'> {
  return { type, title, detail: reason, invalid: reason, apply: () => ({ message: reason, undo: null }) };
}

function build(a: A): Omit<ProposedAction, 'key'> {
  const type = a.type as ActionType;
  const prefs = getPreferences();
  const unitW = (a.unit === 'kg' || a.unit === 'lb' ? a.unit : prefs.unit_weight) as WeightUnit;
  switch (type) {
    case 'log_set': {
      const ex = text(a.exercise) ? resolveExercise(text(a.exercise)!) : null;
      if (!ex) return invalid(type, 'Log set', `Couldn't find the exercise "${a.exercise ?? ''}".`);
      const reps = num(a.reps);
      const weight = num(a.weight);
      if (reps == null || reps < 0 || reps > 200 || !Number.isInteger(reps)) return invalid(type, ex.name, 'Reps are missing or invalid.');
      if (weight != null && (weight < 0 || weight > 1500)) return invalid(type, ex.name, 'That weight looks wrong.');
      const setType: SetType = SET_TYPES.includes(a.set_type as SetType) ? (a.set_type as SetType) : 'normal';
      const rir = num(a.rir);
      const weightKg = weight == null ? null : toKg(weight, unitW);
      return {
        type,
        title: ex.name,
        detail: `${setType === 'warmup' ? 'Warm-up · ' : ''}${weightKg == null ? 'Bodyweight' : `${trimNumber(fromKg(weightKg, prefs.unit_weight), 2)} ${prefs.unit_weight}`} × ${reps}${rir != null ? ` · ${rir} RIR` : ''}`,
        apply: () => {
          const w = useWorkout.getState();
          if (!w.draft) w.startEmpty();
          let exId = useWorkout.getState().draft!.exercises.find((e) => e.exerciseId === ex.id)?.id;
          if (!exId) exId = useWorkout.getState().addExercises([ex.id])[0];
          const draftEx = useWorkout.getState().draft!.exercises.find((e) => e.id === exId)!;
          let slot = draftEx.sets.find((s) => !s.completed && s.weightKg == null && s.reps == null && (s.setType === setType || (setType !== 'warmup' && s.setType !== 'warmup')));
          if (!slot) {
            const id = useWorkout.getState().addSet(exId, setType);
            slot = useWorkout
              .getState()
              .draft!.exercises.find((e) => e.id === exId)!
              .sets.find((s) => s.id === id) ?? { ...newSet({ setType }), id: id! };
          }
          useWorkout.getState().updateSet(exId, slot.id, { setType, weightKg, reps, rir: rir ?? null });
          useWorkout.getState().completeSet(exId, slot.id);
          return { message: `Logged ${ex.name}`, undo: { set: { exId, setId: slot.id } } };
        },
      };
    }
    case 'log_food': {
      const name = text(a.name);
      const meal = MEALS.includes(String(a.meal)) ? String(a.meal) : null;
      if (!name || !meal) return invalid(type, name ?? 'Food', 'Food name or meal is missing.');
      const foodId = text(a.food_id);
      const food = foodId ? getFood(foodId) : null;
      const grams = num(a.grams);
      const servings = num(a.servings);
      if (food && (grams || servings)) {
        const qty = grams ?? servings!;
        const unit = grams ? 'g' : (food.servings[0]?.label ?? 'g');
        const g = grams ?? (food.servings[0]?.grams ?? 100) * servings!;
        const kcal = Math.round((food.per100.kcal * g) / 100);
        return {
          type,
          title: food.name,
          detail: `${meal} · ${trimNumber(qty, 1)} ${unit} · ≈${kcal} kcal`,
          apply: () => ({ message: `Logged ${food.name}`, undo: { table: 'food_entries', id: logFood({ foodId: food.id, date: today(), meal, quantity: qty, unit, source: 'search' }) } }),
        };
      }
      const kcal = num(a.kcal);
      if (kcal == null || kcal < 0 || kcal > 5000) return invalid(type, name, 'Calories are missing or out of range.');
      const p = num(a.protein) ?? 0;
      const c = num(a.carbs) ?? 0;
      const f = num(a.fat) ?? 0;
      return {
        type,
        title: name,
        estimated: true,
        detail: `${meal} · ${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} (estimate)`,
        apply: () => ({
          message: `Logged ${name}`,
          undo: { table: 'food_entries', id: quickAdd({ date: today(), meal, name, kcal, protein: p, carbs: c, fat: f, isEstimate: true, notes: 'Estimated by the assistant' }) },
        }),
      };
    }
    case 'log_water': {
      const amount = num(a.amount);
      const u = a.unit === 'oz' ? 'oz' : 'ml';
      if (!amount || amount <= 0) return invalid(type, 'Water', 'Amount is missing.');
      const ml = toMl(amount, u);
      if (ml > 3000) return invalid(type, 'Water', 'More than 3 L at once — log it in parts.');
      return {
        type,
        title: 'Water',
        detail: `${trimNumber(amount, 1)} ${u}`,
        apply: () => ({ message: 'Water logged', undo: { table: 'hydration_logs', id: logWater({ amountMl: ml, beverage: 'water', source: 'assistant' }) } }),
      };
    }
    case 'log_weight': {
      const v = num(a.value);
      if (!v) return invalid(type, 'Weight', 'Value is missing.');
      const kg = toKg(v, unitW);
      if (kg < 25 || kg > 350) return invalid(type, 'Weight', 'That weight looks wrong.');
      return {
        type,
        title: 'Body weight',
        detail: `${trimNumber(v, 1)} ${unitW}`,
        apply: () => ({ message: 'Weight logged', undo: { table: 'body_measurements', id: logMeasurement({ kind: 'weight', value: kg, source: 'assistant' }) } }),
      };
    }
    case 'log_cardio': {
      const activity = text(a.activity, 40)?.toLowerCase().replace(/\s+/g, '_');
      const minutes = num(a.minutes);
      if (!activity || !minutes || minutes <= 0 || minutes > 600) return invalid(type, 'Cardio', 'Activity or duration is missing.');
      const dist = num(a.distance);
      const du = a.distance_unit === 'mi' ? 'mi' : a.distance_unit === 'km' ? 'km' : prefs.unit_distance;
      return {
        type,
        title: activity.replace(/_/g, ' '),
        detail: `${Math.round(minutes)} min${dist ? ` · ${trimNumber(dist, 2)} ${du}` : ''} · calories estimated by the app`,
        apply: () => ({
          message: 'Cardio logged',
          undo: {
            table: 'cardio_sessions',
            id: saveCardio({ activity, startedAt: Date.now() - minutes * 60000, durationSec: Math.round(minutes * 60), distanceM: dist ? toM(dist, du) : null }, undefined, { source: 'assistant' }),
          },
        }),
      };
    }
    case 'log_sleep': {
      const bed = String(a.bedtime ?? '');
      const wake = String(a.wake ?? '');
      const date = DATE.test(String(a.date ?? '')) ? String(a.date) : today();
      if (!HM.test(bed) || !HM.test(wake)) return invalid(type, 'Sleep', 'Bedtime and wake time must be HH:MM.');
      if (diffDays(date, today()) < 0 || diffDays(date, today()) > 7) return invalid(type, 'Sleep', 'Only the last 7 nights can be logged here.');
      // Local clock times on the wake date (and the evening before), correct across DST changes.
      const { bedAt, wakeAt } = nightFromClock(date, hmToMinutes(bed), hmToMinutes(wake));
      const q = num(a.quality);
      const hours = (wakeAt - bedAt) / 3600000;
      return {
        type,
        title: 'Sleep',
        detail: `${bed}–${wake} (${trimNumber(hours, 1)} h)${date !== today() ? ` · ${date}` : ''}`,
        apply: () => ({ message: 'Sleep logged', undo: { table: 'sleep_records', id: logSleep({ bedAt, wakeAt, quality: q, source: 'assistant' }) } }),
      };
    }
    case 'create_template': {
      const name = text(a.name, 60);
      const list = Array.isArray(a.exercises) ? (a.exercises as A[]) : [];
      if (!name || !list.length || list.length > 15) return invalid(type, name ?? 'Workout', 'Needs a name and 1–15 exercises.');
      const resolved = list.map((e) => ({ e, ex: text(e.exercise) ? resolveExercise(text(e.exercise)!) : null }));
      const missing = resolved.filter((r) => !r.ex).map((r) => String(r.e.exercise));
      if (missing.length) return invalid(type, name, `Couldn't find: ${missing.join(', ')}`);
      return {
        type,
        title: `Workout: ${name}`,
        detail: resolved.map(({ e, ex }) => `${ex!.name} ${Math.max(1, Math.min(10, num(e.sets) ?? 3))}×${num(e.rep_min) ?? 8}–${num(e.rep_max) ?? 12}`).join(' · '),
        apply: () => {
          const id = saveTemplate({
            folderId: null,
            name,
            notes: 'Created with the assistant',
            warmupNotes: null,
            color: null,
            exercises: resolved.map(({ e, ex }) => {
              const repMin = Math.max(1, Math.round(num(e.rep_min) ?? 8));
              const repMax = Math.max(repMin, Math.round(num(e.rep_max) ?? 12));
              return {
                id: '',
                exerciseId: ex!.id,
                name: ex!.name,
                supersetGroup: null,
                repMin,
                repMax,
                targetRir: null,
                restSec: num(e.rest_sec),
                loadType: null,
                progression: null,
                notes: null,
                alternatives: [],
                sets: Array.from({ length: Math.max(1, Math.min(10, Math.round(num(e.sets) ?? 3))) }, () => ({
                  id: '',
                  setType: 'normal' as SetType,
                  targetReps: null,
                  targetWeightKg: null,
                  targetRir: null,
                  targetDurationSec: null,
                  targetDistanceM: null,
                })),
              };
            }),
          });
          return { message: `Workout "${name}" saved to My workouts`, undo: { table: 'workout_templates', id } };
        },
      };
    }
    case 'schedule_workout': {
      const date = String(a.date ?? '');
      const ref = text(a.template);
      if (!DATE.test(date) || date < today()) return invalid(type, 'Schedule workout', 'Date must be today or later (YYYY-MM-DD).');
      const tpl = listTemplates().find((t) => t.id === ref || t.name.toLowerCase() === ref?.toLowerCase());
      if (!tpl) return invalid(type, 'Schedule workout', `No saved workout named "${ref ?? ''}".`);
      return {
        type,
        title: tpl.name,
        detail: `Scheduled for ${date}`,
        apply: () => ({ message: 'Workout scheduled', undo: { table: 'scheduled_workouts', id: scheduleWorkout({ date, kind: 'workout', templateId: tpl.id }) } }),
      };
    }
    case 'set_nutrition_targets': {
      const kcal = num(a.kcal);
      const p = num(a.protein);
      const c = num(a.carbs);
      const f = num(a.fat);
      if (kcal == null || p == null || c == null || f == null) return invalid(type, 'Nutrition targets', 'Calories and all three macros are required.');
      const floor = MIN_KCAL[getProfile().sex ?? 'female'];
      if (kcal < floor) return invalid(type, 'Nutrition targets', `${Math.round(kcal)} kcal is below the ${floor} kcal minimum Forge allows without medical supervision.`);
      if (kcal > 6000 || p > 400 || c > 900 || f > 300 || p < 0 || c < 0 || f < 0) return invalid(type, 'Nutrition targets', 'Those targets are out of range.');
      const macroKcal = p * 4 + c * 4 + f * 9;
      if (Math.abs(macroKcal - kcal) / kcal > 0.15) return invalid(type, 'Nutrition targets', `Macros add up to ${Math.round(macroKcal)} kcal, not ${Math.round(kcal)}.`);
      return {
        type,
        title: 'New nutrition targets',
        detail: `${Math.round(kcal)} kcal · P ${Math.round(p)} g · C ${Math.round(c)} g · F ${Math.round(f)} g`,
        apply: () => ({
          message: 'Targets updated from today',
          undo: { table: 'nutrition_targets', id: saveTargets({ kcal, protein: p, carbs: c, fat: f, fiber: Math.round((kcal / 1000) * 14), source: 'coach', tdee_estimate: null, notes: 'Set with the assistant' }) },
        }),
      };
    }
    default:
      return invalid(type, 'Unknown action', 'The assistant proposed something Forge cannot do.');
  }
}

/** Validates the raw `propose_actions` input. Never throws. */
const UNDO_TABLES = new Set(['food_entries', 'hydration_logs', 'body_measurements', 'cardio_sessions', 'sleep_records', 'scheduled_workouts', 'nutrition_targets', 'workout_templates']);

/**
 * Reverses an applied action. Returns false when it can no longer be undone here (for example a
 * set in a workout that has since been finished; that is edited from History instead).
 */
export function undoApplied(u: UndoRef): boolean {
  if ('set' in u) {
    const d = useWorkout.getState().draft;
    if (!d?.exercises.find((e) => e.id === u.set.exId)?.sets.some((s) => s.id === u.set.setId)) return false;
    useWorkout.getState().removeSet(u.set.exId, u.set.setId);
    return true;
  }
  if (!UNDO_TABLES.has(u.table)) return false;
  if (u.table === 'food_entries') deleteEntry(u.id);
  else if (u.table === 'workout_templates') deleteTemplate(u.id);
  else remove(u.table, u.id);
  return true;
}

export function parseProposal(input: unknown): { summary: string; actions: ProposedAction[]; error?: string } {
  if (!input || typeof input !== 'object') return { summary: '', actions: [], error: 'Invalid proposal' };
  const i = input as A;
  const list = Array.isArray(i.actions) ? (i.actions as unknown[]).slice(0, 20) : [];
  if (!list.length) return { summary: '', actions: [], error: 'No actions proposed' };
  const actions = list.map((raw, n) => {
    const a = (raw && typeof raw === 'object' ? raw : {}) as A;
    const t = ACTION_TYPES.includes(a.type as ActionType) ? (a.type as ActionType) : null;
    let built: Omit<ProposedAction, 'key'>;
    try {
      built = t ? build(a) : invalid('log_set', 'Unknown action', `Unsupported action "${String(a.type)}"`);
    } catch {
      built = invalid(t ?? 'log_set', 'Action', 'This proposal could not be read.');
    }
    return { ...built, key: `${n}-${built.type}` };
  });
  return { summary: text(i.summary, 200) ?? 'Ready to confirm', actions };
}

/** Day key helper for tests. */
export const _today = () => dayKey();
