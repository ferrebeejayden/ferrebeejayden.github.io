/** Unit conversion + formatting. Storage is always metric (kg, cm, m, ml). */
export type WeightUnit = 'kg' | 'lb';
export type DistanceUnit = 'km' | 'mi';
export type LengthUnit = 'cm' | 'in';
export type FluidUnit = 'ml' | 'oz';

export const KG_PER_LB = 0.45359237;
export const CM_PER_IN = 2.54;
export const M_PER_MI = 1609.344;
export const ML_PER_FLOZ = 29.5735295625;
export const G_PER_OZ = 28.349523125;

export const toKg = (v: number, u: WeightUnit) => (u === 'kg' ? v : v * KG_PER_LB);
export const fromKg = (kg: number, u: WeightUnit) => (u === 'kg' ? kg : kg / KG_PER_LB);
export const toCm = (v: number, u: LengthUnit) => (u === 'cm' ? v : v * CM_PER_IN);
export const fromCm = (cm: number, u: LengthUnit) => (u === 'cm' ? cm : cm / CM_PER_IN);
export const toM = (v: number, u: DistanceUnit) => (u === 'km' ? v * 1000 : v * M_PER_MI);
export const fromM = (m: number, u: DistanceUnit) => (u === 'km' ? m / 1000 : m / M_PER_MI);
export const toMl = (v: number, u: FluidUnit) => (u === 'ml' ? v : v * ML_PER_FLOZ);
export const fromMl = (ml: number, u: FluidUnit) => (u === 'ml' ? ml : ml / ML_PER_FLOZ);

/** Round to `step` (e.g. 0.5) avoiding float noise. */
export function roundTo(v: number, step: number): number {
  if (!step) return v;
  const r = Math.round(v / step + 1e-9) * step;
  // Strip float noise (0.30000000000000004) while keeping precision for odd steps like 5 lb in kg.
  return Number(r.toFixed(10));
}

/** Trims trailing zeros: 70 → "70", 72.5 → "72.5", 31.751 → "31.75". */
export function trimNumber(v: number, maxDecimals = 2): string {
  if (!Number.isFinite(v)) return '—';
  const s = v.toFixed(maxDecimals);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** "1 weigh-in", "3 weigh-ins", "1,204 entries" (pass `many` when adding "s" is wrong). */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** Displays a stored kg value in the user's unit with sensible precision. */
export function displayWeight(kg: number | null | undefined, u: WeightUnit, decimals = 2): string {
  if (kg == null) return '—';
  return trimNumber(fromKg(kg, u), decimals);
}

/**
 * Converts user input in their unit to kg and back without drift: values entered in lb are
 * stored at full precision so 70 lb → 31.7514659 kg → displays as 70 again.
 */
export function parseWeightInput(text: string, u: WeightUnit): number | null {
  const n = parseDecimal(text);
  return n == null ? null : toKg(n, u);
}

export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function formatHeight(cm: number, u: LengthUnit): string {
  if (u === 'cm') return `${Math.round(cm)} cm`;
  const totalIn = cm / CM_PER_IN;
  let ft = Math.floor(totalIn / 12);
  let inch = Math.round(totalIn - ft * 12);
  if (inch === 12) {
    ft += 1;
    inch = 0;
  }
  return `${ft}′${inch}″`;
}

export function formatDistance(m: number, u: DistanceUnit, decimals = 2): string {
  return `${trimNumber(fromM(m, u), decimals)} ${u}`;
}

export function formatFluid(ml: number, u: FluidUnit): string {
  return u === 'ml' ? (ml >= 1000 ? `${trimNumber(ml / 1000, 2)} L` : `${Math.round(ml)} ml`) : `${Math.round(fromMl(ml, u))} oz`;
}

/** Pace in seconds per km/mi from metres + seconds. */
export function pace(distanceM: number, durationSec: number, u: DistanceUnit): number | null {
  if (!distanceM || !durationSec) return null;
  return durationSec / fromM(distanceM, u);
}

/** kg → standard plate increments for the unit. */
export function defaultIncrementKg(u: WeightUnit): number {
  return u === 'kg' ? 2.5 : 5 * KG_PER_LB;
}

export const STANDARD_PLATES_LB = [45, 35, 25, 10, 5, 2.5];
export const STANDARD_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];

/**
 * Plates needed per side to load `targetKg` on a bar of `barKg`. Greedy with given plate set
 * (in the user's unit). Returns remainder that couldn't be loaded.
 */
export function platesPerSide(targetKg: number, barKg: number, u: WeightUnit, plates?: number[]): { plates: number[]; remainder: number } {
  const set = (plates && plates.length ? plates : u === 'kg' ? STANDARD_PLATES_KG : STANDARD_PLATES_LB).slice().sort((a, b) => b - a);
  let perSide = (fromKg(targetKg, u) - fromKg(barKg, u)) / 2;
  const out: number[] = [];
  if (perSide <= 0) return { plates: [], remainder: 0 };
  for (const p of set) {
    while (perSide + 1e-9 >= p) {
      out.push(p);
      perSide -= p;
    }
  }
  return { plates: out, remainder: Number(perSide.toFixed(3)) };
}
