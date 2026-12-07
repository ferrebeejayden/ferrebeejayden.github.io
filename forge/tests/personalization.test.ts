/**
 * Phase 9 storage: migration v8 (themes, goals, workout builder, training plans) and the new
 * saved-workout fields. Existing data must survive the upgrade unchanged, and editing a saved
 * workout must never touch workout history.
 */
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { setDb } from '@/db/driver';
import { currentVersion, LATEST_VERSION, migrate, MIGRATIONS } from '@/db/migrations';
import { saveCustomExercise } from '@/db/repos/exercises';
import { getProgram, saveProgram, startChoices } from '@/db/repos/programs';
import { getPreferences, getProfile, updatePreferences, updateProfile } from '@/db/repos/settings';
import { duplicateTemplate, getTemplate, listTemplateCards, saveTemplate, setTemplateFavorite, statsForTemplate, type Template } from '@/db/repos/templates';
import { createSqlJsDb } from '@/db/sqljs';
import { palette } from '@/ui/tokens';

import { freshDb } from './helpers/db';

let bench: string;
let fly: string;

beforeEach(async () => {
  await freshDb();
  bench = saveCustomExercise({ name: 'MTS Incline Press', primary: ['chest'], secondary: ['front_delts', 'triceps'], equipment: 'mts' });
  fly = saveCustomExercise({ name: 'Cable Fly', primary: ['chest'], equipment: 'cable' });
});

const base = (over: Partial<Template> = {}): Omit<Template, 'id' | 'position' | 'lastUsedAt' | 'archived'> & { id?: string } => ({
  name: 'Push A',
  folderId: null,
  notes: null,
  warmupNotes: null,
  color: null,
  exercises: [
    {
      id: 'e1',
      exerciseId: bench,
      name: 'MTS Incline Press',
      supersetGroup: null,
      repMin: 6,
      repMax: 8,
      targetRir: 1,
      restSec: 180,
      loadType: 'per_side',
      progression: 'double',
      notes: null,
      alternatives: [],
      tempo: '3-1-1-0',
      unilateral: false,
      slot: 'upper_chest_press',
      targetRpe: null,
      equipmentId: null,
      sets: [
        { id: 's0', setType: 'warmup', targetReps: 10, targetWeightKg: 18.1, targetRir: null, targetDurationSec: null, targetDistanceM: null },
        { id: 's1', setType: 'normal', targetReps: 8, targetWeightKg: 31.8, targetRir: 1, targetDurationSec: null, targetDistanceM: null, repMin: 6, repMax: 8 },
        { id: 's2', setType: 'normal', targetReps: 8, targetWeightKg: 31.8, targetRir: 0, targetDurationSec: null, targetDistanceM: null, repMin: 6, repMax: 8, targetRpe: 10 },
      ],
    },
  ],
  ...over,
});

describe('migration v8', () => {
  it('upgrades a 1.1 database without changing existing rows', async () => {
    const SQL = await initSqlJs();
    const d = createSqlJsDb(SQL);
    setDb(d);
    // Build the schema as version 7 (Forge 1.1), then add data the way 1.1 stored it.
    for (const m of MIGRATIONS.filter((x) => x.version <= 7).sort((a, b) => a.version - b.version)) {
      m.up(d);
      d.exec(`PRAGMA user_version = ${m.version}`);
    }
    expect(currentVersion(d)).toBe(7);
    const t = Date.now();
    d.run('INSERT INTO workout_templates (id, name, position, created_at, updated_at) VALUES (?,?,?,?,?)', ['tp', 'Legs', 0, t, t]);
    d.run('INSERT INTO programs (id, name, length_weeks, cycle_days, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['pg', 'UL', 8, 7, 'draft', t, t]);
    const before = d.get<Record<string, unknown>>('SELECT id, name, position, archived FROM workout_templates WHERE id = ?', ['tp']);

    expect(migrate(d)).toEqual({ from: 7, to: LATEST_VERSION });
    expect(d.get('SELECT id, name, position, archived FROM workout_templates WHERE id = ?', ['tp'])).toEqual(before);
    // New columns arrive with safe defaults.
    expect(d.get('SELECT favorite, defaults_json, source_id, variant_group FROM workout_templates WHERE id = ?', ['tp'])).toEqual({ favorite: 0, defaults_json: '{}', source_id: null, variant_group: null });
    expect(d.get('SELECT schedule_mode, meta_json FROM programs WHERE id = ?', ['pg'])).toEqual({ schedule_mode: 'calendar', meta_json: '{}' });
    // Running it again is a no-op.
    expect(migrate(d)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION });
  });

  it('adds profile, goal and preference fields with defaults; old preferences keep working', () => {
    const p = getProfile();
    expect(p.secondary_goals).toEqual([]);
    expect(p.training_prefs).toEqual({});
    updateProfile({ secondary_goals: ['strength', 'habits'], training_prefs: { style: 'hypertrophy', workingSets: 2, schedule: 'rotation' }, current_sessions_per_week: 6 });
    const q = getProfile();
    expect(q.secondary_goals).toEqual(['strength', 'habits']);
    expect(q.training_prefs).toEqual({ style: 'hypertrophy', workingSets: 2, schedule: 'rotation' });
    expect(q.current_sessions_per_week).toBe(6);

    // A 1.1 user has theme "dark" and accent "lime": that is exactly Forge Original.
    updatePreferences({ theme: 'dark', accent: 'lime' });
    expect(palette('dark', getPreferences().accent).bg).toBe(palette('original', 'lime').bg);
    updatePreferences({ theme: 'midnight', accent: 'custom', custom_accent: '#3A86FF' });
    const pr = getPreferences();
    expect(pr.theme).toBe('midnight');
    expect(pr.accent).toBe('custom');
    expect(pr.custom_accent).toBe('#3A86FF');
  });
});

