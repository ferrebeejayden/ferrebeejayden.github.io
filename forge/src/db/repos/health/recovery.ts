/**
 * Daily recovery check-ins and the readiness estimate built from them plus objective signals
 * (last night's sleep, resting HR / HRV vs personal baseline, recent training load).
 * Readiness is a transparent wellness estimate — not a medical assessment.
 */
import { baseline, loadRatio } from '@/core/health/baseline';
import { ADVICE_TEXT, readiness, type ReadinessAdvice, type ReadinessContext, type ReadinessInput, type ReadinessResult } from '@/core/health/readiness';
import { addDays, endOfDayMs, startOfDayMs, type DayKey } from '@/core/dates';
import { MUSCLE_LABELS, MUSCLES, type MuscleId } from '@/core/types';

import { emit } from '../../bus';
import { db } from '../../driver';
import { ALIVE, insert, json, now, update } from '../../helpers';
import { jsonStrings } from '../../jsonShape';
import { totalsForRange } from '../sessions';
import { getPreferences } from '../settings';
import { latestMetric, metricValues } from './activity';
import { sleepForDate, sleepNights } from './sleep';

export interface RecoveryCheckin {
  id: string;
  date: DayKey;
  sleep_quality: number | null;
  soreness: number | null;
  stress: number | null;
  energy: number | null;
  motivation: number | null;
  sore_muscles: MuscleId[];
  score: number | null;
  recommendation: ReadinessAdvice | null;
  notes: string | null;
}

export interface CheckinInput {
  sleepQuality?: number | null;
  soreness?: number | null;
  stress?: number | null;
  energy?: number | null;
  motivation?: number | null;
  soreMuscles?: MuscleId[];
  notes?: string | null;
}

type Raw = Omit<RecoveryCheckin, 'sore_muscles'> & { sore_muscles_json: string; deleted_at: number | null };
const map = (r: Raw): RecoveryCheckin => ({ ...r, sore_muscles: jsonStrings<MuscleId>(r.sore_muscles_json, [], { allowed: MUSCLES }) });
const scale = (v: number | null | undefined) => (v == null ? null : Math.max(1, Math.min(5, Math.round(v))));

export function getCheckin(date: DayKey): RecoveryCheckin | null {
  const r = db().get<Raw>(`SELECT * FROM recovery_checkins WHERE date = ? AND ${ALIVE}`, [date]);
  return r ? map(r) : null;
}

export function listCheckins(from: DayKey, to: DayKey): RecoveryCheckin[] {
  return db().all<Raw>(`SELECT * FROM recovery_checkins WHERE ${ALIVE} AND date >= ? AND date <= ? ORDER BY date DESC`, [from, to]).map(map);
}

/** Saves (or replaces) the check-in for `date` and stores the resulting readiness score. */
export function saveCheckin(date: DayKey, i: CheckinInput): RecoveryCheckin {
  const fields = {
    sleep_quality: scale(i.sleepQuality),
    soreness: scale(i.soreness),
    stress: scale(i.stress),
    energy: scale(i.energy),
    motivation: scale(i.motivation),
    sore_muscles_json: json(i.soreMuscles ?? []),
    notes: i.notes?.trim() || null,
  };
  const r = computeReadiness(date, { ...fields, sore_muscles: i.soreMuscles ?? [] });
  const row = { ...fields, score: r.score, recommendation: r.advice };
  // date is UNIQUE (tombstones included), so revive a deleted row instead of inserting.
  const existing = db().get<{ id: string }>('SELECT id FROM recovery_checkins WHERE date = ?', [date]);
  if (existing) update('recovery_checkins', existing.id, { ...row, deleted_at: null });
  else insert('recovery_checkins', { date, ...row });
  return getCheckin(date)!;
}

export function deleteCheckin(date: DayKey): void {
  const t = now();
  db().run(`UPDATE recovery_checkins SET deleted_at = ?, updated_at = ? WHERE date = ? AND ${ALIVE}`, [t, t, date]);
  emit('recovery_checkins');
}

