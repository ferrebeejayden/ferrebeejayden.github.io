/**
 * Imports platform health data into the local database.
 *  - Idempotent: samples are keyed by (source, source_id) and daily aggregates by (date, source),
 *    so repeat syncs never duplicate rows.
 *  - Respects deletes: a row the user deleted in Forge is never re-imported; samples the source
 *    reports as deleted are soft-deleted here.
 *  - Dedupes against manual entries: samples Forge wrote itself are skipped, weigh-ins that echo
 *    a manual entry are skipped, and overlapping sleep/cardio is resolved by source priority when read.
 * Nothing here talks to a network; data stays on the device.
 */
import { looksLikeNap, sleepDateFor } from '@/core/health/sleep';
import { speedKmh } from '@/core/health/cardio';
import { addDays, dayKey, startOfDayMs, type DayKey } from '@/core/dates';
import { batch, emit } from '@/db/bus';
import { db } from '@/db/driver';
import { ALIVE, kvGet, kvSet, now } from '@/db/helpers';
import { removeImported, upsertActivityDay, upsertImported, estimateKcalFor, type ImportOutcome, type UpsertOutcome } from '@/db/repos/health';

import { READ_SCOPES, type DateRange, type HealthProvider, type HealthScope, type HealthSourceId } from './types';

export type SyncSection = 'activity' | 'heart' | 'sleep' | 'weight' | 'body_fat' | 'workouts';

export interface SyncCounts {
  inserted: number;
  updated: number;
  unchanged: number;
  /** Skipped: deleted locally, written by Forge, or an echo of a manual entry. */
  skipped: number;
  /** Soft-deleted because the source deleted them. */
  deleted: number;
}

export interface SyncResult {
  provider: HealthSourceId;
  at: number;
  from: DayKey;
  to: DayKey;
  counts: Record<SyncSection, SyncCounts>;
  errors: string[];
}

export interface ConnectionState {
  enabled: boolean;
  read: HealthScope[];
  write: HealthScope[];
  connectedAt: number | null;
  lastSyncAt: number | null;
  lastResult: SyncResult | null;
}

export const connectionKey = (id: HealthSourceId) => `health:conn:${id}`;
const DEFAULT_CONN: ConnectionState = { enabled: false, read: READ_SCOPES, write: [], connectedAt: null, lastSyncAt: null, lastResult: null };

export function getConnection(id: HealthSourceId): ConnectionState {
  return { ...DEFAULT_CONN, ...kvGet<Partial<ConnectionState>>(connectionKey(id), {}) };
}

export function setConnection(id: HealthSourceId, patch: Partial<ConnectionState>): ConnectionState {
  const next = { ...getConnection(id), ...patch };
  kvSet(connectionKey(id), next);
  return next;
}

const zero = (): SyncCounts => ({ inserted: 0, updated: 0, unchanged: 0, skipped: 0, deleted: 0 });

function tally(c: SyncCounts, o: ImportOutcome | UpsertOutcome | 'skipped') {
  if (o === 'inserted') c.inserted++;
  else if (o === 'updated') c.updated++;
  else if (o === 'unchanged') c.unchanged++;
  else c.skipped++;
}

/**
 * A weigh-in / body-fat reading that matches one entered in Forge (by hand, with the assistant or
 * from a file, including an Apple Health export file, whose ids start with "ahx:") within 10
 * minutes is an echo of it, not a new reading.
 */
function echoesManual(kind: 'weight' | 'body_fat', at: number, value: number): boolean {
  const tol = kind === 'weight' ? 0.05 : 0.2;
  return !!db().get(
    `SELECT 1 FROM body_measurements WHERE ${ALIVE} AND (source IN ('manual', 'assistant', 'file') OR (source = 'apple_health' AND source_id LIKE 'ahx:%')) AND kind = ? AND ABS(measured_at - ?) <= 600000 AND ABS(value - ?) <= ? LIMIT 1`,
    [kind, at, value, tol],
  );
}

function alreadyImported(source: string, sourceId: string): boolean {
  return !!db().get('SELECT 1 FROM body_measurements WHERE source = ? AND source_id = ? LIMIT 1', [source, sourceId]);
}

const running = new Map<HealthSourceId, Promise<SyncResult>>();

/**
 * Syncs one provider. Re-reads at least the last 7 days on every run so late-arriving device data
 * is picked up; the first sync reads `days` (default 30).
 */
export function syncProvider(p: HealthProvider, opts: { days?: number; nowMs?: number; scopes?: HealthScope[] } = {}): Promise<SyncResult> {
  const inflight = running.get(p.id);
  if (inflight) return inflight;
  const job = run(p, opts).finally(() => running.delete(p.id));
  running.set(p.id, job);
  return job;
}

