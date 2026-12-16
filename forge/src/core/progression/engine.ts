/**
 * Progression engine: experience (XP), levels, attributes, exercise mastery, streaks and
 * milestones, worked out from saved data and today's date. Every rule and number is in
 * ./rules.ts and explained in docs/13-PROGRESSION.md; this file applies them.
 *
 * Pure and deterministic: no React, no database, no clock (today comes from the input), no
 * randomness. The order of the input arrays doesn't matter: everything is sorted first, and ties
 * are broken by ids and values. Nothing is banked, so editing, deleting, re-saving or
 * re-importing data only changes the result through the inputs. Steps and sleep are judged per
 * day against the goal in force that day (goal history), never under the healthy floors in
 * rules.ts, so changing a goal never changes past XP.
 *
 * Hygiene applied before any rule (docs §3):
 *  - anything dated after today is ignored;
 *  - sets with more than 200 reps, more than 700 kg, longer than 4 hours or with a negative or
 *    non-numeric value are ignored (and a record on that exercise in that session too, since the
 *    typo may have made it); sets with no reps, time or distance are ignored;
 *  - sessions on the same day with identical working sets count once (the earliest is kept);
 *  - cardio of the same activity starting within 2 minutes with a length within a minute counts
 *    once; cardio longer than 6 hours counts as 6 hours.
 */
import { MUSCLE_GROUPS } from '../types';
import type { DayKey } from '../dates';

import {
  ATTRIBUTE_LABELS,
  ATTRIBUTES,
  attributeForCategory,
  ENDURANCE_RECORD_KINDS,
  HYGIENE,
  levelProgress,
  MASTERY,
  MILESTONES,
  nextRank,
  RANK_FROM_LEVEL,
  RANKS,
  rankForLevel,
  sleepXpThreshold,
  stepXpThreshold,
  XP_FLOORS_FROM,
  XP,
  XP_SOURCES,
  xpForLevel,
  type Attribute,
  type Rank,
  type XpSource,
} from './rules';
import type {
  AttributeState,
  MasteryState,
  MilestoneReached,
  ProgressionData,
  ProgressionGoalSpan,
  ProgressionSet,
  ProgressionState,
  ProgressionTimeline,
  TimelineTotal,
  WeeklyXp,
  WorkoutXp,
  XpEvent,
} from './types';

// ───────────────────────── Days (UTC day numbers: exact calendar arithmetic) ─────────────────────────

const DAY_MS = 86_400_000;
const KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Day number (days since 1970-01-01) of a 'YYYY-MM-DD' key, or null when it isn't one. */
function dayNum(k: unknown): number | null {
  if (typeof k !== 'string' || !KEY.test(k)) return null;
  const n = Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / DAY_MS;
  return Number.isFinite(n) ? n : null;
}

const keyCache = new Map<number, DayKey>();
function keyOf(n: number): DayKey {
  let k = keyCache.get(n);
  if (k === undefined) {
    k = new Date(n * DAY_MS).toISOString().slice(0, 10);
    if (keyCache.size < 50_000) keyCache.set(n, k);
  }
  return k;
}

/** ISO weekday (0 = Monday … 6 = Sunday); day 0 (1970-01-01) was a Thursday. */
const isoWeekday = (n: number) => (((n + 3) % 7) + 7) % 7;
/** First day of the week containing day `n` (weekStart: 0 = Monday … 6 = Sunday). */
const weekOf = (n: number, weekStart: number) => n - ((isoWeekday(n) - weekStart + 7) % 7);

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const positive = (v: unknown): number | null => (finite(v) && v > 0 ? v : null);

/** A first day such as goal history's '0000-01-01' (any 'YYYY-MM-DD'; compared as text). */
const FROM_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The goal in force on a day: the last span starting on or before it, else `current` (no
 * history yet, or history kept from a later day). Spans with an odd first day are ignored; a
 * span without a positive value means no goal then. Days must be asked about in ascending order
 * for the walk to stay linear (it still answers correctly otherwise).
 */
function goalLookup(spans: readonly ProgressionGoalSpan[] | null | undefined, current: number | null | undefined): (day: number) => number | null {
  const now = positive(current);
  const list = (Array.isArray(spans) ? spans : [])
    .filter((x): x is ProgressionGoalSpan => !!x && typeof x.from === 'string' && FROM_KEY.test(x.from))
    .map((x) => ({ from: x.from, value: positive(x.value) }))
    // Same first day twice: the later entry wins (a stable sort keeps their order).
    .sort((a, b) => cmpStr(a.from, b.from));
  if (!list.length) return () => now;
  let i = -1;
  let lastKey = '';
  return (day) => {
    const k = keyOf(day);
    if (k < lastKey) i = -1;
    lastKey = k;
    while (i + 1 < list.length && list[i + 1].from <= k) i++;
    return i >= 0 ? list[i].value : now;
  };
}

// ───────────────────────── Sets ─────────────────────────

export type SetStatus = 'valid' | 'empty' | 'out_of_range';

const bad = (v: unknown) => v != null && (!finite(v) || v < 0);

/**
 * How a completed working set counts: `valid` (in range, with reps, a time or a distance),
 * `empty` (nothing recorded; ignored) or `out_of_range` (a typo such as 1,000 reps; ignored, and
 * it also voids records on that exercise in that session). Shared with the loader, whose
 * comparison scores use valid sets only.
 */