describe('saved workouts (templates) with per-set targets', () => {
  it('round-trips the new exercise and set fields', () => {
    const id = saveTemplate(base({ defaults: { restSec: 150, repMin: 6, repMax: 10, targetRir: 1 }, variantGroup: 'push', variantLabel: 'A', sourceId: 'premade:push' }));
    const t = getTemplate(id)!;
    expect(t.defaults).toEqual({ restSec: 150, repMin: 6, repMax: 10, targetRir: 1 });
    expect([t.variantGroup, t.variantLabel, t.sourceId]).toEqual(['push', 'A', 'premade:push']);
    const e = t.exercises[0]!;
    expect([e.tempo, e.slot, e.unilateral]).toEqual(['3-1-1-0', 'upper_chest_press', false]);
    expect(e.sets.map((s) => [s.setType, s.targetWeightKg, s.repMin, s.repMax, s.targetRir])).toEqual([
      ['warmup', 18.1, null, null, null],
      ['normal', 31.8, 6, 8, 1],
      ['normal', 31.8, 6, 8, 0],
    ]);
    expect(e.sets[2]!.targetRpe).toBe(10);
  });

  it('keeps favourite, defaults and variant when an older caller saves without them', () => {
    const id = saveTemplate(base({ variantGroup: 'push', variantLabel: 'A' }));
    setTemplateFavorite(id, true);
    // Callers that predate Phase 9 don't pass the new fields.
    saveTemplate({ ...base(), id, name: 'Push A (edited)' });
    const t = getTemplate(id)!;
    expect(t.name).toBe('Push A (edited)');
    expect(t.favorite).toBe(true);
    expect(t.variantLabel).toBe('A');
  });

  it('rejects an inverted per-set rep range', () => {
    const b = base();
    b.exercises[0]!.sets[1] = { ...b.exercises[0]!.sets[1]!, repMin: 10, repMax: 6 };
    expect(() => saveTemplate(b)).toThrow(/rep range/);
  });

  it('duplicates as a non-favourite copy with new ids', () => {
    const id = saveTemplate(base());
    setTemplateFavorite(id, true);
    const copy = duplicateTemplate(id, 'Push B')!;
    const t = getTemplate(copy)!;
    expect(t.favorite).toBe(false);
    expect(t.exercises[0]!.id).not.toBe('e1');
    expect(t.exercises[0]!.slot).toBe('upper_chest_press');
  });

  it('lists cards with working sets, muscle groups and an estimated duration', () => {
    const id = saveTemplate(base());
    saveTemplate({
      ...base({ name: 'Chest finisher' }),
      exercises: [{ ...base().exercises[0]!, id: 'f1', exerciseId: fly, name: 'Cable Fly', slot: 'chest_isolation', sets: [{ id: 'x', setType: 'normal', targetReps: 12, targetWeightKg: null, targetRir: 1, targetDurationSec: null, targetDistanceM: null }] }],
    });
    const cards = listTemplateCards();
    const c = cards.find((x) => x.id === id)!;
    expect(c.working_set_count).toBe(2);
    expect(c.warmup_set_count).toBe(1);
    expect(c.stats.workingSets).toBe(2);
    expect(c.stats.groups[0]).toEqual({ group: 'Chest', sets: 2 });
    expect(c.stats.minutes).toBeGreaterThanOrEqual(5);
    expect(statsForTemplate(getTemplate(id)!).workingSets).toBe(2);
  });
});

describe('training plans: schedule mode and metadata', () => {
  it('stores rotation plans and offers any start day', () => {
    const tid = saveTemplate(base());
    const pid = saveProgram({
      name: 'PPL rotation',
      description: null,
      goal: null,
      notes: null,
      lengthWeeks: 8,
      cycleDays: 7,
      days: [{ id: 'd0', dayIndex: 0, week: null, kind: 'workout', templateId: tid, label: 'Push A', notes: null }],
      blocks: [],
      scheduleMode: 'rotation',
      sourceId: 'plan:ppl6',
      meta: { split: 'Push/Pull/Legs', daysPerWeek: 6, level: 'intermediate' },
    });
    const p = getProgram(pid)!;
    expect(p.scheduleMode).toBe('rotation');
    expect(p.sourceId).toBe('plan:ppl6');
    expect(p.meta).toEqual({ split: 'Push/Pull/Legs', daysPerWeek: 6, level: 'intermediate' });
    // A rotation is not pinned to weekdays even with a 7-day cycle.
    expect(startChoices(p, 1, '2026-12-09').every((c) => c.label === null)).toBe(true);
    expect(startChoices({ ...p, scheduleMode: 'calendar' }, 1, '2026-12-09')[0]!.label).toBe('This week');
    // Saving without the new fields keeps them.
    saveProgram({ ...p, name: 'PPL rotation 2', scheduleMode: undefined, sourceId: undefined, meta: undefined });
    expect(getProgram(pid)!.scheduleMode).toBe('rotation');
  });
});
