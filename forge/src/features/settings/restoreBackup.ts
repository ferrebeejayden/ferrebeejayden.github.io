/**
 * Wording for the "Restore backup?" sheet (Profile → Export & import, and the first-run screen):
 * which items on this device are newer than the backup and are kept rather than replaced.
 */
import type { SyncedTable } from '@/db/migrations';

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
