/**
 * Health / body CSV import (offline, no account). Two layouts are understood:
 *  1. Long: one reading per row with a measurement name and a value — Forge's own body export
 *     (Date, Time, Measurement, Value, Unit, Source, Notes) and similar files.
 *  2. Wide: a date column plus one column per metric, as smart-scale and tracker apps export
 *     ("Date, Weight (kg), Body Fat (%)", "Date,Steps,Resting heart rate", …).
 * Values are converted to canonical units (kg, cm, minutes, bpm, ms). Nothing here touches the
 * database; see db/repos/health/fileImport.ts.
 */
import { csvObjects, detectDelimiter } from '../data/csv';
import { parseDateTime } from '../data/importers';
import { dayKey, type DayKey } from '../dates';
import { toCm, toKg, type LengthUnit, type WeightUnit } from '../units';

/** Point readings stored in body_measurements. */
export const IMPORT_BODY_KINDS = ['weight', 'body_fat', 'waist', 'hips', 'chest', 'shoulders', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'glutes'] as const;
/** Daily values stored in activity_days / sleep_records. */
export const IMPORT_DAILY_KINDS = ['steps', 'active_kcal', 'resting_hr', 'hrv_ms', 'sleep_min'] as const;
export type ImportBodyKind = (typeof IMPORT_BODY_KINDS)[number];
export type ImportDailyKind = (typeof IMPORT_DAILY_KINDS)[number];
export type ImportKind = ImportBodyKind | ImportDailyKind;

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  weight: 'Weight',
  body_fat: 'Body fat',
  waist: 'Waist',
  hips: 'Hips',
  chest: 'Chest',
  shoulders: 'Shoulders',
  neck: 'Neck',
  arm: 'Arm',
  forearm: 'Forearm',
  thigh: 'Thigh',
  calf: 'Calf',
  glutes: 'Glutes',
  steps: 'Steps',
  active_kcal: 'Active energy',
  resting_hr: 'Resting heart rate',
  hrv_ms: 'HRV',
  sleep_min: 'Sleep',
};

export interface ImportedReading {
  kind: ImportKind;
  /** Epoch ms (date-only rows are placed at 08:00 local). */
  at: number;
  date: DayKey;
  /** Canonical units: kg, %, cm, steps, kcal, bpm, ms, minutes. */
  value: number;
  side: 'both' | 'left' | 'right';
}

export interface HealthCsvResult {
  layout: 'long' | 'wide';
  readings: ImportedReading[];
  /** How each recognised column was read (wide layout), for the preview. */
  columns: { header: string; kind: ImportKind; unit: string; side: ImportedReading['side'] }[];
  skippedRows: number;
  warnings: string[];
}

/** Plausible ranges in canonical units; readings outside are skipped. */
export const IMPORT_RANGES: Record<ImportKind, [number, number]> = {
  weight: [20, 400],
  body_fat: [2, 75],
  waist: [5, 250],
  hips: [5, 250],
  chest: [5, 250],
  shoulders: [5, 250],
  neck: [5, 250],
  arm: [5, 250],
  forearm: [5, 250],
  thigh: [5, 250],
  calf: [5, 250],
  glutes: [5, 250],
  steps: [0, 200000],
  active_kcal: [0, 10000],
  resting_hr: [25, 200],
  hrv_ms: [5, 300],
  sleep_min: [10, 20 * 60],
};

const CIRC = new Set<string>(['waist', 'hips', 'chest', 'shoulders', 'neck', 'arm', 'forearm', 'thigh', 'calf', 'glutes']);

