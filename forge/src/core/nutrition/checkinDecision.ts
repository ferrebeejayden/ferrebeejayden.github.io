/**
 * Weekly check-in decision (1.6, audit NC-7, NC-8, NU-14): the adaptive estimate plus the
 * person's answers give one explained suggestion. Nothing changes without the person's consent,
 * except the optional bounded auto-adjust, which is off by default.
 *
 * Pure: no database, no UI.
 */
import type { AdaptiveEstimate } from './expenditure';
import { Z80 } from './expenditure';

// ───────────────────────── Questions ─────────────────────────

export const CHECKIN_SCALE_QUESTIONS = ['hunger', 'energy', 'performance', 'recovery', 'sustainability'] as const;
export type CheckinScaleQuestion = (typeof CHECKIN_SCALE_QUESTIONS)[number];

/** One-tap 1–5 questions. `low`/`high` label the ends; for hunger, 5 is the hardest end. */
export const CHECKIN_QUESTION_TEXT: Record<CheckinScaleQuestion, { title: string; low: string; high: string }> = {
  hunger: { title: 'Hunger this week', low: 'Rarely hungry', high: 'Hungry most of the time' },
  energy: { title: 'Energy', low: 'Very low', high: 'Very good' },
  performance: { title: 'Training performance', low: 'Much worse', high: 'Better than usual' },
  recovery: { title: 'Recovery between sessions', low: 'Poor', high: 'Great' },
  sustainability: { title: 'How doable is your plan?', low: 'Very hard', high: 'Easy to keep up' },
};

export interface CheckinAnswers {
  hunger?: number | null;
  energy?: number | null;
  performance?: number | null;
  recovery?: number | null;
  sustainability?: number | null;
  /** Your goal changed since the last check-in. */
  goalChanged?: boolean | null;
}

const scale = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 5 ? Math.round(v) : null);

export function parseAnswers(raw: unknown): CheckinAnswers {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== 'object') return {};
  const r = v as Record<string, unknown>;
  const out: CheckinAnswers = {};
  for (const k of CHECKIN_SCALE_QUESTIONS) {
    const s = scale(r[k]);
    if (s != null) out[k] = s;
  }
  if (typeof r.goalChanged === 'boolean') out.goalChanged = r.goalChanged;
  return out;
}

/** Answers that say the current plan is hard on the person (hungry, tired, under-recovered, or hard to keep up). */
export function strainSignals(a: CheckinAnswers): string[] {
  const out: string[] = [];
  if ((a.hunger ?? 0) >= 4) out.push('you’ve been hungry most of the time');
  if (a.energy != null && a.energy <= 2) out.push('your energy has been low');
  if (a.performance != null && a.performance <= 2) out.push('training has felt worse');
  if (a.recovery != null && a.recovery <= 2) out.push('recovery has been poor');
  if (a.sustainability != null && a.sustainability <= 2) out.push('the plan feels hard to keep up');
  return out;
}

// ───────────────────────── Recommendation ─────────────────────────

/** Changes smaller than this are noise and not suggested. */
export const MIN_CHANGE_KCAL = 50;
/** Largest change suggested in one check-in. */
export const MAX_CHANGE_KCAL = 150;
/** How much a hard-to-keep-up deficit is eased by. */
export const EASE_KCAL = 100;

export type CheckinAction = 'change' | 'keep' | 'hold' | 'not_enough_data';

export interface CheckinDecisionInput {
  adaptive: AdaptiveEstimate;
  currentKcal: number;
  /** The goal's calorie target for a maintenance (applies the goal's adjustment and safety limits). */
  targetFor: (maintenance: number) => { kcal: number; adjustment: number; needsProfessional?: boolean };
  answers?: CheckinAnswers | null;
  floorKcal: number;
}

export interface CheckinDecision {
  action: CheckinAction;
  recommendedKcal: number;
  change: number;
  /** The goal target before the per-check-in cap and the answers. */
  idealKcal: number;
  capped: boolean;
  /** The answers held back or eased the change. */
  heldByAnswers: boolean;
  eased: boolean;
  needsProfessional: boolean;
  reasons: string[];
}

const f0 = (v: number) => Math.round(v).toLocaleString('en-US');
const round10 = (v: number) => Math.round(v / 10) * 10;

/**
 * One suggestion from the estimate and the answers:
 *  - not enough data, or the observation wasn't used: keep the current target;
 *  - goal changed: hold (the targets screen rebuilds them for the new goal);
 *  - in a deficit, any strain signal: no further cut; if the plan is hard to keep up, ease the
 *    deficit by 100 kcal (never above maintenance);
 *  - otherwise move toward the goal target by at most 150 kcal, ignoring changes under 50.
 */
