import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The hooks and services under test import react-native for Platform/AppState/Share only.
vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  Share: { share: async () => ({ action: 'sharedAction' }), dismissedAction: 'dismissedAction' },
}));
vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));

import { addDays, startOfWeek, today, weekday } from '@/core/dates';
import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { decodeReferenceFoods } from '@/data/foods';
import { db } from '@/db/driver';
import { parseBackup, restoreBackup, type Backup } from '@/db/repos/backup';
import { invalidateExerciseIndex, saveCustomExercise, seedExercises } from '@/db/repos/exercises';
import { countHistory, historyTemplates, listHistory } from '@/db/repos/history';
import { getFood, getPlan, getRecipe, setReferenceFoodSource } from '@/db/repos/nutrition';
import { calendarRange, completeProgram, getProgram, listScheduled, pauseProgram, pausedIndex, programPosition, resumeProgram, saveProgram, startChoices, startProgram } from '@/db/repos/programs';
import { getSession, listSessions } from '@/db/repos/sessions';
import { deleteFolder, deleteTemplate, duplicateTemplate, getTemplate, listTemplates, saveFolder, saveTemplate, type TemplateExercise } from '@/db/repos/templates';
import { DEFAULT_WATER_ML, localeDefaults, regionOf } from '@/features/profile/locale';
import { duplicateSet, moveItem, newTemplateSet, normalizeSupersets, setSummary, toggleSupersetWithNext } from '@/features/templates/helpers';
import { msUntilNextDay } from '@/hooks/useToday';
import { shareMessage } from '@/services/share';
import { useWorkout } from '@/state/workout';
import { keyboardInset } from '@/ui/web';

import { freshDb } from './helpers/db';

const require = createRequire(import.meta.url);
const { makeBackup, EX, FOOD_IDS } = require('../e2e/seed.cjs') as {
  makeBackup: (o?: { weeks?: number; sessions?: number; empty?: boolean }) => Backup & { meta: Record<string, unknown> };
  EX: Record<string, { id: string; name: string }>;
  FOOD_IDS: Record<string, string>;
};

beforeEach(async () => {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
});

// ───────────────────────── Small pure helpers ─────────────────────────

describe('locale defaults', () => {
  it('picks units and week start from the device region', () => {
    expect(localeDefaults('en-US')).toEqual({ unitWeight: 'lb', unitLength: 'in', unitDistance: 'mi', unitFluid: 'oz', weekStart: 6 });
    expect(localeDefaults('de-DE')).toEqual({ unitWeight: 'kg', unitLength: 'cm', unitDistance: 'km', unitFluid: 'ml', weekStart: 0 });
    expect(localeDefaults('en-GB')).toMatchObject({ unitWeight: 'kg', unitDistance: 'mi', unitFluid: 'ml', weekStart: 0 });
    expect(localeDefaults('pt-BR')).toMatchObject({ unitWeight: 'kg', weekStart: 6 });
    expect(localeDefaults('en')).toMatchObject({ unitWeight: 'lb' });
    expect(localeDefaults('fr')).toMatchObject({ unitWeight: 'kg', weekStart: 0 });
    expect(localeDefaults(null)).toMatchObject({ unitWeight: 'lb' });
    expect(regionOf('zh-Hant-TW')).toBe('TW');
    expect(regionOf('en_AU')).toBe('AU');
    expect(DEFAULT_WATER_ML).toEqual({ ml: 2500, oz: 2957 });
  });
});

describe('web helpers', () => {
  it('measures the on-screen keyboard from the visual viewport', () => {
    expect(keyboardInset(844, 844, 0)).toBe(0);
    expect(keyboardInset(844, 800, 0)).toBe(0); // toolbar collapse, not a keyboard
    expect(keyboardInset(844, 508, 0)).toBe(336);
    expect(keyboardInset(844, 508, 100)).toBe(236); // page scrolled under the keyboard
  });

  it('schedules the midnight roll-over from timestamps', () => {
    const d = '2026-12-03';
    const noon = new Date(2026, 11, 3, 12, 0, 0).getTime();
    expect(msUntilNextDay(noon, d)).toBe(12 * 3600000 + 500);
    // Already past midnight (timer fired late): re-check soon, never a negative delay.
    expect(msUntilNextDay(new Date(2026, 11, 4, 0, 5).getTime(), d)).toBe(1000);
  });

  it('explains every share outcome that needs feedback', () => {
    expect(shareMessage('copied')).toMatch(/clipboard/);
    expect(shareMessage('downloaded')).toMatch(/text file/);
    expect(shareMessage('failed')).toMatch(/Could not/);
    expect(shareMessage('shared')).toBeNull();
    expect(shareMessage('cancelled')).toBeNull();
  });
});

