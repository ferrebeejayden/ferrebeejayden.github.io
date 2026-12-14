/**
 * Training splits explained and compared, for the plan builder.
 *
 * `SPLIT_INFO` describes every split the generator builds: the days it fits, who it suits, its
 * advantages and trade-offs, and how recovery works. `recommendSplits` builds each split that
 * fits the user's days with their answers, so the options can be compared on real numbers
 * (sessions, how often each muscle group is trained, session length, weekly sets). Exactly one
 * option is marked as fitting the user best: the split `chooseSplit` picks for the same answers.
 * No split is best for everyone, so the wording never says so.
 *
 * Deterministic and offline, like the generator.
 */
import { FOCUS_AREA_INFO, SPLIT_LABELS, type ExerciseLookup, type PlanDraft, type PlanGoal, type PlanLevel, type PlanScheduleMode, type PlanSession, type SplitRecommendation } from './planTypes';
import { MUSCLE_GROUPS, MUSCLE_LABELS, type FocusArea, type MuscleGroup, type MuscleId } from '../types';
import { chooseSplit, DAYS_RANGE, generatePlan, isRecoverySession, listJoin, resolveFocus, SPLITS_BY_DAYS, splitOptions, type GeneratedSplit, type GeneratorInput } from './planGenerator';
import { isLightWork, sessionSeconds, weeklyGroupSets, weeklyVolume, weeklyWorkingSets } from './planResolve';
import { getSlot, type SlotId } from './slots';

/** What a split is like for one number of days. */
export interface SplitDetails {
  /** "Push / Pull / Legs ×2". */
  name: string;
  /** Who it suits: completes "Suits you if …". */
  suits: string;
  advantages: readonly string[];
  tradeoffs: readonly string[];
  /** How recovery works between sessions. */
  recovery: string;
}

export interface SplitInfo extends Omit<SplitDetails, 'name'> {
  label: string;
  /** Days per week it fits on fixed weekdays (a five-day rotation also offers push/pull/legs). */
  days: readonly number[];
  /** Name per number of days. */
  names: Readonly<Partial<Record<number, string>>>;
  /** Lines that replace the general ones for one number of days. */
  byDays?: Readonly<Partial<Record<number, Partial<Omit<SplitDetails, 'name'>>>>>;
}

type SplitText = Omit<SplitInfo, 'label' | 'days'>;