export function setStatus(s: Pick<ProgressionSet, 'weightKg' | 'reps' | 'durationSec' | 'distanceM'>): SetStatus {
  const { weightKg: w, reps: r, durationSec: d, distanceM: m } = s;
  if (bad(w) || bad(r) || bad(d) || bad(m)) return 'out_of_range';
  if ((r ?? 0) > HYGIENE.maxReps || (w ?? 0) > HYGIENE.maxWeightKg || (d ?? 0) > HYGIENE.maxSetDurationSec) return 'out_of_range';
  return (r ?? 0) > 0 || (d ?? 0) > 0 || (m ?? 0) > 0 ? 'valid' : 'empty';
}

interface WSet {
  at: number;
  w: number | null;
  r: number | null;
  d: number | null;
  m: number | null;
}

const nul = (v: unknown) => (finite(v) ? v : v == null ? null : NaN);
const normSet = (s: ProgressionSet): WSet => ({ at: finite(s.at) ? s.at : 0, w: nul(s.weightKg), r: nul(s.reps), d: nul(s.durationSec), m: nul(s.distanceM) });
const ord = (v: number | null) => (v == null ? -1 : Number.isNaN(v) ? -2 : v);
const cmpSet = (a: WSet, b: WSet) => a.at - b.at || ord(a.w) - ord(b.w) || ord(a.r) - ord(b.r) || ord(a.d) - ord(b.d) || ord(a.m) - ord(b.m);
const setTuple = (s: WSet) => `${s.w ?? ''},${s.r ?? ''},${s.d ?? ''},${s.m ?? ''}`;

// ───────────────────────── Internal shapes ─────────────────────────

interface SEx {
  exerciseId: string;
  name: string;
  category: string | null;
  attr: Attribute;
  bucket: string;
  score: number | null;
  all: WSet[];
  valid: WSet[];
  invalid: number;
  groups: readonly string[] | undefined;
  /** Lazily built, for sorting entries of the same exercise and bucket. */
  sig?: string;
}

interface Sess {
  id: string;
  day: number;
  startedAt: number;
  planned: boolean;
  ex: SEx[];
  valid: number;
}

interface ExDay {
  exerciseId: string;
  attr: Attribute;
  name: string;
  category: string | null;
  sets: number;
  firstAt: number;
  firstSeq: number;
  /** Best comparable score per comparison bucket that day. */
  buckets: Map<string, number>;
  recordKinds: Set<string>;
  recordSession: string | null;
  groups: Set<string>;
}

interface DaySet {
  at: number;
  seq: number;
  attr: Attribute;
  sessionId: string;
}

interface DayAgg {
  day: number;
  sets: DaySet[];
  workouts: string[];
  planned: string | null;
  exDays: Map<string, ExDay>;
  cardioSec: number;
  otherSets: number;
  mobilitySets: number;
}

interface Ev {
  day: number;
  source: XpSource;
  xp: number;
  attr: Attribute | null;
  sessionId?: string;
  exerciseId?: string;
  milestoneId?: string;
}

const SOURCE_ORDER = new Map<XpSource, number>(XP_SOURCES.map((s, i) => [s, i]));
const ALL_GROUPS = Object.keys(MUSCLE_GROUPS);
const STREAK_MILESTONES = MILESTONES.filter((m) => m.metric === 'streak_weeks').sort((a, b) => a.at - b.at);
const WORKOUT_MILESTONES = MILESTONES.filter((m) => m.metric === 'workouts').sort((a, b) => a.at - b.at);
const RECORD_MILESTONES = MILESTONES.filter((m) => m.metric === 'records').sort((a, b) => a.at - b.at);
/** A training day after this many days since the previous one is a comeback (21 days without training in between). */
const COMEBACK_GAP_DAYS = 22;

/** Weekly target in use: the plan's or the settings' days a week, limited to 1–6; 3 when nothing is set. */
export function weeklyTargetOf(v: number | null | undefined): number {
  const t = XP.weeklyTarget;
  if (v == null || !finite(v)) return t.defaultTarget;
  return Math.min(t.maxTarget, Math.max(t.minTarget, Math.round(v)));
}

/** Attribute a day's record on an exercise counts toward (docs §3). */
function recordAttribute(e: ExDay): Attribute {
  if (e.attr !== 'strength') return e.attr;
  for (const k of e.recordKinds) if (!ENDURANCE_RECORD_KINDS.includes(k)) return 'strength';
  return 'endurance';
}

// ───────────────────────── Engine ─────────────────────────

export interface ComputeOptions {
  /** Include every XP event in the result (`state.events`). */
  events?: boolean;
}

