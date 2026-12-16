/**
 * Saves data read from an Apple Health export file (core/health/appleExport, HH-16).
 *
 * Everything is stored with source 'apple_health' (labelled "Apple Health") and is safe to repeat:
 *  - entries you made in Forge are never changed; when a day has both, source priority decides
 *    which value is used (manual first by default);
 *  - importing the same or a newer export never duplicates: samples are keyed by a stable id, and
 *    daily steps by (day, source);
 *  - anything you deleted stays deleted;
 *  - a weigh-in within 10 minutes and 0.05 kg of one already in Forge (any source) is the same
 *    weigh-in and is skipped;
 *  - a day's imported steps are only raised, never lowered (a newer export covers whole days that
 *    an older one cut off), and resting heart rate only fills days that have none from Apple Health.
 *
 * `previewAppleExport` runs the same work inside a transaction that is rolled back, so its counts
 * are exactly what an import would do.
 */
import type { AppleExportData } from '@/core/health/appleExport';
import { isMobilityActivity } from '@/core/health/mobility';
import { looksLikeNap, sleepDateFor } from '@/core/health/sleep';
import { speedKmh } from '@/core/health/cardio';
import { dayKey } from '@/core/dates';
import { batch, emit } from '@/db/bus';

import { db } from '../../driver';
import { ALIVE } from '../../helpers';
import { upsertActivityDay, type UpsertOutcome } from './activity';
import { estimateKcalFor } from './cardio';
import { upsertImported, type ImportOutcome } from './imports';

export const APPLE_SOURCE = 'apple_health';

export type AppleImportSection = 'steps' | 'restingHr' | 'weight' | 'sleep' | 'workouts';
export const APPLE_IMPORT_SECTIONS: readonly AppleImportSection[] = ['steps', 'restingHr', 'weight', 'sleep', 'workouts'];

export interface AppleImportCounts {
  added: number;
  updated: number;
  /** Already in Forge (same or newer), deleted by you, or the same weigh-in as one in Forge. */
  skipped: number;
}

export interface AppleImportResult {
  sections: Record<AppleImportSection, AppleImportCounts>;
  added: number;
  updated: number;
  skipped: number;
}

export interface AppleImportOptions {
  /** Import workouts as cardio (yoga and stretching go to Mobility). Default true. */
  workouts?: boolean;
}

const TABLES = ['activity_days', 'sleep_records', 'body_measurements', 'cardio_sessions'];

function tally(c: AppleImportCounts, o: ImportOutcome | UpsertOutcome | 'skipped') {
  if (o === 'inserted') c.added++;
  else if (o === 'updated') c.updated++;
  else c.skipped++;
}

/** Same weigh-in already in Forge (any source, including the iPhone app's own sync). */
function sameWeighIn(at: number, kg: number): boolean {
  return !!db().get(`SELECT 1 FROM body_measurements WHERE ${ALIVE} AND kind = 'weight' AND ABS(measured_at - ?) <= 600000 AND ABS(value - ?) <= 0.05 LIMIT 1`, [at, kg]);
}

function knownId(table: string, sourceId: string): boolean {
  return !!db().get(`SELECT 1 FROM ${table} WHERE source = ? AND source_id = ? LIMIT 1`, [APPLE_SOURCE, sourceId]);
}