const te = (id: string, group: number | null = null): TemplateExercise => ({
  id,
  exerciseId: 'bench-press-barbell',
  name: id,
  supersetGroup: group,
  repMin: 6,
  repMax: 8,
  targetRir: 2,
  restSec: null,
  loadType: null,
  progression: 'double',
  notes: null,
  alternatives: [],
  sets: [newTemplateSet(), newTemplateSet()],
});

describe('template editor helpers', () => {
  it('keeps supersets as runs of two or more adjacent exercises', () => {
    // A lone member left behind after a removal is no longer a superset.
    expect(normalizeSupersets([te('a', 3), te('b'), te('c', 3)]).map((e) => e.supersetGroup)).toEqual([null, null, null]);
    // Groups are renumbered in order.
    expect(normalizeSupersets([te('a', 5), te('b', 5), te('c', 2), te('d', 2)]).map((e) => e.supersetGroup)).toEqual([1, 1, 2, 2]);
    // Moving an exercise out of the middle splits nothing it shouldn't.
    const moved = normalizeSupersets(moveItem([te('a', 1), te('b', 1), te('c', 1), te('d')], 2, 1));
    expect(moved.map((e) => [e.id, e.supersetGroup])).toEqual([
      ['a', 1],
      ['b', 1],
      ['d', null],
      ['c', null],
    ]);
  });

  it('links with the next exercise, joining its superset, and unlinks', () => {
    const list = [te('a'), te('b', 1), te('c', 1)];
    const linked = toggleSupersetWithNext(list, 0);
    expect(linked.map((e) => e.supersetGroup)).toEqual([1, 1, 1]); // tri-set
    const unlinked = toggleSupersetWithNext(linked, 2);
    expect(unlinked.map((e) => e.supersetGroup)).toEqual([1, 1, null]);
    expect(toggleSupersetWithNext(toggleSupersetWithNext([te('x'), te('y')], 0), 1).map((e) => e.supersetGroup)).toEqual([null, null]);
  });

  it('reorders and duplicates sets, and summarises them', () => {
    const sets = [newTemplateSet('warmup'), newTemplateSet('normal', 8, 60), newTemplateSet('normal', 8, 60)];
    expect(moveItem(sets, 0, -1)).toBe(sets);
    expect(moveItem(sets, 0, 1).map((s) => s.setType)).toEqual(['normal', 'warmup', 'normal']);
    const dup = duplicateSet(sets, sets[1].id);
    expect(dup).toHaveLength(4);
    expect(dup[2]).toMatchObject({ setType: 'normal', targetReps: 8, targetWeightKg: 60 });
    expect(dup[2].id).not.toBe(sets[1].id);
    expect(setSummary({ sets, repMin: 6, repMax: 8, targetRir: 2, restSec: 150 })).toBe('1 warm-up + 2 sets · 6–8 reps · 2 RIR · 2:30 rest');
    expect(setSummary({ sets: [newTemplateSet()], repMin: 5, repMax: 5, targetRir: null, restSec: null })).toBe('1 set · 5 reps');
  });
});

// ───────────────────────── Templates never change history ─────────────────────────

