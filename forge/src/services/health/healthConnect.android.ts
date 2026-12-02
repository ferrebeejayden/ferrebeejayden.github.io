/**
 * Health Connect adapter over `react-native-health-connect` (v4+, ships its own Expo plugin).
 * The module is required lazily inside try/catch so the app builds and runs without it.
 * Requires a development build, Android 8+ (minSdk 26), the Health Connect app (built into
 * Android 14+) and the health permissions declared in the manifest.
 */
import { dayKey } from '@/core/dates';
import { summarizeSleepSamples, type SleepStage } from '@/core/health/sleep';

import { FORGE_CLIENT_PREFIX, type Batch, type DailyActivity, type DailyValue, type DateRange, type HealthProvider, type HealthScope, type InstantSample, type SleepSample, type WorkoutSample } from './types';

// Minimal structural types for the parts of the library we use (verified against v4.1 .d.ts).
interface HCMeta {
  id?: string;
  clientRecordId?: string;
}
interface HCRecord {
  metadata?: HCMeta;
  [k: string]: unknown;
}
type TimeRange = { operator: 'between'; startTime: string; endTime: string };
interface HealthConnectModule {
  getSdkStatus(providerPackageName?: string): Promise<number>;
  initialize(providerPackageName?: string): Promise<boolean>;
  requestPermission(p: { accessType: 'read' | 'write'; recordType: string }[]): Promise<{ accessType: string; recordType: string }[]>;
  readRecords(recordType: string, options: { timeRangeFilter: TimeRange; ascendingOrder?: boolean; pageSize?: number; pageToken?: string }): Promise<{ records: HCRecord[]; pageToken?: string }>;
  aggregateGroupByPeriod(request: {
    recordType: string;
    timeRangeFilter: TimeRange;
    timeRangeSlicer: { period: 'DAYS'; length: number };
  }): Promise<{ result: Record<string, unknown>; startTime: string; endTime: string }[]>;
  insertRecords(records: Record<string, unknown>[]): Promise<string[]>;
  openHealthConnectSettings(): void;
}

const SDK_AVAILABLE = 3;
const SDK_UPDATE_REQUIRED = 2;

let cached: HealthConnectModule | null | undefined;
function load(): HealthConnectModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('react-native-health-connect') as HealthConnectModule;
  } catch {
    cached = null;
  }
  return cached;
}

let initialized = false;
async function hc(): Promise<HealthConnectModule> {
  const m = load();
  if (!m) throw new Error('Health Connect module is not installed in this build.');
  if (!initialized) initialized = await m.initialize();
  if (!initialized) throw new Error('Health Connect could not be initialised.');
  return m;
}

const READ: Record<HealthScope, string[]> = {
  steps: ['Steps', 'Distance', 'ActiveCaloriesBurned', 'FloorsClimbed'],
  sleep: ['SleepSession'],
  weight: ['Weight'],
  body_fat: ['BodyFat'],
  workouts: ['ExerciseSession', 'HeartRate'],
  heart: ['RestingHeartRate', 'HeartRateVariabilityRmssd'],
  water: ['Hydration'],
};
const WRITE: Partial<Record<HealthScope, string[]>> = { weight: ['Weight'], workouts: ['ExerciseSession'], water: ['Hydration'] };

/** ExerciseType → Forge cardio key (strength sessions are Forge's own logs and are skipped). */
const FROM_HC: Record<number, string> = {
  56: 'running',
  57: 'treadmill',
  79: 'walking',
  8: 'cycling',
  9: 'stationary_bike',
  25: 'elliptical',
  53: 'rowing',
  54: 'rowing',
  73: 'swimming',
  74: 'swimming',
  37: 'hiking',
  36: 'hiit',
  68: 'stairmaster',
  69: 'stairmaster',
};
const SKIP_HC = new Set([70, 81]); // STRENGTH_TRAINING, WEIGHTLIFTING
const TO_HC: Record<string, number> = {
  running: 56,
  treadmill: 57,
  walking: 79,
  walking_pad: 79,
  incline_walk: 79,
  cycling: 8,
  stationary_bike: 9,
  elliptical: 25,
  rowing: 54,
  swimming: 74,
  hiking: 37,
  hiit: 36,
  stairmaster: 69,
  sports: 0,
  other: 0,
};