async function run(p: HealthProvider, opts: { days?: number; nowMs?: number; scopes?: HealthScope[] }): Promise<SyncResult> {
  const t = opts.nowMs ?? now();
  const conn = getConnection(p.id);
  const scopes = new Set(opts.scopes ?? conn.read);
  const to = dayKey(t);
  const lookback = opts.days ?? (conn.lastSyncAt ? Math.max(7, Math.ceil((t - conn.lastSyncAt) / 86400000) + 2) : 30);
  const from = addDays(to, -(Math.min(lookback, 365) - 1));
  const range: DateRange = { start: startOfDayMs(from), end: t };
  const counts = Object.fromEntries((['activity', 'heart', 'sleep', 'weight', 'body_fat', 'workouts'] as SyncSection[]).map((s) => [s, zero()])) as Record<SyncSection, SyncCounts>;
  const errors: string[] = [];
  const result: SyncResult = { provider: p.id, at: t, from, to, counts, errors };

  if (!(await p.isAvailable())) {
    errors.push(`${p.label} is not available on this device.`);
    return result;
  }

  const section = async (name: SyncSection, scope: HealthScope, fn: () => Promise<void>) => {
    if (!scopes.has(scope)) return;
    try {
      await fn();
    } catch (e) {
      errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  await section('activity', 'steps', async () => {
    const days = await p.readActivity(range);
    db().tx(() => {
      for (const d of days) tally(counts.activity, upsertActivityDay(d.date, p.id, { steps: round(d.steps), distance_m: d.distanceM, active_kcal: d.activeKcal, flights: round(d.flights) }, { emit: false }));
    });
  });

  await section('heart', 'heart', async () => {
    const [rhr, hrv] = await Promise.all([p.readRestingHr(range), p.readHrv(range)]);
    db().tx(() => {
      for (const d of rhr) tally(counts.heart, upsertActivityDay(d.date, p.id, { resting_hr: Math.round(d.value * 10) / 10 }, { emit: false }));
      for (const d of hrv) tally(counts.heart, upsertActivityDay(d.date, p.id, { hrv_ms: Math.round(d.value * 10) / 10 }, { emit: false }));
    });
  });

  await section('sleep', 'sleep', async () => {
    const b = await p.readSleep(range);
    db().tx(() => {
      for (const s of b.samples) {
        if (s.fromThisApp || s.end <= s.start) {
          counts.sleep.skipped++;
          continue;
        }
        tally(
          counts.sleep,
          upsertImported(
            'sleep_records',
            p.id,
            s.id,
            {
              date: sleepDateFor(s.end),
              bed_at: s.start,
              wake_at: s.end,
              duration_min: Math.round(s.asleepMin > 0 ? s.asleepMin : (s.end - s.start) / 60000),
              deep_min: s.deepMin ?? null,
              rem_min: s.remMin ?? null,
              light_min: s.lightMin ?? null,
              awake_min: s.awakeMin ?? null,
            },
            { is_nap: looksLikeNap(s.start, s.end) ? 1 : 0 },
          ),
        );
      }
      counts.sleep.deleted += removeImported('sleep_records', p.id, b.deletedIds ?? []);
    });
  });

  for (const kind of ['weight', 'body_fat'] as const) {
    await section(kind, kind, async () => {
      const b = await (kind === 'weight' ? p.readWeight(range) : p.readBodyFat(range));
      db().tx(() => {
        for (const s of b.samples) {
          const valid = kind === 'weight' ? s.value > 20 && s.value < 400 : s.value > 2 && s.value < 70;
          if (s.fromThisApp || !valid || (!alreadyImported(p.id, s.id) && echoesManual(kind, s.at, s.value))) {
            counts[kind].skipped++;
            continue;
          }
          tally(counts[kind], upsertImported('body_measurements', p.id, s.id, { kind, value: s.value, date: dayKey(s.at), measured_at: s.at, side: 'both' }));
        }
        counts[kind].deleted += removeImported('body_measurements', p.id, b.deletedIds ?? []);
      });
    });
  }

  await section('workouts', 'workouts', async () => {
    const b = await p.readWorkouts(range);
    db().tx(() => {
      for (const w of b.samples) {
        const durationSec = Math.round((w.end - w.start) / 1000);
        if (w.fromThisApp || durationSec <= 0) {
          counts.workouts.skipped++;
          continue;
        }
        const provided = w.kcal != null && w.kcal > 0;
        tally(
          counts.workouts,
          upsertImported('cardio_sessions', p.id, w.id, {
            activity: w.activity,
            date: dayKey(w.start),
            started_at: w.start,
            duration_sec: durationSec,
            distance_m: w.distanceM ?? null,
            avg_speed_kmh: speedKmh(w.distanceM, durationSec),
            avg_hr: w.avgHr ?? null,
            max_hr: w.maxHr ?? null,
            kcal: provided ? Math.round(w.kcal!) : estimateKcalFor({ activity: w.activity, durationSec, distanceM: w.distanceM, startedAt: w.start }).kcal,
            kcal_estimated: provided ? 0 : 1,
          }),
        );
      }
      counts.workouts.deleted += removeImported('cardio_sessions', p.id, b.deletedIds ?? []);
    });
  });

  batch(() => emit(['activity_days', 'sleep_records', 'body_measurements', 'cardio_sessions']));
  setConnection(p.id, { lastSyncAt: t, lastResult: result });
  return result;
}

const round = (v: number | null | undefined) => (v == null ? v : Math.round(v));

/** Totals across sections for a one-line summary. */
export function summarize(r: SyncResult): { added: number; updated: number; skipped: number; deleted: number } {
  const c = Object.values(r.counts);
  return { added: c.reduce((a, x) => a + x.inserted, 0), updated: c.reduce((a, x) => a + x.updated, 0), skipped: c.reduce((a, x) => a + x.skipped, 0), deleted: c.reduce((a, x) => a + x.deleted, 0) };
}

/**
 * Removes everything imported from a source. Rows are hard-deleted with tombstones (so cloud sync
 * still propagates the removal) rather than soft-deleted — otherwise "respect deletes" would block
 * the data from ever being imported again if the user reconnects later.
 */
export function removeImportedData(source: HealthSourceId): number {
  const t = now();
  let n = 0;
  db().tx(() => {
    for (const table of ['activity_days', 'sleep_records', 'body_measurements', 'cardio_sessions']) {
      db().run(`INSERT OR REPLACE INTO tombstones (table_name, row_id, deleted_at) SELECT ?, id, ? FROM ${table} WHERE source = ?`, [table, t, source]);
      n += db().run(`DELETE FROM ${table} WHERE source = ?`, [source]).changes;
    }
  });
  batch(() => emit(['activity_days', 'sleep_records', 'body_measurements', 'cardio_sessions']));
  return n;
}