/** Number from a cell such as "80.5", "80,5 kg", "1,234" or "18.2 %". */
export function parseCellNumber(cell: string | undefined, decimalComma = false): number | null {
  if (cell == null) return null;
  let t = cell.trim().replace(/\u00a0/g, ' ');
  if (!t || t === '-' || t === '—') return null;
  t = t.replace(/[^0-9,.\-]/g, '');
  if (!t) return null;
  if (decimalComma) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (!t.includes('.') && /^-?\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Date/time cell → epoch ms. Date-only values are placed at `defaultMinutes` local time. */
export function parseCellDate(cell: string | undefined, timeCell?: string, defaultMinutes = 8 * 60): number | null {
  if (!cell?.trim()) return null;
  const t = cell.trim().replace(/^"|"$/g, '');
  const hm = timeCell?.trim().match(/^(\d{1,2}):(\d{2})/);
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const h = m[4] != null ? +m[4] : hm ? +hm[1] : Math.floor(defaultMinutes / 60);
    const mi = m[5] != null ? +m[5] : hm ? +hm[2] : defaultMinutes % 60;
    return new Date(+m[1], +m[2] - 1, +m[3], h, mi, m[6] != null ? +m[6] : 0).getTime();
  }
  // European day-first with dots: 31.12.2025 07:30
  m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], m[4] != null ? +m[4] : hm ? +hm[1] : Math.floor(defaultMinutes / 60), m[5] != null ? +m[5] : hm ? +hm[2] : defaultMinutes % 60).getTime();
  const ms = parseDateTime(t);
  if (ms == null) return null;
  // parseDateTime puts date-only values at noon; move them to the default time.
  const d = new Date(ms);
  const dateOnly = !/\d:\d{2}/.test(t);
  if (dateOnly) return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hm ? +hm[1] : Math.floor(defaultMinutes / 60), hm ? +hm[2] : defaultMinutes % 60).getTime();
  return ms;
}

const lower = (s: string) => s.toLowerCase();

/** The unit a header names, read only for the metric it belongs to ("Resting HR" is not hours). */
function unitOf(header: string, kind: ImportKind): string | null {
  const h = lower(header);
  if (kind === 'weight') return /\b(lbs?|pounds?)\b/.test(h) ? 'lb' : /\bkg\b|kilo/.test(h) ? 'kg' : null;
  if (CIRC.has(kind)) return /\bcm\b|centimet/.test(h) ? 'cm' : /\b(in|inch|inches)\b|"/.test(h) ? 'in' : null;
  if (kind === 'sleep_min') return /\b(min|mins|minutes)\b/.test(h) ? 'min' : /\b(h|hr|hrs|hours?)\b/.test(h) ? 'h' : null;
  return null;
}

/** Fixed units shown in the preview for metrics without a unit choice. */
const FIXED_UNIT: Partial<Record<ImportKind, string>> = { body_fat: '%', active_kcal: 'kcal', resting_hr: 'bpm', hrv_ms: 'ms' };

/** Derived or unrelated columns that look like metrics ("Weight trend", "Muscle mass", "BMI"…). */
const NOT_IMPORTED =
  /\b(trend|goal|target|change|diff|delta|bmi|bmr|lean|muscle|bone|water|visceral|protein|metabolic|age|score|quality|efficiency|start|end|bedtime|wake|awake|rem|deep|light|core|max|min heart|walking heart)\b/;

/** Maps a wide-layout header to a metric (null when it isn't one we import). */
export function kindForHeader(header: string): ImportKind | null {
  const h = lower(header).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (NOT_IMPORTED.test(h)) return null;
  // "Body fat (%)" is imported; "Fat mass (kg)" and "Fat-free mass" are not.
  if (/\bfat\b|bodyfat/.test(h)) return /\bmass\b|\bkg\b|\blbs?\b|free/.test(h) && !/%|percent/.test(h) ? null : 'body_fat';
  if (/^(body ?)?weight\b|^weight$|^mass$/.test(h)) return 'weight';
  if (/\bmass\b/.test(h)) return null;
  if (/^steps?\b|step count|^daily steps/.test(h)) return 'steps';
  if (/active (energy|calories|kcal)|^active kcal|exercise calories/.test(h)) return 'active_kcal';
  if (/resting ?(heart ?rate|hr|pulse)|^rhr\b/.test(h)) return 'resting_hr';
  if (/\bhrv\b|heart rate variability/.test(h)) return 'hrv_ms';
  if (/^sleep\b|asleep|time in bed|sleep duration|total sleep/.test(h)) return 'sleep_min';
  for (const k of CIRC) if (new RegExp(`(^|\\b(left|right|l|r) )${k === 'hips' ? 'hips?' : k}\\b`).test(h)) return k as ImportKind;
  return null;
}

/** "Left arm", "Arm (right)", "Thigh R" → side; otherwise 'both'. */
export function sideForHeader(header: string): ImportedReading['side'] {
  const h = lower(header);
  if (/\bleft\b|\(l\)|^l |\bl$/.test(h)) return 'left';
  if (/\bright\b|\(r\)|^r |\br$/.test(h)) return 'right';
  return 'both';
}

