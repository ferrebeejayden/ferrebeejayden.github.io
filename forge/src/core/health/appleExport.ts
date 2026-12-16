/**
 * Apple Health export (HH-16). The Health app's "Export All Health Data" makes export.zip with an
 * export.xml inside that can be hundreds of megabytes. It is read here in chunks: a small,
 * quote-aware tag scanner keeps only the part of a tag cut off at the end of a chunk, so the file
 * is never held in memory as one string.
 *
 * Read: steps (per day), resting heart rate (per day), weigh-ins, sleep, and workouts. Everything
 * else in the export (heart-rate samples, nutrition, routes…) is skipped.
 *
 * This is a one-time file import, not a live connection: to add newer data, export again.
 * Built from the export's layout (elements named Record, Workout and WorkoutStatistics with
 * HealthKit identifiers in their attributes) and tested with a small synthetic file
 * (tests/appleExport.test.ts), not with a real export from a device.
 */
import { dayKey, type DayKey } from '@/core/dates';
import { NO_UNZIP_MESSAGE, listZip, looksLikeZip, openZipEntry } from '@/core/health/zip';

import { summarizeSleepSamples, type SleepStage, type StageSample } from './sleep';

// ───────────── Tag scanner ─────────────

export type TagHandler = (name: string, body: string, selfClosing: boolean) => void;

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;

/**
 * Streaming XML tag scanner. `push` text in any chunk sizes; `onTag` is called for each element
 * whose name is in `names` (closing tags are named "/Name"), with the raw attribute text. Comments,
 * CDATA, processing instructions and DTD declarations are skipped. Text content is ignored.
 */
export class XmlTagScanner {
  private buf = '';
  /** Terminator being searched for while inside a comment, CDATA or declaration. */
  private skipTo: string | null = null;

  constructor(
    private readonly names: ReadonlySet<string>,
    private readonly onTag: TagHandler,
  ) {}

  push(text: string): void {
    const s = this.buf + text;
    const n = s.length;
    let i = 0;
    while (i < n) {
      if (this.skipTo) {
        const e = s.indexOf(this.skipTo, i);
        if (e < 0) {
          // Keep a tail that may be the start of the terminator.
          i = Math.max(i, n - (this.skipTo.length - 1));
          break;
        }
        i = e + this.skipTo.length;
        this.skipTo = null;
        continue;
      }
      const lt = s.indexOf('<', i);
      if (lt < 0) {
        i = n;
        break;
      }
      if (lt + 1 >= n) {
        i = lt;
        break;
      }
      const c = s.charCodeAt(lt + 1);
      if (c === 33 /* ! */) {
        if (s.startsWith('<!--', lt)) {
          this.skipTo = '-->';
          i = lt + 4;
          continue;
        }
        if (s.startsWith('<![CDATA[', lt)) {
          this.skipTo = ']]>';
          i = lt + 9;
          continue;
        }
        if (n - lt < 9) {
          i = lt; // can't tell which yet
          break;
        }
        this.skipTo = '>'; // <!DOCTYPE, <!ELEMENT, <!ATTLIST…
        i = lt + 2;
        continue;
      }
      if (c === 63 /* ? */) {
        this.skipTo = '?>';
        i = lt + 2;
        continue;
      }
      // An element: its end is the first '>' outside quotes.
      let j = lt + 1;
      let q = 0;
      for (; j < n; j++) {
        const ch = s.charCodeAt(j);
        if (q) {
          if (ch === q) q = 0;
        } else if (ch === 34 || ch === 39) q = ch;
        else if (ch === 62) break;
      }
      if (j >= n) {
        i = lt; // cut off at the chunk boundary: wait for more
        break;
      }
      let k = lt + 1;
      if (s.charCodeAt(k) === 47 /* / */) k++;
      while (k < j) {
        const ch = s.charCodeAt(k);
        if (isSpace(ch) || ch === 47) break;
        k++;
      }
      const name = s.slice(lt + 1, k);
      if (this.names.has(name)) {
        let e = j - 1;
        while (e > k && isSpace(s.charCodeAt(e))) e--;
        const selfClosing = s.charCodeAt(e) === 47;
        this.onTag(name, s.slice(k, selfClosing ? e : j), selfClosing);
      }
      i = j + 1;
    }
    this.buf = s.slice(i);
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e];
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

const ATTR_RE = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** All attributes of a tag body. */
export function parseAttrs(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(body))) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

