/**
 * Sleep math: durations across midnight, nightly aggregation, averages vs goal, bedtime
 * consistency and stage summaries for imported samples. Descriptive statistics only — nothing
 * here screens for or diagnoses sleep disorders.
 */
import { addDays, dayKey, parseDay, type DayKey } from '../dates';

const MIN = 60000;

/** Whole minutes between bed and wake (real elapsed time, so DST-safe). */
export function sleepDurationMin(bedAt: number, wakeAt: number): number {
  return Math.max(0, Math.round((wakeAt - bedAt) / MIN));
}

/** Epoch ms for `minutes` after local midnight of `day` (minutes may exceed 1440 or be negative). */
export function atMinutes(day: DayKey, minutes: number): number {
  const d = parseDay(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime();
}

/**
 * Bed/wake timestamps for the night that ends on `wakeDate`, from clock times in minutes after
 * midnight. A bedtime later than the wake time (23:30 → 07:00) is placed on the previous day;
 * otherwise both are on `wakeDate` (01:00 → 08:00, or a 13:00 → 14:00 nap).
 */
export function nightFromClock(wakeDate: DayKey, bedMin: number, wakeMin: number): { bedAt: number; wakeAt: number; durationMin: number } {
  const wakeAt = atMinutes(wakeDate, wakeMin);
  const bedAt = bedMin >= wakeMin ? atMinutes(addDays(wakeDate, -1), bedMin) : atMinutes(wakeDate, bedMin);
  return { bedAt, wakeAt, durationMin: sleepDurationMin(bedAt, wakeAt) };
}

/** Sleep is filed under the day you wake up ("last night" for that morning). */
export const sleepDateFor = (wakeAt: number): DayKey => dayKey(wakeAt);

/** Minutes after local midnight for a timestamp. */
export function minutesOfDay(ms: number): number {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

export interface SleepNight {
  date: DayKey;
  bedAt: number | null;
  wakeAt: number | null;
  /** Main (non-nap) sleep filed under this wake date. */
  durationMin: number;
  quality?: number | null;
  /** Naps on this date (not included in durationMin). */
  napMin?: number;
  naps?: number;
  /** Sources of the records that make up the night (e.g. ['manual']). */
  sources?: string[];
}

/** One stored sleep period, as the night maths needs it. */
export interface SleepPeriod {
  bedAt: number | null;
  wakeAt: number | null;
  /** Minutes asleep as stored (bed → wake for manual entries; asleep minutes from devices). */
  durationMin: number;
  quality?: number | null;
  isNap?: boolean;
}

/**
 * The main sleep of one wake date from its counted (non-nap) periods: several periods add up
 * (a night split by time awake, 22:00–01:30 and 02:30–06:30), but time two periods share is
 * counted once. Bedtime is the earliest bedtime and wake time the latest, so a split night still
 * starts when you went to bed. Quality comes from the longest period that has one.
 */
export function combineNight(periods: readonly SleepPeriod[]): { bedAt: number | null; wakeAt: number | null; durationMin: number; quality: number | null } {
  const main = periods.filter((p) => !p.isNap);
  if (!main.length) return { bedAt: null, wakeAt: null, durationMin: 0, quality: null };
  const spans = main.filter((p) => p.bedAt != null && p.wakeAt != null && p.wakeAt > p.bedAt).map((p) => ({ start: p.bedAt!, end: p.wakeAt! }));
  const spanSum = spans.reduce((a, x) => a + Math.round((x.end - x.start) / MIN), 0);
  // Minutes covered by more than one period (0 when they don't overlap, the usual case).
  const shared = Math.max(0, spanSum - unionMinutes(spans));
  const sum = main.reduce((a, p) => a + p.durationMin, 0);
  const longest = Math.max(...main.map((p) => p.durationMin));
  const beds = main.map((p) => p.bedAt).filter((x): x is number => x != null);
  const wakes = main.map((p) => p.wakeAt).filter((x): x is number => x != null);
  const byLength = [...main].sort((a, b) => b.durationMin - a.durationMin);
  return {
    bedAt: beds.length ? Math.min(...beds) : null,
    wakeAt: wakes.length ? Math.max(...wakes) : null,
    durationMin: Math.max(longest, sum - shared),
    quality: byLength.find((p) => p.quality != null)?.quality ?? null,
  };
}

/** True when two periods share at least a minute. */
export function periodsOverlap(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start) >= MIN;
}

/**
 * The period a merge of `a` and `b` produces: from the earlier start to the later end. Null when
 * they don't overlap or touch (merging separate periods would invent time asleep).
 */
export function mergedPeriod(a: { start: number; end: number }, b: { start: number; end: number }): { start: number; end: number } | null {
  if (Math.min(a.end, b.end) < Math.max(a.start, b.start)) return null;
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

/** Longest a nap can be before it is treated as main sleep. */
export const MAX_NAP_MIN = 4 * 60;

/**
 * Heuristic for imported sessions, which carry no "nap" flag: shorter than 4 hours, starting
 * between 09:00 and 19:00 local time and over by 21:00. Manual entries use the user's choice.
 */
export function looksLikeNap(start: number, end: number): boolean {
  const dur = (end - start) / MIN;
  if (!(dur > 0) || dur >= MAX_NAP_MIN) return false;
  const s = minutesOfDay(start);
  const sameDay = dayKey(start) === dayKey(end);
  return sameDay && s >= 9 * 60 && s < 19 * 60 && minutesOfDay(end) <= 21 * 60;
}

export interface SleepStats {
  nights: number;
  avgMin: number | null;
  goalMin: number;
  /** Share of nights at or above the goal. */
  goalMetPct: number | null;
  /** Average shortfall vs goal per night (0 when on/above goal). */
  avgDebtMin: number | null;
  /** Mean bedtime as minutes after midnight (0–1439). */
  avgBedMin: number | null;
  avgWakeMin: number | null;
  /** Standard deviation of bedtime in minutes (lower = more consistent). */
  bedtimeSdMin: number | null;
  avgQuality: number | null;
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a: number[]) => {
  const m = mean(a);
  if (m == null || a.length < 2) return null;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

/** Bedtimes wrap around midnight; measure them from noon so 23:30 and 00:30 are 60 min apart. */
const fromNoon = (min: number) => (min - 720 + 1440) % 1440;
const toClock = (fromNoonMin: number) => Math.round(fromNoonMin + 720) % 1440;

export function sleepStats(nights: SleepNight[], goalMin: number): SleepStats {
  const valid = nights.filter((n) => n.durationMin > 0);
  const durs = valid.map((n) => n.durationMin);
  const beds = valid.filter((n) => n.bedAt != null).map((n) => fromNoon(minutesOfDay(n.bedAt!)));
  const wakes = valid.filter((n) => n.wakeAt != null).map((n) => minutesOfDay(n.wakeAt!));
  const q = valid.map((n) => n.quality).filter((x): x is number => x != null);
  const avgBed = mean(beds);
  const bedSd = beds.length >= 3 ? sd(beds) : null;
  return {
    nights: valid.length,
    avgMin: mean(durs),
    goalMin,
    goalMetPct: valid.length ? durs.filter((d) => d >= goalMin).length / valid.length : null,
    avgDebtMin: mean(durs.map((d) => Math.max(0, goalMin - d))),
    avgBedMin: avgBed == null ? null : toClock(avgBed),
    avgWakeMin: mean(wakes) == null ? null : Math.round(mean(wakes)!),
    bedtimeSdMin: bedSd == null ? null : Math.round(bedSd),
    avgQuality: mean(q),
  };
}

/** Plain-language consistency label for a bedtime standard deviation. */
export function consistencyLabel(sdMin: number | null): string | null {
  if (sdMin == null) return null;
  if (sdMin <= 30) return 'Very consistent';
  if (sdMin <= 60) return 'Fairly consistent';
  return 'Irregular';
}

// ───────────── Imported samples (HealthKit / Health Connect) ─────────────

export type SleepStage = 'in_bed' | 'asleep' | 'light' | 'deep' | 'rem' | 'awake' | 'out_of_bed';

export interface StageSample {
  start: number;
  end: number;
  stage: SleepStage;
}

export interface SleepSession {
  start: number;
  end: number;
  asleepMin: number;
  inBedMin: number;
  deepMin: number | null;
  remMin: number | null;
  lightMin: number | null;
  awakeMin: number | null;
  /** True when the source reported sleep stages (not just in-bed/asleep). */
  staged: boolean;
}

/** Total minutes covered by a set of intervals, overlaps counted once. */
export function unionMinutes(intervals: { start: number; end: number }[]): number {
  const s = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  let total = 0;
  let curS = -Infinity;
  let curE = -Infinity;
  for (const i of s) {
    if (i.start > curE) {
      if (curE > curS) total += curE - curS;
      curS = i.start;
      curE = i.end;
    } else curE = Math.max(curE, i.end);
  }
  if (curE > curS) total += curE - curS;
  return Math.round(total / MIN);
}

const ASLEEP: SleepStage[] = ['asleep', 'light', 'deep', 'rem'];

/**
 * Groups raw stage samples (possibly from several devices, overlapping) into sessions separated by
 * gaps of at least `gapMin`, and sums stage minutes with overlaps counted once.
 */
export function summarizeSleepSamples(samples: StageSample[], gapMin = 60): SleepSession[] {
  const s = samples.filter((x) => x.end > x.start && x.stage !== 'out_of_bed').sort((a, b) => a.start - b.start);
  const groups: StageSample[][] = [];
  let end = -Infinity;
  for (const x of s) {
    if (!groups.length || x.start - end >= gapMin * MIN) {
      groups.push([x]);
      end = x.end;
    } else {
      groups[groups.length - 1].push(x);
      end = Math.max(end, x.end);
    }
  }
  return groups
    .map((g) => {
      const of = (st: SleepStage[]) => unionMinutes(g.filter((x) => st.includes(x.stage)));
      const staged = g.some((x) => x.stage === 'deep' || x.stage === 'rem' || x.stage === 'light');
      return {
        start: Math.min(...g.map((x) => x.start)),
        end: Math.max(...g.map((x) => x.end)),
        asleepMin: of(ASLEEP),
        inBedMin: unionMinutes(g),
        deepMin: staged ? of(['deep']) : null,
        remMin: staged ? of(['rem']) : null,
        lightMin: staged ? of(['light']) : null,
        awakeMin: g.some((x) => x.stage === 'awake') ? of(['awake']) : null,
        staged,
      };
    })
    .filter((x) => x.asleepMin > 0 || x.inBedMin >= 30);
}
