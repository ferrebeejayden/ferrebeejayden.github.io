/** Weekly adaptive check-ins (nutrition_checkins). applied: 0 = pending, 1 = applied, 2 = skipped. */
import type { DayKey } from '@/core/dates';

import { db } from '../../driver';
import { ALIVE, insert, json, parseJson, update } from '../../helpers';

export type CheckinStatus = 'pending' | 'applied' | 'skipped';
const STATUS_CODE: Record<CheckinStatus, number> = { pending: 0, applied: 1, skipped: 2 };
const STATUS_BY_CODE: CheckinStatus[] = ['pending', 'applied', 'skipped'];

export interface Checkin {
  id: string;
  weekStart: DayKey;
  weekEnd: DayKey;
  avgIntake: number | null;
  loggedDays: number;
  trendStartKg: number | null;
  trendEndKg: number | null;
  estTdee: number | null;
  confidence: number | null;
  previousKcal: number | null;
  recommendedKcal: number | null;
  status: CheckinStatus;
  explanation: string[];
  createdAt: number;
  /** The person's answers to the weekly questions (1.6, answers_json). */
  answers?: Record<string, unknown> | null;
  /** Interval, completeness, filter state and auto-adjust record (1.6, details_json). */
  details?: Record<string, unknown> | null;
}

interface CheckinRow {
  id: string;
  week_start: string;
  week_end: string;
  avg_intake: number | null;
  logged_days: number;
  trend_start_kg: number | null;
  trend_end_kg: number | null;
  est_tdee: number | null;
  confidence: number | null;
  previous_kcal: number | null;
  recommended_kcal: number | null;
  applied: number;
  explanation: string | null;
  created_at: number;
  answers_json?: string | null;
  details_json?: string | null;
}

const mapCheckin = (r: CheckinRow): Checkin => ({
  id: r.id,
  weekStart: r.week_start,
  weekEnd: r.week_end,
  avgIntake: r.avg_intake,
  loggedDays: r.logged_days,
  trendStartKg: r.trend_start_kg,
  trendEndKg: r.trend_end_kg,
  estTdee: r.est_tdee,
  confidence: r.confidence,
  previousKcal: r.previous_kcal,
  recommendedKcal: r.recommended_kcal,
  status: STATUS_BY_CODE[r.applied] ?? 'pending',
  explanation: (r.explanation ?? '').split('\n').filter(Boolean),
  createdAt: r.created_at,
  answers: parseJson<Record<string, unknown> | null>(r.answers_json ?? null, null),
  details: parseJson<Record<string, unknown> | null>(r.details_json ?? null, null),
});

export type CheckinInput = Omit<Checkin, 'id' | 'createdAt' | 'status'>;

/** Stores a check-in; a still-pending check-in for the same window is replaced. */
export function saveCheckin(c: CheckinInput): string {
  const row = {
    week_start: c.weekStart,
    week_end: c.weekEnd,
    avg_intake: c.avgIntake,
    logged_days: c.loggedDays,
    trend_start_kg: c.trendStartKg,
    trend_end_kg: c.trendEndKg,
    est_tdee: c.estTdee,
    confidence: c.confidence,
    previous_kcal: c.previousKcal,
    recommended_kcal: c.recommendedKcal,
    explanation: c.explanation.join('\n'),
    ...(c.answers !== undefined ? { answers_json: c.answers ? json(c.answers) : null } : {}),
    ...(c.details !== undefined ? { details_json: c.details ? json(c.details) : null } : {}),
  };
  const pending = db().get<{ id: string }>(`SELECT id FROM nutrition_checkins WHERE ${ALIVE} AND week_end = ? AND applied = 0`, [c.weekEnd]);
  if (pending) {
    update('nutrition_checkins', pending.id, row);
    return pending.id;
  }
  return insert('nutrition_checkins', { ...row, applied: 0 });
}

export function getCheckin(id: string): Checkin | null {
  const r = db().get<CheckinRow>(`SELECT * FROM nutrition_checkins WHERE id = ? AND ${ALIVE}`, [id]);
  return r ? mapCheckin(r) : null;
}

export function listCheckins(limit = 26): Checkin[] {
  return db().all<CheckinRow>(`SELECT * FROM nutrition_checkins WHERE ${ALIVE} ORDER BY week_end DESC, created_at DESC LIMIT ?`, [limit]).map(mapCheckin);
}

export function latestCheckin(): Checkin | null {
  return listCheckins(1)[0] ?? null;
}

/** Latest check-in with an expenditure estimate (applied or not — the estimate is still data). */
export function latestTdeeEstimate(): { tdee: number; date: DayKey; confidence: number } | null {
  const r = db().get<CheckinRow>(`SELECT * FROM nutrition_checkins WHERE ${ALIVE} AND est_tdee IS NOT NULL ORDER BY week_end DESC, created_at DESC LIMIT 1`);
  return r && r.est_tdee != null ? { tdee: r.est_tdee, date: r.week_end, confidence: r.confidence ?? 0 } : null;
}

export function setCheckinStatus(id: string, status: CheckinStatus): void {
  update('nutrition_checkins', id, { applied: STATUS_CODE[status] });
}

/** Saves the answers to the weekly questions on a check-in. */
export function setCheckinAnswers(id: string, answers: Record<string, unknown> | null): void {
  update('nutrition_checkins', id, { answers_json: answers ? json(answers) : null });
}

/** Merges into a check-in's details (filter state, auto-adjust record…). */
export function updateCheckinDetails(id: string, patch: Record<string, unknown>): void {
  const c = getCheckin(id);
  if (!c) return;
  update('nutrition_checkins', id, { details_json: json({ ...(c.details ?? {}), ...patch }) });
}