const DATE_HEADERS = ['date', 'day', 'datetime', 'date time', 'date/time', 'timestamp', 'time of measurement', 'measured at', 'measurement time', '#date', 'start', 'start date', 'date and time', 'recorded'];
const TIME_HEADERS = ['time', 'hour'];

function canonical(kind: ImportKind, value: number, unit: string | null, prefs: { weightUnit: WeightUnit; lengthUnit: LengthUnit }): number | null {
  if (kind === 'weight') return toKg(value, unit === 'kg' || unit === 'lb' ? unit : prefs.weightUnit);
  if (CIRC.has(kind)) return toCm(value, unit === 'cm' || unit === 'in' ? unit : prefs.lengthUnit);
  if (kind === 'sleep_min') return unit === 'min' ? value : unit === 'h' ? value * 60 : value <= 24 ? value * 60 : value;
  return value;
}

function sleepCell(cell: string | undefined, unit: string | null, decimalComma: boolean): number | null {
  const t = cell?.trim();
  if (!t) return null;
  const hm = t.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hm) return +hm[1] * 60 + +hm[2];
  const hmText = t.match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/i);
  if (hmText && (hmText[1] || hmText[2])) return +(hmText[1] ?? 0) * 60 + +(hmText[2] ?? 0);
  const v = parseCellNumber(t, decimalComma);
  return v == null ? null : unit === 'min' ? v : unit === 'h' ? v * 60 : v <= 24 ? v * 60 : v;
}

const LONG_KIND_ALIASES: Record<string, ImportKind> = {
  weight: 'weight',
  'body weight': 'weight',
  body_fat: 'body_fat',
  'body fat': 'body_fat',
  bodyfat: 'body_fat',
  steps: 'steps',
  active_kcal: 'active_kcal',
  'active energy': 'active_kcal',
  resting_hr: 'resting_hr',
  'resting heart rate': 'resting_hr',
  hrv: 'hrv_ms',
  hrv_ms: 'hrv_ms',
  sleep: 'sleep_min',
  sleep_min: 'sleep_min',
};

