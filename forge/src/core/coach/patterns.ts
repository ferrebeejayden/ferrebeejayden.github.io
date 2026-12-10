/**
 * Coach rules that look at a pattern rather than one session (Phase 11):
 *
 *  - struggleAdvice: an exercise that keeps going badly (below its rep range on most top-weight
 *    sets in 2 of the last 3 sessions, the latest included; or taken to failure in each of the
 *    last 3 sessions without any gain) → hold the weight, take a smaller jump, or consider a
 *    close substitute for a while.
 *  - recoveryReview: a muscle well above the weekly set guide in the last 7 days while readiness
 *    is low or recent training load is well above usual → what is high, by how much, and options.
 *  - missedWeekdayAdvice: the same weekday's planned workout missed in at least 3 of the last 6
 *    weeks → move it or train one day fewer. Rest days never count; moved workouts and days in a
 *    recovery break are never missed.
 *
 * Under-trained muscles share one definition with Progress and the muscle map
 * (`underTrainedMuscles` in summary.ts). Pure: every card says why and what it looked at, and
 * its button only opens a screen. Nothing is changed for the user.
 */
import { addDays, diffDays, formatDay, weekday, WEEKDAY_LONG, type DayKey } from '../dates';
import { resolvedRir } from '../training/load';
import type { EquipmentType } from '../types';
import { trimNumber, type WeightUnit } from '../units';

import { effective, SECONDARY_WEIGHT, volumeGuide, VOLUME_MUSCLES } from './summary';
import { filterAlternatives, sessionLine, weightLabel } from './training';
import type { CoachData, CoachExercise, CoachPlannedDay, CoachSession, CoachSet, Recommendation } from './types';

const n1 = (v: number) => trimNumber(v, 1);
const EPS = 1e-6;

// ───────────────────────── Repeated struggle ─────────────────────────

/** How many recent sessions are looked at, and how many must go badly. */
export const STRUGGLE = { sessions: 3, below: 2 } as const;

interface SessionLook {
  /** Heaviest weight entered (least assistance for assisted work); null when no weight was logged. */
  top: number | null;
  /** Most reps in a set at that weight. */
  topReps: number;
  /** Most sets at the top weight fell short of the rep range. */
  below: boolean;
  /** At least one set at the top weight was taken to failure (0 reps in reserve). */
  failure: boolean;
}

const working = (s: CoachSession) => s.sets.filter((x) => x.completed && x.setType !== 'warmup' && (x.reps ?? 0) > 0);

function look(s: CoachSession, ex: CoachExercise): SessionLook | null {
  const w = working(s);
  if (!w.length) return null;
  const weights = w.map((x) => x.weightKg).filter((v): v is number => v != null);
  const top = weights.length ? (ex.loadType === 'assisted' ? Math.min(...weights) : Math.max(...weights)) : null;
  const atTop: CoachSet[] = top == null ? w : w.filter((x) => x.weightKg != null && Math.abs(x.weightKg - top) < EPS);
  const short = atTop.filter((x) => (x.reps ?? 0) < ex.repMin).length;
  return {
    top,
    topReps: Math.max(...atTop.map((x) => x.reps ?? 0)),
    below: short * 2 > atTop.length,
    failure: atTop.some((x) => resolvedRir(x) === 0),
  };
}

/** `a` (newer) beat `b` (older): more weight (less assistance), or more reps at the same weight. */
function improved(a: SessionLook, b: SessionLook, assisted: boolean): boolean {
  if (a.top != null && b.top != null && Math.abs(a.top - b.top) >= EPS) return assisted ? a.top < b.top : a.top > b.top;
  return a.topReps > b.topReps;
}

