/**
 * Health settings (migration v12 columns): water containers and goal (HH-1, HH-10), what the
 * Health tab shows (HH-7), the readiness opt-in flag (HH-13) and custom measurement kinds (HH-11).
 * Expected values are written out by hand, not computed with the code under test.
 */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { today } from '@/core/dates';
import {
  containerLabel,
  containersFor,
  containerSize,
  customKindId,
  customKindKey,
  DEFAULT_HEALTH_DISPLAY,
  defaultContainers,
  HEALTH_TODAY_ITEMS,
  isCustomKindKey,
  isShown,
  MAX_CONTAINERS,
  moveItem,
  newKindId,
  parseContainers,
  parseHealthDisplay,
  parseMeasurementKinds,
  setShown,
  validateContainer,
  validateCustomValue,
  validateKindName,
  validateWaterGoal,
  visibleItems,
} from '@/core/health/prefs';
import { setDb, db } from '@/db/driver';
import { migrate } from '@/db/migrations';
import { goalOn } from '@/db/repos/goalHistory';
import {
  getHealthPrefs,
  readinessHoldsProgression,
  setHealthDisplay,
  setMeasurementKinds,
  setReadinessHoldsProgression,
  setWaterContainers,
} from '@/db/repos/health';
import { ensureSingletons, getPreferences, updatePreferences } from '@/db/repos/settings';
import { createSqlJsDb } from '@/db/sqljs';

describe('water containers', () => {
  it('defaults to a glass and a bottle in round numbers of the unit', () => {
    expect(defaultContainers('ml')).toEqual([
      { id: 'glass', name: 'Glass', ml: 250 },
      { id: 'bottle', name: 'Bottle', ml: 500 },
    ]);
    const oz = defaultContainers('oz');
    expect(oz.map((c) => c.name)).toEqual(['Glass', 'Bottle']);
    // 1 US fl oz = 29.5735 ml.
    expect(oz[0].ml).toBeCloseTo(236.6, 0);
    expect(oz[1].ml).toBeCloseTo(473.2, 0);
    expect(containerSize(oz[0].ml, 'oz')).toBe('8 oz');
    expect(containerSize(oz[1].ml, 'oz')).toBe('16 oz');
  });

  it('parses saved containers leniently and keeps an empty list as "no buttons"', () => {
    expect(parseContainers(null)).toBeNull();
    expect(parseContainers('not json')).toBeNull();
    expect(parseContainers('{"a":1}')).toBeNull();
    expect(parseContainers('[]')).toEqual([]);
    const raw = JSON.stringify([
      { id: 'cup', name: ' Cup ', ml: 200 },
      { id: 'cup', name: 'Duplicate id', ml: 300 },
      { id: 'big', name: 'Jug', ml: 9000 },
      { id: 'tiny', name: 'Sip', ml: 5 },
      { id: 'noname', name: '', ml: 300 },
      { name: 'No id', ml: '330' },
      'junk',
    ]);
    expect(parseContainers(raw)).toEqual([
      { id: 'cup', name: 'Cup', ml: 200 },
      { id: 'c1', name: 'No id', ml: 330 },
    ]);
  });

  it('keeps at most eight containers', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, name: `X${i}`, ml: 100 + i }));
    const parsed = parseContainers(many);
    expect(parsed).toHaveLength(MAX_CONTAINERS);
    expect(parsed?.[7].id).toBe('x7');
  });

  it('uses saved containers (even none) over the defaults', () => {
    expect(containersFor(null, 'ml').map((c) => c.ml)).toEqual([250, 500]);
    expect(containersFor([], 'ml')).toEqual([]);
    expect(containersFor([{ id: 'a', name: 'Flask', ml: 750 }], 'oz')).toEqual([{ id: 'a', name: 'Flask', ml: 750 }]);
  });

  it('labels sizes in the user unit', () => {
    expect(containerLabel({ id: 'a', name: 'Flask', ml: 750 }, 'ml')).toBe('Flask · 750 ml');
    // 750 / 29.5735 = 25.36 → 25.4
    expect(containerLabel({ id: 'a', name: 'Flask', ml: 750 }, 'oz')).toBe('Flask · 25.4 oz');
  });

  it('validates a container', () => {
    expect(validateContainer('', 250)).toMatch(/name/i);
    expect(validateContainer('Cup', null)).toMatch(/between/);
    expect(validateContainer('Cup', 9)).toMatch(/between/);
    expect(validateContainer('Cup', 5001)).toMatch(/between/);
    expect(validateContainer('Cup', 10)).toBeNull();
    expect(validateContainer('Cup', 5000)).toBeNull();
  });
});

describe('water goal', () => {
  it('accepts a custom goal from 500 to 6,000 ml and nothing outside', () => {
    expect(validateWaterGoal(null)).toMatch(/amount/i);
    expect(validateWaterGoal(Number.NaN)).toMatch(/amount/i);
    expect(validateWaterGoal(0)).toMatch(/between/);
    expect(validateWaterGoal(499)).toMatch(/between/);
    expect(validateWaterGoal(500)).toBeNull();
    expect(validateWaterGoal(2300)).toBeNull();
    expect(validateWaterGoal(6000)).toBeNull();
    expect(validateWaterGoal(6001)).toMatch(/between/);
  });
});

