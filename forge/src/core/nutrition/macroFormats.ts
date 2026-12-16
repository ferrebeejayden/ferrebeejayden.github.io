/**
 * How macro targets are entered and checked (1.6, audit NC-11 to NC-14).
 *
 * Targets are always stored in grams. How each macro was entered (g a day, g per kg, g per lb,
 * % of calories) is stored beside it in `nutrition_targets.basis_json`, so a per-kg target can
 * follow body weight and the editor can show the number the way it was typed.
 *
 * Energy: 4 kcal per g of protein and carbs, 9 per g of fat, 7 per g of alcohol (Atwater
 * general factors). Food labels and databases often differ from these factors for fiber,
 * sugar alcohols and rounding, so a logged day's calories and its macros rarely match exactly.
 *
 * Pure: no database, no UI.
 */
import { KG_PER_LB } from '../units';
import { fiberForKcal, FIBER_G_PER_1000_KCAL, FIBER_MAX_SHARE_OF_CARBS } from './targets';

export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9, alcohol: 7 } as const;

export type MacroKey = 'protein' | 'carbs' | 'fat';
export const MACRO_KEYS: readonly MacroKey[] = ['protein', 'carbs', 'fat'];

/** How one macro was entered. */
export type MacroUnit = 'g' | 'g_per_kg' | 'g_per_lb' | 'pct';
export const MACRO_UNITS: readonly MacroUnit[] = ['g', 'g_per_kg', 'g_per_lb', 'pct'];
export const MACRO_UNIT_LABELS: Record<MacroUnit, string> = { g: 'g/day', g_per_kg: 'g/kg', g_per_lb: 'g/lb', pct: '% kcal' };

export interface MacroEntry {
  unit: MacroUnit;
  value: number;
}

/** What `nutrition_targets.basis_json` holds. Unknown keys are kept when read and written back. */
export interface TargetBasis {
  macros?: Partial<Record<MacroKey, MacroEntry>>;
  /** Body weight the per-weight entries were converted with. */
  weightKg?: number | null;
  /** Carbs filled the rest of the calories (the default). */
  carbsRemainder?: boolean;
  /** A training/rest split: kcal moved to training days (the days come from the actual schedule). */
  split?: { shift: number } | null;
  /** Weekday rows: this day was locked by hand. */
  locked?: boolean;
  [key: string]: unknown;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseBasis(raw: unknown): TargetBasis {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as TargetBasis) : {};
}

/** Grams a day from an entry. Per-weight entries use `weightKg`; % entries use `kcal`. */
export function gramsFrom(key: MacroKey, e: MacroEntry, ctx: { weightKg: number; kcal: number }): number {
  if (!finite(e.value) || e.value < 0) return 0;
  switch (e.unit) {
    case 'g':
      return e.value;
    case 'g_per_kg':
      return e.value * ctx.weightKg;
    case 'g_per_lb':
      return e.value * (ctx.weightKg / KG_PER_LB);
    case 'pct':
      return (ctx.kcal * (e.value / 100)) / KCAL_PER_G[key];
  }
}

/** The value to show for grams in a unit (the reverse of `gramsFrom`). */
export function valueIn(key: MacroKey, grams: number, unit: MacroUnit, ctx: { weightKg: number; kcal: number }): number {
  switch (unit) {
    case 'g':
      return grams;
    case 'g_per_kg':
      return ctx.weightKg > 0 ? grams / ctx.weightKg : 0;
    case 'g_per_lb':
      return ctx.weightKg > 0 ? grams / (ctx.weightKg / KG_PER_LB) : 0;
    case 'pct':
      return ctx.kcal > 0 ? ((grams * KCAL_PER_G[key]) / ctx.kcal) * 100 : 0;
  }
}

