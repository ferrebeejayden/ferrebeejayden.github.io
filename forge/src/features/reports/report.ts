/**
 * Weekly and monthly reports across training, nutrition, body, sleep, activity and habits.
 * Built only from logged data: a metric with nothing logged is reported as "not logged",
 * never as zero. Trend weight and calorie burn are labelled as estimates.
 */
import { toCsv } from '@/core/data/csv';
import { addDays, addMonths, daysInMonth, diffDays, endOfDayMs, formatDay, formatMinutes, MONTHS, range, startOfDayMs, startOfMonth, startOfWeek, today, type DayKey } from '@/core/dates';
import { trendWeight } from '@/core/nutrition/adaptive';
import { MUSCLE_LABELS, type MuscleId } from '@/core/types';
import { formatFluid, fromKg, trimNumber, type DistanceUnit, type FluidUnit, type WeightUnit } from '@/core/units';
import { db } from '@/db/driver';
import { ALIVE } from '@/db/helpers';
import { weighIns } from '@/db/repos/body';
import { cardioTotals, habitsForDay, listHabits, sleepNights, stepsSeries, waterTotals } from '@/db/repos/health';
import { dailyTotals } from '@/db/repos/nutrition';
import { listPrs, sessionsForRange, setsPerMuscle, totalsForRange } from '@/db/repos/sessions';
import { targetsForDay } from '@/features/nutrition/plan';
import { prValueText } from '@/features/workout/format';

export type ReportPeriod = 'week' | 'month';

export interface Report {
  period: ReportPeriod;
  from: DayKey;
  to: DayKey;
  /** Last day included in averages (today when the period is still running). */
  through: DayKey;
  label: string;
  training: {
    workouts: number;
    planned: number;
    minutes: number;
    volumeKg: number;
    hardSets: number;
    prs: { exercise: string; kind: string; value: number; reps: number | null; weight_kg: number | null }[];
    topMuscles: { muscle: MuscleId; sets: number }[];
    cardio: { sessions: number; minutes: number; distanceM: number; kcal: number; estimated: boolean };
  };
  nutrition: { loggedDays: number; days: number; avg: { kcal: number; protein: number; carbs: number; fat: number; fiber: number } | null; target: { kcal: number; protein: number } | null; daysNearTarget: number };
  body: { weighIns: number; startTrendKg: number | null; endTrendKg: number | null; changeKg: number | null };
  sleep: { nights: number; avgMin: number | null; shortNights: number };
  activity: { daysWithSteps: number; avgSteps: number | null; waterDays: number; avgWaterMl: number | null };
  habits: { name: string; done: number; scheduled: number }[];
}