describe('what the Health tab shows', () => {
  it('shows everything in the default order by default', () => {
    expect(parseHealthDisplay(null)).toEqual({ order: ['readiness', 'steps', 'sleep', 'water', 'weight', 'heart', 'habits', 'supplements'], hidden: [], readinessHoldsProgression: false });
    expect(parseHealthDisplay('{broken')).toEqual(DEFAULT_HEALTH_DISPLAY);
    expect(parseHealthDisplay('[1,2]')).toEqual(DEFAULT_HEALTH_DISPLAY);
  });

  it('drops unknown items, appends new ones and keeps the user order', () => {
    const d = parseHealthDisplay(JSON.stringify({ order: ['water', 'bogus', 'steps', 'water'], hidden: ['sleep', 'nope', 'sleep'], readinessHoldsProgression: 'yes' }));
    expect(d.order).toEqual(['water', 'steps', 'readiness', 'sleep', 'weight', 'heart', 'habits', 'supplements']);
    expect(d.hidden).toEqual(['sleep']);
    // Only a real `true` opts in.
    expect(d.readinessHoldsProgression).toBe(false);
    expect(parseHealthDisplay({ readinessHoldsProgression: true }).readinessHoldsProgression).toBe(true);
  });

  it('hides and shows items without touching the order', () => {
    let d = setShown(DEFAULT_HEALTH_DISPLAY, 'water', false);
    d = setShown(d, 'water', false);
    expect(d.hidden).toEqual(['water']);
    expect(isShown(d, 'water')).toBe(false);
    expect(visibleItems(d)).toEqual(['readiness', 'steps', 'sleep', 'weight', 'heart', 'habits', 'supplements']);
    d = setShown(d, 'water', true);
    expect(d.hidden).toEqual([]);
    expect(d.order).toEqual([...HEALTH_TODAY_ITEMS]);
  });

  it('moves items one place and stops at the ends', () => {
    let d = moveItem(DEFAULT_HEALTH_DISPLAY, 'water', -1);
    expect(d.order.slice(0, 4)).toEqual(['readiness', 'steps', 'water', 'sleep']);
    d = moveItem(d, 'readiness', 1);
    expect(d.order.slice(0, 4)).toEqual(['steps', 'readiness', 'water', 'sleep']);
    expect(moveItem(d, 'steps', -1)).toBe(d);
    expect(moveItem(d, 'supplements', 1)).toBe(d);
    // The original is not changed.
    expect(DEFAULT_HEALTH_DISPLAY.order[0]).toBe('readiness');
  });
});

describe('custom measurement kinds (pure)', () => {
  it('keys readings as custom:<id>', () => {
    expect(customKindKey('calf-flexed-ab12')).toBe('custom:calf-flexed-ab12');
    expect(isCustomKindKey('custom:x')).toBe(true);
    expect(isCustomKindKey('waist')).toBe(false);
    expect(customKindId('custom:x')).toBe('x');
    expect(customKindId('waist')).toBeNull();
  });

  it('parses saved kinds leniently', () => {
    const raw = JSON.stringify([
      { id: 'grip', name: 'Grip strength', unit: 'number', unitLabel: 'kg', sided: true },
      { id: 'grip', name: 'Duplicate', unit: 'length' },
      { id: 'skin', name: 'Skinfold', unit: 'weird', unitLabel: 'mm', archived: true },
      { id: 'bf', name: 'Body fat (caliper)', unit: 'percent', unitLabel: 'ignored' },
      { id: '', name: 'No id' },
      null,
    ]);
    expect(parseMeasurementKinds(raw)).toEqual([
      { id: 'grip', name: 'Grip strength', unit: 'number', unitLabel: 'kg', sided: true, archived: false },
      { id: 'skin', name: 'Skinfold', unit: 'number', unitLabel: 'mm', sided: false, archived: true },
      { id: 'bf', name: 'Body fat (caliper)', unit: 'percent', unitLabel: null, sided: false, archived: false },
    ]);
    expect(parseMeasurementKinds('nope')).toEqual([]);
    expect(parseMeasurementKinds(null)).toEqual([]);
  });

  it('makes a readable unique id', () => {
    const seq = [0, 0, 0.5];
    let i = 0;
    const rand = () => seq[i++];
    const first = newKindId('Upper arm (flexed)', [], () => 0);
    expect(first).toBe('upper-arm-flexed-0000');
    const id = newKindId('Upper arm (flexed)', [{ id: 'upper-arm-flexed-0000', name: 'x', unit: 'length', unitLabel: null, sided: false, archived: false }], rand);
    // The first two draws collide, the third is 0.5 * 36^4 = 839808 → "i000" in base 36.
    expect(id).toBe('upper-arm-flexed-i000');
    expect(newKindId('!!!', [], () => 0)).toBe('measure-0000');
  });

  it('validates names against built-ins and live kinds', () => {
    const kinds = [
      { id: 'a', name: 'Calf', unit: 'length' as const, unitLabel: null, sided: true, archived: false },
      { id: 'b', name: 'Old', unit: 'length' as const, unitLabel: null, sided: false, archived: true },
    ];
    expect(validateKindName(' ', kinds, ['Waist'])).toMatch(/name/i);
    expect(validateKindName('waist', kinds, ['Waist'])).toMatch(/built in/);
    expect(validateKindName('CALF', kinds, ['Waist'])).toMatch(/already have/);
    expect(validateKindName('Calf', kinds, ['Waist'], 'a')).toBeNull();
    // An archived kind's name can be reused.
    expect(validateKindName('Old', kinds, ['Waist'])).toBeNull();
  });

  it('checks reading ranges per unit type', () => {
    expect(validateCustomValue({ unit: 'length', name: 'Calf' }, null)).toMatch(/number/);
    expect(validateCustomValue({ unit: 'length', name: 'Calf' }, 0.4)).toMatch(/Calf/);
    expect(validateCustomValue({ unit: 'length', name: 'Calf' }, 38)).toBeNull();
    expect(validateCustomValue({ unit: 'length', name: 'Calf' }, 301)).toMatch(/unit/);
    expect(validateCustomValue({ unit: 'percent', name: 'x' }, 101)).toMatch(/0–100/);
    expect(validateCustomValue({ unit: 'percent', name: 'x' }, 0)).toBeNull();
    expect(validateCustomValue({ unit: 'number', name: 'x' }, -5)).toBeNull();
  });
});