export interface MacroGrams {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

/**
 * Grams from entries in the order protein → fat → carbs (the rest of the calories unless carbs
 * were entered) → fiber (14 g per 1,000 kcal, at most a quarter of carbs). Rounded to whole grams.
 */
export function macrosFromEntries(i: { kcal: number; weightKg: number; protein: MacroEntry; fat: MacroEntry; carbs?: MacroEntry | null }): MacroGrams & { carbsShort: boolean } {
  const ctx = { weightKg: i.weightKg, kcal: i.kcal };
  const protein = Math.round(gramsFrom('protein', i.protein, ctx));
  const fat = Math.round(gramsFrom('fat', i.fat, ctx));
  const rest = (i.kcal - protein * 4 - fat * 9) / 4;
  const carbs = i.carbs ? Math.round(gramsFrom('carbs', i.carbs, ctx)) : Math.max(0, Math.round(rest));
  return { kcal: i.kcal, protein, fat, carbs, fiber: fiberForKcal(i.kcal, carbs), carbsShort: !i.carbs && rest < 0 };
}

/**
 * A saved target with per-weight entries re-converted at a new body weight (per-kg follows body
 * weight). Carbs that filled the rest are re-filled so calories stay the same. Returns null when
 * nothing follows weight or the change is under 1 g everywhere.
 */
export function followBodyWeight(t: MacroGrams, basis: TargetBasis, weightKg: number): MacroGrams | null {
  const m = basis.macros ?? {};
  const perWeight = (k: MacroKey) => m[k]?.unit === 'g_per_kg' || m[k]?.unit === 'g_per_lb';
  if (!MACRO_KEYS.some(perWeight) || !finite(weightKg) || weightKg <= 0) return null;
  const ctx = { weightKg, kcal: t.kcal };
  const protein = perWeight('protein') ? Math.round(gramsFrom('protein', m.protein!, ctx)) : t.protein;
  const fat = perWeight('fat') ? Math.round(gramsFrom('fat', m.fat!, ctx)) : t.fat;
  let carbs = perWeight('carbs') ? Math.round(gramsFrom('carbs', m.carbs!, ctx)) : t.carbs;
  if (basis.carbsRemainder && !perWeight('carbs')) carbs = Math.max(0, Math.round((t.kcal - protein * 4 - fat * 9) / 4));
  if (protein === t.protein && fat === t.fat && carbs === t.carbs) return null;
  return { kcal: t.kcal, protein, carbs, fat, fiber: fiberForKcal(t.kcal, carbs) };
}

/** Energy from macros (Atwater general factors). */
export const macroEnergy = (protein: number, carbs: number, fat: number, alcohol = 0): number => protein * 4 + carbs * 4 + fat * 9 + alcohol * 7;

/** Target macros must add up to the calories within this (whole-gram rounding is at most ±6.5 kcal). */
export const MACRO_ENERGY_TOLERANCE = 10;

export interface EnergyCheck {
  macroKcal: number;
  /** macroKcal − kcal. */
  diff: number;
  ok: boolean;
  /** Why logged calories and macros can differ (shown under the numbers). */
  notes: string[];
}

/** Whether a target's macros add up to its calories (4P + 4C + 9F within ±10 kcal). */
export function checkTargetEnergy(t: Pick<MacroGrams, 'kcal' | 'protein' | 'carbs' | 'fat'>): EnergyCheck {
  const macroKcal = macroEnergy(t.protein, t.carbs, t.fat);
  const diff = macroKcal - t.kcal;
  const ok = Math.abs(diff) <= MACRO_ENERGY_TOLERANCE;
  const notes: string[] = [];
  if (!ok)
    notes.push(
      `Your macros add up to ${Math.round(macroKcal).toLocaleString('en-US')} kcal, ${Math.abs(Math.round(diff)).toLocaleString('en-US')} ${diff > 0 ? 'more' : 'less'} than your calorie target. Change a macro or the calories so they match.`,
    );
  return { macroKcal, diff, ok, notes };
}

/**
 * Why a logged day's calories differ from 4P + 4C + 9F. Never treated as an error: labels round
 * each number, count fiber and sugar alcohols differently, and alcohol has 7 kcal per g but no
 * macro of its own.
 */
export function explainLoggedEnergy(day: { kcal: number; protein: number; carbs: number; fat: number; fiber?: number | null }): { macroKcal: number; diff: number; notes: string[] } {
  const macroKcal = macroEnergy(day.protein, day.carbs, day.fat);
  const diff = day.kcal - macroKcal;
  const notes: string[] = [];
  if (Math.abs(diff) < 20 + day.kcal * 0.03) return { macroKcal, diff, notes };
  if (diff > 0)
    notes.push(
      `${Math.round(diff).toLocaleString('en-US')} kcal aren’t explained by protein, carbs and fat. Alcohol (7 kcal per g) is the usual reason; labels rounding each number is another.`,
    );
  else
    notes.push(
      `Macros add up to ${Math.round(-diff).toLocaleString('en-US')} kcal more than logged. Labels often count fiber at about 2 kcal per g instead of 4, and round each number on its own.`,
    );
  return { macroKcal, diff, notes };
}

/** Fiber target (re-exported for the editor): 14 g per 1,000 kcal, at most a quarter of carbs. */
export const FIBER_RULE = { perThousandKcal: FIBER_G_PER_1000_KCAL, maxShareOfCarbs: FIBER_MAX_SHARE_OF_CARBS } as const;

// ───────────────────────── Optional targets ─────────────────────────

/**
 * Optional targets beyond macros (`nutrition_targets.extras_json`). Only nutrients Forge's food
 * data carries can be tracked: sodium, sugar (total, not added) and saturated fat. Forge sets no
 * default numbers: the person enters their own.
 */
export interface NutrientExtras {
  /** A range in mg. Below the range is shown as plain information, never as a win. */
  sodium?: { min?: number | null; max?: number | null } | null;
  /** Upper bound in g. Foods only carry total sugar, so this is compared with total sugar. */
  sugar?: { max: number } | null;
  /** Upper bound in g, or as % of calories. */
  satFat?: { max?: number | null; maxPct?: number | null } | null;
  [key: string]: unknown;
}

export function parseExtras(raw: unknown): NutrientExtras {
  return parseBasis(raw) as NutrientExtras;
}

export type ExtraStatus = 'below' | 'in_range' | 'above' | 'no_data';

export interface ExtraResult {
  key: 'sodium' | 'sugar' | 'satFat';
  label: string;
  status: ExtraStatus;
  value: number | null;
  /** Plain sentence; never praise for going lower. */
  text: string;
}

const g = (v: number) => `${Math.round(v).toLocaleString('en-US')}`;

/** Compares a day's (or average) intake with the optional targets. */
export function evaluateExtras(extras: NutrientExtras, intake: { kcal: number; sodium?: number | null; sugar?: number | null; satFat?: number | null }): ExtraResult[] {
  const out: ExtraResult[] = [];
  const s = extras.sodium;
  if (s && (finite(s.min) || finite(s.max))) {
    const v = intake.sodium;
    const range = finite(s.min) && finite(s.max) ? `${g(s.min)}–${g(s.max)} mg` : finite(s.max) ? `up to ${g(s.max)} mg` : `at least ${g(s.min as number)} mg`;
    if (!finite(v)) out.push({ key: 'sodium', label: 'Sodium', status: 'no_data', value: null, text: `Your range is ${range}. Not enough sodium data in what you logged.` });
    else {
      const status: ExtraStatus = finite(s.max) && v > s.max ? 'above' : finite(s.min) && v < s.min ? 'below' : 'in_range';
      out.push({
        key: 'sodium',
        label: 'Sodium',
        status,
        value: v,
        text:
          status === 'above'
            ? `${g(v)} mg, above your range (${range}).`
            : status === 'below'
              ? `${g(v)} mg, below your range (${range}). Some foods don’t list sodium, so this may be low.`
              : `${g(v)} mg, inside your range (${range}).`,
      });
    }
  }
  const su = extras.sugar;
  if (su && finite(su.max)) {
    const v = intake.sugar;
    out.push(
      finite(v)
        ? { key: 'sugar', label: 'Sugar', status: v > su.max ? 'above' : 'in_range', value: v, text: `${g(v)} g total sugar (your limit ${g(su.max)} g). Foods list total sugar, not added sugar, so fruit and milk count too.` }
        : { key: 'sugar', label: 'Sugar', status: 'no_data', value: null, text: 'Not enough sugar data in what you logged.' },
    );
  }
  const sf = extras.satFat;
  if (sf && (finite(sf.max) || finite(sf.maxPct))) {
    const v = intake.satFat;
    const limit = finite(sf.max) ? sf.max : ((sf.maxPct as number) / 100) * intake.kcal / 9;
    out.push(
      finite(v)
        ? { key: 'satFat', label: 'Saturated fat', status: v > limit ? 'above' : 'in_range', value: v, text: `${g(v)} g (your limit ${g(limit)} g).` }
        : { key: 'satFat', label: 'Saturated fat', status: 'no_data', value: null, text: 'Not enough saturated fat data in what you logged.' },
    );
  }
  return out;
}