/** The progression state for `data.today` (see docs/13-PROGRESSION.md). */
export function computeProgression(data: ProgressionData, opts: ComputeOptions = {}): ProgressionState {
  const T = dayNum(data.today);
  if (T == null) throw new Error('computeProgression: today must be a YYYY-MM-DD day');
  const weekStart = Number.isInteger(data.weekStart) && data.weekStart >= 0 && data.weekStart <= 6 ? data.weekStart : 0;
  const target = weeklyTargetOf(data.weeklyTarget);
  const thisWeek = weekOf(T, weekStart);
  const ev: Ev[] = [];
  const add = (day: number, source: XpSource, xp: number, attr: Attribute | null, extra?: Pick<Ev, 'sessionId' | 'exerciseId' | 'milestoneId'>) => {
    if (xp > 0) ev.push({ day, source, xp, attr, ...extra });
  };

  // ── Sessions: normalise, sort, drop future-dated and repeated ids ──
  const sessions: Sess[] = [];
  for (const s of data.sessions ?? []) {
    const day = s && typeof s.id === 'string' ? dayNum(s.date) : null;
    if (day == null || day > T) continue;
    const ex: SEx[] = [];
    let valid = 0;
    for (const e of s.exercises ?? []) {
      if (!e || typeof e.exerciseId !== 'string') continue;
      const all: WSet[] = [];
      let sorted = true;
      for (const raw of e.sets ?? []) {
        if (!raw) continue;
        const x = normSet(raw);
        if (sorted && all.length && cmpSet(all[all.length - 1], x) > 0) sorted = false;
        all.push(x);
      }
      if (!sorted) all.sort(cmpSet);
      const v: WSet[] = [];
      let invalid = 0;
      for (const x of all) {
        const st = setStatus({ weightKg: x.w, reps: x.r, durationSec: x.d, distanceM: x.m });
        if (st === 'valid') v.push(x);
        else if (st === 'out_of_range') invalid++;
      }
      valid += v.length;
      ex.push({
        exerciseId: e.exerciseId,
        name: typeof e.name === 'string' ? e.name : e.exerciseId,
        category: e.category ?? null,
        attr: attributeForCategory(e.category),
        bucket: typeof e.bucket === 'string' ? e.bucket : '',
        score: finite(e.score) && e.score > 0 ? e.score : null,
        all,
        valid: v,
        invalid,
        groups: Array.isArray(e.muscleGroups) ? e.muscleGroups : undefined,
      });
    }
    const exSig = (x: SEx) => (x.sig ??= x.all.map(setTuple).join(';') + `#${x.score ?? ''}#${x.name}#${x.category ?? ''}`);
    ex.sort((a, b) => cmpStr(a.exerciseId, b.exerciseId) || cmpStr(a.bucket, b.bucket) || cmpStr(exSig(a), exSig(b)));
    sessions.push({ id: s.id, day, startedAt: finite(s.startedAt) ? s.startedAt : 0, planned: !!s.planned, ex, valid });
  }
  sessions.sort((a, b) => a.day - b.day || a.startedAt - b.startedAt || cmpStr(a.id, b.id));

  // ── Duplicate sessions: same day, identical working sets → keep the earliest ──
  const duplicateSessions: string[] = [];
  const kept: Sess[] = [];
  {
    const seenIds = new Set<string>();
    let i = 0;
    while (i < sessions.length) {
      let j = i;
      while (j < sessions.length && sessions[j].day === sessions[i].day) j++;
      const group = sessions.slice(i, j).filter((s) => {
        if (seenIds.has(s.id)) return false;
        seenIds.add(s.id);
        return s.valid > 0;
      });
      if (group.length > 1) {
        const sigs = new Set<string>();
        for (const s of group) {
          const sig = s.ex
            .map((x) => `${x.exerciseId}#${x.all.map(setTuple).sort().join(';')}`)
            .sort()
            .join('|');
          if (sigs.has(sig)) duplicateSessions.push(s.id);
          else {
            sigs.add(sig);
            kept.push(s);
          }
        }
      } else kept.push(...group);
      i = j;
    }
  }

  // ── Records: (session, exercise) → kinds ──
  const recKinds = new Map<string, Set<string>>();
  for (const r of data.records ?? []) {
    if (!r || typeof r.sessionId !== 'string' || typeof r.exerciseId !== 'string' || typeof r.kind !== 'string') continue;
    const k = `${r.sessionId}\u0000${r.exerciseId}`;
    let set = recKinds.get(k);
    if (!set) recKinds.set(k, (set = new Set()));
    set.add(r.kind);
  }

  // ── Days ──
  const days = new Map<number, DayAgg>();
  const dayAgg = (day: number): DayAgg => {
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, sets: [], workouts: [], planned: null, exDays: new Map(), cardioSec: 0, otherSets: 0, mobilitySets: 0 }));
    return d;
  };
  let seq = 0;
  let workingSets = 0;
  for (const s of kept) {
    const d = dayAgg(s.day);
    d.workouts.push(s.id);
    if (s.planned && !d.planned) d.planned = s.id;
    const pair = new Map<string, { valid: number; invalid: number }>();
    for (const x of s.ex) {
      const p = pair.get(x.exerciseId) ?? { valid: 0, invalid: 0 };
      p.valid += x.valid.length;
      p.invalid += x.invalid;
      pair.set(x.exerciseId, p);
      if (!x.valid.length) continue;
      let e = d.exDays.get(x.exerciseId);
      if (!e) {
        e = {
          exerciseId: x.exerciseId,
          attr: x.attr,
          name: x.name,
          category: x.category,
          sets: 0,
          firstAt: Infinity,
          firstSeq: Infinity,
          buckets: new Map(),
          recordKinds: new Set(),
          recordSession: null,
          groups: new Set(),
        };
        d.exDays.set(x.exerciseId, e);
      } else {
        e.name = x.name;
        e.category = x.category;
        e.attr = x.attr;
      }
      for (const set of x.valid) {
        const q = seq++;
        d.sets.push({ at: set.at, seq: q, attr: x.attr, sessionId: s.id });
        if (set.at < e.firstAt || (set.at === e.firstAt && q < e.firstSeq)) {
          e.firstAt = set.at;
          e.firstSeq = q;
        }
      }
      e.sets += x.valid.length;
      workingSets += x.valid.length;
      if (x.attr === 'mobility') d.mobilitySets += x.valid.length;
      else d.otherSets += x.valid.length;
      if (x.score != null) e.buckets.set(x.bucket, Math.max(e.buckets.get(x.bucket) ?? -Infinity, x.score));
      if (x.groups) for (const g of x.groups) e.groups.add(g);
    }
    // Records count when the exercise has working sets in that session and no ignored (out-of-range) set.
    for (const [exerciseId, p] of pair) {
      if (!p.valid || p.invalid) continue;
      const kinds = recKinds.get(`${s.id}\u0000${exerciseId}`);
      const e = d.exDays.get(exerciseId);
      if (!kinds || !e) continue;
      for (const k of kinds) e.recordKinds.add(k);
      e.recordSession ??= s.id;
    }
  }

  // ── Cardio: duplicates removed, ≥ 10-minute sessions count ──
  {
    const list: { id: string; day: number; start: number; sec: number; activity: string }[] = [];
    for (const c of data.cardio ?? []) {
      const day = c ? dayNum(c.date) : null;
      if (day == null || day > T || !finite(c.durationSec) || c.durationSec <= 0) continue;
      list.push({ id: String(c.id), day, start: finite(c.startedAt) ? c.startedAt : 0, sec: c.durationSec, activity: String(c.activity ?? '') });
    }
    list.sort((a, b) => a.start - b.start || a.sec - b.sec || cmpStr(a.activity, b.activity) || cmpStr(a.id, b.id));
    const keptCardio: typeof list = [];
    const dup = HYGIENE.cardioDuplicate;
    for (const c of list) {
      let isDup = false;
      for (let k = keptCardio.length - 1; k >= 0 && keptCardio[k].start >= c.start - dup.startMs; k--) {
        const o = keptCardio[k];
        if (o.activity === c.activity && Math.abs(o.sec - c.sec) <= dup.durationSec) {
          isDup = true;
          break;
        }
      }
      if (isDup) continue;
      keptCardio.push(c);
      if (c.sec >= XP.cardio.minSessionMin * 60) dayAgg(c.day).cardioSec += Math.min(c.sec, HYGIENE.maxCardioSec);
    }
  }

  // ── Training days and their place in the week ──
  const dayList = [...days.values()].sort((a, b) => a.day - b.day);
  const minCardioSec = XP.trainingDay.minCardioMin * 60;
  const isTraining = (d: DayAgg) => d.sets.length >= XP.trainingDay.minSets || d.cardioSec >= minCardioSec;
  // Planned rest days: a rest weekday from Settings with no session from the plan that day.
  const restWeekdays = new Set((data.restWeekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  const isRestDay = (day: number) => restWeekdays.has(isoWeekday(day)) && !days.get(day)?.planned;
  const trainingDays: number[] = [];
  const trainingSet = new Set<number>();
  /**
   * Training days that count toward the week. A workout on a planned rest day counts like any
   * other (schedules move); it only gives up that day's rest-day XP. The 6-days-a-week limit is
   * what stops training every day from paying more.
   */
  const countedDays: number[] = [];
  const weekTraining = new Map<number, number[]>();
  for (const d of dayList) {
    if (!isTraining(d)) continue;
    // Light mobility work and short cardio on a planned rest day are active recovery: the day
    // stays a rest day (and keeps its rest-day XP) instead of becoming a training day.
    if (isRestDay(d.day) && d.otherSets === 0 && d.cardioSec < minCardioSec) continue;
    trainingDays.push(d.day);
    trainingSet.add(d.day);
    countedDays.push(d.day);
    const w = weekOf(d.day, weekStart);
    const list = weekTraining.get(w);
    if (list) list.push(d.day);
    else weekTraining.set(w, [d.day]);
  }
  const rankInWeekMap = new Map<number, number>();
  for (const list of weekTraining.values()) list.forEach((day, i) => rankInWeekMap.set(day, i + 1));
  const rankInWeek = (day: number) => rankInWeekMap.get(day) ?? 0;
  /** XP of the n-th working set of a day (0-based), from the tiers. */
  const tierXp: number[] = [];
  for (const t of XP.workingSets.tiers) while (tierXp.length < t.upTo) tierXp.push(t.xp);

  // ── Per-day workout XP: training day, sets, plan, records, beat last time, cardio; mastery ──
  const lastScore = new Map<string, number>();
  const mastery = new Map<string, { days: { day: number; xp: number; sets: number; record: boolean }[]; name: string; category: string | null }>();
  const recordDays: { day: number; firstAt: number; firstSeq: number; exerciseId: string }[] = [];
  const cardioMinByDay: [number, number][] = [];
  const mobilityDays: number[] = [];
  for (const d of dayList) {
    const counted = trainingSet.has(d.day);
    const seventh = counted && rankInWeek(d.day) > XP.maxTrainingDaysPerWeek;
    if (counted && !seventh) add(d.day, 'training_day', XP.trainingDay.xp, 'consistency', d.workouts.length ? { sessionId: d.workouts[0] } : undefined);
    if (!seventh && d.sets.length) {
      const sets = [...d.sets].sort((a, b) => a.at - b.at || a.seq - b.seq);
      const per = new Map<string, Ev>();
      const n = Math.min(sets.length, tierXp.length);
      for (let i = 0; i < n; i++) {
        const s = sets[i];
        const k = `${s.sessionId}\u0000${s.attr}`;
        const e = per.get(k);
        if (e) e.xp += tierXp[i];
        else per.set(k, { day: d.day, source: 'working_sets', xp: tierXp[i], attr: s.attr, sessionId: s.sessionId });
      }
      for (const e of per.values()) add(e.day, e.source, e.xp, e.attr, { sessionId: e.sessionId });
    }
    if (d.planned) add(d.day, 'plan', XP.plan.xp, 'consistency', { sessionId: d.planned });
    let recorded = 0;
    let improved = 0;
    const exDays = [...d.exDays.values()].sort((a, b) => a.firstAt - b.firstAt || a.firstSeq - b.firstSeq);
    for (const e of exDays) {
      const hasRecord = e.recordKinds.size > 0;
      let beat = false;
      for (const [bucket, score] of [...e.buckets].sort((a, b) => cmpStr(a[0], b[0]))) {
        const k = `${e.exerciseId}\u0000${bucket}`;
        const prev = lastScore.get(k);
        if (prev != null && score - prev > 1e-6) beat = true;
        lastScore.set(k, score);
      }
      const isImprovement = beat && !hasRecord;
      if (hasRecord) {
        recordDays.push({ day: d.day, firstAt: e.firstAt, firstSeq: e.firstSeq, exerciseId: e.exerciseId });
        if (recorded++ < XP.record.maxExercisesPerDay) add(d.day, 'record', XP.record.xp, recordAttribute(e), { sessionId: e.recordSession ?? undefined, exerciseId: e.exerciseId });
      } else if (isImprovement && improved++ < XP.improvement.maxExercisesPerDay) add(d.day, 'improvement', XP.improvement.xp, e.attr, { exerciseId: e.exerciseId });
      let m = mastery.get(e.exerciseId);
      if (!m) mastery.set(e.exerciseId, (m = { days: [], name: e.name, category: e.category }));
      m.name = e.name;
      m.category = e.category;
      const xp = MASTERY.session + MASTERY.perSet * Math.min(e.sets, MASTERY.maxSets) + (hasRecord ? MASTERY.record : isImprovement ? MASTERY.improvement : 0);
      m.days.push({ day: d.day, xp, sets: e.sets, record: hasRecord });
    }
    const cardioMin = Math.floor(d.cardioSec / 60);
    if (cardioMin > 0) {
      cardioMinByDay.push([d.day, cardioMin]);
      add(d.day, 'cardio', Math.min(XP.cardio.maxPerDay, cardioMin * XP.cardio.xpPerMin), 'endurance');
    }
    if (d.mobilitySets > 0) mobilityDays.push(d.day);
  }

  // ── Weekly target and streak ──
  const breaks: [number, number][] = [];
  for (const b of data.breaks ?? []) {
    const from = b ? dayNum(b.from) : null;
    if (from == null) continue;
    const to = b.to == null ? Infinity : dayNum(b.to);
    if (to == null || to < from) continue;
    breaks.push([from, to]);
  }
  const onBreakDay = (n: number) => breaks.some(([f, t]) => f <= n && n <= t);
  const overlapsBreak = (w: number) => breaks.some(([f, t]) => f <= w + 6 && t >= w);
  let run = 0;
  let best = 0;
  const streakTimeline: [number, number][] = [];
  const planWeeks: number[] = [];
  const milestones: { id: string; day: number; xp: number }[] = [];
  if (countedDays.length) {
    let streakMilestone = 0;
    for (let w = weekOf(countedDays[0], weekStart); w <= thisWeek; w += 7) {
      const tds = weekTraining.get(w) ?? [];
      if (tds.length >= target) {
        const reachDay = tds[target - 1];
        add(reachDay, 'weekly_target', XP.weeklyTarget.xp, 'consistency');
        add(reachDay, 'streak', XP.streak.perWeek * Math.min(run, XP.streak.maxWeeks), 'consistency');
        run++;
        best = Math.max(best, run);
        streakTimeline.push([reachDay, run]);
        while (streakMilestone < STREAK_MILESTONES.length && run >= STREAK_MILESTONES[streakMilestone].at) {
          const m = STREAK_MILESTONES[streakMilestone++];
          milestones.push({ id: m.id, day: reachDay, xp: m.xp });
        }
        const plannedDays = tds.filter((t) => days.get(t)?.planned);
        if (plannedDays.length >= target) planWeeks.push(Math.max(reachDay, plannedDays[target - 1]));
      } else if (w === thisWeek || overlapsBreak(w)) {
        // The week in progress never breaks the streak; a break week that misses the target is skipped.
      } else run = 0;
    }
  }

  // ── Habits, steps, sleep, check-ins ──
  const habitPairs = new Map<number, Set<string>>();
  for (const h of data.habitsDone ?? []) {
    const day = h ? dayNum(h.date) : null;
    if (day == null || day > T || typeof h.habitId !== 'string') continue;
    let set = habitPairs.get(day);
    if (!set) habitPairs.set(day, (set = new Set()));
    set.add(h.habitId);
  }
  const habitDays = [...habitPairs.keys()].sort((a, b) => a - b);
  for (const day of habitDays) add(day, 'habit', Math.min(XP.habit.maxPerDay, habitPairs.get(day)!.size * XP.habit.xp), 'consistency');

  // Each day is judged against the goal in force that day (goal history), never today's goal,
  // and a goal under the healthy floor counts as the floor (rules.ts stepXpThreshold,
  // sleepXpThreshold; audit HH-2).
  // Earlier days keep the rule they were earned under (XP_FLOORS_FROM).
  const floorsFrom = dayNum(XP_FLOORS_FROM)!;
  const stepGoalOn = goalLookup(data.stepGoals, data.stepGoal);
  const steps = new Map<number, number>();
  for (const s of data.steps ?? []) {
    const day = s ? dayNum(s.date) : null;
    if (day == null || day > T || !finite(s.steps) || s.steps < 0) continue;
    steps.set(day, Math.max(steps.get(day) ?? 0, s.steps));
  }
  for (const day of [...steps.keys()].sort((a, b) => a - b)) {
    const goal = stepGoalOn(day);
    if (goal != null && steps.get(day)! >= stepXpThreshold(goal, day >= floorsFrom)) add(day, 'steps', XP.steps.xp, 'endurance');
  }

  const sleepGoalOn = goalLookup(data.sleepGoals, data.sleepGoalMin);
  const sleepNights: number[] = [];
  const sleep = new Map<number, number>();
  for (const s of data.sleep ?? []) {
    const day = s ? dayNum(s.date) : null;
    if (day == null || day > T || !finite(s.minutes) || s.minutes <= 0 || s.minutes > 24 * 60) continue;
    sleep.set(day, Math.max(sleep.get(day) ?? 0, s.minutes));
  }
  for (const day of [...sleep.keys()].sort((a, b) => a - b)) {
    const goal = sleepGoalOn(day);
    if (goal != null && sleep.get(day)! >= sleepXpThreshold(goal, day >= floorsFrom)) {
      sleepNights.push(day);
      add(day, 'sleep', XP.sleep.xp, 'recovery');
    }
  }

  const checkinDays = [...new Set((data.checkins ?? []).map(dayNum).filter((n): n is number => n != null && n <= T))].sort((a, b) => a - b);
  for (const day of checkinDays) add(day, 'checkin', XP.checkin.xp, 'recovery');

  // ── Planned rest days: no workout, a training day in the 3 days before, awarded once the day is over ──
  const restDays: number[] = [];
  if (restWeekdays.size) {
    const candidates = new Set<number>();
    for (const t of countedDays) for (let k = 1; k <= XP.restDay.afterDays; k++) if (t + k < T && isRestDay(t + k)) candidates.add(t + k);
    const perWeek = new Map<number, number>();
    for (const day of [...candidates].sort((a, b) => a - b)) {
      const d = days.get(day);
      // Light mobility work and short cardio don't cancel a rest day; any other workout does.
      if (d && (d.otherSets > 0 || d.cardioSec >= minCardioSec)) continue;
      restDays.push(day);
      const w = weekOf(day, weekStart);
      const n = perWeek.get(w) ?? 0;
      perWeek.set(w, n + 1);
      if (n < XP.restDay.maxPerWeek) add(day, 'rest_day', XP.restDay.xp, 'recovery');
    }
  }

  // ── Milestones: workouts and records ──
  WORKOUT_MILESTONES.forEach((m) => kept.length >= m.at && milestones.push({ id: m.id, day: kept[m.at - 1].day, xp: m.xp }));
  recordDays.sort((a, b) => a.day - b.day || a.firstAt - b.firstAt || a.firstSeq - b.firstSeq || cmpStr(a.exerciseId, b.exerciseId));
  RECORD_MILESTONES.forEach((m) => recordDays.length >= m.at && milestones.push({ id: m.id, day: recordDays[m.at - 1].day, xp: m.xp }));
  const milestoneOrder = new Map(MILESTONES.map((m, i) => [m.id, i]));
  milestones.sort((a, b) => a.day - b.day || milestoneOrder.get(a.id)! - milestoneOrder.get(b.id)!);
  for (const m of milestones) add(m.day, 'milestone', m.xp, null, { milestoneId: m.id });

  // ── Totals ──
  ev.sort((a, b) => a.day - b.day || SOURCE_ORDER.get(a.source)! - SOURCE_ORDER.get(b.source)!);
  const bySource = Object.fromEntries(XP_SOURCES.map((s) => [s, 0])) as Record<XpSource, number>;
  const attrIndex = new Map<Attribute, number>(ATTRIBUTES.map((a, i) => [a, i]));
  const attrXp = ATTRIBUTES.map(() => 0);
  let total = 0;
  const w0 = thisWeek - 25 * 7;
  const weekly = Array.from({ length: 26 }, () => 0);
  const weeklyAttr = ATTRIBUTES.map(() => Array.from({ length: 26 }, () => 0));
  const last28From = T - 27;
  let last28 = 0;
  const last28Attr = ATTRIBUTES.map(() => 0);
  // Running totals per day, for the day each level was reached.
  const perDay: { day: number; xp: number; attr: number[] }[] = [];
  for (const e of ev) {
    bySource[e.source] += e.xp;
    total += e.xp;
    const ai = e.attr ? attrIndex.get(e.attr)! : -1;
    if (ai >= 0) attrXp[ai] += e.xp;
    let last = perDay[perDay.length - 1];
    if (!last || last.day !== e.day) perDay.push((last = { day: e.day, xp: 0, attr: ATTRIBUTES.map(() => 0) }));
    last.xp += e.xp;
    if (ai >= 0) last.attr[ai] += e.xp;
    if (e.day >= w0) {
      const wi = Math.floor((weekOf(e.day, weekStart) - w0) / 7);
      weekly[wi] += e.xp;
      if (ai >= 0) weeklyAttr[ai][wi] += e.xp;
    }
    if (e.day >= last28From) {
      last28 += e.xp;
      if (ai >= 0) last28Attr[ai] += e.xp;
    }
  }
  const weeks = (vals: number[]): WeeklyXp[] => vals.map((xp, i) => ({ week: keyOf(w0 + i * 7), xp }));
  const reachedOn = (xpAt: (p: (typeof perDay)[number]) => number, threshold: number): DayKey | null => {
    let cum = 0;
    for (const p of perDay) {
      cum += xpAt(p);
      if (cum >= threshold) return keyOf(p.day);
    }
    return null;
  };
  const overall = levelProgress(total, 'overall');
  const attributes: AttributeState[] = ATTRIBUTES.map((key, i) => {
    const lp = levelProgress(attrXp[i], 'attribute');
    return {
      key,
      label: ATTRIBUTE_LABELS[key],
      ...lp,
      last28Xp: last28Attr[i],
      weekly: weeks(weeklyAttr[i]),
      levelSince: lp.level > 1 ? reachedOn((p) => p.attr[i], xpForLevel(lp.level, 'attribute')) : null,
    };
  });

  // ── Exercise mastery ──
  const rankTimeline: Partial<Record<Rank, { on: number; exerciseId: string }>> = {};
  const masteryStates: MasteryState[] = [];
  for (const [exerciseId, m] of mastery) {
    let cum = 0;
    let setsTotal = 0;
    let recordDayCount = 0;
    let rankIdx = 0;
    for (const d of m.days) {
      cum += d.xp;
      setsTotal += d.sets;
      if (d.record) recordDayCount++;
      while (rankIdx + 1 < RANKS.length && cum >= xpForLevel(RANK_FROM_LEVEL[RANKS[rankIdx + 1]], 'mastery')) {
        const r = RANKS[++rankIdx];
        const cur = rankTimeline[r];
        if (!cur || d.day < cur.on || (d.day === cur.on && exerciseId < cur.exerciseId)) rankTimeline[r] = { on: d.day, exerciseId };
      }
    }
    const lp = levelProgress(cum, 'mastery');
    const rank = rankForLevel(lp.level);
    const nr = nextRank(rank);
    masteryStates.push({
      exerciseId,
      name: m.name,
      category: m.category,
      ...lp,
      rank,
      next: nr ? { rank: nr, xp: xpForLevel(RANK_FROM_LEVEL[nr], 'mastery') } : null,
      days: m.days.length,
      workingSets: setsTotal,
      recordDays: recordDayCount,
      firstDate: keyOf(m.days[0].day),
      lastDate: keyOf(m.days[m.days.length - 1].day),
    });
  }
  masteryStates.sort((a, b) => b.xp - a.xp || cmpStr(b.lastDate, a.lastDate) || cmpStr(a.exerciseId, b.exerciseId));

  // ── Muscle groups per week, comebacks ──
  const allGroupWeeks: number[] = [];
  let groupsThisWeek = 0;
  {
    let week = NaN;
    let groups = new Set<string>();
    let done = false;
    for (const d of dayList) {
      const w = weekOf(d.day, weekStart);
      if (w !== week) {
        week = w;
        groups = new Set();
        done = false;
      }
      for (const e of d.exDays.values()) for (const g of e.groups) groups.add(g);
      if (!done && ALL_GROUPS.every((g) => groups.has(g))) {
        done = true;
        allGroupWeeks.push(d.day);
      }
      if (w === thisWeek) groupsThisWeek = ALL_GROUPS.filter((g) => groups.has(g)).length;
    }
  }
  const comebacks: number[] = [];
  for (let i = 1; i < trainingDays.length; i++) if (trainingDays[i] - trainingDays[i - 1] >= COMEBACK_GAP_DAYS) comebacks.push(trainingDays[i]);

  // ── Timeline ──
  const running = (days: number[]): [DayKey, number][] => {
    const out: [DayKey, number][] = [];
    let n = 0;
    for (const day of days) {
      n++;
      const last = out[out.length - 1];
      if (last && last[0] === keyOf(day)) last[1] = n;
      else out.push([keyOf(day), n]);
    }
    return out;
  };
  const runningSum = (pairs: [number, number][]): [DayKey, number][] => {
    let n = 0;
    return pairs.map(([day, v]) => [keyOf(day), (n += v)]);
  };
  const levels: (DayKey | null)[] = [null, null];
  {
    let cum = 0;
    for (const p of perDay) {
      cum += p.xp;
      while (cum >= xpForLevel(levels.length, 'overall')) levels.push(keyOf(p.day));
    }
  }
  const habitTotals: [number, number][] = habitDays.map((day) => [day, habitPairs.get(day)!.size]);
  const totals: Record<TimelineTotal, [DayKey, number][]> = {
    workouts: running(kept.map((s) => s.day)),
    trainingDays: running(trainingDays),
    records: running(recordDays.map((r) => r.day)),
    cardioMinutes: runningSum(cardioMinByDay),
    mobilityDays: running(mobilityDays),
    restDays: running(restDays),
    checkins: running(checkinDays),
    sleepGoalNights: running(sleepNights),
    habitsDone: runningSum(habitTotals),
    planWeeks: running([...planWeeks].sort((a, b) => a - b)),
  };
  const timeline: ProgressionTimeline = {
    totals,
    levels,
    ranks: Object.fromEntries(Object.entries(rankTimeline).map(([r, v]) => [r, { on: keyOf(v!.on), exerciseId: v!.exerciseId }])),
    streak: streakTimeline.map(([day, n]) => [keyOf(day), n]),
    allGroupWeeks: allGroupWeeks.map(keyOf),
    groupsThisWeek,
    comebacks: comebacks.map(keyOf),
  };

  const milestonesReached: MilestoneReached[] = milestones.map((m) => ({ id: m.id, on: keyOf(m.day) }));
  const state: ProgressionState = {
    asOf: keyOf(T),
    overall: { ...overall, levelSince: overall.level > 1 ? reachedOn((p) => p.xp, xpForLevel(overall.level, 'overall')) : null },
    attributes,
    mastery: masteryStates,
    streak: {
      weeks: run,
      best,
      target,
      thisWeek: (weekTraining.get(thisWeek) ?? []).length,
      onBreak: onBreakDay(T),
    },
    bySource,
    weekly: weeks(weekly),
    last28Xp: last28,
    milestones: milestonesReached,
    counts: {
      workouts: kept.length,
      trainingDays: trainingDays.length,
      workingSets,
      records: recordDays.length,
      cardioMinutes: cardioMinByDay.reduce((n, [, v]) => n + v, 0),
      mobilityDays: mobilityDays.length,
      restDays: restDays.length,
      checkins: checkinDays.length,
      sleepGoalNights: sleepNights.length,
      habitsDone: habitTotals.reduce((n, [, v]) => n + v, 0),
    },
    duplicateSessions: duplicateSessions.sort(cmpStr),
    timeline,
  };
  if (opts.events) {
    state.events = ev.map((e): XpEvent => {
      const out: XpEvent = { day: keyOf(e.day), source: e.source, xp: e.xp, attribute: e.attr };
      if (e.sessionId != null) out.sessionId = e.sessionId;
      if (e.exerciseId != null) out.exerciseId = e.exerciseId;
      if (e.milestoneId != null) out.milestoneId = e.milestoneId;
      return out;
    });
  }
  return state;
}

// ───────────────────────── One workout ─────────────────────────

/** Progression without one session and its records (the "before" side of a workout's XP). */
export function withoutSession(data: ProgressionData, sessionId: string): ProgressionData {
  return { ...data, sessions: data.sessions.filter((s) => s.id !== sessionId), records: data.records.filter((r) => r.sessionId !== sessionId) };
}

/**
 * What one saved workout added: the state with it minus the state without it (and its records),
 * per source, attribute and exercise. Pass `after` when the full state is already computed.
 * Removing a workout can also change limits elsewhere (a weekly target, a rest day, a cap), so
 * a source can be negative; the total is exactly the difference in overall XP.
 */
export function workoutXp(data: ProgressionData, sessionId: string, after: ProgressionState = computeProgression(data)): WorkoutXp {
  return xpBetween(computeProgression(withoutSession(data, sessionId)), after, sessionId);
}

/**
 * Both sides of one workout's with-vs-without comparison and the XP difference, for screens that
 * also compare other things between the two states (the achievements a workout earned, see
 * achievements.ts achievementsEarnedBetween). `xp` equals workoutXp(data, sessionId, after).
 */
export function workoutComparison(data: ProgressionData, sessionId: string, after: ProgressionState = computeProgression(data)): { before: ProgressionState; after: ProgressionState; xp: WorkoutXp } {
  const before = computeProgression(withoutSession(data, sessionId));
  return { before, after, xp: xpBetween(before, after, sessionId) };
}

/** The difference between a state without a workout (`before`) and with it (`after`). */
export function xpBetween(before: ProgressionState, after: ProgressionState, sessionId: string): WorkoutXp {
  const bySource: Partial<Record<XpSource, number>> = {};
  for (const s of XP_SOURCES) {
    const d = after.bySource[s] - before.bySource[s];
    if (d) bySource[s] = d;
  }
  const attributes: WorkoutXp['attributes'] = [];
  for (const a of after.attributes) {
    const b = before.attributes.find((x) => x.key === a.key)!;
    if (a.xp !== b.xp) attributes.push({ key: a.key, xp: a.xp - b.xp, levelBefore: b.level, levelAfter: a.level });
  }
  const beforeMastery = new Map(before.mastery.map((m) => [m.exerciseId, m]));
  const masteryDelta: WorkoutXp['mastery'] = [];
  for (const m of after.mastery) {
    const b = beforeMastery.get(m.exerciseId);
    const xp = m.xp - (b?.xp ?? 0);
    if (!xp && b) continue;
    masteryDelta.push({ exerciseId: m.exerciseId, name: m.name, xp, levelBefore: b?.level ?? 1, levelAfter: m.level, rankBefore: b?.rank ?? null, rankAfter: m.rank });
  }
  masteryDelta.sort((a, b) => b.xp - a.xp || cmpStr(a.exerciseId, b.exerciseId));
  return {
    sessionId,
    xp: after.overall.xp - before.overall.xp,
    bySource,
    overall: { before: before.overall.xp, after: after.overall.xp, levelBefore: before.overall.level, levelAfter: after.overall.level },
    attributes,
    mastery: masteryDelta,
  };
}

/** Empty input for `today` (no history): level 1 everywhere. Handy for previews and tests. */
export function emptyProgressionData(today: DayKey, weekStart = 0): ProgressionData {
  return { today, weekStart, sessions: [], records: [], cardio: [], habitsDone: [], steps: [], stepGoal: null, sleep: [], sleepGoalMin: null, checkins: [], restWeekdays: [], weeklyTarget: null, breaks: [] };
}
