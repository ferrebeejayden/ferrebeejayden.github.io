import { uuid } from '@/core/ids';
import {
  EQUIPMENT_LABELS,
  MUSCLE_LABELS,
  type Difficulty,
  type EquipmentType,
  type ExerciseCategory,
  type ExerciseDef,
  type LoadType,
  type Mechanic,
  type MovementPattern,
  type MuscleId,
  type TrackingMetric,
} from '@/core/types';

import { batch, emit, tableVersion } from '../bus';
import { db } from '../driver';
import { ALIVE, json, kvGet, kvSet, now, parseJson, update, upsert } from '../helpers';

export interface Exercise {
  id: string;
  name: string;
  aliases: string[];
  primary: MuscleId[];
  secondary: MuscleId[];
  equipment: EquipmentType;
  category: ExerciseCategory;
  pattern: MovementPattern;
  mechanic: Mechanic;
  level: Difficulty;
  metric: TrackingMetric;
  loadType: LoadType;
  unilateral: boolean;
  instructions: string[];
  cues: string[];
  mistakes: string[];
  repMin: number;
  repMax: number;
  restSec: number;
  alternatives: string[];
  family: string | null;
  isBuiltin: boolean;
  mediaUri: string | null;
  archived: boolean;
}

export interface ExercisePrefs {
  rest_sec: number | null;
  warmup_rest_sec: number | null;
  rep_min: number | null;
  rep_max: number | null;
  load_type: LoadType | null;
  progression: 'double' | 'linear' | 'percentage' | 'manual' | null;
  increment_kg: number | null;
  target_rir: number | null;
  notes: string | null;
}

type ExRow = Record<string, unknown>;

function mapExercise(r: ExRow): Exercise {
  return {
    id: String(r.id),
    name: String(r.name),
    aliases: parseJson(r.aliases_json, []),
    primary: parseJson(r.primary_json, []),
    secondary: parseJson(r.secondary_json, []),
    equipment: r.equipment as EquipmentType,
    category: r.category as ExerciseCategory,
    pattern: r.pattern as MovementPattern,
    mechanic: r.mechanic as Mechanic,
    level: r.level as Difficulty,
    metric: r.metric as TrackingMetric,
    loadType: r.load_type as LoadType,
    unilateral: !!r.unilateral,
    instructions: parseJson(r.instructions_json, []),
    cues: parseJson(r.cues_json, []),
    mistakes: parseJson(r.mistakes_json, []),
    repMin: Number(r.rep_min),
    repMax: Number(r.rep_max),
    restSec: Number(r.rest_sec),
    alternatives: parseJson(r.alternatives_json, []),
    family: (r.family as string) ?? null,
    isBuiltin: !!r.is_builtin,
    mediaUri: (r.media_uri as string) ?? null,
    archived: !!r.archived,
  };
}

function searchText(e: Pick<Exercise, 'name' | 'aliases' | 'equipment' | 'primary' | 'secondary' | 'pattern' | 'category'>): string {
  return [e.name, ...e.aliases, EQUIPMENT_LABELS[e.equipment], ...e.primary.map((m) => MUSCLE_LABELS[m]), ...e.secondary.map((m) => MUSCLE_LABELS[m]), e.pattern.replace(/_/g, ' '), e.category]
    .join(' ')
    .toLowerCase();
}

function writeMuscles(id: string, primary: MuscleId[], secondary: MuscleId[]) {
  db().run('DELETE FROM exercise_muscles WHERE exercise_id = ?', [id]);
  for (const m of primary) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m, 'primary']);
  for (const m of secondary) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m, 'secondary']);
}