export function struggleAdvice(ex: CoachExercise, o: { unit: WeightUnit; available: EquipmentType[] | null; readiness?: number | null }): Recommendation | null {
  if (ex.metric !== 'weight_reps' || ex.history.length < STRUGGLE.sessions) return null;
  const recent = ex.history.slice(0, STRUGGLE.sessions).map((s) => look(s, ex));
  if (recent.some((l) => !l)) return null;
  const looks = recent as SessionLook[];
  const assisted = ex.loadType === 'assisted';
  const belowCount = looks.filter((l) => l.below).length;
  const belowPattern = looks[0].below && belowCount >= STRUGGLE.below;
  // Newest first: no session beat the one before it.
  const stuck = looks.every((l, i) => i === looks.length - 1 || !improved(l, looks[i + 1], assisted));
  const failurePattern = !belowPattern && ex.targetRir !== 0 && looks.every((l) => l.failure) && stuck;
  if (!belowPattern && !failurePattern) return null;

  const u = o.unit;
  const top = looks[0].top;
  const topText = top == null ? 'the same weight' : weightLabel(top, ex.loadType, u);
  const inc = ex.incrementKg;
  const incText = inc > 0 ? weightLabel(inc, assisted ? 'total' : ex.loadType, u) : null;

  // The weight before this one (the last session at a different top weight), to spot a big jump.
  let prevTop: number | null = null;
  if (top != null) {
    for (const s of ex.history.slice(1)) {
      const l = look(s, ex);
      if (l?.top != null && Math.abs(l.top - top) >= EPS) {
        prevTop = l.top;
        break;
      }
    }
  }
  const jump = top != null && prevTop != null ? (assisted ? prevTop - top : top - prevTop) : null;
  const smaller =
    jump != null && jump > 0 && incText && jump > inc + EPS
      ? `Smaller jump: go back to ${weightLabel(prevTop, ex.loadType, u)} and next time add ${incText} instead of ${weightLabel(jump, assisted ? 'total' : ex.loadType, u)}.`
      : incText
        ? `Smaller jump: when you next add weight, add just ${incText} (your smallest step here), and add reps first.`
        : 'Smaller jump: set a smaller weight step for this exercise, and add reps before weight.';
  const swaps = filterAlternatives(ex.alternatives, o.available).slice(0, 3);

  const options = [
    belowPattern
      ? `Hold ${topText} until every set reaches ${ex.repMin} reps, then build towards ${ex.repMax}.`
      : `Hold ${topText} and stop 1–2 reps short of failure for a session or two; reps usually come back.`,
    smaller,
    swaps.length ? `Consider a close substitute for a few weeks: ${swaps.map((s) => s.name).join(', ')}.` : 'Consider a close substitute for a few weeks (none listed fits your gym’s equipment yet).',
  ];
  const reasoning = [
    belowPattern
      ? `Most sets at your top weight were under ${ex.repMin} reps in ${belowCount} of your last ${STRUGGLE.sessions} sessions, including the latest.`
      : `A set at your top weight went to failure (0 reps in reserve) in each of your last ${STRUGGLE.sessions} sessions, with no gain in weight or reps.`,
    'One tough session is normal. A pattern usually means the last jump was too big, recovery is short, or the exercise doesn’t suit you right now.',
    ...(o.readiness != null && o.readiness < 60 ? [`Readiness today is ${Math.round(o.readiness)}/100, which can hold performance back too.`] : []),
    'Your saved workout keeps its weights until you change them.',
  ];
  return {
    id: `struggle:${ex.exerciseId}`,
    category: 'struggle',
    priority: 'medium',
    title: belowPattern ? `${ex.name}: under your rep range ${belowCount} of the last ${STRUGGLE.sessions} times` : `${ex.name}: sets to failure with no progress`,
    detail: 'Options: hold the weight, take a smaller jump, or try a close substitute for a few weeks. Pick one; nothing changes unless you change it.',
    reasoning,
    inputs: [
      ...ex.history.slice(0, STRUGGLE.sessions).map((s, i) => ({ label: i === 0 ? `Last time (${formatDay(s.date)})` : formatDay(s.date), value: sessionLine(s, ex, u) })),
      { label: 'Rep range', value: `${ex.repMin}–${ex.repMax}${ex.targetRir != null ? ` at ${ex.targetRir} RIR` : ''}` },
      { label: 'Smallest step', value: incText ?? 'not set' },
      ...(swaps.length ? [{ label: 'Close substitutes', value: swaps.map((s) => s.name).join(', ') }] : []),
    ],
    options,
    confidence: ex.history.length >= 5 ? 'medium' : 'low',
    exerciseId: ex.exerciseId,
    action: { label: 'Open exercise', to: { kind: 'exercise', id: ex.exerciseId } },
  };
}

// ───────────────────────── Recovery review ─────────────────────────

/** "Well above" the guide, and when recovery counts as stretched. */
export const REVIEW = { overGuide: 1.25, readinessBelow: 60, loadRatioAtLeast: 1.5 } as const;

