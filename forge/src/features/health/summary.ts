/**
 * The Health dashboard's "Today" cards as plain data: value, unit, progress toward the goal and
 * a short caption for each metric. Nothing logged means an empty card that says how to add it,
 * never a zero or a placeholder number.
 *
 * Pure (no React), so the wording and the empty states are unit tested.
 */
import { formatMinutes } from '@/core/dates';
import { sourcesSummary } from '@/core/health/source';
import { displayWeight, formatFluid, type FluidUnit, type WeightUnit } from '@/core/units';

import type { HealthMetric } from './metrics';

export interface HealthTodayInput {
  steps: number | null;
  sleepMin: number | null;
  waterMl: number;
  weightKg: number | null;
  trendKg: number | null;
  restingHr: number | null;
  stepsSource: string | null;
  sleepSources: string[];
  waterSources: string[];
  weightSource: string | null;
  restingHrSource: string | null;
}

export interface HealthGoals {
  step_goal: number;
  sleep_goal_min: number;
  water_goal_ml: number;
  unit_weight: WeightUnit;
  unit_fluid: FluidUnit;
}

export interface HabitProgress {
  scheduled: number;
  done: number;
  /** Habits set up at all (scheduled today or not). */
  total: number;
}

export interface HealthTile {
  key: HealthMetric;
  label: string;
  /** Main number as text ("8,412", "7h 30m"), or null when nothing is logged. */
  value: string | null;
  /** Unit shown after the number ("steps", "lb"). */
  unit?: string;
  /** 0…1 toward the daily goal, or null when there is no goal or nothing logged. */
  progress: number | null;
  /** One short line under the value. */
  caption: string;
  /** What a tap does, for the empty state ("Tap to add"). */
  empty: boolean;
  /** Full sentence for screen readers. Starts with the label (e2e tests rely on it). */
  accessibilityLabel: string;
}

/** "10k", "7.5k", "800". */
export const compactNumber = (n: number) => (n >= 1000 ? `${Number((n / 1000).toFixed(1))}k` : String(Math.round(n)));

/** "Apple Health · goal 10k": the source first so it survives truncation. */
export function withSourceText(sources: (string | null | undefined)[], rest: string): string {
  const known = sources.filter((x): x is string => !!x);
  // Values you entered yourself aren't labelled; a source is named once anything was imported.
  if (known.every((x) => x === 'manual')) return rest;
  const s = sourcesSummary(known);
  return s.length ? `${s.join(' + ')} · ${rest}` : rest;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function label(l: string, value: string | null, unit: string | undefined, caption: string): string {
  return `${l} ${value == null ? 'not logged' : `${value}${unit ? ` ${unit}` : ''}`}, ${caption}`;
}

/** The four daily cards (steps, sleep, water, weight) plus heart rate and habits when relevant. */
export function healthTiles(s: HealthTodayInput, g: HealthGoals, habits?: HabitProgress): HealthTile[] {
  const out: HealthTile[] = [];
  const u = g.unit_weight;

  {
    const value = s.steps == null ? null : Math.round(s.steps).toLocaleString();
    // The step goal is optional (core/health/goals): without one the caption says where the count came from.
    const goal = g.step_goal > 0 ? `goal ${compactNumber(g.step_goal)}` : null;
    const caption = s.steps == null ? (goal ? `Tap to add · ${goal}` : 'Tap to add') : withSourceText([s.stepsSource], goal ?? 'today');
    out.push({
      key: 'steps',
      label: 'Steps',
      value,
      unit: undefined,
      progress: s.steps == null || g.step_goal <= 0 ? null : clamp01(s.steps / g.step_goal),
      caption,
      empty: s.steps == null,
      accessibilityLabel: label('Steps', value, undefined, caption),
    });
  }
  {
    const value = s.sleepMin == null ? null : formatMinutes(s.sleepMin);
    const caption = s.sleepMin == null ? `Log last night · goal ${formatMinutes(g.sleep_goal_min)}` : withSourceText(s.sleepSources, `goal ${formatMinutes(g.sleep_goal_min)}`);
    out.push({
      key: 'sleep',
      label: 'Sleep',
      value,
      progress: s.sleepMin == null || g.sleep_goal_min <= 0 ? null : clamp01(s.sleepMin / g.sleep_goal_min),
      caption,
      empty: s.sleepMin == null,
      accessibilityLabel: label('Sleep', value, undefined, caption),
    });
  }
  {
    const logged = s.waterMl > 0;
    const value = logged ? formatFluid(s.waterMl, g.unit_fluid) : null;
    // The water goal is optional too: without one, amounts only.
    const goal = g.water_goal_ml > 0 ? `goal ${formatFluid(g.water_goal_ml, g.unit_fluid)}` : null;
    const caption = logged ? withSourceText(s.waterSources, goal ?? 'today') : goal ? `Nothing yet · ${goal}` : 'Nothing yet';
    out.push({
      key: 'water',
      label: 'Water',
      value,
      progress: logged && g.water_goal_ml > 0 ? clamp01(s.waterMl / g.water_goal_ml) : null,
      caption,
      empty: !logged,
      accessibilityLabel: label('Water', value, undefined, caption),
    });
  }
  {
    const value = s.weightKg == null ? null : displayWeight(s.weightKg, u, 1);
    const caption = s.weightKg == null ? 'Tap to log' : withSourceText([s.weightSource], s.trendKg != null ? `trend ${displayWeight(s.trendKg, u, 1)} ${u} (est.)` : 'latest');
    out.push({
      key: 'weight',
      label: 'Weight',
      value,
      unit: s.weightKg == null ? undefined : u,
      progress: null,
      caption,
      empty: s.weightKg == null,
      accessibilityLabel: label('Weight', value, s.weightKg == null ? undefined : u, caption),
    });
  }
  if (s.restingHr != null) {
    const value = String(Math.round(s.restingHr));
    const caption = withSourceText([s.restingHrSource], 'latest reading');
    out.push({ key: 'heart', label: 'Resting heart rate', value, unit: 'bpm', progress: null, caption, empty: false, accessibilityLabel: label('Resting heart rate', value, 'bpm', caption) });
  }
  if (habits && habits.total > 0) {
    const caption = habits.scheduled ? (habits.done >= habits.scheduled ? 'All done today' : `${habits.scheduled - habits.done} left today`) : 'None scheduled today';
    const value = habits.scheduled ? `${habits.done}/${habits.scheduled}` : 'Day off';
    out.push({
      key: 'habits',
      label: 'Habits',
      value,
      progress: habits.scheduled ? clamp01(habits.done / habits.scheduled) : null,
      caption,
      empty: false,
      accessibilityLabel: `Habits ${habits.scheduled ? `${habits.done} of ${habits.scheduled} done` : 'none scheduled'}, ${caption}`,
    });
  }
  return out;
}

/** "3 of 4 logged today" style headline for the Today section (counts only the four core metrics). */
export function loggedTodayText(tiles: HealthTile[]): string {
  const core = tiles.filter((t) => t.key === 'steps' || t.key === 'sleep' || t.key === 'water' || t.key === 'weight');
  const n = core.filter((t) => !t.empty).length;
  if (n === 0) return 'Nothing logged yet today';
  if (n === core.length) return 'Everything logged today';
  return `${n} of ${core.length} logged today`;
}
