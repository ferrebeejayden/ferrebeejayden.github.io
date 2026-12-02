/**
 * Native health-platform abstraction. Implementations (Apple Health, Health Connect) live in
 * platform files and load their native module lazily, so web, Expo Go and tests never touch it.
 * Health data read through a provider is stored on this device only — it is never uploaded.
 */
import type { DayKey } from '@/core/dates';

export type HealthSourceId = 'apple_health' | 'health_connect';

/** Permission groups requested from the platform (each maps to one or more native types). */
export type HealthScope = 'steps' | 'sleep' | 'weight' | 'body_fat' | 'workouts' | 'heart' | 'water';

export const READ_SCOPES: HealthScope[] = ['steps', 'sleep', 'weight', 'body_fat', 'workouts', 'heart'];
export const WRITE_SCOPES: HealthScope[] = ['weight', 'workouts', 'water'];

export const SCOPE_LABELS: Record<HealthScope, { label: string; why: string }> = {
  steps: { label: 'Steps & activity', why: 'Daily steps, distance, flights and active energy for your activity charts.' },
  sleep: { label: 'Sleep', why: 'Sleep duration and stages for sleep trends and readiness.' },
  weight: { label: 'Weight', why: 'Weigh-ins for your trend weight and nutrition check-ins.' },
  body_fat: { label: 'Body fat', why: 'Body-fat readings from smart scales.' },
  workouts: { label: 'Workouts', why: 'Cardio sessions recorded by your watch or other apps.' },
  heart: { label: 'Resting HR & HRV', why: 'Compared with your own baseline in the readiness estimate.' },
  water: { label: 'Water', why: 'Writes the water you log in Forge (optional).' },
};

/** Epoch-ms window, inclusive start, exclusive end. */
export interface DateRange {
  start: number;
  end: number;
}

export interface DailyActivity {
  date: DayKey;
  steps?: number | null;
  distanceM?: number | null;
  activeKcal?: number | null;
  flights?: number | null;
}

export interface DailyValue {
  date: DayKey;
  value: number;
}

export interface SleepSample {
  /** Stable id for idempotent re-import. */
  id: string;
  start: number;
  end: number;
  asleepMin: number;
  deepMin?: number | null;
  remMin?: number | null;
  lightMin?: number | null;
  awakeMin?: number | null;
  /** Written by Forge itself (skip to avoid echo duplicates). */
  fromThisApp?: boolean;
}

export interface InstantSample {
  id: string;
  at: number;
  value: number;
  fromThisApp?: boolean;
}

export interface WorkoutSample {
  id: string;
  /** Forge cardio activity key (see CARDIO_METS). */
  activity: string;
  start: number;
  end: number;
  distanceM?: number | null;
  kcal?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  fromThisApp?: boolean;
}

export interface Batch<T> {
  samples: T[];
  /** Ids the source reports as deleted since they were imported. */
  deletedIds?: string[];
}

export interface ProviderStatus {
  available: boolean;
  /** Why it isn't available (missing native module, unsupported device, app not installed…). */
  reason?: string;
}

export interface HealthProvider {
  id: HealthSourceId;
  label: string;
  platform: 'ios' | 'android';
  status(): Promise<ProviderStatus>;
  isAvailable(): Promise<boolean>;
  /** Shows the platform permission sheet. Resolves true when the request completed. */
  requestPermissions(read: HealthScope[], write?: HealthScope[]): Promise<boolean>;
  readActivity(range: DateRange): Promise<DailyActivity[]>;
  readSleep(range: DateRange): Promise<Batch<SleepSample>>;
  readWeight(range: DateRange): Promise<Batch<InstantSample>>;
  readBodyFat(range: DateRange): Promise<Batch<InstantSample>>;
  readWorkouts(range: DateRange): Promise<Batch<WorkoutSample>>;
  readRestingHr(range: DateRange): Promise<DailyValue[]>;
  readHrv(range: DateRange): Promise<DailyValue[]>;
  writeWeight?(kg: number, at: number, localId: string): Promise<boolean>;
  writeWorkout?(w: Omit<WorkoutSample, 'id' | 'fromThisApp'>, localId: string): Promise<boolean>;
  writeWater?(ml: number, at: number, localId: string): Promise<boolean>;
  /** Opens the platform's health permission settings, when it has one. */
  openSettings?(): void;
}

/** Metadata key / client id prefix marking samples Forge wrote (used to skip echoes on import). */
export const FORGE_SAMPLE_KEY = 'forge_id';
export const FORGE_CLIENT_PREFIX = 'forge:';

/** Unavailable provider used on platforms without the native module. */
export function unavailableProvider(id: HealthSourceId, label: string, platform: 'ios' | 'android', reason: string): HealthProvider {
  const none = async () => ({ samples: [] });
  return {
    id,
    label,
    platform,
    status: async () => ({ available: false, reason }),
    isAvailable: async () => false,
    requestPermissions: async () => false,
    readActivity: async () => [],
    readSleep: none,
    readWeight: none,
    readBodyFat: none,
    readWorkouts: none,
    readRestingHr: async () => [],
    readHrv: async () => [],
  };
}
