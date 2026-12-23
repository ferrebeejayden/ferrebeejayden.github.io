/**
 * The day's step count and the person's own correction, shared by the Steps screen and Quick log.
 *
 * Steps are one count per day per source (activity_days). The day's count is the highest-priority
 * source that has one (core/health/dedupe → pickDaily): sources are never added together, so an
 * entry typed in here replaces nothing and is never double counted. "Manual" is first in the
 * default priority, so a typed-in count is the one used unless the person moved a device above it.
 */
import { dayKey, formatClock, type DayKey } from '@/core/dates';
import { pickDaily } from '@/core/health/dedupe';
import { sourceLabel } from '@/core/health/source';
import { listActivity, manualActivity, setManualActivity, type ActivityDay } from '@/db/repos/health';

import { dayPhrase } from './format';

export interface DaySteps {
  /** The day's count (the winning source), or null when no source has one. */
  value: number | null;
  /** Source of that count. */
  source: string | null;
  /** When that source's row last changed (its updated_at), or null. */
  updatedAt: number | null;
  /** The person's own entry for the day, whether or not it is the one used. */
  manual: number | null;
}

/** The counted steps for `date` from its activity rows (pure). */
export function stepsForDay(rows: readonly ActivityDay[], date: DayKey, priority: readonly string[]): DaySteps {
  const day = rows.filter((r) => r.date === date);
  const picked = pickDaily(day, 'steps', [...priority]).get(date) ?? null;
  const row = picked ? day.find((r) => r.source === picked.source) : undefined;
  const at = row?.updated_at;
  const manual = day.find((r) => r.source === 'manual')?.steps;
  return {
    value: picked?.value ?? null,
    source: picked?.source ?? null,
    updatedAt: typeof at === 'number' && at > 0 ? at : null,
    manual: typeof manual === 'number' ? manual : null,
  };
}

/** "Apple Health · updated 7:42 am" / "Manual · updated yesterday 9:10 pm" (pure; `today` for tests). */
export function stepsSourceLine(d: Pick<DaySteps, 'source' | 'updatedAt'>, today?: DayKey): string | null {
  if (!d.source) return null;
  if (d.updatedAt == null) return sourceLabel(d.source);
  const day = dayPhrase(dayKey(d.updatedAt), today);
  return `${sourceLabel(d.source)} · updated ${day === 'today' ? '' : `${day} `}${formatClock(d.updatedAt)}`;
}

/**
 * Saves the person's own step count for a day (null clears it), keeping any other manual value
 * for that day (active energy). Returns what the day counts afterwards and an undo that puts the
 * previous entry back. Throws with a readable message for an impossible count.
 */
export function saveManualSteps(date: DayKey, steps: number | null, priority: readonly string[]): { after: DaySteps; undo: () => void } {
  const before = manualActivity(date)?.steps ?? null;
  setManualActivity(date, { steps });
  const after = stepsForDay(listActivity(date, date), date, priority);
  return { after, undo: () => setManualActivity(date, { steps: before }) };
}

/** The toast after saving: what was saved, and which count the day uses when it isn't yours. */
export function savedStepsMessage(date: DayKey, steps: number | null, after: DaySteps, today?: DayKey): string {
  const day = dayPhrase(date, today);
  if (steps == null) return after.value == null ? `Cleared your steps for ${day}` : `Cleared your entry · ${day} uses ${sourceLabel(after.source)} (${Math.round(after.value).toLocaleString('en-US')})`;
  const saved = `Saved ${Math.round(steps).toLocaleString('en-US')} steps for ${day}`;
  // A device above Manual in Source priority still wins (never both): say so instead of hiding it.
  return after.source && after.source !== 'manual' && after.source !== 'assistant' ? `${saved} · ${sourceLabel(after.source)} is used (higher in Source priority)` : saved;
}