/** Parses a health/body CSV. `prefs` gives the units to assume when a column doesn't say. */
export function parseHealthCsv(text: string, prefs: { weightUnit: WeightUnit; lengthUnit: LengthUnit }): HealthCsvResult | { error: string } {
  const clean = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*(#(?!date)|\/\/)/i.test(l))
    .join('\n');
  const delimiter = detectDelimiter(clean);
  const decimalComma = delimiter === ';';
  const { headers, rows } = csvObjects(clean);
  if (!headers.length || !rows.length) return { error: 'That file has no rows.' };
  const norm = headers.map((h) => h.replace(/^#/, '').trim());
  const dateKey = headers[norm.findIndex((h) => DATE_HEADERS.includes(h))] ?? headers.find((h) => /date/.test(h)) ?? headers.find((h) => /time|day/.test(h) && !TIME_HEADERS.includes(h) && kindForHeader(h) == null);
  if (!dateKey) return { error: 'No date column found. The first row should name the columns, e.g. “Date, Weight (kg)”.' };
  const timeKey = headers.find((h) => TIME_HEADERS.includes(h) && h !== dateKey);
  const readings: ImportedReading[] = [];
  const warnings: string[] = [];
  let skippedRows = 0;
  let outOfRange = 0;

  const push = (kind: ImportKind, at: number, value: number | null, side: ImportedReading['side'] = 'both') => {
    if (value == null || !Number.isFinite(value)) return false;
    const [lo, hi] = IMPORT_RANGES[kind];
    if (value < lo || value > hi) {
      outOfRange++;
      return false;
    }
    readings.push({ kind, at, date: dayKey(at), value: Math.round(value * 1000) / 1000, side });
    return true;
  };

  const measurementKey = headers.find((h) => ['measurement', 'metric', 'type', 'kind'].includes(h));
  const valueKey = headers.find((h) => h === 'value' || h === 'amount');
  if (measurementKey && valueKey) {
    const unitKey = headers.find((h) => h === 'unit' || h === 'units');
    const sideKey = headers.find((h) => h === 'side');
    for (const r of rows) {
      const at = parseCellDate(r[dateKey], timeKey ? r[timeKey] : undefined);
      const name = lower(r[measurementKey] ?? '').trim();
      const kind = LONG_KIND_ALIASES[name] ?? ((IMPORT_BODY_KINDS as readonly string[]).includes(name) ? (name as ImportKind) : (kindForHeader(name) ?? null));
      const unit = unitKey ? lower(r[unitKey] ?? '').trim() || null : null;
      const v = kind === 'sleep_min' ? sleepCell(r[valueKey], unit === 'h' || unit === 'hours' ? 'h' : unit === 'min' || unit === 'minutes' ? 'min' : null, decimalComma) : parseCellNumber(r[valueKey], decimalComma);
      const side = sideKey && ['left', 'right'].includes(lower(r[sideKey] ?? '')) ? (lower(r[sideKey]) as 'left' | 'right') : 'both';
      if (at == null || !kind || v == null || !push(kind, at, kind === 'sleep_min' ? v : canonical(kind, v, unit === 'lbs' ? 'lb' : unit, prefs), side)) skippedRows++;
    }
    if (outOfRange) warnings.push(`${outOfRange} value${outOfRange === 1 ? '' : 's'} outside the plausible range were skipped.`);
    return { layout: 'long', readings, columns: [], skippedRows, warnings };
  }

  const columns = headers
    .filter((h) => h !== dateKey && h !== timeKey)
    .map((h) => {
      const kind = kindForHeader(h);
      return { header: h, kind, unit: kind ? unitOf(h, kind) : null, side: sideForHeader(h) };
    })
    .filter((c): c is { header: string; kind: ImportKind; unit: string | null; side: ImportedReading['side'] } => c.kind != null)
    .map((c) => ({ ...c, side: CIRC.has(c.kind) ? c.side : ('both' as const) }))
    // first column per metric and side wins (e.g. "Weight" before a "Weight (lb)" duplicate)
    .filter((c, i, all) => all.findIndex((x) => x.kind === c.kind && x.side === c.side) === i);
  if (!columns.length) return { error: 'No columns Forge can import were found. Supported: weight, body fat %, waist and other tape measurements, steps, active energy, resting heart rate, HRV and sleep.' };
  for (const r of rows) {
    const at = parseCellDate(r[dateKey], timeKey ? r[timeKey] : undefined);
    if (at == null) {
      skippedRows++;
      continue;
    }
    let any = false;
    for (const c of columns) {
      const v = c.kind === 'sleep_min' ? sleepCell(r[c.header], c.unit, decimalComma) : parseCellNumber(r[c.header], decimalComma);
      if (v == null) continue;
      if (push(c.kind, at, c.kind === 'sleep_min' ? v : canonical(c.kind, v, c.unit, prefs), c.side)) any = true;
    }
    if (!any) skippedRows++;
  }
  if (outOfRange) warnings.push(`${outOfRange} value${outOfRange === 1 ? '' : 's'} outside the plausible range were skipped.`);
  const assumed = columns.filter((c) => c.unit == null && (c.kind === 'weight' || CIRC.has(c.kind)));
  if (assumed.length) warnings.push(`No unit in ${assumed.map((c) => `“${c.header}”`).join(', ')} — read as ${[...new Set(assumed.map((c) => (c.kind === 'weight' ? prefs.weightUnit : prefs.lengthUnit)))].join(' / ')}.`);
  return {
    layout: 'wide',
    readings,
    columns: columns.map((c) => ({
      header: c.header,
      kind: c.kind,
      side: c.side,
      unit: c.unit ?? (c.kind === 'weight' ? prefs.weightUnit : CIRC.has(c.kind) ? prefs.lengthUnit : c.kind === 'sleep_min' ? 'h' : (FIXED_UNIT[c.kind] ?? '')),
    })),
    skippedRows,
    warnings,
  };
}

/** Per-kind counts and the date range, for the preview. */
export function summarizeReadings(readings: ImportedReading[]): { kind: ImportKind; count: number }[] {
  const m = new Map<ImportKind, number>();
  for (const r of readings) m.set(r.kind, (m.get(r.kind) ?? 0) + 1);
  return [...m.entries()].map(([kind, count]) => ({ kind, count }));
}
