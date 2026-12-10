/**
 * Per-exercise coaching rules: next-session targets (progression.ts, with its methodFor choice:
 * load and reps, reps only, time or distance),
 * rest periods (rest.ts), plateaus (stats.ts) and equipment-aware exercise swaps.
 */
import { dayKey, formatDay } from '../dates';
import { resolvedRir } from '../training/load';
import { methodFor, PROGRESSION_METHOD_LABELS, secondsText, suggestProgression, type ProgressionMethod, type ProgressionSuggestion } from '../training/progression';
import { recommendRest } from '../training/rest';
import { detectPlateau } from '../training/stats';
import { EQUIPMENT_LABELS, type EquipmentType, type FitnessGoal } from '../types';
import { formatDistance, fromKg, trimNumber, type DistanceUnit, type WeightUnit } from '../units';

import type { CoachAlternative, CoachExercise, CoachSession, Recommendation } from './types';

const kg = (v: number, u: WeightUnit, d = 2) => `${trimNumber(fromKg(v, u), d)} ${u}`;

/** The number the user enters, in their unit and the load type's terms ("20 kg/side", "15 kg assist"). */
export function weightLabel(w: number | null, loadType: CoachExercise['loadType'], u: WeightUnit): string {
  if (w == null) return 'bodyweight';
  switch (loadType) {
    case 'per_side':
      return `${kg(w, u)}/side`;
    case 'per_dumbbell':
      return `${kg(w, u)} each`;
    case 'assisted':
      return `${kg(w, u)} assistance`;
    case 'bodyweight_added':
      return w > 0 ? `bodyweight + ${kg(w, u)}` : 'bodyweight';
    case 'none':
      return 'bodyweight';
    default:
      return kg(w, u);
  }
}

const workingSets = (s: CoachSession) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && (x.reps ?? 0) > 0);

const doneSets = (s: CoachSession) => s.sets.filter((x) => x.completed && x.setType !== 'warmup');

/** "100 × 8, 8, 7 @ 2 RIR", "20 kg · 0:45, 0:40" or "400 m, 400 m" — a compact record of what was logged. */
export function sessionLine(s: CoachSession, ex: Pick<CoachExercise, 'loadType'>, u: WeightUnit, du: DistanceUnit = 'km'): string {
  const w = workingSets(s);
  if (!w.length) {
    // Timed and distance work: the times or distances, after the weight when one was carried.
    const dist = doneSets(s).filter((x) => (x.distanceM ?? 0) > 0);
    const time = doneSets(s).filter((x) => (x.durationSec ?? 0) > 0);
    const list = dist.length ? dist.map((x) => formatDistance(x.distanceM!, du)) : time.map((x) => secondsText(x.durationSec!));
    if (!list.length) return 'no working sets';
    const load = (dist.length ? dist : time)[0].weightKg;
    return `${load != null && load > 0 && ex.loadType !== 'none' ? `${weightLabel(load, ex.loadType, u)} · ` : ''}${list.join(', ')}`;
  }
  const groups: { w: number | null; reps: number[] }[] = [];
  for (const x of w) {
    const g = groups[groups.length - 1];
    if (g && g.w === x.weightKg) g.reps.push(x.reps ?? 0);
    else groups.push({ w: x.weightKg, reps: [x.reps ?? 0] });
  }
  const rirs = w.map((x) => resolvedRir(x)).filter((x): x is number => x != null);
  const rir = rirs.length ? ` @ ${trimNumber(rirs.reduce((a, b) => a + b, 0) / rirs.length, 1)} RIR avg` : '';
  return `${groups.map((g) => `${weightLabel(g.w, ex.loadType, u)} × ${g.reps.join(', ')}`).join('; ')}${rir}`;
}

const historyInputs = (ex: CoachExercise, u: WeightUnit, n = 2, du: DistanceUnit = 'km') =>
  ex.history.slice(0, n).map((s, i) => ({ label: i === 0 ? `Last time (${formatDay(s.date)})` : `Before (${formatDay(s.date)})`, value: sessionLine(s, ex, u, du) }));