function run(data: AppleExportData, opts: AppleImportOptions): AppleImportResult {
  const sections = Object.fromEntries(APPLE_IMPORT_SECTIONS.map((s) => [s, { added: 0, updated: 0, skipped: 0 }])) as Record<AppleImportSection, AppleImportCounts>;
  const day = (date: string) =>
    db().get<{ steps: number | null; resting_hr: number | null; deleted_at: number | null }>('SELECT steps, resting_hr, deleted_at FROM activity_days WHERE date = ? AND source = ?', [date, APPLE_SOURCE]);

  // A day's value is "added" when Forge had none from Apple Health for it, "updated" when raised.
  const daily = (section: AppleImportCounts, date: string, metric: 'steps' | 'resting_hr', value: number, replace: (cur: number) => boolean) => {
    const cur = day(date);
    if (cur && (cur.deleted_at != null || (cur[metric] != null && !replace(cur[metric]!)))) return void section.skipped++;
    const o = upsertActivityDay(date, APPLE_SOURCE, { [metric]: value }, { emit: false });
    tally(section, o === 'updated' && cur?.[metric] == null ? 'inserted' : o);
  };
  for (const d of data.steps) daily(sections.steps, d.date, 'steps', d.steps, (cur) => d.steps > cur);
  for (const d of data.restingHr) daily(sections.restingHr, d.date, 'resting_hr', d.bpm, () => false);

  for (const w of data.weights) {
    const kg = Math.round(w.kg * 100) / 100;
    if (!knownId('body_measurements', w.id) && sameWeighIn(w.at, kg)) {
      sections.weight.skipped++;
      continue;
    }
    tally(sections.weight, upsertImported('body_measurements', APPLE_SOURCE, w.id, { kind: 'weight', value: kg, date: dayKey(w.at), measured_at: w.at, side: 'both' }));
  }

  for (const s of data.sleep) {
    tally(
      sections.sleep,
      upsertImported(
        'sleep_records',
        APPLE_SOURCE,
        s.id,
        {
          date: sleepDateFor(s.end),
          bed_at: s.start,
          wake_at: s.end,
          duration_min: Math.round(s.asleepMin || s.inBedMin || (s.end - s.start) / 60000),
          deep_min: s.deepMin,
          rem_min: s.remMin,
          light_min: s.lightMin,
          awake_min: s.awakeMin,
        },
        { is_nap: looksLikeNap(s.start, s.end) ? 1 : 0 },
      ),
    );
  }

  if (opts.workouts !== false) {
    for (const w of data.workouts) {
      const mobility = isMobilityActivity(w.activity);
      const provided = w.kcal != null && w.kcal > 0;
      // Mobility sessions carry no calories (they aren't counted as cardio or energy).
      const kcal = mobility ? null : provided ? w.kcal : estimateKcalFor({ activity: w.activity, durationSec: w.durationSec, distanceM: w.distanceM, startedAt: w.start }).kcal;
      tally(
        sections.workouts,
        upsertImported('cardio_sessions', APPLE_SOURCE, w.id, {
          activity: w.activity,
          date: dayKey(w.start),
          started_at: w.start,
          duration_sec: w.durationSec,
          distance_m: w.distanceM,
          avg_speed_kmh: mobility ? null : speedKmh(w.distanceM, w.durationSec),
          avg_hr: w.avgHr,
          max_hr: w.maxHr,
          kcal,
          kcal_estimated: mobility || provided ? 0 : 1,
        }),
      );
    }
  }

  const all = Object.values(sections);
  return { sections, added: all.reduce((a, c) => a + c.added, 0), updated: all.reduce((a, c) => a + c.updated, 0), skipped: all.reduce((a, c) => a + c.skipped, 0) };
}

/** Imports the data. Returns what was added, updated and skipped per section. */
export function applyAppleExport(data: AppleExportData, opts: AppleImportOptions = {}): AppleImportResult {
  const r = db().tx(() => run(data, opts));
  batch(() => emit(TABLES));
  return r;
}

class DryRun extends Error {}

/** What `applyAppleExport` would do, without changing anything. */
export function previewAppleExport(data: AppleExportData, opts: AppleImportOptions = {}): AppleImportResult {
  let out: AppleImportResult | null = null;
  try {
    db().tx(() => {
      out = run(data, opts);
      throw new DryRun();
    });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return out!;
}

/** How many entries are labelled Apple Health (file imports and, on iPhone, synced ones). */
export function appleHealthEntryCount(): number {
  return TABLES.reduce((n, t) => n + (db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE ${ALIVE} AND source = ?`, [APPLE_SOURCE])?.n ?? 0), 0);
}