/** Upserts the bundled library when its version changes. Never touches custom exercises. */
export function seedExercises(defs: ExerciseDef[], version: number): { seeded: boolean; count: number } {
  const current = kvGet<number>('exercise_library_version', 0);
  if (current >= version) return { seeded: false, count: 0 };
  const t = now();
  db().tx(() => {
    for (const d of defs) {
      const params = [
        d.id,
        d.name,
        json(d.aliases),
        json(d.primary),
        json(d.secondary),
        d.equipment,
        d.category,
        d.pattern,
        d.mechanic,
        d.level,
        d.metric,
        d.loadType,
        d.unilateral ? 1 : 0,
        json(d.instructions),
        json(d.cues),
        json(d.mistakes),
        d.repRange[0],
        d.repRange[1],
        d.restSec,
        json(d.alternatives),
        d.family,
        searchText({ ...d }),
        t,
        t,
      ];
      db().run(
        `INSERT INTO exercises (id,name,aliases_json,primary_json,secondary_json,equipment,category,pattern,mechanic,level,metric,load_type,unilateral,instructions_json,cues_json,mistakes_json,rep_min,rep_max,rest_sec,alternatives_json,family,search_text,is_builtin,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, aliases_json=excluded.aliases_json, primary_json=excluded.primary_json, secondary_json=excluded.secondary_json,
           equipment=excluded.equipment, category=excluded.category, pattern=excluded.pattern, mechanic=excluded.mechanic, level=excluded.level, metric=excluded.metric,
           load_type=excluded.load_type, unilateral=excluded.unilateral, instructions_json=excluded.instructions_json, cues_json=excluded.cues_json, mistakes_json=excluded.mistakes_json,
           rep_min=excluded.rep_min, rep_max=excluded.rep_max, rest_sec=excluded.rest_sec, alternatives_json=excluded.alternatives_json, family=excluded.family,
           search_text=excluded.search_text, updated_at=excluded.updated_at WHERE is_builtin = 1`,
        params,
      );
      writeMuscles(d.id, d.primary, d.secondary);
    }
    kvSet('exercise_library_version', version);
  });
  emit('exercises');
  return { seeded: true, count: defs.length };
}

export function getExercise(id: string): Exercise | null {
  const r = db().get<ExRow>('SELECT * FROM exercises WHERE id = ?', [id]);
  return r ? mapExercise(r) : null;
}

export function getExercises(ids: string[]): Map<string, Exercise> {
  const out = new Map<string, Exercise>();
  if (!ids.length) return out;
  const uniq = [...new Set(ids)];
  for (let i = 0; i < uniq.length; i += 400) {
    const chunk = uniq.slice(i, i + 400);
    for (const r of db().all<ExRow>(`SELECT * FROM exercises WHERE id IN (${chunk.map(() => '?').join(',')})`, chunk)) out.set(String(r.id), mapExercise(r));
  }
  return out;
}

export function getExercisePrefs(id: string): ExercisePrefs | null {
  return db().get<ExercisePrefs>(`SELECT * FROM exercise_prefs WHERE id = ? AND ${ALIVE}`, [id]) ?? null;
}

export function setExercisePrefs(id: string, patch: Partial<ExercisePrefs>): void {
  const existing = getExercisePrefs(id);
  upsert('exercise_prefs', { id, ...(existing ?? {}), ...patch } as never);
}

/** Exercise merged with the user's overrides. */
export function getEffectiveExercise(id: string): (Exercise & { prefs: ExercisePrefs | null }) | null {
  const e = getExercise(id);
  if (!e) return null;
  const p = getExercisePrefs(id);
  return {
    ...e,
    repMin: p?.rep_min ?? e.repMin,
    repMax: p?.rep_max ?? e.repMax,
    restSec: p?.rest_sec ?? e.restSec,
    loadType: p?.load_type ?? e.loadType,
    prefs: p,
  };
}

export interface ExerciseInput {
  name: string;
  aliases?: string[];
  primary: MuscleId[];
  secondary?: MuscleId[];
  equipment: EquipmentType;
  category?: ExerciseCategory;
  pattern?: MovementPattern;
  mechanic?: Mechanic;
  level?: Difficulty;
  metric?: TrackingMetric;
  loadType?: LoadType;
  unilateral?: boolean;
  instructions?: string[];
  cues?: string[];
  mistakes?: string[];
  repMin?: number;
  repMax?: number;
  restSec?: number;
  alternatives?: string[];
  notes?: string;
}

export function validateExerciseInput(i: ExerciseInput): string | null {
  if (!i.name.trim()) return 'Name is required';
  if (i.name.trim().length > 80) return 'Name is too long';
  if (!i.primary.length) return 'Choose at least one primary muscle';
  if ((i.repMin ?? 1) < 1 || (i.repMax ?? 1) < (i.repMin ?? 1)) return 'Rep range is invalid';
  return null;
}

