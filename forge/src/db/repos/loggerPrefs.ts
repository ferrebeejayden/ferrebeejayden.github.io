/**
 * Workout logger display settings, kept in preferences.training_json next to the Training tab's
 * (so they travel with backups and sync like every preferences column; other keys are kept).
 *  - effortColumn: an RIR field on every set row. Off by default: effort is one tap on the rest
 *    timer after each set, or in a set's options, and a ticked set shows it by its number.
 */
import { db } from '../driver';
import { json, parseJson, update } from '@/db/helpers';

import { ensureSingletons, ME } from './settings';

export interface LoggerPrefs {
  effortColumn: boolean;
}

function raw(): Record<string, unknown> {
  const r = db().get<{ training_json: string | null }>('SELECT training_json FROM preferences WHERE id = ?', [ME]);
  const o = parseJson<unknown>(r?.training_json ?? null, null);
  return o && typeof o === 'object' && !Array.isArray(o) ? { ...(o as Record<string, unknown>) } : {};
}

export function getLoggerPrefs(): LoggerPrefs {
  return { effortColumn: raw().effortColumn === true };
}

export function setEffortColumn(on: boolean): void {
  ensureSingletons();
  const base = raw();
  if (on) base.effortColumn = true;
  else delete base.effortColumn;
  update('preferences', ME, { training_json: Object.keys(base).length ? json(base) : null });
}
