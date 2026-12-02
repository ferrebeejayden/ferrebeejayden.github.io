/**
 * Apple Health (HealthKit) adapter over `@kingstinct/react-native-healthkit` (v16+, Nitro).
 * The module is required lazily inside try/catch, so the app bundles and runs without it
 * (Metro treats the require as optional) and the provider simply reports "not available".
 * Requires the HealthKit entitlement, usage strings, a development build and a physical iPhone.
 */
import { dayKey, startOfDayMs } from '@/core/dates';
import { summarizeSleepSamples, type SleepStage, type StageSample } from '@/core/health/sleep';

import { FORGE_SAMPLE_KEY, type Batch, type DailyActivity, type DailyValue, type DateRange, type HealthProvider, type HealthScope, type InstantSample, type SleepSample, type WorkoutSample } from './types';

// Minimal structural types for the parts of the library we use (verified against v16.2 .d.ts).
interface HKQuantity {
  quantity: number;
  unit: string;
}
interface HKStats {
  sumQuantity?: HKQuantity;
  averageQuantity?: HKQuantity;
  maximumQuantity?: HKQuantity;
  startDate?: Date;
}
interface HKSample {
  uuid: string;
  startDate: Date;
  endDate: Date;
  metadata?: Record<string, unknown>;
}
interface HKQuantitySample extends HKSample {
  quantity: number;
  unit: string;
}
interface HKCategorySample extends HKSample {
  value: number;
}
interface HKWorkout extends HKSample {
  workoutActivityType: number;
  duration: HKQuantity;
  totalDistance?: HKQuantity;
  totalEnergyBurned?: HKQuantity;
  getStatistic?(quantityType: string, unitOverride?: string): Promise<HKStats | undefined>;
}
interface HKFilter {
  date?: { startDate?: Date; endDate?: Date };
}
interface HealthKitModule {
  isHealthDataAvailableAsync(): Promise<boolean>;
  requestAuthorization(toRequest: { toRead?: readonly string[]; toShare?: readonly string[] }): Promise<boolean>;
  queryStatisticsCollectionForQuantity(identifier: string, statistics: readonly string[], anchorDate: Date, interval: { day?: number }, options?: { filter?: HKFilter; unit?: string }): Promise<readonly HKStats[]>;
  queryQuantitySamples(identifier: string, options: { filter?: HKFilter; limit: number; ascending?: boolean; unit?: string }): Promise<readonly HKQuantitySample[]>;
  queryCategorySamples(identifier: string, options: { filter?: HKFilter; limit: number; ascending?: boolean }): Promise<readonly HKCategorySample[]>;
  queryWorkoutSamples(options: { filter?: HKFilter; limit: number; ascending?: boolean }): Promise<readonly HKWorkout[]>;
  saveQuantitySample(identifier: string, unit: string, value: number, start: Date, end: Date, metadata?: Record<string, unknown>): Promise<unknown>;
  saveWorkoutSample(activityType: number, quantities: readonly unknown[], start: Date, end: Date, totals?: { distance?: number; energyBurned?: number }, metadata?: Record<string, unknown>): Promise<unknown>;
}

let cached: HealthKitModule | null | undefined;
function hk(): HealthKitModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require('@kingstinct/react-native-healthkit') as { default?: HealthKitModule } & HealthKitModule;
    cached = typeof m.isHealthDataAvailableAsync === 'function' ? m : (m.default ?? null);
  } catch {
    cached = null;
  }
  return cached;
}

const Q = (s: string) => `HKQuantityTypeIdentifier${s}`;
const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const WORKOUT = 'HKWorkoutTypeIdentifier';

const READ: Record<HealthScope, string[]> = {
  steps: [Q('StepCount'), Q('DistanceWalkingRunning'), Q('ActiveEnergyBurned'), Q('FlightsClimbed')],
  sleep: [SLEEP],
  weight: [Q('BodyMass')],
  body_fat: [Q('BodyFatPercentage')],
  workouts: [WORKOUT, Q('HeartRate')],
  heart: [Q('RestingHeartRate'), Q('HeartRateVariabilitySDNN')],
  water: [Q('DietaryWater')],
};
const WRITE: Partial<Record<HealthScope, string[]>> = {
  weight: [Q('BodyMass')],
  workouts: [WORKOUT, Q('ActiveEnergyBurned'), Q('DistanceWalkingRunning')],
  water: [Q('DietaryWater')],
};