export function saveCustomExercise(i: ExerciseInput, id?: string): string {
  const err = validateExerciseInput(i);
  if (err) throw new Error(err);
  const eid = id ?? `custom-${uuid()}`;
  const e = {
    name: i.name.trim(),
    aliases: i.aliases ?? [],
    primary: i.primary,
    secondary: (i.secondary ?? []).filter((m) => !i.primary.includes(m)),
    equipment: i.equipment,
    pattern: i.pattern ?? 'other',
    category: i.category ?? 'strength',
  };
  db().tx(() => {
    upsert(
      'exercises',
      {
        id: eid,
        name: e.name,
        aliases_json: json(e.aliases),
        primary_json: json(e.primary),
        secondary_json: json(e.secondary),
        equipment: e.equipment,
        category: e.category,
        pattern: e.pattern,
        mechanic: i.mechanic ?? 'compound',
        level: i.level ?? 'intermediate',
        metric: i.metric ?? 'weight_reps',
        load_type: i.loadType ?? 'total',
        unilateral: i.unilateral ? 1 : 0,
        instructions_json: json(i.instructions ?? []),
        cues_json: json(i.cues ?? []),
        mistakes_json: json(i.mistakes ?? []),
        rep_min: i.repMin ?? 8,
        rep_max: i.repMax ?? 12,
        rest_sec: i.restSec ?? 120,
        alternatives_json: json(i.alternatives ?? []),
        search_text: searchText(e),
        is_builtin: 0,
      },
      { emit: false },
    );
    writeMuscles(eid, e.primary, e.secondary);
  });
  emit('exercises');
  return eid;
}

/** Custom exercises are archived (not deleted) so history keeps resolving. */
export function archiveExercise(id: string, archived = true): void {
  update('exercises', id, { archived: archived ? 1 : 0 });
}

export function isFavorite(id: string): boolean {
  return !!db().get(`SELECT id FROM exercise_favorites WHERE id = ? AND ${ALIVE}`, [id]);
}

