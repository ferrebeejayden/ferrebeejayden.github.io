/**
 * Readiness estimate (0–100) from whatever signals are available. Not a medical assessment —
 * it's a transparent weighted score with reasons, and it refuses to show a number when there
 * isn't enough to go on:
 *  - at least two inputs carrying at least MIN_WEIGHT of the possible weight, and
 *  - either a check-in answer, or (without a check-in) sleep logged on at least
 *    MIN_NIGHTS_WITHOUT_CHECKIN of the last 7 nights, so one stray reading never drives it.
 * Confidence reflects how much of the possible weight was present.
 */
export interface ReadinessInput {
  sleepHours?: number | null;
  sleepGoalHours?: number | null;
  sleepQuality?: number | null; // 1–5
  soreness?: number | null; // 1 (none) – 5 (very sore)
  stress?: number | null; // 1 (low) – 5 (high)
  energy?: number | null; // 1 (drained) – 5 (great)
  motivation?: number | null; // 1–5
  restingHr?: number | null;
  restingHrBaseline?: number | null;
  hrvMs?: number | null;
  hrvBaseline?: number | null;
  /** Hard sets in last 3 days ÷ typical 3-day average (1 = normal). */
  loadRatio?: number | null;
}

/** Context about data coverage, used to decide whether a score is meaningful. */
export interface ReadinessContext {
  /** A check-in exists for the day. Defaults to "any check-in answer is present". */
  hasCheckin?: boolean;
  /** Nights with sleep logged in the 7 days ending on the day (including last night). */
  sleepNights7?: number;
}

export type ReadinessAdvice = 'train_normally' | 'train_monitor' | 'reduce_volume' | 'lighter_session' | 'rest_day';
export type ReadinessConfidence = 'low' | 'medium' | 'high';
export type ReadinessComponentKey = 'sleep' | 'sleep_quality' | 'soreness' | 'stress' | 'energy' | 'motivation' | 'hrv' | 'rhr' | 'load';
/** What would make the estimate possible or better. */
export type ReadinessGap = 'checkin' | 'sleep' | 'sleep_history' | 'heart' | 'heart_baseline' | 'load_history';

export const ADVICE_TEXT: Record<ReadinessAdvice, string> = {
  train_normally: 'Train normally',
  train_monitor: 'Train normally — keep an eye on how you feel',
  reduce_volume: 'Reduce training volume (about 1 fewer set per exercise)',
  lighter_session: 'Consider a lighter session or active recovery',
  rest_day: 'Take a rest day',
};

export const COMPONENT_LABELS: Record<ReadinessComponentKey, string> = {
  sleep: 'Sleep duration',
  sleep_quality: 'Sleep quality',
  soreness: 'Soreness',
  stress: 'Stress',
  energy: 'Energy',
  motivation: 'Motivation',
  hrv: 'HRV vs baseline',
  rhr: 'Resting HR vs baseline',
  load: 'Training load',
};

/** Weight of each input in the score. */
export const COMPONENT_WEIGHTS: Record<ReadinessComponentKey, number> = { sleep: 20, sleep_quality: 10, soreness: 15, stress: 10, energy: 15, motivation: 5, hrv: 15, rhr: 10, load: 10 };
export const MAX_WEIGHT = Object.values(COMPONENT_WEIGHTS).reduce((a, b) => a + b, 0);
export const MIN_WEIGHT = 35;
export const MIN_COMPONENTS = 2;
export const MIN_NIGHTS_WITHOUT_CHECKIN = 3;

const CHECKIN_KEYS: ReadinessComponentKey[] = ['sleep_quality', 'soreness', 'stress', 'energy', 'motivation'];