export function periodBounds(period: ReportPeriod, anchor: DayKey, weekStart = 0): { from: DayKey; to: DayKey; label: string } {
  if (period === 'week') {
    const from = startOfWeek(anchor, weekStart);
    const to = addDays(from, 6);
    return { from, to, label: `${formatDay(from, 'short')} – ${formatDay(to, 'short')}` };
  }
  const from = startOfMonth(anchor);
  const to = addDays(from, daysInMonth(from) - 1);
  const d = new Date(`${from}T12:00:00`);
  return { from, to, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
}

export const shiftAnchor = (period: ReportPeriod, anchor: DayKey, n: number) => (period === 'week' ? addDays(anchor, 7 * n) : addMonths(anchor, n));

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function buildReport(period: ReportPeriod, anchor: DayKey = today(), weekStart = 0, now: DayKey = today()): Report {
  const { from, to, label } = periodBounds(period, anchor, weekStart);
  const through = to < now ? to : now;
  const fromMs = startOfDayMs(from);
  const toMs = endOfDayMs(to);
  const days = Math.max(0, diffDays(from, through) + 1);

  const sessions = sessionsForRange(fromMs, toMs);
  const totals = totalsForRange(fromMs, toMs);
  const planned = db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM scheduled_workouts WHERE ${ALIVE} AND kind = 'workout' AND date >= ? AND date <= ?`, [from, to])?.n ?? 0;
  const prs = listPrs({ limit: 500 })
    .filter((p) => p.achieved_at >= fromMs && p.achieved_at <= toMs)
    .map((p) => ({ exercise: p.exercise_name, kind: p.kind, value: p.value, reps: p.reps, weight_kg: p.weight_kg }));
  const muscles = [...setsPerMuscle(fromMs, toMs).entries()]
    .map(([muscle, sets]) => ({ muscle: muscle as MuscleId, sets }))
    .filter((m) => m.sets > 0)
    .sort((a, b) => b.sets - a.sets)
    .slice(0, 5);
  const cardio = cardioTotals(from, to);

  const intake = days ? dailyTotals(from, through).filter((d) => d.entries > 0) : [];
  const target = targetsForDay(through);
  const near = target ? intake.filter((d) => Math.abs(d.kcal - target.kcal) <= target.kcal * 0.1).length : 0;

  const all = weighIns(addDays(from, -60), through);
  const inPeriod = all.filter((w) => w.date >= from);
  const trend = trendWeight(all, 0.1, through);
  const trendAt = (d: DayKey) => [...trend].reverse().find((p) => p.date <= d)?.trend ?? null;
  const startTrend = inPeriod.length ? (trendAt(addDays(from, -1)) ?? trendAt(inPeriod[0].date)) : null;
  const endTrend = inPeriod.length ? trendAt(through) : null;

  const nights = days ? sleepNights(from, through) : [];
  const steps = days ? stepsSeries(from, through).filter((s) => s.steps != null && s.steps > 0) : [];
  const water = days ? [...waterTotals(from, through).values()].filter((v) => v > 0) : [];

  const habits = listHabits().map((h) => {
    let done = 0;
    let scheduled = 0;
    for (const d of days ? range(from, through) : []) {
      const hd = habitsForDay(d).find((x) => x.habit.id === h.id);
      if (!hd) continue;
      if (hd.scheduled) scheduled++;
      if (hd.done) done++;
    }
    return { name: h.name, done, scheduled };
  });

  return {
    period,
    from,
    to,
    through,
    label,
    training: {
      workouts: sessions.length,
      planned,
      minutes: Math.round(sessions.reduce((n, s) => n + (s.duration_sec ?? 0), 0) / 60),
      volumeKg: totals.volumeKg,
      hardSets: totals.hardSets,
      prs,
      topMuscles: muscles,
      cardio: { sessions: cardio.sessions, minutes: cardio.minutes, distanceM: cardio.distanceM, kcal: cardio.kcal, estimated: cardio.anyEstimated },
    },
    nutrition: {
      loggedDays: intake.length,
      days,
      avg: intake.length
        ? { kcal: avg(intake.map((d) => d.kcal))!, protein: avg(intake.map((d) => d.protein))!, carbs: avg(intake.map((d) => d.carbs))!, fat: avg(intake.map((d) => d.fat))!, fiber: avg(intake.map((d) => d.fiber))! }
        : null,
      target: target ? { kcal: target.kcal, protein: target.protein } : null,
      daysNearTarget: near,
    },
    body: { weighIns: inPeriod.length, startTrendKg: startTrend, endTrendKg: endTrend, changeKg: startTrend != null && endTrend != null ? endTrend - startTrend : null },
    sleep: { nights: nights.length, avgMin: avg(nights.map((n) => n.durationMin)), shortNights: nights.filter((n) => n.durationMin < 6 * 60).length },
    activity: { daysWithSteps: steps.length, avgSteps: avg(steps.map((s) => s.steps!)), waterDays: water.length, avgWaterMl: avg(water) },
    habits,
  };
}

const r0 = (v: number) => Math.round(v).toLocaleString();

/** Plain-text summary for sharing (messages, notes, a coach). */
export function reportText(r: Report, u: WeightUnit, du: DistanceUnit, fu: FluidUnit = 'ml'): string {
  const w = (kg: number) => `${trimNumber(fromKg(kg, u), 1)} ${u}`;
  const lines: string[] = [`Forge ${r.period === 'week' ? 'weekly' : 'monthly'} report · ${r.label}`, ''];
  const t = r.training;
  lines.push('TRAINING');
  lines.push(`• Workouts: ${t.workouts}${t.planned ? ` of ${t.planned} planned` : ''} · ${formatMinutes(t.minutes)}`);
  lines.push(`• Hard sets: ${t.hardSets} · Volume: ${r0(fromKg(t.volumeKg, u))} ${u}`);
  if (t.topMuscles.length) lines.push(`• Most trained: ${t.topMuscles.map((m) => `${MUSCLE_LABELS[m.muscle] ?? m.muscle} ${trimNumber(m.sets, 1)}`).join(', ')}`);
  if (t.prs.length)
    lines.push(
      `• PRs (${t.prs.length}): ${t.prs
        .slice(0, 6)
        .map((p) => `${p.exercise} ${prValueText(p as never, u, du)}`)
        .join('; ')}`,
    );
  if (t.cardio.sessions)
    lines.push(
      `• Cardio: ${t.cardio.sessions} sessions · ${formatMinutes(t.cardio.minutes)}${t.cardio.distanceM ? ` · ${trimNumber(du === 'mi' ? t.cardio.distanceM / 1609.344 : t.cardio.distanceM / 1000, 1)} ${du}` : ''}`,
    );
  lines.push('', 'NUTRITION');
  const n = r.nutrition;
  if (n.avg) {
    lines.push(`• Logged ${n.loggedDays} of ${n.days} days · avg ${r0(n.avg.kcal)} kcal${n.target ? ` (target ${r0(n.target.kcal)})` : ''}`);
    lines.push(`• Avg protein ${r0(n.avg.protein)} g${n.target ? ` (target ${r0(n.target.protein)} g)` : ''} · carbs ${r0(n.avg.carbs)} g · fat ${r0(n.avg.fat)} g`);
    if (n.target) lines.push(`• Within 10% of calorie target: ${n.daysNearTarget} days`);
  } else lines.push('• Not logged');
  lines.push('', 'BODY');
  if (r.body.weighIns)
    lines.push(
      `• ${r.body.weighIns} weigh-ins${r.body.endTrendKg != null ? ` · trend ${w(r.body.endTrendKg)} (estimate)` : ''}${r.body.changeKg != null ? ` · ${r.body.changeKg >= 0 ? '+' : ''}${trimNumber(fromKg(r.body.changeKg, u), 1)} ${u}` : ''}`,
    );
  else lines.push('• No weigh-ins');
  lines.push('', 'RECOVERY & ACTIVITY');
  lines.push(r.sleep.avgMin != null ? `• Sleep: avg ${formatMinutes(Math.round(r.sleep.avgMin))} over ${r.sleep.nights} nights` : '• Sleep: not logged');
  lines.push(r.activity.avgSteps != null ? `• Steps: avg ${r0(r.activity.avgSteps)} over ${r.activity.daysWithSteps} days` : '• Steps: not logged');
  if (r.activity.avgWaterMl != null) lines.push(`• Water: avg ${formatFluid(r.activity.avgWaterMl, fu)} on ${r.activity.waterDays} days`);
  if (r.habits.length) {
    lines.push('', 'HABITS');
    for (const h of r.habits) lines.push(`• ${h.name}: ${h.done}${h.scheduled ? `/${h.scheduled}` : ''}`);
  }
  return lines.join('\n');
}

export function reportCsv(r: Report, u: WeightUnit): string {
  const rows: unknown[][] = [
    ['period', r.label],
    ['from', r.from],
    ['to', r.to],
    ['workouts', r.training.workouts],
    ['planned_workouts', r.training.planned],
    ['training_minutes', r.training.minutes],
    ['hard_sets', r.training.hardSets],
    [`volume_${u}`, Math.round(fromKg(r.training.volumeKg, u))],
    ['prs', r.training.prs.length],
    ['cardio_sessions', r.training.cardio.sessions],
    ['cardio_minutes', r.training.cardio.minutes],
    ['nutrition_logged_days', r.nutrition.loggedDays],
    ['avg_kcal', r.nutrition.avg ? Math.round(r.nutrition.avg.kcal) : null],
    ['avg_protein_g', r.nutrition.avg ? Math.round(r.nutrition.avg.protein) : null],
    ['avg_carbs_g', r.nutrition.avg ? Math.round(r.nutrition.avg.carbs) : null],
    ['avg_fat_g', r.nutrition.avg ? Math.round(r.nutrition.avg.fat) : null],
    ['target_kcal', r.nutrition.target?.kcal ?? null],
    ['days_within_10pct_of_target', r.nutrition.daysNearTarget],
    ['weigh_ins', r.body.weighIns],
    [`trend_weight_${u}_estimate`, r.body.endTrendKg == null ? null : fromKg(r.body.endTrendKg, u)],
    [`trend_change_${u}_estimate`, r.body.changeKg == null ? null : fromKg(r.body.changeKg, u)],
    ['sleep_nights', r.sleep.nights],
    ['avg_sleep_min', r.sleep.avgMin == null ? null : Math.round(r.sleep.avgMin)],
    ['avg_steps', r.activity.avgSteps == null ? null : Math.round(r.activity.avgSteps)],
    ['avg_water_ml', r.activity.avgWaterMl == null ? null : Math.round(r.activity.avgWaterMl)],
    ...r.habits.map((h) => [`habit:${h.name}`, h.scheduled ? `${h.done}/${h.scheduled}` : h.done]),
  ];
  return toCsv(['metric', 'value'], rows);
}