/** HKWorkoutActivityType raw values → Forge cardio keys (strength types are Forge's own logs). */
const FROM_HK: Record<number, string> = { 37: 'running', 52: 'walking', 13: 'cycling', 16: 'elliptical', 35: 'rowing', 46: 'swimming', 24: 'hiking', 63: 'hiit', 44: 'stairmaster', 68: 'stairmaster' };
const SKIP_HK = new Set([20, 50]); // functional / traditional strength training
const TO_HK: Record<string, number> = {
  running: 37,
  treadmill: 37,
  walking: 52,
  walking_pad: 52,
  incline_walk: 52,
  cycling: 13,
  stationary_bike: 13,
  elliptical: 16,
  rowing: 35,
  swimming: 46,
  hiking: 24,
  hiit: 63,
  stairmaster: 44,
};

/** HKCategoryValueSleepAnalysis → stage. */
const STAGE: Record<number, SleepStage> = { 0: 'in_bed', 1: 'asleep', 2: 'awake', 3: 'light', 4: 'deep', 5: 'rem' };

const filter = (r: DateRange): HKFilter => ({ date: { startDate: new Date(r.start), endDate: new Date(r.end) } });
const mine = (s: { metadata?: Record<string, unknown> }) => s.metadata?.[FORGE_SAMPLE_KEY] != null;
const toMeters = (q?: HKQuantity) => (!q ? null : q.unit === 'km' ? q.quantity * 1000 : q.unit === 'mi' ? q.quantity * 1609.344 : q.unit === 'm' ? q.quantity : null);
const toKcal = (q?: HKQuantity) => (!q ? null : q.unit === 'kcal' || q.unit === 'Cal' ? q.quantity : q.unit === 'kJ' ? q.quantity / 4.184 : null);

function required(): HealthKitModule {
  const m = hk();
  if (!m) throw new Error('Apple Health module is not installed in this build.');
  return m;
}

async function daily(identifier: string, stat: 'cumulativeSum' | 'discreteAverage', unit: string, r: DateRange): Promise<Map<string, number>> {
  const rows = await required().queryStatisticsCollectionForQuantity(identifier, [stat], new Date(startOfDayMs(dayKey(r.start))), { day: 1 }, { filter: filter(r), unit });
  const out = new Map<string, number>();
  for (const s of rows) {
    const q = stat === 'cumulativeSum' ? s.sumQuantity : s.averageQuantity;
    if (s.startDate && q && Number.isFinite(q.quantity)) out.set(dayKey(new Date(s.startDate).getTime()), q.quantity);
  }
  return out;
}

async function instants(identifier: string, unit: string, r: DateRange, scale = (v: number) => v): Promise<Batch<InstantSample>> {
  const rows = await required().queryQuantitySamples(identifier, { filter: filter(r), limit: 0, ascending: true, unit });
  return { samples: rows.map((s) => ({ id: s.uuid, at: new Date(s.startDate).getTime(), value: scale(s.quantity), fromThisApp: mine(s) })) };
}

