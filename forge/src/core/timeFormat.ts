/**
 * Clock format (12-hour or 24-hour) for every time Forge shows: "11:30 PM" or "23:30".
 *
 * The user's choice lives in `preferences.time_format` ('12h', '24h', or NULL to follow the
 * device). Pure code can't read the database, so the repository registers a reader
 * (`setClockFormatSource`) and every formatter asks `clockFormat()` at call time. With nothing
 * registered, or the preference unset, the device's locale decides (`deviceClockFormat`).
 *
 * Parsing is lenient whatever the setting: "23:30", "11:30 pm", "7" and "0730" are all read.
 */
export type ClockFormat = '12h' | '24h';
/** Stored preference: a format, or null to follow the device. */
export type ClockFormatPref = ClockFormat | null;

export const CLOCK_FORMAT_LABELS: Record<'device' | ClockFormat, string> = {
  device: 'Device',
  '12h': '12-hour',
  '24h': '24-hour',
};

/** A saved value read leniently: anything but '12h' or '24h' means "follow the device". */
export function parseClockFormatPref(v: unknown): ClockFormatPref {
  return v === '12h' || v === '24h' ? v : null;
}

/**
 * The device's convention, from `Intl` (hourCycle h11/h12 → 12-hour, h23/h24 → 24-hour).
 * `locale` is for tests; undefined uses the runtime default. Falls back to 12-hour.
 */
export function deviceClockFormat(locale?: string): ClockFormat {
  try {
    const o = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions() as Intl.ResolvedDateTimeFormatOptions & { hourCycle?: string; hour12?: boolean };
    if (o.hourCycle) return o.hourCycle === 'h23' || o.hourCycle === 'h24' ? '24h' : '12h';
    if (typeof o.hour12 === 'boolean') return o.hour12 ? '12h' : '24h';
  } catch {
    // No Intl (very old runtimes): 12-hour.
  }
  return '12h';
}

let source: (() => ClockFormatPref) | null = null;
let deviceCache: ClockFormat | null = null;

/** Registers where the saved preference is read from (the preferences repository does this). */
export function setClockFormatSource(fn: (() => ClockFormatPref) | null): void {
  source = fn;
}

/** The format in force: the saved preference, else the device's. */
export function clockFormat(): ClockFormat {
  let pref: ClockFormatPref = null;
  try {
    pref = source ? source() : null;
  } catch {
    pref = null;
  }
  if (pref) return pref;
  return (deviceCache ??= deviceClockFormat());
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Minutes after midnight as a clock time ("11:30 PM" / "23:30"). Wraps outside 0–1439, so -30
 * is "11:30 PM".
 */
export function formatHm(minutes: number, fmt: ClockFormat = clockFormat()): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = pad(m % 60);
  if (fmt === '24h') return `${pad(h24)}:${mm}`;
  return `${h24 % 12 || 12}:${mm} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

/** An epoch time as a local clock time in the chosen format. */
export function formatTimeOfDay(ms: number, fmt: ClockFormat = clockFormat()): string {
  const d = new Date(ms);
  return formatHm(d.getHours() * 60 + d.getMinutes(), fmt);
}

/** A stored "HH:MM" (24-hour) as a clock time in the chosen format. */
export function formatHmText(hm: string, fmt: ClockFormat = clockFormat()): string {
  const [h, m] = hm.split(':').map(Number);
  return formatHm((h || 0) * 60 + (m || 0), fmt);
}

/** Example text for time inputs ("23:30" or "11:30 PM"). */
export const clockPlaceholder = (fmt: ClockFormat = clockFormat()) => (fmt === '24h' ? '23:30' : '11:30 PM');
