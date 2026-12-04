/**
 * Idempotent import of device samples keyed by (source, source_id). Re-importing the same sample
 * updates it in place; a row the user deleted stays deleted (it is never resurrected).
 * `onInsert` fields are only written for new rows, so a user's later choice (e.g. marking a
 * device record as a nap) survives the next sync.
 */
import { db, type Param } from '../../driver';
import { ALIVE, insert, now, placeholders, update } from '../../helpers';

export type ImportTable = 'body_measurements' | 'sleep_records' | 'cardio_sessions';
export type ImportOutcome = 'inserted' | 'updated' | 'unchanged' | 'deleted_locally';

export function upsertImported(table: ImportTable, source: string, sourceId: string, row: Record<string, Param>, onInsert: Record<string, Param> = {}): ImportOutcome {
  const existing = db().get<Record<string, Param>>(`SELECT * FROM ${table} WHERE source = ? AND source_id = ? ORDER BY (deleted_at IS NULL) DESC, updated_at DESC LIMIT 1`, [source, sourceId]);
  if (existing) {
    if (existing.deleted_at != null) return 'deleted_locally';
    if (!Object.keys(row).some((k) => existing[k] !== row[k])) return 'unchanged';
    update(table, String(existing.id), row, { emit: false });
    return 'updated';
  }
  insert(table, { ...onInsert, ...row, source, source_id: sourceId }, { emit: false });
  return 'inserted';
}

/** Soft-deletes imported rows whose samples were deleted at the source. Returns rows affected. */
export function removeImported(table: ImportTable, source: string, sourceIds: string[]): number {
  if (!sourceIds.length) return 0;
  const t = now();
  let n = 0;
  for (let i = 0; i < sourceIds.length; i += 200) {
    const chunk = sourceIds.slice(i, i + 200);
    n += db().run(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE ${ALIVE} AND source = ? AND source_id IN (${placeholders(chunk.length)})`, [t, t, source, ...chunk]).changes;
  }
  return n;
}

/** Source labels for display (manual, assistant, file, Apple Health, Health Connect). */
export { isDeviceSource, normalizePriority, SOURCE_LABELS, sourceDescription, sourceLabel, sourcesSummary } from '@/core/health/source';
