/** Weekly training summary and per-muscle weekly volume vs rough guides. */
import { MUSCLE_LABELS, type MuscleId } from '../types';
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

/** No direct (main-mover) set for this many days or more: not trained recently. */
export const NOT_RECENT_DAYS = 10;

export type UnderTrainedReason = 'low_volume' | 'not_recent';

export interface UnderTrained {
  muscle: MuscleId;
  label: string;
  /** Effective hard sets a week (direct + ½ assisting) over the look-back. */
  perWeek: number;
  directPerWeek: number;
  secondaryPerWeek: number;
  /** Days since the last direct set; null = never (or not known). */
  daysSince: number | null;
  reasons: UnderTrainedReason[];
}

/**
 * Under-trained muscles, one definition for the Coach, Progress and the muscle map: one of the
 * muscles the weekly guide applies to (VOLUME_MUSCLES) with fewer effective hard sets a week than
 * the guide's low end, or no direct set for NOT_RECENT_DAYS days or more. Needs workouts in at
 * least 2 weeks of the look-back; fewer → none (not enough data to call anything under-trained).
 * Longest gap first, then fewest sets.
 */
export function underTrainedMuscles(rows: readonly CoachMuscle[], o: { experience: CoachData['experience']; trainedWeeks: number }): UnderTrained[] {
  if (o.trainedWeeks < 2) return [];
  const [lo] = volumeGuide(o.experience);
  const out: UnderTrained[] = [];
  for (const m of VOLUME_MUSCLES) {
    const r = rows.find((x) => x.muscle === m) ?? { muscle: m, label: MUSCLE_LABELS[m], directPerWeek: 0, secondaryPerWeek: 0 };
    const perWeek = effective(r);
    const reasons: UnderTrainedReason[] = [];
    if (perWeek < lo) reasons.push('low_volume');
    // Absent = not known (no date given): only the weekly sets decide.
    if (r.daysSinceDirect !== undefined && (r.daysSinceDirect === null || r.daysSinceDirect >= NOT_RECENT_DAYS)) reasons.push('not_recent');
    if (reasons.length) out.push({ muscle: m, label: r.label, perWeek, directPerWeek: r.directPerWeek, secondaryPerWeek: r.secondaryPerWeek, daysSince: r.daysSinceDirect ?? null, reasons });
  }
  const gap = (u: UnderTrained) => (u.reasons.includes('not_recent') ? (u.daysSince ?? Infinity) : -1);
  return out.sort((a, b) => gap(b) - gap(a) || a.perWeek - b.perWeek);
}

/** "12 days since a direct set", "no direct sets yet", or null when trained recently. */
export function sinceDirectText(u: Pick<UnderTrained, 'reasons' | 'daysSince'>): string | null {
  if (!u.reasons.includes('not_recent')) return null;
  return u.daysSince == null ? 'no direct sets yet' : `${u.daysSince} days since a direct set`;
}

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
  // Under-trained: the same definition as Progress and the muscle map (underTrainedMuscles).
  const under = underTrainedMuscles(d.muscles, { experience: d.experience, trainedWeeks: d.trainedWeeks });
  const growth = d.goal === 'muscle_building' || d.goal === 'recomposition';
  if (under.length) {
    const lowOnly = under.every((m) => !m.reasons.includes('not_recent'));
    const describe = (m: UnderTrained) => {
      const since = sinceDirectText(m);
      return `${m.label} ${n1(m.perWeek)} sets/week${since ? ` (${since})` : ''}`;
    };
    out.push({
      id: 'volume:low',
      category: 'volume',
      priority: growth ? 'medium' : 'low',
      title: lowOnly ? `${under.length === 1 ? under[0].label : `${under.length} muscles`} below ~${lo} sets a week` : `${under.length === 1 ? under[0].label : `${under.length} muscles`} under-trained`,
      detail: `${under.slice(0, 5).map(describe).join(', ')}${under.length > 5 ? '…' : ''}. If ${under.length === 1 ? 'it is' : 'any are'} a priority, add 2–4 sets a week (for example one extra exercise or set) and build from there.`,
      reasoning: [...common, `Under-trained = below ~${lo} sets a week, or no direct set for ${NOT_RECENT_DAYS}+ days. Progress and the muscle map flag the same muscles.`],
      inputs: under.map((m) => {
        const since = sinceDirectText(m);
        return { label: m.label, value: `${n1(m.directPerWeek)} direct + ${n1(m.secondaryPerWeek)} secondary ≈ ${n1(m.perWeek)}/week${since ? ` · ${since}` : ''}` };
      }),
      confidence: 'medium',
      muscle: under[0].muscle,
      action: { label: 'Open muscle map', to: { kind: 'muscle', muscle: under[0].muscle } },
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