export interface ReadinessResult {
  /** Null when there isn't enough information (see `enough` and `gaps`). */
  score: number | null;
  advice: ReadinessAdvice | null;
  reasons: string[];
  prioritizeSleep: boolean;
  /** Inputs that were available (also when the score is withheld). */
  components: { key: ReadinessComponentKey; score: number; weight: number }[];
  enough: boolean;
  confidence: ReadinessConfidence | null;
  /** Share of the possible weight that was present (0–1). */
  coverage: number;
  /** Missing inputs, most useful first. */
  gaps: ReadinessGap[];
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function confidenceFor(weight: number): ReadinessConfidence {
  return weight >= 70 ? 'high' : weight >= 50 ? 'medium' : 'low';
}

export function readiness(i: ReadinessInput, ctx: ReadinessContext = {}): ReadinessResult {
  const comps: { key: ReadinessComponentKey; score: number; weight: number; note?: string }[] = [];
  const W = COMPONENT_WEIGHTS;
  const goal = i.sleepGoalHours ?? 8;
  if (i.sleepHours != null) {
    const s = clamp01((i.sleepHours - 4) / (goal - 4));
    comps.push({ key: 'sleep', score: s, weight: W.sleep, note: i.sleepHours < goal - 1 ? `Slept ${i.sleepHours.toFixed(1)} h (goal ${goal} h)` : i.sleepHours >= goal ? 'Met sleep goal' : undefined });
  }
  if (i.sleepQuality != null) comps.push({ key: 'sleep_quality', score: (i.sleepQuality - 1) / 4, weight: W.sleep_quality, note: i.sleepQuality <= 2 ? 'Poor sleep quality' : undefined });
  if (i.soreness != null) comps.push({ key: 'soreness', score: (5 - i.soreness) / 4, weight: W.soreness, note: i.soreness >= 4 ? 'High muscle soreness' : undefined });
  if (i.stress != null) comps.push({ key: 'stress', score: (5 - i.stress) / 4, weight: W.stress, note: i.stress >= 4 ? 'High stress' : undefined });
  if (i.energy != null) comps.push({ key: 'energy', score: (i.energy - 1) / 4, weight: W.energy, note: i.energy <= 2 ? 'Low energy' : i.energy >= 4 ? 'Good energy' : undefined });
  if (i.motivation != null) comps.push({ key: 'motivation', score: (i.motivation - 1) / 4, weight: W.motivation });
  if (i.hrvMs != null && i.hrvBaseline) {
    const r = i.hrvMs / i.hrvBaseline;
    comps.push({ key: 'hrv', score: clamp01((r - 0.75) / 0.35), weight: W.hrv, note: r < 0.85 ? 'HRV below your baseline' : r > 1.05 ? 'HRV above baseline' : undefined });
  }
  if (i.restingHr != null && i.restingHrBaseline) {
    const d = i.restingHr - i.restingHrBaseline;
    comps.push({ key: 'rhr', score: clamp01(1 - d / 10), weight: W.rhr, note: d >= 5 ? `Resting HR ${Math.round(d)} bpm above baseline` : undefined });
  }
  if (i.loadRatio != null) {
    comps.push({ key: 'load', score: clamp01(1 - (i.loadRatio - 1) / 1), weight: W.load, note: i.loadRatio > 1.4 ? 'Recent training load well above normal' : undefined });
  }

  const hasCheckin = ctx.hasCheckin ?? comps.some((c) => c.key !== 'sleep_quality' && CHECKIN_KEYS.includes(c.key));
  const checkinAnswer = hasCheckin && comps.some((c) => CHECKIN_KEYS.includes(c.key));
  const nights = ctx.sleepNights7 ?? (i.sleepHours != null ? 1 : 0);
  const weight = comps.reduce((a, c) => a + c.weight, 0);
  const coverage = weight / MAX_WEIGHT;
  const enough = comps.length >= MIN_COMPONENTS && weight >= MIN_WEIGHT && (checkinAnswer || nights >= MIN_NIGHTS_WITHOUT_CHECKIN);

  const gaps: ReadinessGap[] = [];
  if (!hasCheckin) gaps.push('checkin');
  if (i.sleepHours == null) gaps.push('sleep');
  else if (!hasCheckin && nights < MIN_NIGHTS_WITHOUT_CHECKIN) gaps.push('sleep_history');
  if (i.hrvMs == null && i.restingHr == null) gaps.push('heart');
  else if (!comps.some((c) => c.key === 'hrv' || c.key === 'rhr')) gaps.push('heart_baseline');
  if (i.loadRatio == null) gaps.push('load_history');

  const publicComps = comps.map(({ key, score: s, weight: w }) => ({ key, score: s, weight: w }));
  if (!enough) {
    return {
      score: null,
      advice: null,
      reasons: [comps.length ? 'Not enough data for a readiness estimate yet.' : 'Complete a check-in to estimate readiness.'],
      prioritizeSleep: false,
      components: publicComps,
      enough: false,
      confidence: null,
      coverage,
      gaps,
    };
  }
  const score = Math.round((comps.reduce((a, c) => a + c.score * c.weight, 0) / weight) * 100);
  const advice: ReadinessAdvice = score >= 75 ? 'train_normally' : score >= 60 ? 'train_monitor' : score >= 45 ? 'reduce_volume' : score >= 30 ? 'lighter_session' : 'rest_day';
  const reasons = comps
    .filter((c) => c.note)
    .sort((a, b) => b.weight - a.weight)
    .map((c) => c.note!) as string[];
  const prioritizeSleep = (i.sleepHours != null && i.sleepHours < 6.5) || (i.sleepQuality != null && i.sleepQuality <= 2);
  if (prioritizeSleep) reasons.push('Consider an earlier night — more sleep usually helps you recover between sessions.');
  // Sleep duration is the largest single input: without it the estimate is never "high" confidence.
  const conf = confidenceFor(weight);
  const confidence = conf === 'high' && i.sleepHours == null ? 'medium' : conf;
  return { score, advice, reasons, prioritizeSleep, components: publicComps, enough: true, confidence, coverage, gaps };
}

/** Plain-language "how to fill this gap" text for the UI. */
export const GAP_TEXT: Record<ReadinessGap, { title: string; how: string }> = {
  checkin: { title: 'Today’s check-in', how: 'Answer a few quick questions about soreness, stress and energy (about 20 seconds).' },
  sleep: { title: 'Last night’s sleep', how: 'Log your bedtime and wake time on the Sleep screen.' },
  sleep_history: { title: 'A few nights of sleep', how: `Without a check-in, Forge needs sleep logged on at least ${MIN_NIGHTS_WITHOUT_CHECKIN} of the last 7 nights.` },
  heart: { title: 'Resting heart rate or HRV', how: 'Optional. Add morning readings on the Recovery screen (Resting heart rate and HRV rows), or sync them from a watch in the iPhone or Android app.' },
  heart_baseline: { title: 'Heart-rate baseline', how: 'Resting HR and HRV are compared with your own median, which needs readings on at least 5 of the last 30 days.' },
  load_history: { title: 'Training history', how: 'Training load is compared with your usual, which needs a few weeks of logged workouts.' },
};

export const CONFIDENCE_TEXT: Record<ReadinessConfidence, string> = {
  low: 'Low confidence — only a few inputs',
  medium: 'Medium confidence',
  high: 'High confidence — most inputs available',
};

/** Below this score, progression holds when the user opted in (core/training/progression). */
export const READINESS_HOLD_BELOW = 40;

/**
 * What a readiness score does to today's workout, in words. By default readiness is only a
 * suggestion and never changes the numbers; with "Let readiness hold progression" on (Recovery),
 * a score under 40 keeps suggested weights and reps at last time's. Null when there is nothing
 * to say (no score, or a score that changes nothing).
 */
export function readinessWorkoutText(score: number | null, holds: boolean): string | null {
  if (score == null) return null;
  if (holds) return score < READINESS_HOLD_BELOW ? 'Today’s suggested weights and reps stay at last time’s, because you turned this on in Recovery.' : null;
  return score < 45 ? 'Your workout numbers won’t change for this. It’s up to you to hold or go lighter.' : null;
}