describe('templates and history', () => {
  it('editing, duplicating or deleting a template never changes logged workouts', () => {
    const squat = 'back-squat-barbell';
    const bench = 'bench-press-barbell';
    const tid = saveTemplate({
      name: 'Full body',
      folderId: null,
      notes: 'Original notes',
      warmupNotes: null,
      color: null,
      exercises: [
        { ...te('t1'), exerciseId: squat, name: 'Squat', sets: [newTemplateSet('warmup', 5, 40), newTemplateSet('normal', 5, 100), newTemplateSet('normal', 5, 100)] },
        { ...te('t2'), exerciseId: bench, name: 'Bench', sets: [newTemplateSet('normal', 8, 70)] },
      ],
    });
    expect(useWorkout.getState().startTemplate(tid)).toBe(true);
    for (const ex of useWorkout.getState().draft!.exercises)
      for (const s of ex.sets) {
        useWorkout.getState().updateSet(ex.id, s.id, { weightKg: s.targetWeightKg ?? 50, reps: s.targetReps ?? 5 });
        useWorkout.getState().completeSet(ex.id, s.id, { noTimer: true });
      }
    const saved = useWorkout.getState().finish()!;
    const sid = listSessions({ limit: 1 })[0].id;
    expect(saved.sets).toBe(4);
    const snapshot = JSON.stringify(getSession(sid));

    // Every kind of template edit: rename, notes, reorder, change set types/targets, superset, remove, add.
    const t = getTemplate(tid)!;
    const [sq, be] = t.exercises;
    saveTemplate({
      ...t,
      name: 'Full body v2',
      notes: 'Changed',
      exercises: normalizeSupersets([
        { ...be, supersetGroup: 1, sets: [...be.sets.map((s) => ({ ...s, targetReps: 12, targetWeightKg: 40, setType: 'drop' as const })), newTemplateSet()] },
        { ...sq, supersetGroup: 1, repMin: 3, repMax: 3, sets: sq.sets.slice(1) },
        { ...te('t3'), exerciseId: 'deadlift-barbell', name: 'Deadlift' },
      ]),
    });
    duplicateTemplate(tid);
    saveTemplate({ ...getTemplate(tid)!, exercises: [] });
    deleteTemplate(tid);

    expect(JSON.stringify(getSession(sid))).toBe(snapshot);
    const h = listHistory({}, 10);
    expect(h[0]).toMatchObject({ id: sid, name: 'Full body', set_count: 4, exercise_count: 2 });
    expect(h[0].exercise_names).toMatch(/Squat.*·.*Bench/);
  });

  it('deleting a folder keeps its templates (they move to no folder)', () => {
    const fid = saveFolder('Block 1');
    const tid = saveTemplate({ name: 'A', folderId: fid, notes: null, warmupNotes: null, color: null, exercises: [te('x')] });
    saveFolder('Block one', fid);
    deleteFolder(fid);
    expect(getTemplate(tid)?.folderId).toBeNull();
    expect(listTemplates().map((x) => x.id)).toContain(tid);
  });
});

// ───────────────────────── History list ─────────────────────────

describe('history list', () => {
  it('searches, filters, counts and pages a large history', () => {
    const b = makeBackup({ weeks: 6, sessions: 300 });
    const parsed = parseBackup(JSON.stringify(b));
    expect('error' in parsed).toBe(false);
    restoreBackup(parsed as Backup);
    const total = countHistory({});
    expect(total).toBe(b.meta.sessions);
    expect(total).toBeGreaterThanOrEqual(290);

    // Pages are disjoint, newest first, and cover everything.
    const seen = new Set<string>();
    let prev = Infinity;
    for (let off = 0; off < total; off += 40)
      for (const r of listHistory({}, 40, off)) {
        expect(seen.has(r.id)).toBe(false);
        expect(r.started_at).toBeLessThanOrEqual(prev);
        prev = r.started_at;
        seen.add(r.id);
      }
    expect(seen.size).toBe(total);

    // Search by exercise name, by date range, records only, by template.
    const dl = listHistory({ query: 'Deadlift' }, 1000);
    expect(dl.length).toBe(countHistory({ query: 'Deadlift' }));
    expect(dl.every((r) => /Deadlift/.test(r.exercise_names))).toBe(true);
    const from = addDays(today(), -29);
    expect(listHistory({ from }, 1000).every((r) => r.date >= from)).toBe(true);
    const prs = listHistory({ prsOnly: true }, 1000);
    expect(prs.length).toBeGreaterThan(0);
    expect(prs.every((r) => r.pr_count > 0)).toBe(true);
    const [tpl] = historyTemplates();
    expect(countHistory({ templateId: tpl.id })).toBe(tpl.count);
    // LIKE wildcards in the search are literal.
    expect(countHistory({ query: '%' })).toBe(0);
  });
});

// ───────────────────────── Programs ─────────────────────────

