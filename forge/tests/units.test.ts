import { describe, expect, it } from 'vitest';
import { displayWeight, formatHeight, fromKg, parseWeightInput, platesPerSide, roundTo, toKg, trimNumber, fromMl, toMl } from '@/core/units';

describe('units', () => {
  it('round-trips lb through kg without drift', () => {
    for (const lb of [2.5, 5, 45, 70, 72.5, 135, 225, 315.5]) {
      const kg = parseWeightInput(String(lb), 'lb')!;
      expect(displayWeight(kg, 'lb')).toBe(trimNumber(lb));
    }
  });
  it('converts kg/lb exactly', () => {
    expect(toKg(100, 'lb')).toBeCloseTo(45.359237, 6);
    expect(fromKg(100, 'kg')).toBe(100);
    expect(fromKg(45.359237, 'lb')).toBeCloseTo(100, 9);
  });
  it('accepts comma decimals', () => {
    expect(parseWeightInput('72,5', 'kg')).toBe(72.5);
    expect(parseWeightInput('', 'kg')).toBeNull();
    expect(parseWeightInput('abc', 'kg')).toBeNull();
  });
  it('rounds to increments', () => {
    expect(roundTo(71.3, 2.5)).toBe(72.5);
    expect(roundTo(0.1 + 0.2, 0.1)).toBe(0.3);
  });
  it('formats height', () => {
    expect(formatHeight(182.88, 'in')).toBe('6′0″');
    expect(formatHeight(175, 'cm')).toBe('175 cm');
  });
  it('converts fluids', () => {
    expect(fromMl(toMl(64, 'oz'), 'oz')).toBeCloseTo(64);
    expect(toMl(1, 'oz')).toBeCloseTo(29.5735, 3);
  });
  it('computes plates per side', () => {
    const r = platesPerSide(toKg(225, 'lb'), toKg(45, 'lb'), 'lb');
    expect(r.plates).toEqual([45, 45]);
    expect(r.remainder).toBe(0);
    const k = platesPerSide(102.5, 20, 'kg');
    expect(k.plates).toEqual([25, 15, 1.25]);
  });
});
