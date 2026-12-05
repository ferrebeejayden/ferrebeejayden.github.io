/**
 * Release versions and release notes (pure; the notes themselves are in src/data/releases.ts).
 * Versions are MAJOR.MINOR.PATCH, compared numerically.
 */
export interface Release {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  notes: string[];
  /** Plain-language note when a release changes how data is stored (always additive). */
  data?: string;
}

/** The version before "What's new" existed: an install that predates it counts as this. */
export const BASELINE_VERSION = '1.0.0';

function parts(v: string): number[] {
  return v
    .trim()
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((p) => (/^\d+$/.test(p) ? Number(p) : 0));
}

/** <0 when a is older than b, 0 when equal, >0 when a is newer. */
export function compareVersions(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Releases newer than `lastSeen` and no newer than `current`, newest first. */
export function unseenReleases(releases: readonly Release[], lastSeen: string | null, current: string): Release[] {
  if (!lastSeen || compareVersions(lastSeen, current) >= 0) return [];
  return releases.filter((r) => compareVersions(r.version, lastSeen) > 0 && compareVersions(r.version, current) <= 0).sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * What to record as "last seen" the first time this version starts on a device: a brand-new
 * install has nothing to catch up on; an install that already had data (it ran a version from
 * before release notes existed) sees everything since BASELINE_VERSION once.
 */
export function initialSeenVersion(opts: { existingData: boolean; current: string }): string {
  return opts.existingData ? BASELINE_VERSION : opts.current;
}
