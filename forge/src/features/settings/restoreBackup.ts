/**
 * Wording for the "Restore backup?" sheet (Profile → Export & import, and the first-run screen):
 * which items on this device are newer than the backup and are kept rather than replaced, what
 * each category will do, the result, and what "Undo restore" puts back.
 */
import { countOf } from '@/core/units';
import type { SyncedTable } from '@/db/migrations';
import type { ApplyReport, CategoryPreview, RestoreMode } from '@/db/repos/backup';

const LABEL: Partial<Record<SyncedTable, string>> = {
  profile: 'your profile',
  preferences: 'settings',
  goals: 'goals',
  nutrition_targets: 'calorie targets',
  nutrition_checkins: 'check-ins',
  gyms: 'gyms',
  equipment: 'machines',
  equipment_settings: 'machine setups',
  exercises: 'custom exercises',
  exercise_prefs: 'exercise settings',
  exercise_favorites: 'exercise settings',
  template_folders: 'templates',
  workout_templates: 'templates',
  template_exercises: 'templates',
  template_sets: 'templates',
  programs: 'programs',
  program_blocks: 'programs',
  program_days: 'programs',
  scheduled_workouts: 'schedule',
  workout_sessions: 'workouts',
  exercise_logs: 'workouts',
  sets: 'workouts',
  personal_records: 'workouts',
  food_entries: 'food log',
  foods: 'foods',
  body_measurements: 'body measurements',
};

/** "1 item on this device is newer than the backup and will be kept: your profile and settings." */
export function newerNote(n: { rows: number; tables: SyncedTable[] }): string | null {
  if (!n.rows) return null;
  const names = [...new Set(n.tables.map((t) => LABEL[t] ?? 'other items'))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `${n.rows === 1 ? '1 item on this device is' : `${n.rows.toLocaleString()} items on this device are`} newer than the backup and will be kept, not replaced: ${list}.`;
}

/** One line per category in the restore preview: changes first, then skips, then what is already up to date. */
export function categoryLine(p: CategoryPreview, mode: RestoreMode): string {
  const n = (x: number) => x.toLocaleString();
  const damaged = p.invalid ? `${n(p.invalid)} damaged, skipped` : '';
  if (mode === 'replace') {
    const restores = p.add + p.update + p.keep;
    if (!p.remove && !restores) return 'Nothing here or in the file';
    return [p.remove ? `${n(p.remove)} removed` : '', restores ? `${n(restores)} restored` : p.remove ? 'none in the file' : '', damaged].filter(Boolean).join(' · ');
  }
  const parts = [
    p.add ? `${n(p.add)} new` : '',
    p.update ? `${n(p.update)} updated` : '',
    p.remove ? `${n(p.remove)} removed (deleted in the backup)` : '',
    p.duplicates ? `${n(p.duplicates)} ${p.duplicates === 1 ? 'duplicate' : 'duplicates'} skipped` : '',
    damaged,
    p.keep ? `${n(p.keep)} already up to date` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Nothing in this file';
}

/** Short result after a restore. */
export function restoreResult(r: Pick<ApplyReport, 'written' | 'upToDate' | 'duplicates' | 'invalid'>, photos = 0): string {
  return [
    `Restored ${countOf(r.written, 'item')}`,
    photos ? countOf(photos, 'photo') : '',
    r.upToDate ? `${r.upToDate.toLocaleString()} already up to date` : '',
    r.duplicates ? `${r.duplicates.toLocaleString()} duplicates skipped` : '',
    r.invalid ? `${countOf(r.invalid, 'damaged item')} skipped` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What "Undo restore" will do, for its confirmation. */
export function undoMessage(info: { at: number; file: string; mode: RestoreMode }, changed: number, when: string): string {
  const base = `Puts back everything as it was before you restored ${info.file} (${when}).`;
  // Counts every row changed since, including ones Forge updated itself (awards after a restore).
  const lost = changed ? ` ${changed === 1 ? '1 item added or changed since then is' : `${changed.toLocaleString()} items added or changed since then are`} undone too.` : '';
  return `${base}${lost} Sync and assistant settings stay as they are.`;
}