export interface ReadinessSignals {
  sleepMin: number | null;
  /** Sources of last night's sleep records (e.g. ['manual']). */
  sleepSources: string[];
  /** Nights with sleep logged in the 7 days ending on the date. */
  sleepNights7: number;
  restingHr: number | null;
  /** Day the resting-HR reading is from (today's or yesterday's). */
  restingHrDate: DayKey | null;
  restingHrSource: string | null;
  restingHrBaseline: number | null;
  /** Days with a resting-HR reading in the 30 days before the date (baseline needs 5). */
  restingHrDays: number;
  hrvMs: number | null;
  hrvDate: DayKey | null;
  hrvSource: string | null;
  hrvBaseline: number | null;
  hrvDays: number;
  recentHardSets: number;
  baselineHardSets: number;
  loadRatio: number | null;
  hasCheckin: boolean;
}

/** Collects readiness inputs for a day from the check-in and stored health/training data. */
export function readinessInputs(
  date: DayKey,
  checkin: Pick<RecoveryCheckin, 'sleep_quality' | 'soreness' | 'stress' | 'energy' | 'motivation'> | null = getCheckin(date),
): { input: ReadinessInput; signals: ReadinessSignals; context: ReadinessContext } {
  const prefs = getPreferences();
  const pr = prefs.health_priority;
  const night = sleepForDate(date, pr);
  const nights7 = sleepNights(addDays(date, -6), date, pr).filter((n) => n.durationMin > 0).length;
  const rhr = latestMetric('resting_hr', date, 1, pr);
  const hrv = latestMetric('hrv_ms', date, 1, pr);
  const rhrPast = metricValues('resting_hr', addDays(date, -30), addDays(date, -1), pr);
  const hrvPast = metricValues('hrv_ms', addDays(date, -30), addDays(date, -1), pr);
  const rhrBase = baseline(rhrPast);
  const hrvBase = baseline(hrvPast);
  // Previous three full days vs the 28 days before them.
  const recent = totalsForRange(startOfDayMs(addDays(date, -3)), endOfDayMs(addDays(date, -1))).hardSets;
  const base = totalsForRange(startOfDayMs(addDays(date, -31)), endOfDayMs(addDays(date, -4))).hardSets;
  const ratio = loadRatio(recent, base);
  return {
    input: {
      sleepHours: night ? night.durationMin / 60 : null,
      sleepGoalHours: prefs.sleep_goal_min / 60,
      sleepQuality: checkin?.sleep_quality ?? night?.quality ?? null,
      soreness: checkin?.soreness ?? null,
      stress: checkin?.stress ?? null,
      energy: checkin?.energy ?? null,
      motivation: checkin?.motivation ?? null,
      restingHr: rhr?.value ?? null,
      restingHrBaseline: rhrBase,
      hrvMs: hrv?.value ?? null,
      hrvBaseline: hrvBase,
      loadRatio: ratio,
    },
    signals: {
      sleepMin: night?.durationMin ?? null,
      sleepSources: night?.sources ?? [],
      sleepNights7: nights7,
      restingHr: rhr?.value ?? null,
      restingHrDate: rhr?.date ?? null,
      restingHrSource: rhr?.source ?? null,
      restingHrBaseline: rhrBase,
      restingHrDays: rhrPast.length,
      hrvMs: hrv?.value ?? null,
      hrvDate: hrv?.date ?? null,
      hrvSource: hrv?.source ?? null,
      hrvBaseline: hrvBase,
      hrvDays: hrvPast.length,
      recentHardSets: recent,
      baselineHardSets: base,
      loadRatio: ratio,
      hasCheckin: !!checkin,
    },
    context: { hasCheckin: !!checkin, sleepNights7: nights7 },
  };
}

export interface ReadinessReport extends ReadinessResult {
  adviceText: string | null;
  signals: ReadinessSignals;
  soreMuscles: MuscleId[];
}

function computeReadiness(date: DayKey, checkin: Pick<RecoveryCheckin, 'sleep_quality' | 'soreness' | 'stress' | 'energy' | 'motivation' | 'sore_muscles'> | null): ReadinessReport {
  const { input, signals, context } = readinessInputs(date, checkin);
  const r = readiness(input, context);
  const sore = checkin?.sore_muscles ?? [];
  const reasons = [...r.reasons];
  if (sore.length && r.score != null) reasons.push(`Sore: ${sore.map((m) => MUSCLE_LABELS[m].toLowerCase()).join(', ')} — favour other muscle groups or go lighter on them.`);
  return { ...r, reasons, adviceText: r.advice ? ADVICE_TEXT[r.advice] : null, signals, soreMuscles: sore };
}

/** Live readiness for a day (recomputed so late-arriving sleep or HRV data is reflected). */
export function readinessFor(date: DayKey): ReadinessReport {
  return computeReadiness(date, getCheckin(date));
}
