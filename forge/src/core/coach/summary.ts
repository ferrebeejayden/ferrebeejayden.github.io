/** Weekly training summary and per-muscle weekly volume vs rough guides. */
import type { MuscleId } from '../types';
import { fromKg, trimNumber, type WeightUnit } from '../units';

import type { CoachData, CoachMuscle, CoachPlan, CoachWeek, Recommendation } from './types';

const n1 = (v: number) => trimNumber(v, 1);
const vol = (kg: number, u: WeightUnit) => `${Math.round(fromKg(kg, u)).toLocaleString()} ${u}`;
const plural = (n: number, w: string) => `${n1(n)} ${w}${n === 1 ? '' : 's'}`;

function change(cur: number, prev: number, unit = ''): string {
  if (prev <= 0) return cur > 0 ? 'new this week' : 'none either week';
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}% vs last week${unit}`;
}

/** "This week so far" vs last full week, plus plan adherence when a program is scheduled. */
export function weeklySummary(week: { current: CoachWeek; previous: CoachWeek; daysElapsed: number; weekDays: number }, plan: CoachPlan | null, u: WeightUnit): Recommendation {
  const { current: c, previous: p } = week;
  if (!c.workouts && !p.workouts) {
    return {
      id: 'weekly:summary',
      category: 'weekly',
      priority: 'info',
      title: 'No workouts in the last two weeks',
      detail: 'Log a workout and this summary will compare each week with the one before.',
      reasoning: ['The weekly summary needs at least one logged workout this week or last week.'],
      inputs: [],
      confidence: 'high',
      insufficient: true,
    };
  }
  const partial = week.daysElapsed < week.weekDays;
  const reasoning = [
    `${partial ? `So far (day ${week.daysElapsed} of ${week.weekDays})` : 'This week'}: ${plural(c.workouts, 'workout')}, ${plural(c.hardSets, 'hard set')}, ${vol(c.volumeKg, u)}.`,
    `Last week: ${plural(p.workouts, 'workout')}, ${plural(p.hardSets, 'hard set')}, ${vol(p.volumeKg, u)}.`,
  ];
  if (partial) reasoning.push('The week is not over, so lower numbers than last week are expected.');
  let detail = `Hard sets ${change(c.hardSets, p.hardSets)}; volume ${change(c.volumeKg, p.volumeKg)}.`;
  if (plan && plan.planned + plan.remaining > 0) {
    const pct = plan.pct != null ? ` (${Math.round(plan.pct * 100)}%)` : '';
    detail += ` Plan: ${plan.completed} of ${plan.planned} planned workouts done so far${pct}${plan.remaining ? `, ${plan.remaining} still to come` : ''}.`;
    if (plan.missed) reasoning.push(`${plural(plan.missed, 'planned workout')} missed this week — you can move it to another day from the calendar.`);
  }
  return {
    id: 'weekly:summary',
    category: 'weekly',
    priority: 'info',
    title: `This week: ${plural(c.workouts, 'workout')}, ${plural(c.hardSets, 'hard set')}`,
    detail,
    reasoning,
    inputs: [
      { label: 'Sets (all working)', value: `${n1(c.sets)} this week · ${n1(p.sets)} last week` },
      { label: 'Hard sets (est.)', value: `${n1(c.hardSets)} · ${n1(p.hardSets)}` },
      { label: 'Volume', value: `${vol(c.volumeKg, u)} · ${vol(p.volumeKg, u)}` },
      ...(plan ? [{ label: 'Planned workouts', value: `${plan.completed} done, ${plan.missed} missed, ${plan.remaining} to come` }] : []),
    ],
    confidence: 'high',
  };
}

/** Muscles the weekly-volume guide is applied to (small muscles get enough work from compounds). */
export const VOLUME_MUSCLES: MuscleId[] = ['chest', 'lats', 'upper_back', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves'];

export const SECONDARY_WEIGHT = 0.5;
export const effective = (m: Pick<CoachMuscle, 'directPerWeek' | 'secondaryPerWeek'>) => m.directPerWeek + SECONDARY_WEIGHT * m.secondaryPerWeek;

/** Rough weekly hard-set guide: ~10–20 for most lifters, from ~6 for beginners. */
export const volumeGuide = (experience: CoachData['experience']): [number, number] => (experience === 'beginner' ? [6, 20] : [10, 20]);

export function volumeAdvice(d: Pick<CoachData, 'muscles' | 'muscleWeeks' | 'trainedWeeks' | 'experience' | 'goal'>): Recommendation[] {
  const [lo, hi] = volumeGuide(d.experience);
  if (d.trainedWeeks < 2) {
    return [
      {
        id: 'volume:insufficient',
        category: 'volume',
        priority: 'info',
        title: 'Weekly sets per muscle: not enough data yet',
        detail: `Train for at least 2 of the last ${d.muscleWeeks} weeks to compare your weekly sets per muscle with the rough ${lo}–${hi} set guide.`,
        reasoning: [`Workouts logged in ${d.trainedWeeks} of the last ${d.muscleWeeks} weeks.`],
        inputs: [],
        confidence: 'high',
        insufficient: true,
      },
    ];
  }
  const rows = VOLUME_MUSCLES.map((m) => d.muscles.find((x) => x.muscle === m) ?? { muscle: m, label: m, directPerWeek: 0, secondaryPerWeek: 0 }).map((m) => ({ ...m, eff: effective(m) }));
  const line = (m: (typeof rows)[number]) => ({ label: m.label, value: `${n1(m.directPerWeek)} direct + ${n1(m.secondaryPerWeek)} secondary ≈ ${n1(m.eff)}/week` });
  const common = [
    `Average over the last ${d.muscleWeeks} weeks. Direct = the muscle is a primary mover (1 set); secondary = it assists (counted ½).`,
    `${lo}–${hi} hard sets per muscle per week is a rough general guide${d.experience === 'beginner' ? ' (beginners often progress well from ~6)' : ''}, not a requirement — individual needs vary.`,
  ];
  const out: Recommendation[] = [];
  const low = rows.filter((m) => m.eff < lo).sort((a, b) => a.eff - b.eff);
  const growth = d.goal === 'muscle_building' || d.goal === 'recomposition';
  if (low.length) {
    out.push({
      id: 'volume:low',
      category: 'volume',
      priority: growth ? 'medium' : 'low',
      title: `${low.length === 1 ? low[0].label : `${low.length} muscles`} below ~${lo} sets a week`,
      detail: `${low
        .slice(0, 5)
        .map((m) => `${m.label} ${n1(m.eff)}`)
        .join(', ')}${low.length > 5 ? '…' : ''}. If ${low.length === 1 ? 'it is' : 'any are'} a priority, add 2–4 sets a week (for example one extra exercise or set) and build from there.`,
      reasoning: common,
      inputs: low.map(line),
      confidence: 'medium',
    });
  }
  const high = rows.filter((m) => m.eff > hi).sort((a, b) => b.eff - a.eff);
  if (high.length) {
    out.push({
      id: 'volume:high',
      category: 'volume',
      priority: 'info',
      title: `${high.length === 1 ? high[0].label : `${high.length} muscles`} above ~${hi} sets a week`,
      detail: `${high.map((m) => `${m.label} ${n1(m.eff)}`).join(', ')}. Fine if you are recovering and still progressing; if performance or joints suffer, trimming a few sets is the first thing to try.`,
      reasoning: common,
      inputs: high.map(line),
      confidence: 'medium',
    });
  }
  return out;
}