const LOAD_METHODS: ReadonlySet<ProgressionMethod> = new Set(['double', 'linear', 'percentage']);

/**
 * Next-session target for one exercise, from the same progression rules (and the same method
 * choice, methodFor) as the workout screen's suggestion: a load change (overload) or a rep target
 * for weight × reps, and reps, time or distance for bodyweight, timed and distance work. Safety
 * holds (pain noted, failure on a heavy lift, low readiness, repeated struggle) say so.
 */
export function nextSessionAdvice(
  ex: CoachExercise,
  o: { unit: WeightUnit; distanceUnit?: DistanceUnit; readiness?: number | null; deload?: boolean; struggleShown?: boolean },
): Recommendation | null {
  const method = methodFor(ex.method, ex.metric, ex.loadType);
  if (method === 'manual' || !ex.history.length) return null;
  const s: ProgressionSuggestion = suggestProgression({
    method,
    repMin: ex.repMin,
    repMax: ex.repMax,
    targetRir: ex.targetRir,
    incrementKg: ex.incrementKg,
    history: ex.history.map((h) => ({ at: h.at, notes: h.notes ?? null, sets: h.sets })),
    readiness: o.readiness ?? null,
    deload: o.deload,
    loadType: ex.loadType,
    bodyweightKg: ex.bodyweightKg,
    baseWeightKg: ex.baseWeightKg,
    metric: ex.metric,
    mechanic: ex.mechanic,
    category: ex.category,
    standingNotes: ex.standingNotes ?? null,
  });
  if (s.action === 'none') return null;
  // The struggle card already says to hold, with options: one card, not two.
  if (o.struggleShown && s.hold === 'struggle') return null;
  if (!LOAD_METHODS.has(s.method ?? method)) return otherMethodAdvice(ex, s, s.method ?? method, o);
  const u = o.unit;
  const target = s.weightKg != null && ex.loadType !== 'none' ? weightLabel(s.weightKg, ex.loadType, u) : 'bodyweight';
  const reps = s.targetReps != null ? `${s.targetReps} rep${s.targetReps === 1 ? '' : 's'}` : null;
  const loadChange = s.action === 'increase' || s.action === 'decrease' || s.action === 'deload';
  const title =
    s.hold === 'pain'
      ? `${ex.name}: hold, you noted pain`
      : s.action === 'increase'
        ? `${ex.name}: ready to try ${target}`
        : s.action === 'decrease'
          ? `${ex.name}: consider ${target} and rebuild`
          : s.action === 'deload'
            ? `${ex.name}: deload at ${target}`
            : `${ex.name}: ${s.hold ? 'hold ' : ''}${target}${reps ? ` for ${reps}` : ''}`;
  const reasoning = [s.reason];
  // Extra rep-range observations the progression rule doesn't spell out.
  const last = workingSets(ex.history[0]);
  const avgReps = last.reduce((a, x) => a + (x.reps ?? 0), 0) / last.length;
  if (avgReps >= ex.repMax + 3)
    reasoning.push(`Your sets averaged ${trimNumber(avgReps, 1)} reps, well above the ${ex.repMin}–${ex.repMax} range. If higher reps are intentional, change the exercise's rep range instead.`);
  const rirs = ex.history
    .slice(0, 2)
    .flatMap(workingSets)
    .map((x) => resolvedRir(x))
    .filter((x): x is number => x != null);
  if (rirs.length >= 4) {
    const avg = rirs.reduce((a, b) => a + b, 0) / rirs.length;
    if (avg >= 4) reasoning.push(`Logged effort averaged ${trimNumber(avg, 1)} reps in reserve — sets that far from failure count less towards progress. Push a little closer (about 1–3 RIR).`);
    else if (avg <= 0.25 && ex.mechanic === 'compound') reasoning.push('Every recent set was taken to failure. On big compound lifts, stopping 1–2 reps short usually gives similar results with less fatigue.');
  }
  const detail = s.hold
    ? s.reason
    : s.action === 'increase'
      ? `Option for next time: ${target}, aiming for ${reps ?? `${ex.repMin}+ reps`}. Only if the last session felt solid — repeating the weight for another rep is always fine.`
      : s.action === 'add_reps' || s.action === 'maintain'
        ? `Keep ${target} and aim for ${reps ?? 'one more rep'}${ex.targetRir != null ? ` at about ${ex.targetRir} RIR` : ''}.`
        : s.reason;
  return {
    id: `${loadChange ? 'overload' : 'rep_range'}:${ex.exerciseId}`,
    category: loadChange ? 'overload' : 'rep_range',
    priority: s.action === 'decrease' || s.action === 'deload' || s.action === 'increase' || s.hold === 'pain' ? 'medium' : 'low',
    title,
    detail,
    reasoning,
    inputs: [
      ...historyInputs(ex, u, 2, o.distanceUnit),
      { label: 'Rep range', value: `${ex.repMin}–${ex.repMax}${ex.targetRir != null ? ` at ${ex.targetRir} RIR` : ''}` },
      { label: 'Smallest step', value: ex.incrementKg > 0 ? weightLabel(ex.incrementKg, ex.loadType === 'assisted' ? 'total' : ex.loadType, u) : 'not set' },
      { label: 'Method', value: PROGRESSION_METHOD_LABELS[s.method ?? method] },
      ...(o.readiness != null ? [{ label: 'Readiness today', value: `${Math.round(o.readiness)}/100` }] : []),
    ],
    confidence: s.confidence,
    exerciseId: ex.exerciseId,
  };
}

