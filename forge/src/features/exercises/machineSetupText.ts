/**
 * Text for the Machine setup section of an exercise's About tab (db/repos/machineSetup.ts):
 * the person's note on each machine and the settings from the latest workout on it.
 */
import { dayKey, formatDay } from '@/core/dates';
import { settingLabel } from '@/db/repos/gyms';
import type { MachineSetupNote } from '@/db/repos/machineSetup';

/** "Seat height: 4 · Leg / thigh pad: 3" (custom keys as typed). */
export function settingsText(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([k, v]) => `${settingLabel(k)}: ${v}`)
    .join(' · ');
}

/** The lines shown under a machine: its note, then the latest workout's settings with the day. */
export function machineSetupLines(m: MachineSetupNote): string[] {
  const lines: string[] = [];
  if (m.notes) lines.push(`Note: ${m.notes}`);
  if (m.lastSettings) {
    const values = settingsText(m.lastSettings);
    lines.push(m.lastUsedAt != null ? `Last workout (${formatDay(dayKey(m.lastUsedAt), 'short')}): ${values}` : `Last workout: ${values}`);
  }
  return lines;
}