const oneAttr = new Map<string, RegExp>();
/** One attribute's value, without parsing the rest (used to skip unwanted records quickly). */
export function attrValue(body: string, name: string): string | undefined {
  let re = oneAttr.get(name);
  if (!re) {
    re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
    oneAttr.set(name, re);
  }
  const m = re.exec(body);
  return m ? decodeEntities(m[1] ?? m[2] ?? '') : undefined;
}

// ───────────── Dates and units ─────────────

/**
 * "2026-03-01 07:12:00 +0100" → the instant (ms) and the calendar day as written (the local day
 * where it was recorded). Without an offset the time is read as this device's local time.
 */
export function parseAppleDate(s: string | undefined): { ms: number; day: DayKey } | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*(?:([+-])(\d{2}):?(\d{2})|Z)?$/.exec(s.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 60) return null;
  let ms: number;
  if (m[7]) ms = Date.UTC(y, mo - 1, d, h, mi, sec) - (m[7] === '-' ? -1 : 1) * (+m[8] * 60 + +m[9]) * 60000;
  else if (/Z$/.test(s.trim())) ms = Date.UTC(y, mo - 1, d, h, mi, sec);
  else ms = new Date(y, mo - 1, d, h, mi, sec).getTime();
  return Number.isFinite(ms) ? { ms, day: `${m[1]}-${m[2]}-${m[3]}` } : null;
}

const KG: Record<string, number> = { kg: 1, g: 0.001, lb: 0.45359237, st: 6.35029318 };
const METERS: Record<string, number> = { m: 1, km: 1000, mi: 1609.344, yd: 0.9144, ft: 0.3048, cm: 0.01 };
const KCAL: Record<string, number> = { kcal: 1, Cal: 1, cal: 0.001, kJ: 1 / 4.184, J: 1 / 4184 };
const SECONDS: Record<string, number> = { s: 1, min: 60, hr: 3600, h: 3600 };