/** Reps-only, bodyweight, timed and distance work: the progression rule's own target and words. */
function otherMethodAdvice(
  ex: CoachExercise,
  s: ProgressionSuggestion,
  method: ProgressionMethod,
  o: { unit: WeightUnit; distanceUnit?: DistanceUnit; readiness?: number | null },
): Recommendation {
  const u = o.unit;
  const du = o.distanceUnit ?? 'km';
  const load = s.weightKg != null && s.weightKg > 0 && ex.loadType !== 'none' ? weightLabel(s.weightKg, ex.loadType, u) : null;
  const amount =
    s.durationSec != null ? secondsText(s.durationSec) : s.distanceM != null ? formatDistance(s.distanceM, du) : s.targetReps != null ? `${s.targetReps} rep${s.targetReps === 1 ? '' : 's'}` : null;
  const what = [load, amount].filter(Boolean).join(' · ') || 'last time’s numbers';
  const title =
    s.hold === 'pain'
      ? `${ex.name}: hold, you noted pain`
      : s.action === 'harder'
        ? `${ex.name}: ready for a harder version`
        : s.action === 'deload'
          ? `${ex.name}: deload at ${what}`
          : s.hold
            ? `${ex.name}: hold ${what}`
            : s.action === 'maintain'
              ? `${ex.name}: ${what} again`
              : `${ex.name}: try ${what}`;
  const repBased = method === 'reps' || method === 'bodyweight';
  return {
    id: `overload:${ex.exerciseId}`,
    category: 'overload',
    priority: s.hold === 'pain' || s.action === 'harder' || s.action === 'deload' ? 'medium' : 'low',
    title,
    detail: s.reason,
    reasoning: [
      s.reason,
      ...(s.action === 'increase' || s.action === 'add_reps' ? ['Only if the last session felt solid: repeating it is always fine.'] : []),
      ...(s.alternatives ? ['In the workout, See alternatives lists close substitutes for this exercise.'] : []),
    ],
    inputs: [
      ...historyInputs(ex, u, 2, du),
      ...(repBased ? [{ label: 'Rep range', value: `${ex.repMin}–${ex.repMax}` }] : []),
      { label: 'Method', value: PROGRESSION_METHOD_LABELS[method] },
      ...(o.readiness != null ? [{ label: 'Readiness today', value: `${Math.round(o.readiness)}/100` }] : []),
    ],
    confidence: s.confidence,
    exerciseId: ex.exerciseId,
  };
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/** Compares logged rest with the rule-based recommendation (needs ≥ 6 logged rests). */
export function restAdvice(ex: CoachExercise, o: { goal: FitnessGoal | null; defaultSec: number; warmupSec: number; minSamples?: number }): Recommendation | null {
  if (ex.avgRestSec == null || ex.restSamples < (o.minSamples ?? 6)) return null;
  const rec = recommendRest({ setType: 'normal', mechanic: ex.mechanic, repMax: ex.repMax, category: ex.category, goal: o.goal, customSec: ex.customRestSec, defaultSec: o.defaultSec, warmupSec: o.warmupSec });
  const avg = ex.avgRestSec;
  const inputs = [
    { label: 'Your average rest', value: `${mmss(avg)} (${ex.restSamples} sets)` },
    { label: 'Suggested', value: `about ${mmss(rec.seconds)}` },
    { label: 'Why that number', value: rec.reason },
  ];
  if (avg < rec.seconds * 0.6 && rec.seconds >= 120) {
    return {
      id: `rest:${ex.exerciseId}`,
      category: 'rest',
      priority: 'low',
      title: `${ex.name}: try resting a bit longer`,
      detail: `You rest about ${mmss(avg)} between working sets; about ${mmss(rec.seconds)} suits this lift. Short rests on heavy compounds tend to cost reps on later sets.`,
      reasoning: [`${rec.reason.replace(/\.$/, '')} → about ${mmss(rec.seconds)}.`, 'More complete rest lets you keep load and reps up across sets, which drives progress more than shorter sessions.'],
      inputs,
      confidence: 'medium',
      exerciseId: ex.exerciseId,
    };
  }
  if (avg > rec.seconds * 1.8 && avg >= 240) {
    return {
      id: `rest:${ex.exerciseId}`,
      category: 'rest',
      priority: 'info',
      title: `${ex.name}: rest could be shorter`,
      detail: `You rest about ${mmss(avg)}; about ${mmss(rec.seconds)} is usually enough here. Optional — only if you want shorter sessions.`,
      reasoning: [`${rec.reason.replace(/\.$/, '')} → about ${mmss(rec.seconds)}.`],
      inputs,
      confidence: 'low',
      exerciseId: ex.exerciseId,
    };
  }
  return null;
}

/** Bodyweight work is always possible; everything else must be known to be at the gym. */
export function filterAlternatives(alts: CoachAlternative[], available: EquipmentType[] | null): CoachAlternative[] {
  if (!available) return alts;
  const set = new Set<EquipmentType>([...available, 'bodyweight']);
  return alts.filter((a) => set.has(a.equipment));
}

/** Plateau / regression check on the est. 1RM series, with options (never just "add weight"). */
export function plateauAdvice(ex: CoachExercise, o: { unit: WeightUnit; available: EquipmentType[] | null; sleepShort?: boolean }): Recommendation | null {
  const pts = ex.e1rmSeries.filter((p) => p.value > 0);
  const r = detectPlateau(pts.map((p) => ({ at: p.at, value: p.value })));
  if (r.status !== 'plateau' && r.status !== 'regressing') return null;
  const u = o.unit;
  const swaps = filterAlternatives(ex.alternatives, o.available).slice(0, 3);
  const nextRange = ex.repMax <= 8 ? `${ex.repMin + 2}–${ex.repMax + 4}` : `${Math.max(3, ex.repMin - 3)}–${Math.max(5, ex.repMax - 4)}`;
  const options = [
    'Add a rep before adding weight — progress reps within the range first.',
    `Change the rep range for 4–6 weeks (for example ${nextRange}).`,
    'Take a lighter week: about 10% less load and stop 3–4 reps short of failure, then build back.',
    swaps.length ? `Swap to a variation for a block: ${swaps.map((s) => s.name).join(', ')}.` : 'Swap to a similar variation for a block (add your gym’s equipment to get suggestions that fit it).',
    'Check recovery: sleep, food and total weekly sets all limit progress.',
  ];
  const recent = pts.slice(-6);
  const windowStart = pts[Math.max(0, pts.length - 9)];
  const since = `${Math.min(9, pts.length)} sessions since ${formatDay(dayKey(windowStart.at))}`;
  return {
    id: `plateau:${ex.exerciseId}`,
    category: 'plateau',
    priority: r.status === 'regressing' ? 'high' : 'medium',
    title: r.status === 'regressing' ? `${ex.name}: est. 1RM is down ${trimNumber(Math.abs(r.changePct ?? 0), 1)}%` : `${ex.name}: progress has stalled`,
    detail:
      r.status === 'regressing'
        ? `Your last 3 sessions are weaker than the ones before (${since}). Fatigue or recovery is the most common reason — a lighter week often fixes it.`
        : `Your best est. 1RM has barely moved over your last ${since}. If you want to change something, pick one option rather than all of them.`,
    reasoning: [
      `Best est. 1RM in the last 3 sessions vs the up-to-6 sessions before: ${(r.changePct ?? 0) >= 0 ? '+' : ''}${trimNumber(r.changePct ?? 0, 1)}% (plateau = under +1%, down = −3% or worse).`,
      ...(o.sleepShort ? ['Your recent sleep is below your goal, which can hold strength back.'] : []),
      'est. 1RM is calculated from reps and reps in reserve, so small changes can be noise.',
    ],
    inputs: recent.map((p) => ({ label: formatDay(dayKey(p.at)), value: `est. ${kg(p.value, u, 1)}${p.lowConfidence ? ' (low confidence)' : ''}` })),
    options,
    confidence: pts.length >= 8 ? 'medium' : 'low',
    exerciseId: ex.exerciseId,
  };
}

/** Swaps for exercises in the next planned workout whose equipment isn't known at the active gym. */
export function substitutionAdvice(
  next: { title: string; date: string; exercises: (CoachAlternative & { alternatives: CoachAlternative[] })[] } | null,
  gym: { name: string; available: EquipmentType[] | null } | null,
): Recommendation[] {
  if (!next || !gym?.available) return [];
  const have = new Set<EquipmentType>([...gym.available, 'bodyweight']);
  const out: Recommendation[] = [];
  for (const e of next.exercises) {
    if (have.has(e.equipment)) continue;
    const swaps = filterAlternatives(e.alternatives, gym.available).slice(0, 4);
    out.push({
      id: `substitution:${e.id}`,
      category: 'substitution',
      priority: 'medium',
      title: `${e.name}: ${EQUIPMENT_LABELS[e.equipment].toLowerCase()} not listed at ${gym.name}`,
      detail: swaps.length
        ? `If it isn't there, options that fit ${gym.name}: ${swaps.map((s) => s.name).join(', ')}.`
        : `No listed swap fits ${gym.name}'s equipment. Add equipment to the gym, or pick a bodyweight variation.`,
      reasoning: [`Planned for ${next.title} on ${formatDay(next.date)}.`, `${gym.name} equipment comes from your gym list plus what you've logged there.`],
      inputs: [
        { label: 'Needs', value: EQUIPMENT_LABELS[e.equipment] },
        { label: `Known at ${gym.name}`, value: gym.available.map((k) => EQUIPMENT_LABELS[k]).join(', ') || 'nothing listed yet' },
      ],
      options: swaps.map((s) => `${s.name} (${EQUIPMENT_LABELS[s.equipment]})`),
      confidence: 'medium',
      exerciseId: e.id,
    });
  }
  return out;
}
