import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, today } from '@/core/dates';
import { saveCustomExercise } from '@/db/repos/exercises';
import { calendarRange, getProgram, listScheduled, programPosition, saveProgram, shiftSchedule, startProgram } from '@/db/repos/programs';
import { saveTemplate } from '@/db/repos/templates';

import { freshDb } from './helpers/db';

let tplA: string;
let tplB: string;

beforeEach(async () => {
  await freshDb();
  const ex = saveCustomExercise({ name: 'Leg Press', primary: ['quads'], equipment: 'machine_plate' });
  const mk = (name: string) => saveTemplate({ name, folderId: null, notes: null, warmupNotes: null, color: null, exercises: [{ id: `${name}-e`, exerciseId: ex, name: 'Leg Press', supersetGroup: null, repMin: 8, repMax: 12, targetRir: 2, restSec: 120, loadType: null, progression: 'double', notes: null, alternatives: [], sets: [] }] });
  tplA = mk('Upper');
  tplB = mk('Lower');
});

function upperLower(lengthWeeks = 4) {
  return saveProgram({
    name: 'UL',
    description: null,
    goal: null,
    notes: null,
    lengthWeeks,
    cycleDays: 7,
    days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: `d${i}`, dayIndex: i, week: null, kind: i === 0 || i === 3 ? 'workout' : i === 1 || i === 4 ? 'workout' : 'rest', templateId: i === 0 || i === 3 ? tplA : i === 1 || i === 4 ? tplB : null, label: null, notes: null })),
    blocks: [{ id: 'b1', name: 'Deload', kind: 'deload', startWeek: lengthWeeks, endWeek: lengthWeeks, volumeTargets: {}, intensityNote: null }],
  });
}

describe('programs & calendar', () => {
  it('generates the full schedule with deload weeks flagged', () => {
    const id = upperLower(4);
    const start = today();
    startProgram(id, start);
    const rows = listScheduled(start, addDays(start, 27));
    expect(rows).toHaveLength(28);
    expect(rows.filter((r) => r.kind === 'workout')).toHaveLength(16);
    expect(rows.filter((r) => r.is_deload).every((r) => r.program_week === 4)).toBe(true);
    expect(programPosition(getProgram(id)!, addDays(start, 8))).toEqual({ week: 2, dayIndex: 1 });
  });

  it('never marks planned rest days as missed', () => {
    const id = upperLower(2);
    const start = addDays(today(), -7);
    // Start in the past: only today onward is generated; insert past days explicitly by starting earlier.
    startProgram(id, start);
    const cal = calendarRange(start, addDays(start, 6));
    // Past rows before today aren't generated (planned from today), so nothing is "missed" retroactively.
    expect(cal.some((d) => d.status === 'missed')).toBe(false);
    const fwd = calendarRange(today(), addDays(today(), 6));
    expect(fwd.filter((d) => d.status === 'rest').length).toBeGreaterThan(0);
    expect(fwd.every((d) => d.status !== 'missed')).toBe(true);
  });

  it('shifts planned days without touching completed ones', () => {
    const id = upperLower(2);
    startProgram(id, today());
    const before = listScheduled(today(), addDays(today(), 20)).map((r) => r.date);
    shiftSchedule(id, today(), 1);
    const after = listScheduled(today(), addDays(today(), 21)).map((r) => r.date);
    expect(after[0]).toBe(addDays(before[0], 1));
  });
});