const TEXT: Record<GeneratedSplit, SplitText> = {
  full_body: {
    names: { 1: 'Full body', 2: 'Full body A/B', 3: 'Full body A/B/C', 7: 'Full body A/B/C + active recovery' },
    suits: 'you train two or three days a week, are newer to lifting, or want every muscle trained often',
    advantages: ['Every session trains every major muscle, so a missed day costs little.', 'The main lifts are practised often, which helps you learn them.'],
    tradeoffs: ['Each session has room for only one or two exercises per muscle.', 'Heavy lower- and upper-body lifts in the same session can be tiring.'],
    recovery: 'A day off between sessions gives each muscle about 48 hours before it is trained again.',
    byDays: {
      1: {
        suits: 'one day a week is what you have',
        advantages: ['One session covers every major muscle.', 'Easy to keep up with a busy week.'],
        tradeoffs: ['Each muscle is trained once a week with only a few sets, so progress is slower than with more days.'],
        recovery: 'A full week between sessions, so recovery is never the limit.',
      },
      7: {
        suits: 'you want to move every day but lift hard only three times a week',
      },
    },
  },
  upper_lower: {
    names: { 2: 'Upper / Lower', 4: 'Upper / Lower ×2', 6: 'Upper / Lower ×3', 7: 'Upper / Lower ×3 + active recovery' },
    suits: 'you want each muscle trained twice a week in simple, balanced sessions',
    advantages: ['Each muscle twice a week, which suits both muscle growth and strength.', 'Simple to follow: upper and lower days take turns.'],
    tradeoffs: ['Upper days hold a lot (chest, back, shoulders and arms), so they run longer.', 'Fewer exercises per muscle in a session than a body-part split.'],
    recovery: 'Upper and lower days take turns, so one half of the body rests while the other trains.',
    byDays: {
      2: {
        suits: 'you have two days and like a clear upper day and lower day',
        advantages: ['More exercises per muscle than two full-body sessions.', 'Each session has one clear focus.'],
        tradeoffs: ['Each muscle is trained once a week.'],
      },
      6: {
        suits: 'you can train six days and want short, frequent sessions',
        advantages: ['Each muscle three times a week, with A, B and C versions for variety.', 'Sessions stay shorter because the week does the work.'],
        tradeoffs: ['Six days a week leaves one rest day, so sleep and food matter more.', 'Muscles come back every other day, so keep a rep or two in reserve.'],
      },
    },
  },
  ulf: {
    names: { 3: 'Upper / Lower / Full body' },
    suits: 'you have three days and want each muscle trained twice without long sessions',
    advantages: ['Each muscle about twice a week from three sessions.', 'Shorter sessions than three full-body days with the same coverage.'],
    tradeoffs: ['The full-body day is busy, so each muscle gets only a few sets there.', 'Works best with a rest day between sessions.'],
    recovery: 'Upper and lower days rest the other half of the body, and the full-body day comes after a rest day.',
  },
  ppl: {
    names: { 3: 'Push / Pull / Legs', 5: 'Push / Pull / Legs rotation', 6: 'Push / Pull / Legs ×2', 7: 'Push / Pull / Legs ×2 + active recovery' },
    suits: 'you like one clear focus per session and can train six days a week',
    advantages: ['Each session has one focus, so each muscle gets several exercises.', 'Pushing and pulling muscles rest while the others train.'],
    tradeoffs: ['Six days a week is a big commitment.', 'Missing a day pushes that muscle group back until the next round.'],
    recovery: 'Push, pull and legs take turns, so each muscle rests about 72 hours between sessions.',
    byDays: {
      3: {
        suits: 'you have three longer sessions and like one clear focus per day',
        advantages: ['Each session has one focus with plenty of work for each muscle.', 'Easy to follow and to progress.'],
        tradeoffs: ['Each muscle is trained once a week.', 'Missing a day means that muscle group waits a full week.'],
        recovery: 'Each muscle group gets a full week before its next session.',
      },
      5: {
        suits: 'your days change from week to week and you would rather follow a sequence than fixed weekdays',
        advantages: ['The sequence carries on whatever the weekday, so a busy day just moves everything along.', 'Each session has one focus with several exercises per muscle.'],
        tradeoffs: ['Each muscle is trained a little under twice a week on average.', 'Training days move around the week.'],
      },
    },
  },
  ppl_upper: {
    names: { 4: 'Push / Pull / Legs + Upper' },
    suits: 'your focus is on the upper body and you have four days',
    advantages: ['Chest, back, shoulders and arms are trained twice a week.', 'Push, pull and legs days keep sessions focused.'],
    tradeoffs: ['Legs are trained once a week, so they get less work than the upper body.'],
    recovery: 'Upper-body muscles get two or more days between their two sessions; legs get a full week.',
  },
  ul_ppl: {
    names: { 5: 'Upper / Lower + Push / Pull / Legs', 7: 'Upper / Lower + Push / Pull / Legs + active recovery' },
    suits: 'you can train five days and want variety with each muscle trained about twice a week',
    advantages: ['Each muscle about twice a week across five sessions.', 'Mixes upper and lower days with focused push, pull and legs days.'],
    tradeoffs: ['Five days a week takes planning around work and life.', 'Some muscles come back after two days, for example chest on the upper and push days.'],
    recovery: 'Rest days sit between the upper/lower half and the push/pull/legs half, so each muscle gets about 48 hours or more.',
  },
  pairs_ul: {
    names: { 5: 'Chest & back, Shoulders & arms, Legs + Upper / Lower' },
    suits: 'you have five days and some experience, and want extra upper-body work',
    advantages: ['Chest with back and shoulders with arms: muscles that do not tire each other share a day.', 'Upper and lower days give every muscle a second session.'],
    tradeoffs: ['The upper body gets three days to two for the lower body, so it suits an upper-body focus.', 'Five days a week takes planning.'],
    recovery: 'Each muscle gets two sessions a week, at least 48 hours apart.',
  },
  arnold: {
    names: { 3: 'Arnold split', 6: 'Arnold split ×2', 7: 'Arnold split ×2 + active recovery' },
    suits: 'you are experienced, can train six days and want extra upper-body work',
    advantages: ['Chest with back and shoulders with arms, so each upper-body session is efficient.', 'Every muscle is trained twice a week with A and B versions.'],
    tradeoffs: ['Six days a week is demanding and suits experienced lifters.', 'Shoulders also work hard on the chest-and-back day, so watch how they feel.'],
    recovery: 'The three-day block repeats, so each muscle rests about 72 hours between sessions.',
  },
  bro: {
    names: { 4: 'Bodybuilding split', 5: 'Classic body-part split' },
    suits: 'you are experienced and enjoy long sessions with several exercises per muscle',
    advantages: ['Several exercises per muscle in one session, from different angles.', 'Muscles that do not tire each other share a day.'],
    tradeoffs: ['Long sessions for the muscles trained that day.'],
    recovery: 'Each muscle group gets several days before its next session.',
    byDays: {
      4: {
        advantages: ['Chest with back and shoulders with arms, a legs day and an upper day, so the upper body is trained twice.', 'Several exercises per muscle from different angles.'],
        tradeoffs: ['Legs are trained once a week.', 'Long upper-body sessions.'],
        recovery: 'Upper-body muscles get at least 48 hours between sessions; legs get a full week.',
      },
      5: {
        suits: 'you enjoy training one muscle group per session and have plenty of time',
        advantages: ['One muscle group per day: lots of exercises and angles for it.', 'Simple to follow and to plan around.'],
        tradeoffs: ['Most muscles are trained directly once a week; for most people twice a week works better for muscle growth.', 'Missing a day means that muscle group waits a full week.'],
        recovery: 'Each muscle group gets a full week before its next session.',
      },
    },
  },
  priority: {
    names: { 5: 'Muscle priority: Upper / Lower + focus day' },
    suits: 'some muscles matter more to you or are lagging, and you have five days',
    advantages: ['Your focus muscles are trained three times a week: two upper or lower days plus a focus day.', 'Every other muscle still trains twice a week.'],
    tradeoffs: ['The focus day adds work for the muscles it trains, so keep a rep or two in reserve there.', 'Less variety for the muscles you did not pick.'],
    recovery: 'Upper and lower days take turns around a mid-week focus day, with a rest day before the second half of the week.',
  },
};