export function decideCheckin(i: CheckinDecisionInput): CheckinDecision {
  const a = i.answers ?? {};
  const est = i.adaptive.estimate;
  const goal = i.targetFor(est);
  const ideal = Math.max(i.floorKcal, goal.kcal);
  const reasons: string[] = [];
  const base = { idealKcal: ideal, capped: false, heldByAnswers: false, eased: false, needsProfessional: !!goal.needsProfessional };
  const keep = (action: CheckinAction): CheckinDecision => ({ ...base, action, recommendedKcal: i.currentKcal, change: 0, reasons });

  if (goal.needsProfessional) {
    reasons.push('Your estimated maintenance is below the lowest target Forge suggests, so it won’t suggest a deficit. Please talk to a doctor or dietitian.');
    return keep('hold');
  }
  if (!i.adaptive.used) {
    reasons.push(
      i.adaptive.missing.length
        ? 'Forge keeps your target until there’s enough data to say more.'
        : 'This week’s data wasn’t used, so Forge keeps your target as it is.',
    );
    return keep('not_enough_data');
  }
  if (a.goalChanged) {
    reasons.push('Your goal changed, so this check-in doesn’t change calories. Review your targets for the new goal instead.');
    return keep('hold');
  }
  const deficit = goal.adjustment < 0;
  const strain = strainSignals(a);
  let change = round10(ideal - i.currentKcal);
  let capped = false;
  if (Math.abs(change) > MAX_CHANGE_KCAL) {
    change = Math.sign(change) * MAX_CHANGE_KCAL;
    capped = true;
  }
  if (Math.abs(change) < MIN_CHANGE_KCAL) change = 0;
  let heldByAnswers = false;
  let eased = false;
  if (deficit && strain.length) {
    if (change < 0) {
      change = 0;
      heldByAnswers = true;
    }
    if (a.sustainability != null && a.sustainability <= 2) {
      const eas = Math.min(EASE_KCAL, Math.max(0, round10(est - (i.currentKcal + change))));
      if (eas > change) {
        change = eas;
        eased = true;
      }
    }
    reasons.push(
      `You said ${strain.join(', ')}. ${eased ? `Forge suggests easing your deficit by ${change} kcal: a pace you can keep beats a faster one you can’t.` : 'Forge won’t cut calories further this week.'}`,
    );
  }
  const recommendedKcal = Math.max(i.floorKcal, i.currentKcal + change);
  change = recommendedKcal - i.currentKcal;
  if (!heldByAnswers && !eased) {
    if (change === 0) reasons.push(`Your target of ${f0(i.currentKcal)} kcal is already close to what your goal needs (${f0(ideal)} kcal).`);
    else reasons.push(`Your goal needs about ${f0(ideal)} kcal at this maintenance, so Forge suggests ${change > 0 ? '+' : '−'}${f0(Math.abs(change))} kcal${capped ? ` (at most ${MAX_CHANGE_KCAL} kcal a week)` : ''}.`);
  }
  if (recommendedKcal <= i.floorKcal && ideal <= i.floorKcal) reasons.push(`${f0(i.floorKcal)} kcal is the lowest target Forge suggests for you.`);
  return { ...base, action: change === 0 ? (heldByAnswers ? 'hold' : 'keep') : 'change', recommendedKcal, change, capped, heldByAnswers, eased, reasons };
}

// ───────────────────────── Bounded auto-adjust ─────────────────────────

/** Auto-adjust moves at most this much a week. */
export const AUTO_ADJUST_MAX_KCAL = 100;
/** …and only when the 80 % interval is narrower than ± this. */
export const AUTO_ADJUST_MAX_HALF_WIDTH = 200;
/** …and with at least this many complete days in the window. */
export const AUTO_ADJUST_MIN_COMPLETE_DAYS = 21;

export interface AutoAdjustDecision {
  apply: boolean;
  kcal: number;
  change: number;
  /** Why it did or didn't apply (shown in the check-in history). */
  reason: string;
}

/**
 * Whether the optional auto-adjust may apply a check-in's suggestion by itself. Off unless the
 * person turned it on; never with a strain signal, a goal change or a weak estimate; capped at
 * 100 kcal; never below the floor. The caller logs it and offers undo.
 */
export function autoAdjust(i: { enabled: boolean; decision: CheckinDecision; adaptive: AdaptiveEstimate; currentKcal: number; floorKcal: number }): AutoAdjustDecision {
  const no = (reason: string): AutoAdjustDecision => ({ apply: false, kcal: i.currentKcal, change: 0, reason });
  if (!i.enabled) return no('Auto-adjust is off.');
  if (i.decision.action !== 'change') return no('No change to apply.');
  if (i.decision.needsProfessional) return no('Not applied: please talk to a doctor or dietitian.');
  if (i.decision.heldByAnswers || i.decision.eased) return no('Not applied automatically because of your answers. Review it yourself.');
  if (i.adaptive.halfWidth80 >= AUTO_ADJUST_MAX_HALF_WIDTH) return no(`Not applied: the estimate is still uncertain (± ${f0(i.adaptive.halfWidth80)} kcal; auto-adjust needs under ± ${AUTO_ADJUST_MAX_HALF_WIDTH}).`);
  if (i.adaptive.completeDays < AUTO_ADJUST_MIN_COMPLETE_DAYS) return no(`Not applied: ${i.adaptive.completeDays} complete days (auto-adjust needs ${AUTO_ADJUST_MIN_COMPLETE_DAYS}).`);
  const change = Math.sign(i.decision.change) * Math.min(AUTO_ADJUST_MAX_KCAL, Math.abs(i.decision.change));
  const kcal = Math.max(i.floorKcal, i.currentKcal + change);
  if (kcal === i.currentKcal) return no('No change to apply.');
  return { apply: true, kcal, change: kcal - i.currentKcal, reason: `Applied automatically (${kcal > i.currentKcal ? '+' : '−'}${f0(Math.abs(kcal - i.currentKcal))} kcal, within the ${AUTO_ADJUST_MAX_KCAL} kcal weekly limit). You can undo it.` };
}

/** 80 % interval text, e.g. "2,560–2,870 kcal". */
export const intervalText = (a: Pick<AdaptiveEstimate, 'estimate' | 'sd'>): string => {
  const half = Z80 * a.sd;
  return `${round10(a.estimate - half).toLocaleString('en-US')}–${round10(a.estimate + half).toLocaleString('en-US')} kcal`;
};
