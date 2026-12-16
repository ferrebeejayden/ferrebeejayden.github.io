/** Recovery, goal progress and nutrition-target suggestions (all from already-computed results). */
import { dayKey, formatDay } from '../dates';
import { FITNESS_GOAL_LABELS } from '../types';
import { fromKg, trimNumber, type WeightUnit } from '../units';

import type { CoachBodyweight, CoachData, CoachExercise, CoachNutrition, CoachRecovery, Recommendation } from './types';

const kg = (v: number, u: WeightUnit, d = 1) => `${trimNumber(fromKg(v, u), d)} ${u}`;
const hm = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} m`;

/** Readiness check-ins, sleep and recent training load → recovery suggestion, or "not enough data". */
export function recoveryAdvice(r: CoachRecovery): Recommendation {
  const sleepKnown = r.sleepNights >= 3 && r.sleepAvgMin != null;
  if (r.score == null && !sleepKnown && !r.hasCheckin) {
    return {
      id: 'recovery:readiness',
      category: 'recovery',
      priority: 'info',
      title: 'Recovery: not enough data',
      detail: 'Do a quick daily check-in (sleep, soreness, energy) or log sleep for a few nights, and recovery suggestions will appear here.',
      reasoning: ['No check-in today, fewer than 3 nights of sleep in the last week and no readiness score.'],
      inputs: [
        { label: 'Sleep nights logged (7 days)', value: String(r.sleepNights) },
        { label: 'Hard sets, last 3 days', value: trimNumber(r.recentHardSets, 1) },
      ],
      confidence: 'high',
      insufficient: true,
    };
  }
  const reasoning = [...r.reasons];
  const options: string[] = [];
  const shortSleep = sleepKnown && r.sleepAvgMin! < r.sleepGoalMin - 45;
  if (sleepKnown) reasoning.push(`Average sleep over ${r.sleepNights} nights: ${hm(r.sleepAvgMin!)} (goal ${hm(r.sleepGoalMin)}).`);
  if (shortSleep) options.push(`Aim for about ${hm(r.sleepGoalMin)} of sleep — the cheapest recovery tool there is.`);
  if (r.loadRatio != null && r.baselineHardSets > 0) {
    reasoning.push(`Hard sets in the last 3 days: ${trimNumber(r.recentHardSets, 1)}, ${trimNumber(r.loadRatio, 1)}× your usual 3-day load.`);
    if (r.loadRatio >= 1.5) options.push('Training load jumped recently — an easier session or a rest day helps you absorb it.');
  }
  const score = r.score;
  const priority = score != null && score < 40 ? 'high' : score != null && score < 60 ? 'medium' : shortSleep ? 'low' : 'info';
  return {
    id: 'recovery:readiness',
    category: 'recovery',
    priority,
    title: score != null ? `Readiness ${Math.round(score)}/100${r.adviceText ? ` — ${r.adviceText.toLowerCase()}` : ''}` : shortSleep ? 'Sleep is below your goal' : 'Recovery looks fine',
    detail:
      score != null && score < 40
        ? 'Consider a rest day or a light session today. Progression suggestions hold the weight steady while readiness is low.'
        : score != null && score < 60
          ? 'Train, but consider about one fewer set per exercise and leave a rep or two more in reserve.'
          : shortSleep
            ? 'Training as planned is fine; keep an eye on sleep if it continues.'
            : 'Nothing in your check-ins, sleep or training load suggests holding back.',
    reasoning: reasoning.length ? reasoning : ['Based on your check-in and the data available today.'],
    inputs: [
      ...(score != null ? [{ label: 'Readiness score', value: `${Math.round(score)}/100 (estimate, not a medical assessment)` }] : []),
      { label: 'Check-in today', value: r.hasCheckin ? 'yes' : 'no' },
      { label: 'Sleep nights logged (7 days)', value: String(r.sleepNights) },
      { label: 'Hard sets last 3 days / usual 3 days', value: `${trimNumber(r.recentHardSets, 1)} / ${r.baselineHardSets > 0 ? trimNumber((r.baselineHardSets / 28) * 3, 1) : '—'}` },
    ],
    options: options.length ? options : undefined,
    confidence: r.hasCheckin || sleepKnown ? 'medium' : 'low',
  };
}

/** Body-weight goal progress from goalProjection (ETA is a range and labelled est.). */
export function bodyweightGoalAdvice(b: CoachBodyweight | null, u: WeightUnit): Recommendation | null {
  if (!b) return null;
  const p = b.projection;
  const inputs = [
    { label: 'Start', value: kg(b.startKg, u) },
    { label: 'Target', value: kg(b.targetKg, u) },
    { label: 'Trend weight now', value: p.currentKg != null ? kg(p.currentKg, u) : '—' },
    { label: 'Weigh-ins (14 days)', value: String(b.weighInsLast14) },
  ];
  const base = { id: 'goal:bodyweight', category: 'goal' as const, inputs };
  switch (p.status) {
    case 'no_data':
      return {
        ...base,
        priority: 'info',
        title: 'Weight goal: not enough data',
        detail: 'Log your weight on a few mornings a week; a smoothed trend needs about two weeks of weigh-ins before it can project anything.',
        reasoning: ['There is no weight trend to compare with your goal yet.'],
        confidence: 'high',
        insufficient: true,
      };
    case 'reached':
      return {
        ...base,
        priority: 'low',
        title: 'Weight goal reached',
        detail: `Your trend weight is at your ${kg(b.targetKg, u)} target. Consider switching your goal to maintenance.`,
        reasoning: ['Trend weight (smoothed) has reached the target.'],
        confidence: 'medium',
      };
    case 'on_track':
      return {
        ...base,
        priority: 'low',
        title: `Weight goal: ${Math.round(p.progress * 100)}% there`,
        detail: `${kg(p.remainingKg, u)} to go. At your recent rate that is est. ${p.etaFrom ? formatDay(p.etaFrom) : '?'}${p.etaTo ? ` – ${formatDay(p.etaTo)}` : ' or later'}.`,
        reasoning: ['Projection uses your 2- and 4-week trend rates and is shown as a range, because weight trends wobble.'],
        confidence: b.weighInsLast14 >= 6 ? 'medium' : 'low',
      };
    case 'not_moving':
    case 'wrong_way':
      return {
        ...base,
        priority: p.status === 'wrong_way' ? 'medium' : 'low',
        title: p.status === 'wrong_way' ? 'Weight is moving away from your goal' : 'Weight trend is flat',
        detail: `${kg(p.remainingKg, u)} to go for ${FITNESS_GOAL_LABELS[b.goalType].toLowerCase()}. The nutrition check-in suggests calorie changes from your food log and trend — see the nutrition card${p.status === 'wrong_way' ? '' : ' if one is due'}.`,
        reasoning: [`Your 2- and 4-week trend rates are ${p.status === 'wrong_way' ? 'both away from' : 'not clearly towards'} the target.`],
        confidence: 'medium',
      };
  }
}

/** Training-goal progress: est. 1RM change of the main lifts over the look-back. */
export function trainingGoalAdvice(goal: CoachData['goal'], exercises: CoachExercise[], u: WeightUnit): Recommendation | null {
  if (!goal || goal === 'endurance' || goal === 'maintenance') return null;
  const lifts = exercises
    .filter((e) => e.mechanic === 'compound')
    .map((e) => {
      const pts = e.e1rmSeries.filter((p) => p.value > 0);
      if (pts.length < 4 || pts[pts.length - 1].at - pts[0].at < 28 * 86400000) return null;
      const first = Math.max(...pts.slice(0, 2).map((p) => p.value));
      const last = Math.max(...pts.slice(-2).map((p) => p.value));
      return { e, first, last, pct: ((last - first) / first) * 100, since: pts[0].at };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, 3);
  const label = FITNESS_GOAL_LABELS[goal];
  if (!lifts.length) {
    return {
      id: 'goal:training',
      category: 'goal',
      priority: 'info',
      title: `${label}: not enough data`,
      detail: 'Log your main compound lifts for about a month (4+ sessions each) to see how your strength is trending.',
      reasoning: ['Needs at least 4 sessions of a compound lift spread over 4+ weeks.'],
      inputs: [],
      confidence: 'high',
      insufficient: true,
    };
  }
  const up = lifts.filter((l) => l.pct >= 1).length;
  return {
    id: 'goal:training',
    category: 'goal',
    priority: 'info',
    title: `${label}: ${up} of ${lifts.length} main lift${lifts.length > 1 ? 's' : ''} trending up`,
    detail: lifts.map((l) => `${l.e.name} ${l.pct >= 0 ? '+' : ''}${trimNumber(l.pct, 1)}%`).join(', ') + ' est. 1RM.',
    reasoning: ['Best est. 1RM of your first two vs last two sessions in the last ~4 months (same gym for machines).', 'est. 1RM is calculated from reps and reps in reserve — a trend, not a tested max.'],
    inputs: lifts.map((l) => ({ label: `${l.e.name} (since ${formatDay(dayKey(l.since))})`, value: `est. ${kg(l.first, u)} → ${kg(l.last, u)}` })),
    confidence: 'medium',
  };
}

/**
 * Surfaces the last nutrition check-in (features/nutrition/checkin.ts): no maths of its own, and
 * between check-ins it repeats the last result rather than a new daily number (audit NC-9).
 */
export function nutritionAdvice(n: CoachNutrition | null): Recommendation | null {
  if (!n) return null;
  if (!n.ok) {
    return {
      id: 'nutrition:checkin',
      category: 'nutrition',
      priority: 'info',
      title: 'Calorie check-in',
      detail: n.reason,
      reasoning: ['The weekly check-in compares your complete logged days with your weight trend. It needs targets and at least 7 days of logs, and its estimate needs 14 complete days and 8 weigh-ins.'],
      inputs: [],
      confidence: 'high',
      insufficient: true,
    };
  }
  const same = n.change === 0;
  const when = `${formatDay(n.from)} – ${formatDay(n.to)}`;
  return {
    id: 'nutrition:checkin',
    category: 'nutrition',
    priority: n.pending ? 'medium' : n.due ? 'low' : 'info',
    title: n.pending
      ? same
        ? `Check-in: keep ${n.currentKcal} kcal`
        : `Check-in: ${n.change > 0 ? '+' : ''}${n.change} kcal → ${n.recommendedKcal} kcal`
      : `Last check-in (${formatDay(n.to)}): ${same ? `kept ${n.currentKcal} kcal` : `${n.change > 0 ? '+' : ''}${n.change} kcal → ${n.recommendedKcal}`}`,
    detail: n.pending
      ? 'A check-in is waiting for you in Nutrition. Nothing changes until you choose.'
      : n.due
        ? 'Your next weekly check-in is ready in Nutrition.'
        : 'This is your last check-in’s result; the next one comes after a week of logging.',
    reasoning: [...n.explanation, ...n.warnings],
    inputs: [
      { label: 'Window', value: when },
      { label: 'Target then', value: `${n.currentKcal} kcal` },
      { label: 'Suggested', value: `${n.recommendedKcal} kcal${n.capped ? ' (change capped for safety)' : ''}` },
    ],
    confidence: 'medium',
  };
}
