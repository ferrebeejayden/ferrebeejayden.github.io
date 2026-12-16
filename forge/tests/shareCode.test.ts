/**
 * Sharing without a server (AW-11): `.forge.json` files and pasted text codes. Round trips,
 * imports that only ever add copies, and hostile or damaged input.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/supabase', () => ({ supabase: () => null, currentSession: async () => null, backendConfigured: () => false }));

import { EXERCISE_LIBRARY_VERSION, EXERCISES } from '@/data/exercises';
import { db } from '@/db/driver';
import { invalidateExerciseIndex, seedExercises } from '@/db/repos/exercises';
import { getProgram, saveProgram } from '@/db/repos/programs';
import { getTemplate, listTemplates, saveTemplate, type Template } from '@/db/repos/templates';
import { CODE_END, CODE_START, MAX_SHARE_CHARS, shareFileName, shareFileText, shareText } from '@/features/share/shareCode';
import { decodeShare } from '@/features/share/shareDecode';
import { importSnapshot, programSnapshot, templateSnapshot } from '@/features/social/share';

import { freshDb } from './helpers/db';

const BENCH = 'bench-press-barbell';
const SQUAT = 'back-squat-barbell';

async function fresh() {
  await freshDb();
  seedExercises(EXERCISES, EXERCISE_LIBRARY_VERSION);
  invalidateExerciseIndex();
}

const set = (reps: number, kg: number | null) => ({ id: '', setType: 'normal' as const, targetReps: reps, targetWeightKg: kg, targetRir: null, targetDurationSec: null, targetDistanceM: null });
const exercise = (exerciseId: string, name: string): Template['exercises'][number] => ({
  id: '',
  exerciseId,
  name,
  supersetGroup: null,
  repMin: 6,
  repMax: 8,
  targetRir: 2,
  restSec: 120,
  loadType: null,
  progression: 'double',
  notes: null,
  alternatives: [],
  sets: [set(8, 100), set(8, 100), set(8, 100)],
});

function makeTemplate(name = 'Push A'): string {
  return saveTemplate({ name, folderId: null, notes: 'Keep elbows in', warmupNotes: null, color: null, exercises: [exercise(BENCH, 'Bench Press'), exercise(SQUAT, 'Back Squat')] });
}

beforeEach(fresh);

describe('share as text', () => {
  it('has a readable summary and a code that imports as a new copy, without weights', async () => {
    const id = makeTemplate();
    const text = shareText(templateSnapshot(id)!);
    expect(text.split('\n').slice(0, 6)).toEqual(['Push A (Forge workout)', '2 exercises · 6 sets', '', '1. Bench Press (Barbell) · 3 × 6–8', '2. Back Squat (Barbell) · 3 × 6–8', '']);
    expect(text).toContain(CODE_START);
    expect(text.trimEnd().endsWith(CODE_END)).toBe(true);
    expect(text).not.toMatch(/100/); // the target weight isn't in the summary…
    expect(atob(text.slice(text.indexOf(CODE_START) + CODE_START.length, text.indexOf(CODE_END)).replace(/\s/g, ''))).not.toContain('targetWeightKg'); // …or the code

    await fresh(); // a friend's phone
    const mine = makeTemplate('Push A');
    const before = JSON.stringify(getTemplate(mine));
    // Messaging apps add text around it and wrap lines.
    const pasted = `Here you go!\n\n${text.replace(/\n/g, '\r\n')}\n\nSent from my phone`;
    const r = decodeShare(pasted);
    if (!r.ok) throw new Error(r.error);
    const out = importSnapshot(r.snapshot);
    const copy = getTemplate(out.templateIds[0])!;
    expect(copy.name).toBe('Push A (2)');
    expect(copy.exercises.map((e) => e.exerciseId)).toEqual([BENCH, SQUAT]);
    expect(copy.exercises.flatMap((e) => e.sets.map((s) => s.targetWeightKg))).toEqual([null, null, null, null, null, null]);
    expect(JSON.stringify(getTemplate(mine))).toBe(before); // never overwritten
    expect(listTemplates().length).toBe(2);
  });

  it('just the code works too, and non-English names survive', () => {
    const id = makeTemplate('Jambes — día 1 💪');
    const text = shareText(templateSnapshot(id)!);
    const code = text.slice(text.indexOf(CODE_START) + CODE_START.length, text.indexOf(CODE_END));
    const r = decodeShare(code);
    expect(r.ok && r.snapshot.template!.name).toBe('Jambes — día 1 💪');
  });
});

describe('share as a file', () => {
  it('round trip for a whole plan', async () => {
    const a = makeTemplate('Upper');
    const b = makeTemplate('Lower');
    const pid = saveProgram({
      name: 'Upper/Lower',
      description: null,
      goal: null,
      lengthWeeks: 4,
      cycleDays: 7,
      notes: null,
      days: [
        { id: '', dayIndex: 0, week: null, kind: 'workout', templateId: a, label: null, notes: null },
        { id: '', dayIndex: 1, week: null, kind: 'workout', templateId: b, label: null, notes: null },
        { id: '', dayIndex: 2, week: null, kind: 'rest', templateId: null, label: null, notes: null },
      ],
      blocks: [],
    });
    const file = shareFileText(programSnapshot(pid)!);
    await fresh();
    const r = decodeShare(file);
    if (!r.ok) throw new Error(r.error);
    const out = importSnapshot(r.snapshot);
    const p = getProgram(out.programId!)!;
    expect(p.name).toBe('Upper/Lower');
    expect(p.days.filter((d) => d.kind === 'workout').map((d) => getTemplate(d.templateId!)!.name)).toEqual(['Upper', 'Lower']);
  });

  it('file names are safe', () => {
    expect(shareFileName('Push A')).toBe('Push A.forge.json');
    expect(shareFileName('../../etc/passwd')).toBe('etc passwd.forge.json');
    expect(shareFileName('a:b*c?"d<e>f|g')).toBe('a b c d e f g.forge.json');
    expect(shareFileName('...')).toBe('forge-share.forge.json');
    expect(shareFileName('')).toBe('forge-share.forge.json');
  });
});

describe('hostile or damaged input', () => {
  const valid = () => JSON.parse(shareFileText(templateSnapshot(makeTemplate())!)) as Record<string, unknown> & { template: { name: string; exercises: { sets: { targetReps: number }[] }[] } };
  const templates = () => db().get<{ n: number }>('SELECT COUNT(*) AS n FROM workout_templates')!.n;

  it('refuses things that are not shares, with a message', () => {
    for (const bad of ['', '   ', 'hello', '{not json', '[]', 'null', '{"format":"forge-share"}', `${CODE_START}\n!!!!\n${CODE_END}`, `${CODE_START}\n${btoa('not json')}\n${CODE_END}`, 42, null, undefined]) {
      const r = decodeShare(bad);
      expect(r.ok, String(bad)).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(10);
    }
  });

  it('refuses a full backup and anything too large', () => {
    expect(decodeShare(JSON.stringify({ format: 'forge-backup', version: 1, tables: {} }))).toEqual({ ok: false, error: 'That is a full backup. Restore it from Export & import instead.' });
    expect(decodeShare('{' + ' '.repeat(MAX_SHARE_CHARS) + '}')).toEqual({ ok: false, error: 'That is too large to be a shared workout or plan.' });
  });

  it('refuses newer versions and out-of-range values', () => {
    expect(decodeShare(JSON.stringify({ ...valid(), version: 99 }))).toMatchObject({ ok: false, error: expect.stringContaining('newer version') });
    const v = valid();
    v.template.exercises[0].sets[0].targetReps = 5000;
    expect(decodeShare(JSON.stringify(v)).ok).toBe(false);
    const long = valid();
    long.template.name = 'x'.repeat(500);
    expect(decodeShare(JSON.stringify(long)).ok).toBe(false);
  });

  it('ignores prototype keys, unknown fields and deep nesting', () => {
    const v = valid();
    const text = JSON.stringify(v).replace('{', '{"__proto__":{"polluted":true},"extra":{"a":[1,2,3]},');
    const r = decodeShare(text);
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    let deep: unknown = 1;
    for (let i = 0; i < 100; i++) deep = [deep];
    expect(decodeShare(JSON.stringify({ ...valid(), extra: deep })).ok).toBe(false);
  });

  it('removes control and direction-override characters from names', () => {
    const v = valid();
    v.template.name = 'Push\u0000 A‮\u0007';
    const r = decodeShare(JSON.stringify(v));
    expect(r.ok && r.snapshot.template!.name).toBe('Push A');
  });

  it('nothing is written while checking', () => {
    const n = templates();
    decodeShare(shareFileText(templateSnapshot(makeTemplate('Other'))!));
    expect(templates()).toBe(n + 1); // only the one made here
  });
});