export function toggleFavorite(id: string): boolean {
  const fav = isFavorite(id);
  if (fav) {
    const t = now();
    db().run('UPDATE exercise_favorites SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  } else upsert('exercise_favorites', { id }, { emit: false });
  emit('exercise_favorites');
  return !fav;
}

// ───────────── In-memory search index ─────────────

export interface ExerciseIndexItem {
  id: string;
  name: string;
  lname: string;
  aliases: string[];
  search: string;
  equipment: EquipmentType;
  category: ExerciseCategory;
  pattern: MovementPattern;
  level: Difficulty;
  primary: MuscleId[];
  secondary: MuscleId[];
  isBuiltin: boolean;
  favorite: boolean;
  uses: number;
  lastUsed: number | null;
}

let cache: { key: string; items: ExerciseIndexItem[] } | null = null;

export function exerciseIndex(): ExerciseIndexItem[] {
  const key = `${tableVersion('exercises')}:${tableVersion('exercise_favorites')}:${tableVersion('exercise_logs')}`;
  if (cache && cache.key === key) return cache.items;
  const usage = new Map<string, { n: number; last: number }>();
  for (const u of db().all<{ exercise_id: string; n: number; last: number }>(`SELECT exercise_id, COUNT(*) n, MAX(performed_at) last FROM exercise_logs WHERE ${ALIVE} GROUP BY exercise_id`)) usage.set(u.exercise_id, { n: u.n, last: u.last });
  const favs = new Set(db().all<{ id: string }>(`SELECT id FROM exercise_favorites WHERE ${ALIVE}`).map((r) => r.id));
  const items = db()
    .all<ExRow>(`SELECT id, name, aliases_json, search_text, equipment, category, pattern, level, primary_json, secondary_json, is_builtin FROM exercises WHERE archived = 0 AND ${ALIVE}`)
    .map((r) => {
      const id = String(r.id);
      return {
        id,
        name: String(r.name),
        lname: String(r.name).toLowerCase(),
        aliases: parseJson<string[]>(r.aliases_json, []).map((a) => a.toLowerCase()),
        search: String(r.search_text),
        equipment: r.equipment as EquipmentType,
        category: r.category as ExerciseCategory,
        pattern: r.pattern as MovementPattern,
        level: r.level as Difficulty,
        primary: parseJson<MuscleId[]>(r.primary_json, []),
        secondary: parseJson<MuscleId[]>(r.secondary_json, []),
        isBuiltin: !!r.is_builtin,
        favorite: favs.has(id),
        uses: usage.get(id)?.n ?? 0,
        lastUsed: usage.get(id)?.last ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cache = { key, items };
  return items;
}

export interface ExerciseFilter {
  query?: string;
  muscles?: MuscleId[];
  equipment?: EquipmentType[];
  categories?: ExerciseCategory[];
  patterns?: MovementPattern[];
  levels?: Difficulty[];
  favoritesOnly?: boolean;
  customOnly?: boolean;
  sort?: 'relevance' | 'name' | 'frequent' | 'recent';
}

const tokenize = (q: string) =>
  q
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith('es') && !t.endsWith('ses') ? t.slice(0, -2) : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));

export function searchExercises(f: ExerciseFilter, items = exerciseIndex()): ExerciseIndexItem[] {
  const toks = tokenize(f.query ?? '');
  const out: { it: ExerciseIndexItem; score: number }[] = [];
  for (const it of items) {
    if (f.favoritesOnly && !it.favorite) continue;
    if (f.customOnly && it.isBuiltin) continue;
    if (f.equipment?.length && !f.equipment.includes(it.equipment)) continue;
    if (f.categories?.length && !f.categories.includes(it.category)) continue;
    if (f.patterns?.length && !f.patterns.includes(it.pattern)) continue;
    if (f.levels?.length && !f.levels.includes(it.level)) continue;
    if (f.muscles?.length && !f.muscles.some((m) => it.primary.includes(m) || it.secondary.includes(m))) continue;
    let score = 0;
    if (toks.length) {
      if (!toks.every((t) => it.search.includes(t))) continue;
      const q = toks.join(' ');
      if (it.lname === q || it.aliases.includes(q)) score += 1000;
      else if (it.lname.startsWith(q)) score += 500;
      else if (it.aliases.some((a) => a.startsWith(q))) score += 350;
      const words = it.lname.split(/[\s-]+/);
      score += toks.filter((t) => words.some((w) => w.startsWith(t))).length * 40;
      score -= it.name.length * 0.5;
    }
    if (f.muscles?.length) score += f.muscles.some((m) => it.primary.includes(m)) ? 30 : 0;
    score += Math.min(60, it.uses * 6) + (it.favorite ? 50 : 0);
    out.push({ it, score });
  }
  const sort = f.sort ?? (toks.length ? 'relevance' : 'name');
  if (sort === 'relevance') out.sort((a, b) => b.score - a.score || a.it.name.localeCompare(b.it.name));
  else if (sort === 'frequent') out.sort((a, b) => b.it.uses - a.it.uses || a.it.name.localeCompare(b.it.name));
  else if (sort === 'recent') out.sort((a, b) => (b.it.lastUsed ?? 0) - (a.it.lastUsed ?? 0) || a.it.name.localeCompare(b.it.name));
  return out.map((x) => x.it);
}

/** Resolves alternatives: explicit list, then same family, then same pattern + primary muscle. */
export function alternativesFor(id: string, limit = 8): Exercise[] {
  const e = getExercise(id);
  if (!e) return [];
  const ids = new Set<string>(e.alternatives.filter((x) => x !== id));
  if (ids.size < limit && e.family) {
    for (const r of db().all<{ id: string }>(`SELECT id FROM exercises WHERE family = ? AND id != ? AND archived = 0 AND ${ALIVE} LIMIT 12`, [e.family, id])) ids.add(r.id);
  }
  if (ids.size < limit && e.primary[0]) {
    for (const r of db().all<{ id: string }>(
      `SELECT e.id FROM exercises e JOIN exercise_muscles m ON m.exercise_id = e.id AND m.role = 'primary' AND m.muscle = ? WHERE e.pattern = ? AND e.id != ? AND e.archived = 0 AND e.${ALIVE} LIMIT 12`,
      [e.primary[0], e.pattern, id],
    ))
      ids.add(r.id);
  }
  const map = getExercises([...ids]);
  return [...ids].map((x) => map.get(x)).filter((x): x is Exercise => !!x && !x.archived).slice(0, limit);
}

export function invalidateExerciseIndex() {
  batch(() => emit('exercises'));
}