export const appleHealth: HealthProvider = {
  id: 'apple_health',
  label: 'Apple Health',
  platform: 'ios',
  async status() {
    const m = hk();
    if (!m) return { available: false, reason: 'This build does not include the Apple Health module. It needs a development build with HealthKit enabled.' };
    try {
      return (await m.isHealthDataAvailableAsync()) ? { available: true } : { available: false, reason: 'Health data is not available on this device (e.g. iPad or simulator without Health).' };
    } catch (e) {
      return { available: false, reason: e instanceof Error ? e.message : 'Apple Health could not be reached.' };
    }
  },
  async isAvailable() {
    return (await appleHealth.status()).available;
  },
  async requestPermissions(read, write = []) {
    const toRead = [...new Set(read.flatMap((s) => READ[s]))];
    const toShare = [...new Set(write.flatMap((s) => WRITE[s] ?? []))];
    return required().requestAuthorization({ toRead, toShare });
  },
  async readActivity(r) {
    const [steps, dist, kcal, flights] = await Promise.all([
      daily(Q('StepCount'), 'cumulativeSum', 'count', r),
      daily(Q('DistanceWalkingRunning'), 'cumulativeSum', 'm', r),
      daily(Q('ActiveEnergyBurned'), 'cumulativeSum', 'kcal', r),
      daily(Q('FlightsClimbed'), 'cumulativeSum', 'count', r).catch(() => new Map<string, number>()),
    ]);
    const days = new Set([...steps.keys(), ...dist.keys(), ...kcal.keys(), ...flights.keys()]);
    return [...days].map((date): DailyActivity => ({ date, steps: steps.get(date), distanceM: dist.get(date), activeKcal: kcal.get(date), flights: flights.get(date) }));
  },
  async readRestingHr(r) {
    return [...(await daily(Q('RestingHeartRate'), 'discreteAverage', 'count/min', r))].map(([date, value]): DailyValue => ({ date, value }));
  },
  async readHrv(r) {
    // Apple reports HRV as SDNN; compared only against the user's own Apple Health baseline.
    return [...(await daily(Q('HeartRateVariabilitySDNN'), 'discreteAverage', 'ms', r))].map(([date, value]): DailyValue => ({ date, value }));
  },
  async readSleep(r) {
    // Widen the window so a night that started the evening before `start` is complete.
    const wide = { start: r.start - 12 * 3600000, end: r.end };
    const rows = await required().queryCategorySamples(SLEEP, { filter: filter(wide), limit: 0, ascending: true });
    const stages: StageSample[] = rows.filter((s) => !mine(s) && STAGE[s.value]).map((s) => ({ start: new Date(s.startDate).getTime(), end: new Date(s.endDate).getTime(), stage: STAGE[s.value] }));
    const sessions = summarizeSleepSamples(stages).filter((s) => s.end >= r.start);
    // Stable ids: the longest session per wake date is "sleep:<date>", others add their start time.
    const byDate = new Map<string, typeof sessions>();
    for (const s of sessions) byDate.set(dayKey(s.end), [...(byDate.get(dayKey(s.end)) ?? []), s]);
    const samples: SleepSample[] = [];
    for (const [date, list] of byDate) {
      const main = list.reduce((a, b) => (b.asleepMin > a.asleepMin ? b : a));
      for (const s of list) {
        const d = new Date(s.start);
        const id = s === main ? `sleep:${date}` : `sleep:${date}:${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
        samples.push({ id, start: s.start, end: s.end, asleepMin: s.asleepMin || s.inBedMin, deepMin: s.deepMin, remMin: s.remMin, lightMin: s.lightMin, awakeMin: s.awakeMin });
      }
    }
    return { samples };
  },
  readWeight: (r) => instants(Q('BodyMass'), 'kg', r),
  // HealthKit percent values are fractions (0.18 = 18 %).
  readBodyFat: (r) => instants(Q('BodyFatPercentage'), '%', r, (v) => (v <= 1 ? v * 100 : v)),
  async readWorkouts(r) {
    const rows = await required().queryWorkoutSamples({ filter: filter(r), limit: 0, ascending: true });
    const samples: WorkoutSample[] = [];
    for (const w of rows) {
      if (SKIP_HK.has(w.workoutActivityType)) continue;
      let avgHr: number | null = null;
      let maxHr: number | null = null;
      try {
        const hr = await w.getStatistic?.(Q('HeartRate'), 'count/min');
        avgHr = hr?.averageQuantity?.quantity ?? null;
        maxHr = hr?.maximumQuantity?.quantity ?? null;
      } catch {
        // heart-rate permission not granted — fine
      }
      samples.push({
        id: w.uuid,
        activity: FROM_HK[w.workoutActivityType] ?? 'other',
        start: new Date(w.startDate).getTime(),
        end: new Date(w.endDate).getTime(),
        distanceM: toMeters(w.totalDistance),
        kcal: toKcal(w.totalEnergyBurned),
        avgHr: avgHr == null ? null : Math.round(avgHr),
        maxHr: maxHr == null ? null : Math.round(maxHr),
        fromThisApp: mine(w),
      });
    }
    return { samples };
  },
  async writeWeight(kg, at, localId) {
    await required().saveQuantitySample(Q('BodyMass'), 'kg', kg, new Date(at), new Date(at), { [FORGE_SAMPLE_KEY]: localId });
    return true;
  },
  async writeWorkout(w, localId) {
    await required().saveWorkoutSample(TO_HK[w.activity] ?? 3000, [], new Date(w.start), new Date(w.end), { distance: w.distanceM ?? undefined, energyBurned: w.kcal ?? undefined }, { [FORGE_SAMPLE_KEY]: localId });
    return true;
  },
  async writeWater(ml, at, localId) {
    await required().saveQuantitySample(Q('DietaryWater'), 'mL', ml, new Date(at), new Date(at), { [FORGE_SAMPLE_KEY]: localId });
    return true;
  },
};
