import { uuid } from '@/core/ids';

import { emit } from './bus';
import { db, type Param } from './driver';
import { impossibleWrite } from './repos/backupRules';

export const now = () => Date.now();

export function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string' || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export const json = (v: unknown) => JSON.stringify(v ?? null);

type Row = Record<string, Param | boolean | undefined>;

const norm = (v: Param | boolean | undefined): Param => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

/** Inserts a row; fills id/created_at/updated_at. Returns the id. */
export function insert(table: string, row: Row, opts: { emit?: boolean } = {}): string {
  const t = now();
  const full: Row = { id: uuid(), created_at: t, updated_at: t, ...row };
  const wrong = impossibleWrite(table, full);
  if (wrong) throw new Error(wrong);
  const keys = Object.keys(full).filter((k) => full[k] !== undefined);
  db().run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => norm(full[k])));
  if (opts.emit !== false) emit(table);
  return String(full.id);
}

/** Insert or replace by primary key `id` (keeps created_at when the row exists). */
export function upsert(table: string, row: Row & { id: string }, opts: { emit?: boolean } = {}): string {
  const existing = db().get<{ created_at: number }>(`SELECT created_at FROM ${table} WHERE id = ?`, [row.id]);
  if (existing) {
    const { id, ...patch } = row;
    update(table, id, { ...patch, deleted_at: patch.deleted_at ?? null }, opts);
  } else insert(table, row, opts);
  return row.id;
}

export function update(table: string, id: string, patch: Row, opts: { emit?: boolean; touch?: boolean } = {}): void {
  const p: Row = { ...patch };
  const wrong = impossibleWrite(table, p);
  if (wrong) throw new Error(wrong);
  if (opts.touch !== false) p.updated_at = now();
  const keys = Object.keys(p).filter((k) => p[k] !== undefined && k !== 'id');
  if (!keys.length) return;
  db().run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => norm(p[k])), id]);
  if (opts.emit !== false) emit(table);
}

/** Soft delete (tombstone) so deletions sync. */
export function remove(table: string, id: string, opts: { emit?: boolean } = {}): void {
  const t = now();
  db().run(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ?`, [t, t, id]);
  if (opts.emit !== false) emit(table);
}

export function removeWhere(table: string, where: string, params: Param[], opts: { emit?: boolean } = {}): void {
  const t = now();
  db().run(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL AND ${where}`, [t, t, ...params]);
  if (opts.emit !== false) emit(table);
}

export const ALIVE = 'deleted_at IS NULL';

export function kvGet<T>(key: string, fallback: T): T {
  const r = db().get<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
  return r ? parseJson<T>(r.value, fallback) : fallback;
}

export function kvSet(key: string, value: unknown): void {
  db().run('INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [key, json(value), now()]);
  emit(`kv:${key}`);
}

export function kvDelete(key: string): void {
  db().run('DELETE FROM kv WHERE key = ?', [key]);
  emit(`kv:${key}`);
}

export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');
