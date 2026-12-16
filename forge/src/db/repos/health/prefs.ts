/**
 * Health settings stored in `preferences` (migration v12): water containers, what the Health tab
 * shows (and whether readiness may hold progression), custom measurement kinds and the 12/24-hour
 * clock. Read and written here rather than through `Preferences` so the parsing stays with the
 * health code (core/health/prefs). Every write touches only its own column.
 */
import {
  parseContainers,
  parseHealthDisplay,
  parseMeasurementKinds,
  type CustomMeasurementKind,
  type HealthDisplay,
  type WaterContainer,
} from '@/core/health/prefs';
import { parseClockFormatPref, setClockFormatSource, type ClockFormatPref } from '@/core/timeFormat';

import { tableVersion } from '../../bus';
import { db, hasDb, type Db } from '../../driver';
import { json, update } from '../../helpers';
import { ensureSingletons, ME } from '../settings';

export interface HealthPrefs {
  /** Saved containers, or null to use the defaults for the fluid unit. */
  waterContainers: WaterContainer[] | null;
  display: HealthDisplay;
  measurementKinds: CustomMeasurementKind[];
  /** '12h', '24h', or null to follow the device. */
  timeFormat: ClockFormatPref;
}

type Row = { water_containers_json: string | null; health_visible_json: string | null; measurement_kinds_json: string | null; time_format: string | null };

function readRow(): Row | undefined {
  return db().get<Row>('SELECT water_containers_json, health_visible_json, measurement_kinds_json, time_format FROM preferences WHERE id = ?', [ME]);
}

export function getHealthPrefs(): HealthPrefs {
  const r = readRow();
  return {
    waterContainers: parseContainers(r?.water_containers_json ?? null),
    display: parseHealthDisplay(r?.health_visible_json ?? null),
    measurementKinds: parseMeasurementKinds(r?.measurement_kinds_json ?? null),
    timeFormat: parseClockFormatPref(r?.time_format ?? null),
  };
}

function write(row: Partial<Row>): void {
  if (!db().get('SELECT id FROM preferences WHERE id = ?', [ME])) ensureSingletons();
  update('preferences', ME, row);
}

/** Saves the containers (null: back to the defaults). */
export function setWaterContainers(list: WaterContainer[] | null): void {
  write({ water_containers_json: list == null ? null : json(list) });
}

export function setHealthDisplay(d: HealthDisplay): void {
  write({ health_visible_json: json(d) });
}

/** Turns "readiness may hold progression" on or off (the rest of the display settings are kept). */
export function setReadinessHoldsProgression(on: boolean): void {
  setHealthDisplay({ ...getHealthPrefs().display, readinessHoldsProgression: on });
}

/** Whether low readiness may hold back progression in workouts (off unless the user opted in). */
export function readinessHoldsProgression(): boolean {
  try {
    return hasDb() && getHealthPrefs().display.readinessHoldsProgression;
  } catch {
    return false;
  }
}

export function setMeasurementKinds(list: CustomMeasurementKind[]): void {
  write({ measurement_kinds_json: json(list) });
}

export function setTimeFormat(v: ClockFormatPref): void {
  write({ time_format: v });
}

// The clock format is read by every time formatter; cache it per database and preferences write.
let cache: { db: Db; version: number; value: ClockFormatPref } | null = null;

export function savedTimeFormat(): ClockFormatPref {
  if (!hasDb()) return null;
  const d = db();
  const version = tableVersion('preferences');
  if (cache && cache.db === d && cache.version === version) return cache.value;
  const value = parseClockFormatPref(d.get<{ time_format: string | null }>('SELECT time_format FROM preferences WHERE id = ?', [ME])?.time_format ?? null);
  cache = { db: d, version, value };
  return value;
}

setClockFormatSource(savedTimeFormat);
