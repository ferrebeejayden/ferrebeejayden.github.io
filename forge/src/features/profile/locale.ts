/**
 * Sensible first-run defaults from the device locale (units and first day of the week), so a
 * new user in Berlin isn't asked to weigh in in pounds. Every value stays editable in
 * onboarding and in Settings › Units.
 */
import type { DistanceUnit, FluidUnit, LengthUnit, WeightUnit } from '@/core/units';

export interface LocaleDefaults {
  unitWeight: WeightUnit;
  unitLength: LengthUnit;
  unitDistance: DistanceUnit;
  unitFluid: FluidUnit;
  /** 0 = Monday, 6 = Sunday (the two options the app offers). */
  weekStart: 0 | 6;
}

/** Regions using pounds, feet/inches, miles and fluid ounces day to day. */
const IMPERIAL = new Set(['US', 'LR', 'MM', 'PR', 'GU', 'AS', 'VI', 'MP', 'UM']);
/** Regions where the week conventionally starts on Sunday (CLDR first-day data, simplified). */
const SUNDAY_FIRST = new Set([
  'US',
  'CA',
  'MX',
  'BR',
  'JP',
  'KR',
  'TW',
  'HK',
  'MO',
  'IL',
  'PH',
  'ZA',
  'IN',
  'PK',
  'SA',
  'AE',
  'EG',
  'PE',
  'CO',
  'VE',
  'GT',
  'HN',
  'SV',
  'NI',
  'PA',
  'DO',
  'PR',
  'JM',
  'TH',
  'KH',
  'LA',
  'ID',
  'KE',
  'ET',
  'ZW',
  'BS',
  'BZ',
  'GU',
  'AS',
  'VI',
  'UM',
  'MP',
  'PY',
  'BT',
  'BD',
  'NP',
  'MM',
  'MT',
  'YE',
  'IQ',
  'JO',
  'KW',
  'OM',
  'QA',
  'BH',
  'DZ',
  'LY',
  'SY',
  'AF',
  'IR',
  'SD',
]);

/** Region subtag of a BCP 47 tag ("en-GB" → "GB", "zh-Hant-TW" → "TW"), or null. */
export function regionOf(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const parts = tag.replace(/_/g, '-').split('-').slice(1);
  const region = parts.find((p) => /^[A-Za-z]{2}$/.test(p) || /^\d{3}$/.test(p));
  return region ? region.toUpperCase() : null;
}

export function localeDefaults(tag: string | null | undefined): LocaleDefaults {
  const region = regionOf(tag);
  const lang = (tag ?? '').split(/[-_]/)[0].toLowerCase();
  // No region: plain "en" is most often US English; any other bare language is metric.
  const imperial = region ? IMPERIAL.has(region) : lang === 'en' || lang === '';
  const uk = region === 'GB';
  return {
    unitWeight: imperial ? 'lb' : 'kg',
    unitLength: imperial ? 'in' : 'cm',
    unitDistance: imperial || uk ? 'mi' : 'km',
    unitFluid: imperial ? 'oz' : 'ml',
    weekStart: region ? (SUNDAY_FIRST.has(region) ? 6 : 0) : imperial ? 6 : 0,
  };
}

/** The device's preferred locale tag (first one with a region when available). */
export function deviceLocale(): string | null {
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as { languages?: readonly string[]; language?: string }) : null;
    const list = [...(nav?.languages ?? []), nav?.language, Intl.DateTimeFormat().resolvedOptions().locale].filter((x): x is string => !!x);
    return list.find((l) => regionOf(l)) ?? list[0] ?? null;
  } catch {
    return null;
  }
}

/** Default daily water goal for a fluid unit: 2.5 L, or 100 fl oz. */
export const DEFAULT_WATER_ML: Record<FluidUnit, number> = { ml: 2500, oz: 2957 };