describe('health prefs in the database', () => {
  let SQL: SqlJsStatic;
  beforeAll(async () => {
    SQL = await initSqlJs();
  });
  beforeEach(() => {
    const d = createSqlJsDb(SQL);
    migrate(d);
    setDb(d);
    ensureSingletons();
  });

  it('starts empty: default containers, everything shown, readiness only suggests', () => {
    const p = getHealthPrefs();
    expect(p.waterContainers).toBeNull();
    expect(p.display).toEqual(DEFAULT_HEALTH_DISPLAY);
    expect(p.measurementKinds).toEqual([]);
    expect(p.timeFormat).toBeNull();
    expect(readinessHoldsProgression()).toBe(false);
  });

  it('saves each setting in its own column and keeps the others', () => {
    const before = getPreferences();
    setWaterContainers([{ id: 'f', name: 'Flask', ml: 750 }]);
    setHealthDisplay(setShown(DEFAULT_HEALTH_DISPLAY, 'heart', false));
    setReadinessHoldsProgression(true);
    setMeasurementKinds([{ id: 'calf', name: 'Calf', unit: 'length', unitLabel: null, sided: true, archived: false }]);
    const p = getHealthPrefs();
    expect(p.waterContainers).toEqual([{ id: 'f', name: 'Flask', ml: 750 }]);
    // Turning the readiness flag on kept the hidden item.
    expect(p.display.hidden).toEqual(['heart']);
    expect(p.display.readinessHoldsProgression).toBe(true);
    expect(readinessHoldsProgression()).toBe(true);
    expect(p.measurementKinds.map((k) => k.name)).toEqual(['Calf']);
    // Nothing else in preferences changed.
    const after = getPreferences();
    expect(after.water_goal_ml).toBe(before.water_goal_ml);
    expect(after.step_goal).toBe(before.step_goal);
    expect(after.dashboard).toEqual(before.dashboard);
    const raw = db().get<{ water_containers_json: string; health_visible_json: string }>('SELECT water_containers_json, health_visible_json FROM preferences');
    expect(JSON.parse(raw!.water_containers_json)).toEqual([{ id: 'f', name: 'Flask', ml: 750 }]);
    expect(JSON.parse(raw!.health_visible_json).hidden).toEqual(['heart']);
    // Back to the defaults.
    setWaterContainers(null);
    expect(getHealthPrefs().waterContainers).toBeNull();
  });

  it('hiding a metric keeps its data', () => {
    db().run("INSERT INTO hydration_logs (id, date, logged_at, amount_ml, beverage) VALUES ('w1', ?, 0, 300, 'water')", [today()]);
    setHealthDisplay(setShown(DEFAULT_HEALTH_DISPLAY, 'water', false));
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM hydration_logs')?.n).toBe(1);
  });

  it('a new water goal is recorded from today and earlier days keep the old one', () => {
    const old = getPreferences().water_goal_ml;
    updatePreferences({ water_goal_ml: 3000 });
    expect(getPreferences().water_goal_ml).toBe(3000);
    expect(goalOn('water_goal_ml', today())).toBe(3000);
    expect(goalOn('water_goal_ml', '2020-01-01')).toBe(old);
  });
});
