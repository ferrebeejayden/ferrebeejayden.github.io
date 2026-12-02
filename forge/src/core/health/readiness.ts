/**
 * Readiness estimate (0–100) from whatever signals are available. Not a medical
 * assessment — it's a transparent weighted score with reasons.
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

export type ReadinessAdvice = 'train_normally' | 'train_monitor' | 'reduce_volume' | 'lighter_session' | 'rest_day';

export const ADVICE_TEXT: Record<ReadinessAdvice, string> = {
  train_normally: 'Train normally',
  train_monitor: 'Train normally — keep an eye on how you feel',
  reduce_volume: 'Reduce training volume (about 1 fewer set per exercise)',
  lighter_session: 'Consider a lighter session or active recovery',
  rest_day: 'Take a rest day',
};

export interface ReadinessResult {
  score: number | null;
  advice: ReadinessAdvice | null;
  reasons: string[];
  prioritizeSleep: boolean;
  components: { key: string; score: number; weight: number }[];
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function readiness(i: ReadinessInput): ReadinessResult {
  const comps: { key: string; score: number; weight: number; note?: string }[] = [];
  const goal = i.sleepGoalHours ?? 8;
  if (i.sleepHours != null) {
    const s = clamp01((i.sleepHours - 4) / (goal - 4));
    comps.push({ key: 'sleep', score: s, weight: 20, note: i.sleepHours < goal - 1 ? `Slept ${i.sleepHours.toFixed(1)} h (goal ${goal} h)` : i.sleepHours >= goal ? 'Met sleep goal' : undefined });
  }
  if (i.sleepQuality != null) comps.push({ key: 'sleep_quality', score: (i.sleepQuality - 1) / 4, weight: 10, note: i.sleepQuality <= 2 ? 'Poor sleep quality' : undefined });
  if (i.soreness != null) comps.push({ key: 'soreness', score: (5 - i.soreness) / 4, weight: 15, note: i.soreness >= 4 ? 'High muscle soreness' : undefined });
  if (i.stress != null) comps.push({ key: 'stress', score: (5 - i.stress) / 4, weight: 10, note: i.stress >= 4 ? 'High stress' : undefined });
  if (i.energy != null) comps.push({ key: 'energy', score: (i.energy - 1) / 4, weight: 15, note: i.energy <= 2 ? 'Low energy' : i.energy >= 4 ? 'Good energy' : undefined });
  if (i.motivation != null) comps.push({ key: 'motivation', score: (i.motivation - 1) / 4, weight: 5 });
  if (i.hrvMs != null && i.hrvBaseline) {
    const r = i.hrvMs / i.hrvBaseline;
    comps.push({ key: 'hrv', score: clamp01((r - 0.75) / 0.35), weight: 15, note: r < 0.85 ? 'HRV below your baseline' : r > 1.05 ? 'HRV above baseline' : undefined });
  }
  if (i.restingHr != null && i.restingHrBaseline) {
    const d = i.restingHr - i.restingHrBaseline;
    comps.push({ key: 'rhr', score: clamp01(1 - d / 10), weight: 10, note: d >= 5 ? `Resting HR ${Math.round(d)} bpm above baseline` : undefined });
  }
  if (i.loadRatio != null) {
    comps.push({ key: 'load', score: clamp01(1 - (i.loadRatio - 1) / 1), weight: 10, note: i.loadRatio > 1.4 ? 'Recent training load well above normal' : undefined });
  }
  if (!comps.length) return { score: null, advice: null, reasons: ['Complete a check-in to estimate readiness.'], prioritizeSleep: false, components: [] };
  const wsum = comps.reduce((a, c) => a + c.weight, 0);
  const score = Math.round((comps.reduce((a, c) => a + c.score * c.weight, 0) / wsum) * 100);
  const advice: ReadinessAdvice = score >= 75 ? 'train_normally' : score >= 60 ? 'train_monitor' : score >= 45 ? 'reduce_volume' : score >= 30 ? 'lighter_session' : 'rest_day';
  const reasons = comps.filter((c) => c.note).sort((a, b) => b.weight - a.weight).map((c) => c.note!) as string[];
  const prioritizeSleep = (i.sleepHours != null && i.sleepHours < 6.5) || (i.sleepQuality != null && i.sleepQuality <= 2);
  if (prioritizeSleep) reasons.push('Prioritise sleep tonight — it is the biggest recovery lever.');
  return { score, advice, reasons, prioritizeSleep, components: comps.map(({ key, score: s, weight }) => ({ key, score: s, weight })) };
}