const num = (s: string | undefined): number | null => {
  if (s == null || s.trim() === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};
const convert = (value: string | undefined, unit: string | undefined, table: Record<string, number>): number | null => {
  const v = num(value);
  const f = unit != null ? table[unit] : undefined;
  return v == null || f == null ? null : v * f;
};

// ───────────── What is read ─────────────

const RECORD_TYPES: Record<string, 'steps' | 'weight' | 'restingHr' | 'sleep'> = {
  HKQuantityTypeIdentifierStepCount: 'steps',
  HKQuantityTypeIdentifierBodyMass: 'weight',
  HKQuantityTypeIdentifierRestingHeartRate: 'restingHr',
  HKCategoryTypeIdentifierSleepAnalysis: 'sleep',
};

export const SLEEP_VALUES: Record<string, SleepStage> = {
  HKCategoryValueSleepAnalysisInBed: 'in_bed',
  HKCategoryValueSleepAnalysisAsleep: 'asleep',
  HKCategoryValueSleepAnalysisAsleepUnspecified: 'asleep',
  HKCategoryValueSleepAnalysisAwake: 'awake',
  HKCategoryValueSleepAnalysisAsleepCore: 'light',
  HKCategoryValueSleepAnalysisAsleepDeep: 'deep',
  HKCategoryValueSleepAnalysisAsleepREM: 'rem',
};

/** HKWorkoutActivityType names (without the prefix) → Forge activities. Unlisted → 'other'. */
export const WORKOUT_TYPES: Record<string, string> = {
  Running: 'running',
  Walking: 'walking',
  Cycling: 'cycling',
  Elliptical: 'elliptical',
  Rowing: 'rowing',
  Swimming: 'swimming',
  Hiking: 'hiking',
  HighIntensityIntervalTraining: 'hiit',
  StairClimbing: 'stairmaster',
  Stairs: 'stairmaster',
  Yoga: 'yoga',
  Flexibility: 'stretching',
  Soccer: 'sports',
  Basketball: 'sports',
  Tennis: 'sports',
  Badminton: 'sports',
  Volleyball: 'sports',
  Hockey: 'sports',
  Squash: 'sports',
  TableTennis: 'sports',
  Pickleball: 'sports',
  Rugby: 'sports',
  AmericanFootball: 'sports',
  Handball: 'sports',
};
/** Strength workouts are skipped: Forge logs those itself, set by set. */
export const STRENGTH_WORKOUTS = new Set(['TraditionalStrengthTraining', 'FunctionalStrengthTraining']);

/** Metadata key Forge's iPhone app puts on samples it writes to Apple Health. */
export const FORGE_METADATA_KEY = 'forge_id';

/** Plausible ranges; values outside are skipped as unreadable. */
export const WEIGHT_RANGE_KG = [20, 400] as const;
export const RESTING_HR_RANGE = [25, 200] as const;
export const MAX_DAILY_STEPS = 200000;

// ───────────── Collected data ─────────────

export interface AppleWorkout {
  id: string;
  /** Forge activity (see WORKOUT_TYPES). */
  activity: string;
  /** Apple's type name, e.g. "Running". */
  type: string;
  start: number;
  end: number;
  durationSec: number;
  distanceM: number | null;
  kcal: number | null;
  avgHr: number | null;
  maxHr: number | null;
}

export interface AppleSleepNight {
  id: string;
  start: number;
  end: number;
  asleepMin: number;
  inBedMin: number;
  deepMin: number | null;
  remMin: number | null;
  lightMin: number | null;
  awakeMin: number | null;
}

export interface AppleExportData {
  /** Daily totals: for each day, the highest total from a single source (see stepsByDay). */
  steps: { date: DayKey; steps: number }[];
  /** Daily average of the resting heart rate readings. */
  restingHr: { date: DayKey; bpm: number }[];
  weights: { id: string; at: number; kg: number }[];
  sleep: AppleSleepNight[];
  workouts: AppleWorkout[];
  skipped: {
    /** Strength workouts (logged in Forge instead). */
    strength: number;
    /** Samples Forge's own iPhone app wrote to Apple Health. */
    fromForge: number;
    /** Missing dates, unknown units or implausible values. */
    unreadable: number;
  };
}

/**
 * Steps per day from per-sample counts. A phone and a watch both count the same walk, and the
 * export doesn't say how Apple Health merged them, so summing every sample would double count.
 * For each day Forge takes the highest total from any single source. It's an approximation: it
 * can be a little under Apple Health's own figure on days when you carried only one device
 * part of the time.
 */
export function stepsByDay(perSource: ReadonlyMap<string, number>): { date: DayKey; steps: number }[] {
  const best = new Map<DayKey, number>();
  for (const [key, v] of perSource) {
    const date = key.slice(0, 10);
    if (v > (best.get(date) ?? -1)) best.set(date, v);
  }
  return [...best]
    .filter(([, v]) => v <= MAX_DAILY_STEPS)
    .map(([date, v]) => ({ date, steps: Math.round(v) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * Stable ids for sleep sessions, the same scheme as the iPhone app's Apple Health sync: the
 * longest session ending on a day is "sleep:<day>", others add their start time ("sleep:<day>:2215").
 * A night imported from a file and later synced from the phone is then one row, not two.
 */
export function sleepNights(stages: StageSample[]): AppleSleepNight[] {
  const sessions = summarizeSleepSamples(stages);
  const byDate = new Map<DayKey, typeof sessions>();
  for (const s of sessions) byDate.set(dayKey(s.end), [...(byDate.get(dayKey(s.end)) ?? []), s]);
  const out: AppleSleepNight[] = [];
  for (const [date, list] of byDate) {
    const main = list.reduce((a, b) => (b.asleepMin > a.asleepMin ? b : a));
    for (const s of list) {
      const d = new Date(s.start);
      const id = s === main ? `sleep:${date}` : `sleep:${date}:${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      out.push({ id, start: s.start, end: s.end, asleepMin: s.asleepMin, inBedMin: s.inBedMin, deepMin: s.deepMin, remMin: s.remMin, lightMin: s.lightMin, awakeMin: s.awakeMin });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

interface OpenRecord {
  kind: 'steps' | 'weight' | 'restingHr' | 'sleep';
  a: Record<string, string>;
  forge: boolean;
}
interface OpenWorkout {
  a: Record<string, string>;
  forge: boolean;
  stats: Record<string, string>[];
  activityStats: Record<string, string>[];
}

export const APPLE_TAGS: ReadonlySet<string> = new Set(['HealthData', 'Record', '/Record', 'MetadataEntry', 'Workout', '/Workout', 'WorkoutStatistics', 'WorkoutActivity', '/WorkoutActivity']);

/** Turns scanned tags into AppleExportData. Feed it with an XmlTagScanner over APPLE_TAGS. */
export class AppleExportCollector {
  sawHealthData = false;
  private record: OpenRecord | null = null;
  private recordOpen = false;
  private workout: OpenWorkout | null = null;
  private inActivity = false;
  private steps = new Map<string, number>();
  private rhr = new Map<DayKey, { sum: number; n: number }>();
  private weights: AppleExportData['weights'] = [];
  private stages: StageSample[] = [];
  private workouts: AppleWorkout[] = [];
  private skipped = { strength: 0, fromForge: 0, unreadable: 0 };

  readonly onTag: TagHandler = (name, body, selfClosing) => {
    switch (name) {
      case 'HealthData':
        this.sawHealthData = true;
        return;
      case 'Record': {
        const kind = RECORD_TYPES[attrValue(body, 'type') ?? ''];
        this.recordOpen = !selfClosing;
        this.record = null;
        if (!kind) return;
        const r: OpenRecord = { kind, a: parseAttrs(body), forge: false };
        if (selfClosing) this.addRecord(r);
        else this.record = r;
        return;
      }
      case '/Record':
        if (this.record) this.addRecord(this.record);
        this.record = null;
        this.recordOpen = false;
        return;
      case 'MetadataEntry': {
        if (attrValue(body, 'key') !== FORGE_METADATA_KEY) return;
        if (this.recordOpen) {
          if (this.record) this.record.forge = true;
        } else if (this.workout) this.workout.forge = true;
        return;
      }
      case 'Workout': {
        const w: OpenWorkout = { a: parseAttrs(body), forge: false, stats: [], activityStats: [] };
        this.inActivity = false;
        if (selfClosing) this.addWorkout(w);
        else this.workout = w;
        return;
      }
      case 'WorkoutActivity':
        if (!selfClosing) this.inActivity = true;
        return;
      case '/WorkoutActivity':
        this.inActivity = false;
        return;
      case 'WorkoutStatistics':
        if (this.workout) (this.inActivity ? this.workout.activityStats : this.workout.stats).push(parseAttrs(body));
        return;
      case '/Workout':
        if (this.workout) this.addWorkout(this.workout);
        this.workout = null;
        this.inActivity = false;
        return;
    }
  };

  private addRecord(r: OpenRecord) {
    if (r.forge) {
      this.skipped.fromForge++;
      return;
    }
    const start = parseAppleDate(r.a.startDate);
    if (!start) {
      this.skipped.unreadable++;
      return;
    }
    switch (r.kind) {
      case 'steps': {
        const v = num(r.a.value);
        if (v == null || v < 0) return void this.skipped.unreadable++;
        const key = `${start.day}|${r.a.sourceName ?? ''}`;
        this.steps.set(key, (this.steps.get(key) ?? 0) + v);
        return;
      }
      case 'restingHr': {
        const v = num(r.a.value);
        if (v == null || v < RESTING_HR_RANGE[0] || v > RESTING_HR_RANGE[1]) return void this.skipped.unreadable++;
        const cur = this.rhr.get(start.day) ?? { sum: 0, n: 0 };
        this.rhr.set(start.day, { sum: cur.sum + v, n: cur.n + 1 });
        return;
      }
      case 'weight': {
        const kg = convert(r.a.value, r.a.unit, KG);
        if (kg == null || kg < WEIGHT_RANGE_KG[0] || kg > WEIGHT_RANGE_KG[1]) return void this.skipped.unreadable++;
        this.weights.push({ id: `ahx:weight:${start.ms}:${Math.round(kg * 100)}`, at: start.ms, kg });
        return;
      }
      case 'sleep': {
        const end = parseAppleDate(r.a.endDate);
        const stage = SLEEP_VALUES[r.a.value ?? ''];
        if (!end || !stage || end.ms <= start.ms) return void this.skipped.unreadable++;
        this.stages.push({ start: start.ms, end: end.ms, stage });
        return;
      }
    }
  }

  private addWorkout(w: OpenWorkout) {
    const type = (w.a.workoutActivityType ?? '').replace(/^HKWorkoutActivityType/, '');
    if (STRENGTH_WORKOUTS.has(type)) return void this.skipped.strength++;
    if (w.forge) return void this.skipped.fromForge++;
    const start = parseAppleDate(w.a.startDate);
    const end = parseAppleDate(w.a.endDate);
    if (!type || !start || !end || end.ms <= start.ms) return void this.skipped.unreadable++;
    const stated = convert(w.a.duration, w.a.durationUnit, SECONDS);
    const durationSec = Math.round(stated != null && stated > 0 ? stated : (end.ms - start.ms) / 1000);
    // Totals: the workout's own attributes (older exports), else its statistics (newer ones),
    // else the sum over its activities.
    const sum = (prefix: string, table: Record<string, number>) => {
      for (const list of [w.stats, w.activityStats]) {
        const vals = list.filter((s) => (s.type ?? '').startsWith(prefix)).map((s) => convert(s.sum, s.unit, table));
        if (vals.some((v) => v != null)) return vals.reduce<number>((a, v) => a + (v ?? 0), 0);
      }
      return null;
    };
    const distanceM = convert(w.a.totalDistance, w.a.totalDistanceUnit, METERS) ?? sum('HKQuantityTypeIdentifierDistance', METERS);
    const kcal = convert(w.a.totalEnergyBurned, w.a.totalEnergyBurnedUnit, KCAL) ?? sum('HKQuantityTypeIdentifierActiveEnergyBurned', KCAL);
    const hr = w.stats.find((s) => s.type === 'HKQuantityTypeIdentifierHeartRate' && (s.unit ?? 'count/min') === 'count/min');
    const avgHr = num(hr?.average);
    const maxHr = num(hr?.maximum);
    this.workouts.push({
      id: `ahx:workout:${start.ms}:${type}`,
      activity: WORKOUT_TYPES[type] ?? 'other',
      type,
      start: start.ms,
      end: end.ms,
      durationSec,
      distanceM: distanceM != null && distanceM > 0 ? Math.round(distanceM) : null,
      kcal: kcal != null && kcal > 0 ? Math.round(kcal) : null,
      avgHr: avgHr != null && avgHr >= 30 && avgHr <= 250 ? Math.round(avgHr) : null,
      maxHr: maxHr != null && maxHr >= 30 && maxHr <= 250 ? Math.round(maxHr) : null,
    });
  }

  finish(): AppleExportData {
    return {
      steps: stepsByDay(this.steps),
      restingHr: [...this.rhr].map(([date, { sum, n }]) => ({ date, bpm: Math.round((sum / n) * 10) / 10 })).sort((a, b) => (a.date < b.date ? -1 : 1)),
      weights: [...this.weights].sort((a, b) => a.at - b.at),
      sleep: sleepNights(this.stages),
      workouts: [...this.workouts].sort((a, b) => a.start - b.start),
      skipped: { ...this.skipped },
    };
  }
}

/** Parses export XML given as text chunks (any sizes). Used by readAppleExport and the tests. */
export function parseAppleExportChunks(chunks: Iterable<string>): AppleExportData & { sawHealthData: boolean } {
  const c = new AppleExportCollector();
  const s = new XmlTagScanner(APPLE_TAGS, c.onTag);
  for (const t of chunks) s.push(t);
  return { ...c.finish(), sawHealthData: c.sawHealthData };
}

// ───────────── Reading a file ─────────────

export class AppleExportError extends Error {}

export const NOT_AN_EXPORT = 'This doesn’t look like an Apple Health export. Choose the export.zip (or the export.xml inside it) from the Health app.';

/**
 * Reads an export.zip or export.xml chosen by the user, streaming. `onProgress` gets 0–1 (of the
 * file read so far). Gives the UI a chance to repaint every ~50 ms.
 */
export async function readAppleExport(file: Blob, opts: { onProgress?: (fraction: number) => void; signal?: { aborted: boolean } } = {}): Promise<AppleExportData> {
  let stream: ReadableStream<Uint8Array>;
  let total: number;
  let read = 0;
  if (await looksLikeZip(file)) {
    const entries = await listZip(file);
    const xml = entries.filter((e) => /(^|\/)export\.xml$/i.test(e.name) && !e.name.startsWith('__MACOSX')).sort((a, b) => a.name.length - b.name.length)[0];
    if (!xml) throw new AppleExportError('There’s no export.xml in this zip. Choose the export.zip made by the Health app.');
    total = xml.compressedSize || 1;
    stream = await openZipEntry(file, xml, (n) => (read = n));
  } else {
    const head = new TextDecoder().decode(await file.slice(0, 64).arrayBuffer());
    if (!/^﻿?\s*</.test(head)) throw new AppleExportError(NOT_AN_EXPORT);
    total = file.size || 1;
    const raw = file.stream() as ReadableStream<Uint8Array>;
    stream = raw.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctl) {
          read += chunk.byteLength;
          ctl.enqueue(chunk);
        },
      }),
    );
  }

  const collector = new AppleExportCollector();
  const scanner = new XmlTagScanner(APPLE_TAGS, collector.onTag);
  const decoder = new TextDecoder('utf-8');
  const reader = stream.getReader();
  let last = Date.now();
  try {
    for (;;) {
      if (opts.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new AppleExportError('Cancelled');
      }
      const { done, value } = await reader.read();
      if (done) break;
      scanner.push(decoder.decode(value, { stream: true }));
      if (Date.now() - last > 50) {
        opts.onProgress?.(Math.min(1, read / total));
        await new Promise((r) => setTimeout(r, 0));
        last = Date.now();
      }
    }
    scanner.push(decoder.decode());
  } catch (e) {
    if (e instanceof AppleExportError) throw e;
    if (typeof DecompressionStream === 'undefined') throw new AppleExportError(NO_UNZIP_MESSAGE);
    throw new AppleExportError('The file couldn’t be read to the end. It may be damaged or incomplete; try exporting again.');
  }
  opts.onProgress?.(1);
  if (!collector.sawHealthData) throw new AppleExportError(NOT_AN_EXPORT);
  return collector.finish();
}

/** First and last day covered by a list (for "Mar 2019 – Dec 2026" captions). */
export function dayRange(days: readonly DayKey[]): { from: DayKey; to: DayKey } | null {
  if (!days.length) return null;
  let from = days[0];
  let to = days[0];
  for (const d of days) {
    if (d < from) from = d;
    if (d > to) to = d;
  }
  return { from, to };
}