/** Lines added for seven free days (hard sessions plus active recovery). */
const SEVEN_DAYS = {
  advantages: ['Active-recovery days (an easy walk or ride, mobility and stretching) keep you moving without adding fatigue.'],
  tradeoffs: ['Six hard sessions at most: seven hard days a week would leave no time to recover.'],
  recovery: 'Active-recovery days fill the rest of the week.',
};

const daysOf = (split: GeneratedSplit) =>
  Object.entries(SPLITS_BY_DAYS)
    .filter(([, list]) => list.includes(split))
    .map(([d]) => Number(d));

/** Every split the generator builds, explained. */
export const SPLIT_INFO: Readonly<Record<GeneratedSplit, SplitInfo>> = (() => {
  const out = {} as Record<GeneratedSplit, SplitInfo>;
  for (const s of Object.keys(TEXT) as GeneratedSplit[]) out[s] = { label: SPLIT_LABELS[s], days: daysOf(s), ...TEXT[s] };
  return out;
})();

/** The split's name for a number of days ("Push / Pull / Legs ×2"). */
export function splitName(split: GeneratedSplit, days: number): string {
  return SPLIT_INFO[split].names[days] ?? SPLIT_INFO[split].label;
}

/** The split's description for one number of days, with the lines for seven days added. */
export function splitDetails(split: GeneratedSplit, days: number): SplitDetails {
  const info = SPLIT_INFO[split];
  // Seven days hold the six-day week's hard sessions, so they share its lines unless they have their own.
  const over = info.byDays?.[days] ?? (days >= 7 ? info.byDays?.[6] : undefined) ?? {};
  const seven = days >= 7;
  const recovery = over.recovery ?? info.recovery;
  return {
    name: splitName(split, days),
    suits: over.suits ?? info.suits,
    advantages: [...(over.advantages ?? info.advantages), ...(seven ? SEVEN_DAYS.advantages : [])],
    tradeoffs: [...(over.tradeoffs ?? info.tradeoffs), ...(seven ? SEVEN_DAYS.tradeoffs : [])],
    recovery: seven ? `${recovery} ${SEVEN_DAYS.recovery}` : recovery,
  };
}