function upperLower(lengthWeeks = 4, tpl: string) {
  return saveProgram({
    name: 'UL',
    description: null,
    goal: null,
    notes: null,
    lengthWeeks,
    cycleDays: 7,
    days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: `d${i}`, dayIndex: i, week: null, kind: [0, 1, 3, 4].includes(i) ? 'workout' : 'rest', templateId: [0, 1, 3, 4].includes(i) ? tpl : null, label: null, notes: null })),
    blocks: [{ id: 'b1', name: 'Deload', kind: 'deload', startWeek: lengthWeeks, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: null }],
  });
}

describe('programs', () => {
  let tpl: string;
  beforeEach(() => {
    const ex = saveCustomExercise({ name: 'Leg Press', primary: ['quads'], equipment: 'machine_plate' });
    tpl = saveTemplate({ name: 'Legs', folderId: null, notes: null, warmupNotes: null, color: null, exercises: [{ ...te('l1'), exerciseId: ex }] });
  });

  it('starts weekly programs on the week start so Monday’s workout stays on Monday', () => {
    const t = today();
    const [thisWeek, next] = startChoices({ cycleDays: 7 }, 0, t);
    expect(thisWeek.startDate).toBe(startOfWeek(t, 0));
    expect(weekday(thisWeek.startDate)).toBe(0);
    expect(thisWeek.from).toBe(t);
    expect(next.startDate).toBe(addDays(thisWeek.startDate, 7));
    expect(weekday(startChoices({ cycleDays: 7 }, 6, t)[0].startDate)).toBe(6); // Sunday-first weeks

    const id = upperLower(4, tpl);
    startProgram(id, thisWeek.startDate, { from: thisWeek.from });
    const rows = listScheduled(addDays(thisWeek.startDate, -7), addDays(thisWeek.startDate, 27));
    // Nothing before today is generated; every row sits on its weekday.
    expect(rows.every((r) => r.date >= t)).toBe(true);
    for (const r of rows) {
      const dayIndex = (weekday(r.date) - 0 + 7) % 7;
      expect(r.kind).toBe([0, 1, 3, 4].includes(dayIndex) ? 'workout' : 'rest');
    }
    // Days earlier this week are not missed.
    expect(calendarRange(thisWeek.startDate, t).some((d) => d.status === 'missed')).toBe(false);
    // Non-weekly cycles start on the chosen day.
    expect(startChoices({ cycleDays: 4 }, 0, t)[2]).toEqual({ label: null, startDate: addDays(t, 2), from: addDays(t, 2) });
  });

  it('never counts rest days as missed, but does flag a missed planned workout', () => {
    const id = upperLower(3, tpl);
    const start = addDays(startOfWeek(today(), 0), -7);
    startProgram(id, start, { from: start });
    // Simulate last week's plan existing (as if it had been generated then).
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, i);
      if (date >= today()) break;
      db().run(`INSERT INTO scheduled_workouts (id, date, kind, template_id, program_id, program_week, status, is_deload, created_at, updated_at) VALUES (?,?,?,?,?,1,'planned',0,0,0)`, [
        `past${i}`,
        date,
        [0, 1, 3, 4].includes(i) ? 'workout' : 'rest',
        [0, 1, 3, 4].includes(i) ? tpl : null,
        id,
      ]);
    }
    const cal = calendarRange(start, addDays(start, 6));
    expect(cal.filter((d) => d.status === 'rest').every((d) => d.scheduled.every((s) => s.kind === 'rest'))).toBe(true);
    expect(cal.filter((d) => d.status === 'missed').every((d) => d.scheduled.some((s) => s.kind === 'workout'))).toBe(true);
    expect(cal.some((d) => d.status === 'missed')).toBe(true);
  });

  it('pauses and resumes where it left off instead of restarting at week 1', () => {
    const id = upperLower(6, tpl);
    const t = today();
    // Started two full weeks ago: today is in week 3.
    const start = addDays(startOfWeek(t, 0), -14);
    startProgram(id, start, { from: start });
    db().run(`UPDATE scheduled_workouts SET status = 'completed' WHERE program_id = ? AND date < ?`, [id, t]);
    // Backfill the two past weeks as completed rows (generation starts at today).
    for (let i = 0; i < 14; i++)
      db().run(`INSERT INTO scheduled_workouts (id, date, kind, program_id, program_week, status, is_deload, created_at, updated_at) VALUES (?,?,?,?,?,'completed',0,0,0)`, [
        `c${i}`,
        addDays(start, i),
        'rest',
        id,
        Math.floor(i / 7) + 1,
      ]);
    const before = programPosition(getProgram(id)!, t)!;
    expect(before.week).toBe(3);

    pauseProgram(id);
    expect(getProgram(id)!.status).toBe('paused');
    expect(listScheduled(t, addDays(t, 60)).filter((r) => r.program_id === id && r.status === 'planned')).toHaveLength(0);
    const idx = pausedIndex(getProgram(id)!);
    expect(Math.floor(idx / 7) + 1).toBe(3);

    // Resume a week later: still week 3, on the same weekdays.
    const later = addDays(t, 7);
    resumeProgram(id, 0, later);
    const p = getProgram(id)!;
    expect(p.status).toBe('active');
    expect(weekday(p.startDate!)).toBe(0);
    expect(programPosition(p, later)!.week).toBe(3);
    const weekEnd = addDays(startOfWeek(later, 0), 6);
    const rest = listScheduled(later, weekEnd).filter((r) => r.program_id === id);
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((r) => r.program_week === 3)).toBe(true);
    expect(
      listScheduled(addDays(weekEnd, 1), addDays(weekEnd, 7))
        .filter((r) => r.program_id === id)
        .every((r) => r.program_week === 4),
    ).toBe(true);
  });

  it('marks a program complete and clears what is left of the plan', () => {
    const id = upperLower(2, tpl);
    startProgram(id, today());
    completeProgram(id);
    expect(getProgram(id)!.status).toBe('completed');
    expect(listScheduled(today(), addDays(today(), 30)).filter((r) => r.status === 'planned')).toHaveLength(0);
  });
});

