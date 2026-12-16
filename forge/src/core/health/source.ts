/**
 * Where a health or body value came from. Stored in the `source` column of every health table:
 *  - manual          entered by the user in Forge
 *  - assistant       logged through the AI assistant (after the user confirmed a card)
 *  - file            imported from a CSV file
 *  - apple_health    read from Apple Health (the iPhone app's sync, or an Apple Health export file)
 *  - health_connect  read from Health Connect (native Android build only)
 */
export type KnownSource = 'manual' | 'assistant' | 'file' | 'apple_health' | 'health_connect';

/** Sources that come from a phone's health store. Their raw values are read-only in Forge. */
export const DEVICE_SOURCES: readonly string[] = ['apple_health', 'health_connect'];
export const isDeviceSource = (s: string | null | undefined) => !!s && DEVICE_SOURCES.includes(s);
/** Sources the user typed in (directly or by confirming an assistant card). */
export const isUserSource = (s: string | null | undefined) => s === 'manual' || s === 'assistant';

/** Every source that can appear in the priority list, in the default order. */
export const PRIORITY_SOURCES: readonly string[] = ['manual', 'apple_health', 'health_connect', 'file'];

export const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual',
  assistant: 'Assistant',
  file: 'File import',
  apple_health: 'Apple Health',
  health_connect: 'Health Connect',
  app: 'Forge',
};

export const sourceLabel = (s: string | null | undefined) => (s ? (SOURCE_LABELS[s] ?? s) : 'Unknown');

/** Sentence for screen readers and detail views. */
export function sourceDescription(s: string | null | undefined): string {
  switch (s) {
    case 'manual':
      return 'Entered by you';
    case 'assistant':
      return 'Logged with the assistant';
    case 'file':
      return 'Imported from a file';
    case 'apple_health':
      return 'Imported from Apple Health';
    case 'health_connect':
      return 'Imported from Health Connect';
    default:
      return s ? `From ${s}` : 'Source unknown';
  }
}

/**
 * Priority list with every known source present (missing ones appended in default order), so a
 * list saved before a source existed still ranks it. Unknown extra entries are kept.
 */
export function normalizePriority(priority: readonly string[] | null | undefined): string[] {
  const out = [...new Set((priority ?? []).filter((s) => s !== 'assistant'))];
  for (const s of PRIORITY_SOURCES) if (!out.includes(s)) out.push(s);
  return out;
}

/**
 * Rank of a source in the priority list (lower wins). Assistant entries were confirmed by the
 * user, so they rank with manual entries; anything unlisted ranks last.
 */
export function sourceRank(source: string, priority: readonly string[]): number {
  const p = normalizePriority(priority);
  const i = p.indexOf(source === 'assistant' ? 'manual' : source);
  return i === -1 ? p.length : i;
}

/** Distinct sources in display order (for "Sources: Manual, Apple Health" captions). */
export function sourcesSummary(sources: (string | null | undefined)[]): string[] {
  const seen = [...new Set(sources.filter((s): s is string => !!s))];
  const order = ['manual', 'assistant', 'file', 'apple_health', 'health_connect'];
  return seen.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map(sourceLabel);
}