// ── Comparing options ────────────────────────────────────────────────────────

const GOAL_PHRASE: Record<PlanGoal, string> = {
  hypertrophy: 'want to build muscle',
  strength: 'want to get stronger',
  powerlifting: 'want a stronger squat, bench and deadlift',
  general: 'want all-round fitness',
};
const LEVEL_PHRASE: Record<PlanLevel, string> = {
  beginner: 'are newer to lifting',
  intermediate: 'have some training behind you',
  advanced: 'are an experienced lifter',
};
/** Muscle groups compared between options (core is trained alongside everything). */
const COMPARED: readonly MuscleGroup[] = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs'];
/** Muscles whose recovery between sessions is checked; big ones need about 48 hours. */
const BIG: readonly MuscleId[] = ['chest', 'lats', 'upper_back', 'quads', 'hamstrings', 'glutes'];
const SMALL: readonly MuscleId[] = ['front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'calves'];
/** Direct sets in one session that count as training a muscle (one set in passing does not). */
const DIRECT_MIN = 2;

const clampDays = (d: number) => Math.max(DAYS_RANGE.min, Math.min(DAYS_RANGE.max, Math.round(d) || 3));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const round1 = (n: number) => Math.round(n * 10) / 10;
const rotationScale = (d: Pick<PlanDraft, 'cycle' | 'scheduleMode'>) => (d.scheduleMode === 'rotation' && d.cycle.length ? 7 / d.cycle.length : 1);

/**
 * Direct working sets per muscle in one session: the exercise's primary muscles that its slot is
 * there to train (a back extension on a back day trains the lower back, not another legs day).
 */
function directSets(s: Pick<PlanSession, 'exercises'>, lookup: ExerciseLookup): Map<MuscleId, number> {
  const out = new Map<MuscleId, number>();
  for (const e of s.exercises) {
    if (isLightWork(e, lookup)) continue;
    const own = lookup(e.exerciseId)?.primary ?? [];
    const intent = getSlot(e.slot as SlotId)?.primary;
    const meant = intent ? own.filter((m) => intent.includes(m)) : [];
    for (const m of meant.length ? meant : own) out.set(m, (out.get(m) ?? 0) + e.sets);
  }
  return out;
}

/** Hard sessions by day of the cycle (active-recovery days and rest days are null). */
function hardDays(d: PlanDraft): (PlanSession | null)[] {
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  return d.cycle.map((k) => {
    const s = k ? byKey.get(k) : undefined;
    return s && !isRecoverySession(s) ? s : null;
  });
}

/**
 * The muscles that say how often a group is trained (shrugs on a shoulder day or a back extension
 * on a back day do not make another back or legs day).
 */
const KEY_MUSCLES: Record<MuscleGroup, readonly MuscleId[]> = {
  Chest: ['chest'],
  Back: ['lats', 'upper_back'],
  Shoulders: ['side_delts', 'rear_delts'],
  Arms: ['biceps', 'triceps'],
  Legs: ['quads', 'hamstrings', 'glutes'],
  Core: ['abs', 'obliques'],
};

/**
 * Times a week each muscle group is trained directly: the most sessions any of its key muscles
 * gets at least two direct sets in (biceps on pull days and triceps on push days make arms twice
 * a week with push/pull/legs twice).
 */
export function groupFrequency(d: PlanDraft, lookup: ExerciseLookup): Partial<Record<MuscleGroup, number>> {
  const scale = rotationScale(d);
  const perMuscle = new Map<MuscleId, number>();
  for (const s of hardDays(d)) {
    if (!s) continue;
    for (const [m, n] of directSets(s, lookup)) if (n >= DIRECT_MIN) perMuscle.set(m, (perMuscle.get(m) ?? 0) + scale);
  }
  const out: Partial<Record<MuscleGroup, number>> = {};
  for (const g of Object.keys(MUSCLE_GROUPS) as MuscleGroup[]) {
    const n = Math.max(0, ...KEY_MUSCLES[g].map((m) => perMuscle.get(m) ?? 0));
    if (n) out[g] = round1(n);
  }
  return out;
}

/** Fewest days between two sessions that train a muscle directly (the cycle length when trained once). */
function recoveryGaps(d: PlanDraft, lookup: ExerciseLookup): Map<MuscleId, number> {
  const L = d.cycle.length;
  const days = new Map<MuscleId, number[]>();
  hardDays(d).forEach((s, day) => {
    if (!s) return;
    for (const [m, n] of directSets(s, lookup)) if (n >= DIRECT_MIN) days.set(m, [...(days.get(m) ?? []), day]);
  });
  const out = new Map<MuscleId, number>();
  for (const [m, list] of days) {
    let gap = L;
    for (let i = 0; i < list.length && list.length > 1; i++) {
      const next = i + 1 < list.length ? list[i + 1]! : list[0]! + L;
      gap = Math.min(gap, next - list[i]!);
    }
    out.set(m, gap);
  }
  return out;
}

const hoursText = (days: number) => (days >= 7 ? 'a full week' : days >= 4 ? `at least ${days} days` : `at least ${days * 24} hours`);
const muscleList = (ms: readonly MuscleId[]) => listJoin(ms.map((m) => MUSCLE_LABELS[m].toLowerCase()));

/** How recovery works in this plan, from the days its sessions fall on. */
function recoveryText(d: PlanDraft, lookup: ExerciseLookup, fallback: string): string {
  const gaps = recoveryGaps(d, lookup);
  const big = BIG.filter((m) => gaps.has(m));
  const small = SMALL.filter((m) => gaps.has(m));
  if (!big.length && !small.length) return fallback;
  const gap = (m: MuscleId) => gaps.get(m)!;
  const tightBig = big.filter((m) => gap(m) < 2);
  const tightSmall = small.filter((m) => gap(m) < 2);
  const minOf = (ms: readonly MuscleId[]) => Math.min(...ms.map(gap));
  let text: string;
  // Muscle names are plural ("quads") except chest and upper back.
  const verb = (ms: readonly MuscleId[], one: string, many: string) => (ms.length === 1 && !MUSCLE_LABELS[ms[0]!].endsWith('s') ? one : many);
  if (tightBig.length) text = `${cap(muscleList(tightBig))} ${verb(tightBig, 'is', 'are')} trained on back-to-back days, so keep a rep or two in reserve on the first of them.`;
  else if (tightSmall.length)
    text = `${big.length ? `Big muscles get ${hoursText(minOf(big))} before they are trained again; ` : ''}${muscleList(tightSmall)} sometimes ${verb(tightSmall, 'comes', 'come')} back the next day, which smaller muscles recover from quickly.`;
  else {
    const all = minOf([...big, ...small]);
    text = all >= 7 ? 'Each muscle gets a full week to recover before its next session.' : `Every muscle gets ${hoursText(all)} before it is trained hard again.`;
  }
  if (d.sessions.some(isRecoverySession)) text += ' Active-recovery days are easy on purpose, so they do not add fatigue.';
  return cap(text);
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
const timesWord = (n: number) => {
  const r = Math.max(1, Math.round(n));
  const t = r === 1 ? 'once' : r === 2 ? 'twice' : `${numberWord(r)} times`;
  return Number.isInteger(n) ? t : `about ${t}`;
};

/** "Chest, back, shoulders and arms twice a week, legs once a week." */
function frequencyLine(freq: Partial<Record<MuscleGroup, number>>): string {
  const byWord = new Map<string, { n: number; groups: string[] }>();
  const none: string[] = [];
  for (const g of COMPARED) {
    const n = freq[g] ?? 0;
    if (!n) {
      none.push(g.toLowerCase());
      continue;
    }
    const w = timesWord(n);
    const entry = byWord.get(w) ?? { n, groups: [] };
    entry.groups.push(g.toLowerCase());
    byWord.set(w, entry);
  }
  const parts = [...byWord.entries()].sort((p, q) => q[1].n - p[1].n).map(([w, e]) => `${listJoin(e.groups)} ${w} a week`);
  if (byWord.size === 1 && !none.length) return `Trains every muscle group ${[...byWord.keys()][0]} a week.`;
  const tail = none.length ? `; ${listJoin(none)} only through the bigger lifts` : '';
  return `Trains ${parts.join(', ')}${tail}.`;
}

/** Weekly sets for a focus area (upper chest counts incline pressing only). */
function focusSets(d: PlanDraft, a: FocusArea, lookup: ExerciseLookup, muscles: Partial<Record<MuscleId, number>>): number {
  const info = FOCUS_AREA_INFO[a];
  if (!info.patterns) return Math.max(0, ...info.muscles.map((m) => muscles[m] ?? 0));
  const scale = rotationScale(d);
  const byKey = new Map(d.sessions.map((s) => [s.key, s]));
  let n = 0;
  for (const k of d.cycle) {
    const s = k ? byKey.get(k) : undefined;
    if (!s) continue;
    for (const e of s.exercises) {
      const x = lookup(e.exerciseId);
      if (x && info.patterns.includes(x.pattern) && x.primary.some((m) => info.muscles.includes(m))) n += e.sets * scale;
    }
  }
  return n;
}

/** Average minutes of the hard sessions, rounded to 5. */
function averageMinutes(d: PlanDraft, lookup: ExerciseLookup): number {
  const hard = d.sessions.filter((s) => !isRecoverySession(s));
  if (!hard.length) return 0;
  const seconds = hard.reduce((t, s) => t + sessionSeconds(s, lookup), 0) / hard.length;
  return Math.max(5, Math.round(seconds / 60 / 5) * 5);
}

/**
 * Every split that fits the user's days, built with their answers and compared. Listed in the
 * builder's order (`splitOptions`); exactly one is `recommended` (the split `chooseSplit` picks,
 * whatever split the input names).
 */
export function recommendSplits(input: GeneratorInput, lookup: ExerciseLookup): SplitRecommendation[] {
  const days = clampDays(input.daysPerWeek);
  const mode: PlanScheduleMode = input.scheduleMode;
  const choice = chooseSplit({ ...input, daysPerWeek: days, split: null });
  const options = splitOptions(days, mode);
  const best = options.includes(choice.split) ? choice.split : options[0]!;
  // Focus areas, extra emphasis first.
  const focus = [...resolveFocus(input).entries()].sort((p, q) => (p[1] === q[1] ? 0 : p[1] === 'emphasis' ? -1 : 1)).map(([a]) => a);
  const minutes = Math.round(input.sessionMinutes) || 60;

  return options.map((split) => {
    const draft = generatePlan({ ...input, daysPerWeek: days, split }, lookup);
    const details = splitDetails(split, days);
    const recommended = split === best;
    const frequency = groupFrequency(draft, lookup);
    const muscles = weeklyVolume(draft, lookup).muscles;
    const byKey = new Map(draft.sessions.map((s) => [s.key, s]));
    const sessions = draft.cycle.flatMap((k) => (k && byKey.has(k) ? [byKey.get(k)!.name] : []));

    const why: string[] = recommended
      ? [`Suggested for you because you can train ${numberWord(days)} day${days === 1 ? '' : 's'} a week for about ${minutes} minutes, ${GOAL_PHRASE[input.goal]} and ${LEVEL_PHRASE[input.level]}.`, choice.reason]
      : [`Suits you if ${details.suits}.`];
    why.push(frequencyLine(frequency));
    if (focus.length) {
      const parts = focus.slice(0, 3).map((a) => `${FOCUS_AREA_INFO[a].label.toLowerCase()} about ${Math.round(focusSets(draft, a, lookup, muscles))}`);
      why.push(`Your focus areas get ${listJoin(parts)} sets a week here.`);
    }

    const short = draft.reasons?.find((r) => r.startsWith('With this much time'));
    return {
      split,
      daysPerWeek: days,
      name: details.name,
      sessions,
      recommended,
      why,
      frequency,
      sessionMinutes: averageMinutes(draft, lookup),
      weeklySets: weeklyGroupSets(draft, lookup),
      workingSets: weeklyWorkingSets(draft, lookup),
      recovery: recoveryText(draft, lookup, details.recovery),
      advantages: [...details.advantages],
      tradeoffs: short ? [...details.tradeoffs, short] : [...details.tradeoffs],
    };
  });
}