export function recoveryReview(d: Pick<CoachData, 'recentMuscles' | 'recovery' | 'experience' | 'trainedWeeks'>): Recommendation | null {
  const rows = d.recentMuscles;
  if (!rows?.length || d.trainedWeeks < 2) return null;
  const r = d.recovery;
  const lowReadiness = r.score != null && r.score < REVIEW.readinessBelow;
  const loadHigh = r.loadRatio != null && r.baselineHardSets > 0 && r.loadRatio >= REVIEW.loadRatioAtLeast;
  if (!lowReadiness && !loadHigh) return null;
  const [, hi] = volumeGuide(d.experience);
  const high = rows
    .filter((m) => VOLUME_MUSCLES.includes(m.muscle))
    .map((m) => ({ ...m, eff: effective({ directPerWeek: m.direct, secondaryPerWeek: m.secondary }) }))
    .filter((m) => m.eff > hi * REVIEW.overGuide)
    .sort((a, b) => b.eff - a.eff);
  if (!high.length) return null;

  const why = [lowReadiness ? `readiness is ${Math.round(r.score!)}/100` : null, loadHigh ? `your last 3 days were ${n1(r.loadRatio!)}× your usual training load` : null].filter(Boolean).join(' and ');
  const line = (m: (typeof high)[number]) => `${m.label}: ${n1(m.eff)} hard sets in the last 7 days, ${n1(m.eff - hi)} over the ~${hi} guide (+${Math.round(((m.eff - hi) / hi) * 100)}%)`;
  const top = high[0];
  const topEx = top.exercises[0];
  const lower = top.label.toLowerCase();
  return {
    id: 'recovery:review',
    category: 'recovery',
    priority: 'medium',
    title: high.length === 1 ? `Recovery review: ${lower} at ${n1(top.eff)} sets this week` : `Recovery review: ${high.length} muscles well above ~${hi} sets`,
    detail: `${why[0].toUpperCase()}${why.slice(1)}. ${high.slice(0, 3).map(line).join('; ')}. Worth a look before your next session.`,
    reasoning: [
      `Sets in the last 7 days per muscle: a direct set counts 1, a set where it assists counts ${SECONDARY_WEIGHT}. Flagged above ${n1(hi * REVIEW.overGuide)} (${REVIEW.overGuide}× the rough ${hi}-set weekly guide).`,
      `Only shown together with low readiness (under ${REVIEW.readinessBelow}) or a load spike (${REVIEW.loadRatioAtLeast}× your usual 3 days or more): lots of sets on their own are fine if you recover.`,
      'Readiness is an estimate from your check-in, sleep and recent training, not a medical assessment.',
    ],
    inputs: [
      ...(r.score != null ? [{ label: 'Readiness today', value: `${Math.round(r.score)}/100 (estimate)` }] : []),
      ...(r.loadRatio != null && r.baselineHardSets > 0 ? [{ label: 'Last 3 days vs usual', value: `${n1(r.loadRatio)}×` }] : []),
      ...high.map((m) => ({
        label: m.label,
        value: `${n1(m.direct)} direct + ${n1(m.secondary)} assisting ≈ ${n1(m.eff)}${m.exercises.length ? ` · mostly ${m.exercises
          .slice(0, 2)
          .map((e) => e.name)
          .join(', ')}` : ''}`,
      })),
    ],
    options: [
      topEx ? `Drop a set of ${topEx.name} next time (${n1(topEx.sets)} of ${lower}’s ${n1(top.eff)} sets came from it).` : `Drop a set or two for ${lower} next time.`,
      `Move your next session that trains ${lower} back a day, or make it a lighter one.`,
      'Keep going as planned if you feel fine and are still progressing: this is a review, not a rule.',
    ],
    confidence: r.hasCheckin ? 'medium' : 'low',
    muscle: top.muscle,
    action: { label: 'Open muscle map', to: { kind: 'muscle', muscle: top.muscle } },
  };
}

// ───────────────────────── A weekday that keeps being missed ─────────────────────────

/** Looked at: the last 6 weeks (7-day blocks before today); flagged: missed at least 3 times, in at least half the weeks it was planned. */
export const MISSED = { weeks: 6, min: 3, share: 0.5 } as const;

interface WeekdayTally {
  weekday: number;
  /** 7-day blocks (0 = the last 7 days) with a planned workout on this weekday, and whether one was done. */
  weeks: Map<number, { date: DayKey; done: boolean; skipped: boolean; programId: string | null; title: string }>;
}

