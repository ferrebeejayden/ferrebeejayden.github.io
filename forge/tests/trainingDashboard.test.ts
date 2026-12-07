/**
 * Training dashboard helpers: My workouts ordering and collections, the "last done" text, the
 * weekly training-plan strip, and Workout history rows and card texts.
 */
import { describe, expect, it } from 'vitest';

import { addDays, type DayKey } from '@/core/dates';
import type { DayStatus } from '@/core/training/stats';
import { collectionChips, filterWorkouts, folderFilter, groupWorkouts, lastDoneLine, lastDoneText, orderWorkouts, validFilter, type WorkoutLike } from '@/features/myworkouts/model';
import { durationText, effortText, historyItems, monthLabel, sessionMuscleGroups, setCount, setLabel, setsText, setText, volumeText } from '@/features/training/historyModel';
import { iconInk, tileTint } from '@/features/training/ink';
import { isWeekly, planStrip, progressText, stripSummary, stripWindow, type StripSource } from '@/features/training/planWeek';
import { contrastRatio } from '@/ui/color';
import { palette, THEME_IDS } from '@/ui/tokens';

const W = (id: string, folder_id: string | null = null, favorite = 0): WorkoutLike => ({ id, name: id.toUpperCase(), folder_id, favorite });

describe('My workouts ordering', () => {
  it('puts favourites first and keeps the user order otherwise', () => {
    const list = [W('a'), W('b', null, 1), W('c'), W('d', null, 1)];
    expect(orderWorkouts(list).map((w) => w.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('accepts boolean favourites and does not mutate the input', () => {
    const list = [W('a'), { ...W('b'), favorite: true }];
    const copy = [...list];
    expect(orderWorkouts(list).map((w) => w.id)).toEqual(['b', 'a']);
    expect(list).toEqual(copy);
  });
});

describe('workout collections', () => {
  const folders = [
    { id: 'f1', name: 'Upper / Lower' },
    { id: 'f2', name: 'Home' },
    { id: 'f3', name: 'Empty one' },
  ];
  const list = [W('a', 'f1'), W('b', 'f1', 1), W('c', null), W('d', 'gone'), W('e', 'f2', 1)];

  it('builds chips with counts; deleted collections count as none', () => {
    expect(collectionChips(list, folders)).toEqual([
      { key: 'all', label: 'All', count: 5 },
      { key: 'favorites', label: 'Favourites', count: 2 },
      { key: 'folder:f1', label: 'Upper / Lower', count: 2 },
      { key: 'folder:f2', label: 'Home', count: 1 },
      { key: 'folder:f3', label: 'Empty one', count: 0 },
      { key: 'none', label: 'No collection', count: 2 },
    ]);
  });

  it('omits Favourites and No collection when they would be empty or meaningless', () => {
    expect(collectionChips([W('a'), W('b')], []).map((c) => c.key)).toEqual(['all']);
    expect(collectionChips([W('a', 'f1')], folders).map((c) => c.key)).toEqual(['all', 'folder:f1', 'folder:f2', 'folder:f3']);
  });

  it('filters by collection, favourites first', () => {
    expect(filterWorkouts(list, 'all', folders).map((w) => w.id)).toEqual(['b', 'e', 'a', 'c', 'd']);
    expect(filterWorkouts(list, 'favorites', folders).map((w) => w.id)).toEqual(['b', 'e']);
    expect(filterWorkouts(list, folderFilter('f1'), folders).map((w) => w.id)).toEqual(['b', 'a']);
    expect(filterWorkouts(list, 'none', folders).map((w) => w.id)).toEqual(['c', 'd']);
    expect(filterWorkouts(list, folderFilter('f3'), folders)).toEqual([]);
    // A collection that no longer exists shows everything.
    expect(filterWorkouts(list, folderFilter('gone'), folders)).toHaveLength(5);
  });

  it('falls back to All when the chosen collection disappears', () => {
    expect(validFilter(folderFilter('f2'), list, folders)).toBe('folder:f2');
    expect(validFilter(folderFilter('f2'), list, folders.slice(0, 1))).toBe('all');
    expect(validFilter('favorites', [W('x')], folders)).toBe('all');
  });

  it('groups All into favourites, each collection, then Other; each workout once', () => {
    const groups = groupWorkouts(list, folders);
    expect(groups.map((g) => [g.title, g.list.map((w) => w.id)])).toEqual([
      ['Favourites', ['b', 'e']],
      ['Upper / Lower', ['a']],
      ['Other', ['c', 'd']],
    ]);
    expect(groups.flatMap((g) => g.list)).toHaveLength(list.length);
  });

  it('uses a single untitled group when there is nothing to group by', () => {
    expect(groupWorkouts([W('a'), W('b')], []).map((g) => g.title)).toEqual([null]);
    expect(groupWorkouts([W('a', null, 1), W('b')], []).map((g) => g.title)).toEqual(['Favourites', 'All workouts']);
    expect(groupWorkouts([], folders)).toEqual([]);
  });
});

describe('last done text', () => {
  const today = '2026-12-07';
  it('reads naturally for recent days and weeks', () => {
    expect(lastDoneText(null, today)).toBe('Not done yet');
    expect(lastDoneText(today, today)).toBe('Today');
    expect(lastDoneText('2026-12-06', today)).toBe('Yesterday');
    expect(lastDoneText('2026-12-02', today)).toBe('5 days ago');
    expect(lastDoneText('2026-11-30', today)).toBe('1 week ago');
    expect(lastDoneText('2026-11-16', today)).toBe('3 weeks ago');
  });

  it('shows a date after four weeks, with the year when it differs', () => {
    expect(lastDoneText('2026-11-09', today)).toBe('Nov 9');
    expect(lastDoneText('2025-12-24', today)).toBe('Dec 24, 2025');
  });

  it('treats a future date (clock change) as today', () => {
    expect(lastDoneText('2026-12-08', today)).toBe('Today');
  });

  it('reads as a sentence on the card', () => {
    expect(lastDoneLine(null, today)).toBe('Not done yet');
    expect(lastDoneLine(today, today)).toBe('Last done today');
    expect(lastDoneLine('2026-12-04', today)).toBe('Last done 3 days ago');
    expect(lastDoneLine('2026-11-16', today)).toBe('Last done 3 weeks ago');
    expect(lastDoneLine('2026-10-03', today)).toBe('Last done Oct 3');
  });
});

describe('training plan strip', () => {
  // 2026-12-07 is a Monday.
  const today = '2026-12-09'; // Wednesday
  const weekly = { startDate: '2026-11-23', cycleDays: 7, lengthWeeks: 8, scheduleMode: 'calendar' as const };
  const day = (date: DayKey, status: DayStatus, kind?: string, name?: string, extra: Partial<StripSource> = {}): StripSource => ({
    date,
    status,
    sessions: status === 'completed' || status === 'unplanned_workout' ? [{ name: name ?? 'Workout' }] : [],
    scheduled: kind ? [{ kind, status: status === 'completed' ? 'completed' : 'planned', title: null, template_name: kind === 'workout' ? (name ?? null) : null, is_deload: 0 }] : [],
    ...extra,
  });

  it('uses the calendar week for weekly plans (honouring the week start)', () => {
    expect(stripWindow(weekly, today, 0)).toEqual({ from: '2026-12-07', to: '2026-12-13', scope: 'week' });
    expect(stripWindow(weekly, today, 6)).toEqual({ from: '2026-12-06', to: '2026-12-12', scope: 'week' });
    expect(isWeekly(weekly)).toBe(true);
    expect(isWeekly({ ...weekly, scheduleMode: 'rotation' })).toBe(false);
  });

  it('uses the current cycle for rotations, clamped to the plan', () => {
    const rot = { startDate: '2026-12-01', cycleDays: 4, lengthWeeks: 6, scheduleMode: 'rotation' as const };
    // Day 8 of the plan (0-based) starts the third cycle.
    expect(stripWindow(rot, today, 0)).toEqual({ from: '2026-12-09', to: '2026-12-12', scope: 'cycle' });
    expect(stripWindow(rot, '2026-12-08', 0)).toEqual({ from: '2026-12-05', to: '2026-12-08', scope: 'cycle' });
    // Before the start: the first cycle. After the end: the last one.
    expect(stripWindow(rot, '2026-11-20', 0).from).toBe('2026-12-01');
    expect(stripWindow(rot, '2027-06-01', 0).from).toBe(addDays('2026-12-01', 20));
    // Very long cycles show a week around today.
    expect(stripWindow({ ...rot, cycleDays: 14 }, today, 0)).toEqual({ from: '2026-12-07', to: '2026-12-13', scope: 'cycle' });
  });

  it('marks done, today, upcoming, rest and missed days and counts the week', () => {
    const days = [
      day('2026-12-07', 'completed', 'workout', 'Upper A'),
      day('2026-12-08', 'missed', 'workout', 'Lower A'),
      day('2026-12-09', 'planned', 'workout', 'Upper B'),
      day('2026-12-10', 'rest', 'rest'),
      day('2026-12-11', 'planned', 'workout', 'Lower B'),
      day('2026-12-12', 'unplanned_workout', 'rest', 'Arms'),
      day('2026-12-13', 'none'),
    ];
    const m = planStrip(days, today, weekly);
    expect(m.days.map((d) => d.state)).toEqual(['done', 'missed', 'today', 'rest', 'upcoming', 'done', 'empty']);
    expect(m.days.map((d) => d.short)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect(m.days.map((d) => d.title)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Rest day', 'Lower B', 'Arms', null]);
    expect(m.days[2].isToday).toBe(true);
    expect([m.planned, m.done, m.extra]).toEqual([4, 1, 1]);
    expect(m.next?.title).toBe('Upper B');
    expect(m.scope).toBe('week');
    expect(progressText(m)).toBe('1 of 4 workouts done · 1 extra workout');
  });

  it('finds the next workout after today when today is done', () => {
    const days = [day('2026-12-09', 'completed', 'workout', 'Upper B'), day('2026-12-10', 'rest', 'rest'), day('2026-12-11', 'planned', 'workout', 'Lower B')];
    expect(planStrip(days, today, weekly).next?.date).toBe('2026-12-11');
  });

  it('labels rotation days by their place in the cycle', () => {
    const rot = { startDate: '2026-12-01', cycleDays: 4, lengthWeeks: 6, scheduleMode: 'rotation' as const };
    const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].map((d, i) => day(d, i === 3 ? 'rest' : 'planned', i === 3 ? 'rest' : 'workout', ['Push', 'Pull', 'Legs'][i]));
    const m = planStrip(days, today, rot);
    expect(m.days.map((d) => d.label)).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4']);
    expect(m.days.map((d) => d.short)).toEqual(['1', '2', '3', '4']);
    expect(m.scope).toBe('cycle');
    expect(progressText(m)).toBe('0 of 3 workouts done');
  });

  it('flags deload days and describes the strip for screen readers', () => {
    const days = [day('2026-12-09', 'planned', 'workout', 'Upper B'), day('2026-12-10', 'rest', 'rest')];
    days[0].scheduled = [{ ...days[0].scheduled[0], is_deload: 1 }];
    const m = planStrip(days, today, weekly);
    expect(m.days[0].deload).toBe(true);
    expect(stripSummary(m)).toBe('Wed (today), Upper B, planned for today, deload. Thu, rest day.');
  });

  it('says when nothing is planned', () => {
    expect(progressText({ planned: 0, done: 0, extra: 0 })).toBe('No workouts planned');
    expect(progressText({ planned: 0, done: 0, extra: 2 })).toBe('2 extra workouts');
  });
});

describe('workout history helpers', () => {
  const S = (id: string, date: DayKey) => ({ id, date });

  it('starts a month heading at each new month', () => {
    const rows = [S('a', '2026-12-05'), S('b', '2026-12-01'), S('c', '2026-11-28')];
    expect(historyItems(rows).map((i) => [i.header, i.rows.map((r) => r.id)])).toEqual([
      ['December 2026', ['a']],
      [null, ['b']],
      ['November 2026', ['c']],
    ]);
  });

  it('pairs sessions of the same month on wide screens', () => {
    const rows = [S('a', '2026-12-05'), S('b', '2026-12-03'), S('c', '2026-12-01'), S('d', '2026-11-28'), S('e', '2026-11-27')];
    expect(historyItems(rows, 2).map((i) => [i.header, i.rows.map((r) => r.id)])).toEqual([
      ['December 2026', ['a', 'b']],
      [null, ['c']],
      ['November 2026', ['d', 'e']],
    ]);
    expect(historyItems([], 2)).toEqual([]);
    expect(monthLabel('2027-01-15')).toBe('January 2027');
  });

  it('formats duration, volume and sets', () => {
    expect(durationText(null)).toBeNull();
    expect(durationText(20)).toBe('under 1 min');
    expect(durationText(48 * 60 + 20)).toBe('48 min');
    expect(durationText(72 * 60)).toBe('1 h 12 min');
    expect(durationText(120 * 60)).toBe('2 h');
    expect(volumeText(0, 'kg')).toBeNull();
    expect(volumeText(1000, 'kg')).toBe(`${(1000).toLocaleString()} kg`);
    expect(volumeText(1000, 'lb')).toBe(`${(2205).toLocaleString()} lb`);
    expect(setCount(17.5)).toBe(18);
    expect(setsText(1)).toBe('1 set');
    expect(setsText(18)).toBe('18 sets');
  });

  it('counts completed working sets per muscle group', () => {
    const groups = sessionMuscleGroups([
      {
        primary: ['chest'],
        secondary: ['triceps'],
        supersetGroup: null,
        sets: [
          { setType: 'warmup', completed: true },
          { setType: 'normal', completed: true },
          { setType: 'normal', completed: true },
          { setType: 'normal', completed: false },
        ],
      },
      { primary: ['quads', 'glutes'], secondary: [], supersetGroup: null, sets: [{ setType: 'normal', completed: true }] },
      { primary: ['biceps'], secondary: [], supersetGroup: null, sets: [{ setType: 'normal', completed: false }] },
    ]);
    expect(groups).toEqual([
      { group: 'Chest', sets: 2 },
      { group: 'Legs', sets: 1 },
    ]);
  });

  it('labels and formats logged sets like the rest of the app', () => {
    const sets = [{ set_type: 'warmup' as const }, { set_type: 'normal' as const }, { set_type: 'normal' as const }, { set_type: 'drop' as const }, { set_type: 'normal' as const }];
    // Other working kinds (drop, failure…) keep their place in the count.
    expect(sets.map((_, i) => setLabel(sets, i))).toEqual(['W', '1', '2', 'D', '4']);
    const base = { set_type: 'normal' as const, weight_kg: 61.235, reps: 8, rir: 1, rpe: null, duration_sec: null };
    expect(setText(base, { load_type: 'total', metric: 'weight_reps' }, 'lb')).toBe('135 lb × 8 reps');
    expect(setText({ ...base, weight_kg: 20, reps: null, left_reps: 8, right_reps: 7 }, { load_type: 'per_dumbbell', metric: 'weight_reps' }, 'kg')).toBe('20 kg each × L 8 / R 7 reps');
    expect(setText({ ...base, weight_kg: null, reps: null, duration_sec: 90 }, { load_type: 'none', metric: 'duration' }, 'kg')).toBe('1:30');
    expect(setText({ ...base, weight_kg: null, reps: null }, { load_type: 'total', metric: 'weight_reps' }, 'kg')).toBe('—');
    expect(effortText(base)).toBe('@\u00a01\u00a0RIR');
    expect(effortText({ rir: null, rpe: 8 })).toBe('RPE\u00a08');
    expect(effortText({ rir: null, rpe: null })).toBe('');
  });
});

describe('icon ink', () => {
  it('reaches 3:1 for every category and muscle colour on its tile in every theme', () => {
    for (const theme of THEME_IDS) {
      const c = palette(theme, 'lime');
      for (const color of [...Object.values(c.category), ...Object.values(c.muscle), c.gold]) {
        const ink = iconInk(c, color);
        expect(contrastRatio(ink, tileTint(c, ink)), `${theme} ${color}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(iconInk(c, color, c.surface3), c.surface3), `${theme} ${color} on surface3`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('leaves colours that already pass unchanged', () => {
    const c = palette('dark', 'lime');
    expect(iconInk(c, c.category.strength)).toBe(c.category.strength);
  });
});