/** SleepStageType → stage. */
const STAGE: Record<number, SleepStage> = { 0: 'asleep', 1: 'awake', 2: 'asleep', 3: 'out_of_bed', 4: 'light', 5: 'deep', 6: 'rem' };

const range = (r: DateRange): TimeRange => ({ operator: 'between', startTime: new Date(r.start).toISOString(), endTime: new Date(r.end).toISOString() });
const ms = (iso: unknown) => new Date(String(iso)).getTime();
const mine = (r: HCRecord) => !!r.metadata?.clientRecordId?.startsWith(FORGE_CLIENT_PREFIX);
const num = (v: unknown, key?: string): number | null => {
  const x = key && v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
};

async function readAll(recordType: string, r: DateRange): Promise<HCRecord[]> {
  const m = await hc();
  const out: HCRecord[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 50; i++) {
    const res = await m.readRecords(recordType, { timeRangeFilter: range(r), ascendingOrder: true, pageSize: 1000, pageToken });
    out.push(...res.records);
    if (!res.pageToken) break;
    pageToken = res.pageToken;
  }
  return out;
}

/** Per-day aggregates (Health Connect dedupes overlapping apps/devices itself). */
async function perDay(recordType: string, r: DateRange, pick: (res: Record<string, unknown>) => number | null): Promise<Map<string, number>> {
  const m = await hc();
  const rows = await m.aggregateGroupByPeriod({ recordType, timeRangeFilter: range(r), timeRangeSlicer: { period: 'DAYS', length: 1 } });
  const out = new Map<string, number>();
  // startTime is a local date-time ("2026-12-01T00:00"), so its date part is the local day.
  for (const g of rows) {
    const v = pick(g.result);
    if (v != null) out.set(g.startTime.slice(0, 10), v);
  }
  return out;
}

function dailyMean(records: HCRecord[], field: string): DailyValue[] {
  const by = new Map<string, number[]>();
  for (const rec of records) {
    const v = num(rec[field]);
    if (v == null) continue;
    const d = dayKey(ms(rec.time));
    by.set(d, [...(by.get(d) ?? []), v]);
  }
  return [...by].map(([date, vs]) => ({ date, value: vs.reduce((a, b) => a + b, 0) / vs.length }));
}

async function instants(recordType: string, r: DateRange, value: (rec: HCRecord) => number | null): Promise<Batch<InstantSample>> {
  const recs = await readAll(recordType, r);
  const samples: InstantSample[] = [];
  for (const rec of recs) {
    const v = value(rec);
    if (v == null || !rec.metadata?.id) continue;
    samples.push({ id: rec.metadata.id, at: ms(rec.time), value: v, fromThisApp: mine(rec) });
  }
  return { samples };
}

const clientId = (localId: string) => ({ clientRecordId: `${FORGE_CLIENT_PREFIX}${localId}` });