// ───────────────────────── Demo data used by the UI audit ─────────────────────────

describe('e2e demo seed', () => {
  beforeAll(() => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../assets/data/foods.json', import.meta.url)), 'utf8')) as unknown;
    const foods = decodeReferenceFoods(raw);
    setReferenceFoodSource(() => foods);
  });

  it('uses exercise ids that exist in the library', () => {
    const lib = new Set(EXERCISES.map((e) => e.id));
    for (const e of Object.values(EX)) expect(lib.has(e.id), e.id).toBe(true);
  });

  it('restores cleanly through the app’s backup restore', () => {
    const b = makeBackup({ weeks: 6 });
    const parsed = parseBackup(JSON.stringify(b));
    expect('error' in parsed).toBe(false);
    const res = restoreBackup(parsed as Backup);
    expect(res.skipped).toBe(0);
    expect(countHistory({})).toBe(b.meta.sessions);
    const s = getSession(String(b.meta.lastSessionId))!;
    expect(s.logs.length).toBeGreaterThan(2);
    expect(s.logs.every((l) => l.sets.length > 0)).toBe(true);
    expect(getProgram(String(b.meta.programId))?.status).toBe('active');
    // Recipes and the meal plan use bundled reference foods, so they have real nutrition.
    for (const id of Object.values(b.meta.recipeIds as Record<string, string>)) expect(getRecipe(id)!.nutrition.perServing.kcal).toBeGreaterThan(150);
    const plan = getPlan(String(b.meta.mealPlanId))!;
    expect(plan.items.length).toBeGreaterThan(20);
    expect(plan.items.every((i) => i.nutrients.kcal > 0)).toBe(true);
  });

  it('uses food ids that exist in the bundled reference foods', () => {
    for (const id of Object.values(FOOD_IDS)) expect(getFood(id), id).not.toBeNull();
  });

  it('has an empty profile for checking empty states', () => {
    const b = makeBackup({ empty: true });
    const parsed = parseBackup(JSON.stringify(b));
    expect('error' in parsed).toBe(false);
    expect(restoreBackup(parsed as Backup).skipped).toBe(0);
    expect(countHistory({})).toBe(0);
    expect(Object.keys(b.tables).sort()).toEqual(['body_measurements', 'goals', 'nutrition_targets', 'preferences', 'profile']);
  });
});