export interface MissedWeekday {
  weekday: number;
  planned: number;
  missed: number;
  /** Of the misses, the ones marked skipped. */
  skipped: number;
  /** Oldest first. */
  weeks: { date: DayKey; done: boolean; skipped: boolean }[];
  /** The plan and workout of the latest miss (for the button and the wording). */
  programId: string | null;
  title: string;
}

/** Weekdays whose planned workout keeps being missed, worst first. Pure. */
export function missedWeekdays(days: readonly CoachPlannedDay[] | undefined, today: DayKey): MissedWeekday[] {
  if (!days?.length) return [];
  const from = addDays(today, -7 * MISSED.weeks);
  const by = new Map<number, WeekdayTally>();
  for (const d of days) {
    // Rest days never reach this list. Left out: workouts moved to another day (that weekday
    // isn't the plan's), break days, and plans no longer active (nothing left to edit).
    // A workout marked skipped counts as missed, as on the calendar.
    if (d.date < from || d.date >= today || d.moved || d.inactive || d.status === 'break') continue;
    const block = Math.floor((diffDays(d.date, today) - 1) / 7);
    const wd = weekday(d.date);
    const t = by.get(wd) ?? { weekday: wd, weeks: new Map() };
    const cur = t.weeks.get(block);
    const done = d.status === 'done';
    // Two workouts planned the same day: the day counts as done if either was.
    t.weeks.set(block, cur ? { ...cur, done: cur.done || done, skipped: !(cur.done || done) && cur.skipped && !!d.skipped } : { date: d.date, done, skipped: !done && !!d.skipped, programId: d.programId, title: d.title });
    by.set(wd, t);
  }
  const out: MissedWeekday[] = [];
  for (const t of by.values()) {
    const weeks = [...t.weeks.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const missed = weeks.filter((w) => !w.done);
    if (missed.length < MISSED.min || missed.length / weeks.length < MISSED.share) continue;
    const last = missed[missed.length - 1];
    out.push({
      weekday: t.weekday,
      planned: weeks.length,
      missed: missed.length,
      skipped: missed.filter((w) => w.skipped).length,
      weeks: weeks.map((w) => ({ date: w.date, done: w.done, skipped: w.skipped })),
      programId: last.programId,
      title: last.title,
    });
  }
  return out.sort((a, b) => b.missed - a.missed || b.missed / b.planned - a.missed / a.planned || a.weekday - b.weekday);
}

export function missedWeekdayAdvice(days: readonly CoachPlannedDay[] | undefined, today: DayKey): Recommendation | null {
  const list = missedWeekdays(days, today);
  if (!list.length) return null;
  const m = list[0];
  const day = WEEKDAY_LONG[m.weekday];
  const verb = m.skipped ? 'Missed or skipped' : 'Missed';
  return {
    id: 'schedule:missed',
    category: 'schedule',
    priority: 'medium',
    title: `Your ${day} workout is often missed`,
    detail: `${verb} ${m.missed} of the ${m.planned} times it was planned in the last ${MISSED.weeks} weeks. A day that fits your week is easier to keep: move it, or train one day fewer. Nothing changes until you edit your plan.`,
    reasoning: [
      `${day}s with a planned workout in the last ${MISSED.weeks} weeks: ${m.planned}; missed: ${m.missed}${m.skipped ? ` (${m.skipped} marked skipped)` : ''}. Flagged at ${MISSED.min} or more misses, in at least half the weeks.`,
      ...list.slice(1).map((x) => `${WEEKDAY_LONG[x.weekday]} too: missed ${x.missed} of ${x.planned}.`),
      'A planned day counts as done when you logged any workout that day. Rest, cardio and active-recovery days are never counted. A workout you skipped counts as missed, as on the calendar.',
      'Workouts you moved to another day, days in a recovery break and plans you paused or finished are left out.',
    ],
    inputs: m.weeks.map((w) => ({ label: formatDay(w.date), value: w.done ? 'done' : w.skipped ? 'skipped' : 'missed' })),
    options: [
      `Move ${m.title} to a day that is usually free for you.`,
      `Train one day fewer: drop ${m.title}, or fold its key exercises into your other days.`,
      `Keep it, and move it in the calendar on busy weeks: a moved workout doesn’t count against ${day}.`,
    ],
    confidence: m.planned >= 5 ? 'medium' : 'low',
    action: m.programId ? { label: 'Edit plan', to: { kind: 'plan', id: m.programId } } : { label: 'Open training', to: { kind: 'training' } },
  };
}