export const healthConnect: HealthProvider = {
  id: 'health_connect',
  label: 'Health Connect',
  platform: 'android',
  async status() {
    const m = load();
    if (!m) return { available: false, reason: 'This build does not include the Health Connect module. It needs a development build.' };
    try {
      const s = await m.getSdkStatus();
      if (s === SDK_AVAILABLE) return { available: true };
      if (s === SDK_UPDATE_REQUIRED) return { available: false, reason: 'Update the Health Connect app from Google Play to continue.' };
      return { available: false, reason: 'Health Connect is not installed. Install it from Google Play (built in on Android 14+).' };
    } catch (e) {
      return { available: false, reason: e instanceof Error ? e.message : 'Health Connect could not be reached.' };
    }
  },
  async isAvailable() {
    return (await healthConnect.status()).available;
  },
  async requestPermissions(read, write = []) {
    const m = await hc();
    const perms = [
      ...read.flatMap((s) => READ[s].map((recordType) => ({ accessType: 'read' as const, recordType }))),
      ...write.flatMap((s) => (WRITE[s] ?? []).map((recordType) => ({ accessType: 'write' as const, recordType }))),
    ];
    const granted = await m.requestPermission(perms);
    return granted.length > 0;
  },
  async readActivity(r) {
    const [steps, dist, kcal, flights] = await Promise.all([
      perDay('Steps', r, (x) => num(x.COUNT_TOTAL)),
      perDay('Distance', r, (x) => num(x.DISTANCE, 'inMeters')),
      perDay('ActiveCaloriesBurned', r, (x) => num(x.ACTIVE_CALORIES_TOTAL, 'inKilocalories')),
      perDay('FloorsClimbed', r, (x) => num(x.FLOORS_CLIMBED_TOTAL)).catch(() => new Map<string, number>()),
    ]);
    const days = new Set([...steps.keys(), ...dist.keys(), ...kcal.keys(), ...flights.keys()]);
    return [...days].map((date): DailyActivity => ({ date, steps: steps.get(date), distanceM: dist.get(date), activeKcal: kcal.get(date), flights: flights.get(date) }));
  },
  async readRestingHr(r) {
    return dailyMean(await readAll('RestingHeartRate', r), 'beatsPerMinute');
  },
  async readHrv(r) {
    // Health Connect reports HRV as RMSSD; compared only against the user's own baseline.
    return dailyMean(await readAll('HeartRateVariabilityRmssd', r), 'heartRateVariabilityMillis');
  },
  async readSleep(r) {
    const recs = await readAll('SleepSession', { start: r.start - 12 * 3600000, end: r.end });
    const samples: SleepSample[] = [];
    for (const rec of recs) {
      const id = rec.metadata?.id;
      if (!id) continue;
      const start = ms(rec.startTime);
      const end = ms(rec.endTime);
      if (end < r.start) continue;
      const stages = Array.isArray(rec.stages) ? (rec.stages as { startTime: string; endTime: string; stage: number }[]) : [];
      const s = stages.length
        ? summarizeSleepSamples(
            stages.map((x) => ({ start: ms(x.startTime), end: ms(x.endTime), stage: STAGE[x.stage] ?? 'asleep' })),
            24 * 60,
          )[0]
        : null;
      samples.push({
        id,
        start,
        end,
        asleepMin: s ? s.asleepMin : Math.round((end - start) / 60000),
        deepMin: s?.deepMin ?? null,
        remMin: s?.remMin ?? null,
        lightMin: s?.lightMin ?? null,
        awakeMin: s?.awakeMin ?? null,
        fromThisApp: mine(rec),
      });
    }
    return { samples };
  },
  readWeight: (r) => instants('Weight', r, (rec) => num(rec.weight, 'inKilograms')),
  readBodyFat: (r) => instants('BodyFat', r, (rec) => num(rec.percentage)),
  async readWorkouts(r) {
    const recs = await readAll('ExerciseSession', r);
    const samples: WorkoutSample[] = [];
    for (const rec of recs) {
      const type = num(rec.exerciseType) ?? 0;
      if (SKIP_HC.has(type) || !rec.metadata?.id) continue;
      samples.push({ id: rec.metadata.id, activity: FROM_HC[type] ?? 'other', start: ms(rec.startTime), end: ms(rec.endTime), fromThisApp: mine(rec) });
    }
    return { samples };
  },
  async writeWeight(kg, at, localId) {
    await (await hc()).insertRecords([{ recordType: 'Weight', weight: { value: kg, unit: 'kilograms' }, time: new Date(at).toISOString(), metadata: clientId(localId) }]);
    return true;
  },
  async writeWorkout(w, localId) {
    await (
      await hc()
    ).insertRecords([
      { recordType: 'ExerciseSession', exerciseType: TO_HC[w.activity] ?? 0, startTime: new Date(w.start).toISOString(), endTime: new Date(w.end).toISOString(), title: 'Forge cardio', metadata: clientId(localId) },
    ]);
    return true;
  },
  async writeWater(ml, at, localId) {
    await (
      await hc()
    ).insertRecords([{ recordType: 'Hydration', volume: { value: ml, unit: 'milliliters' }, startTime: new Date(at).toISOString(), endTime: new Date(at + 60000).toISOString(), metadata: clientId(localId) }]);
    return true;
  },
  openSettings() {
    load()?.openHealthConnectSettings();
  },
};
