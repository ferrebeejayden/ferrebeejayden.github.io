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
import { validateVideoUrl } from '@/core/videoLinks';
import { builtinMeta, hiddenDuplicatesOf } from '@/data/exercises/library';
import { POPULAR_EXERCISE_IDS } from '@/data/exercises/popular';

import { batch, emit, tableVersion } from '../bus';
import { db } from '../driver';
import { ALIVE, json, kvGet, kvSet, now, parseJson, remove, removeWhere, update, upsert } from '../helpers';
import { buildSearchDoc, buildVocabulary, matchQuery, prepareQuery, type SearchDoc, type Vocabulary } from './exerciseSearch';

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
  /** A video link the user attached (1.4); any https URL, shown as a link or embedded when allowed. */
  video_url?: string | null;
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
  return [e.name, ...e.aliases, EQUIPMENT_LABELS[e.equipment], ...e.primary.map((m) => MUSCLE_LABELS[m]), ...e.secondary.map((m) => MUSCLE_LABELS[m]), e.pattern.replace(/_/g, ' '), e.category].join(' ').toLowerCase();
}

function writeMuscles(id: string, primary: MuscleId[], secondary: MuscleId[]) {
  db().run('DELETE FROM exercise_muscles WHERE exercise_id = ?', [id]);
  for (const m of primary) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m, 'primary']);
  for (const m of secondary) db().run('INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m, 'secondary']);
}

/**
 * Upserts the bundled library when its version changes. Never touches custom exercises.
 * `library` may be a function so the library is only built when seeding is needed.
 */
export function seedExercises(library: readonly ExerciseDef[] | (() => readonly ExerciseDef[]), version: number): { seeded: boolean; count: number } {
  const current = kvGet<number>('exercise_library_version', 0);
  if (current >= version) return { seeded: false, count: 0 };
  const defs = typeof library === 'function' ? library() : library;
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

/**
 * Saves the user's own video link for an exercise (built-in or custom), or removes it with
 * null / an empty string. The link is checked first (https only, `VIDEO_URL_MAX` characters);
 * an invalid link throws with a message that can be shown as is. Returns the saved link.
 */
export function setExerciseVideoUrl(id: string, url: string | null): string | null {
  if (url == null || !url.trim()) {
    if (getExercisePrefs(id)?.video_url) setExercisePrefs(id, { video_url: null });
    return null;
  }
  const check = validateVideoUrl(url);
  if (!check.ok) throw new Error(check.error);
  setExercisePrefs(id, { video_url: check.url });
  return check.url;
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

/** The editable fields of an exercise, e.g. to prefill the editor, duplicate or share it. */
export function exerciseToInput(e: Exercise): ExerciseInput {
  return {
    name: e.name,
    aliases: [...e.aliases],
    primary: [...e.primary],
    secondary: [...e.secondary],
    equipment: e.equipment,
    category: e.category,
    pattern: e.pattern,
    mechanic: e.mechanic,
    level: e.level,
    metric: e.metric,
    loadType: e.loadType,
    unilateral: e.unilateral,
    instructions: [...e.instructions],
    cues: [...e.cues],
    mistakes: [...e.mistakes],
    repMin: e.repMin,
    repMax: e.repMax,
    restSec: e.restSec,
    alternatives: [...e.alternatives],
  };
}

const BUILTIN_EDIT_ERROR = 'Built-in exercises cannot be edited. Change your preferences or duplicate it instead.';

function isBuiltinId(id: string): boolean {
  return !!builtinMeta(id) || !!db().get<{ is_builtin: number }>('SELECT is_builtin FROM exercises WHERE id = ? AND is_builtin = 1', [id]);
}

/**
 * Creates (no `id`) or edits (with `id`) a custom exercise. Editing only changes the exercise row:
 * logged history keeps its own snapshot (exercise_logs.exercise_name, load_type, metric) and PRs
 * stay attached by id, so renaming or changing muscles never rewrites the past.
 * Throws for invalid input or a built-in id (built-ins only take preferences, see setExercisePrefs).
 */
export function saveCustomExercise(i: ExerciseInput, id?: string): string {
  const err = validateExerciseInput(i);
  if (err) throw new Error(err);
  if (id && isBuiltinId(id)) throw new Error(BUILTIN_EDIT_ERROR);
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

/**
 * Archives or restores a custom exercise. Archived exercises are hidden from search and pickers
 * but keep resolving everywhere else (history, charts, PRs, templates, analytics).
 */
export function archiveExercise(id: string, archived = true): void {
  if (isBuiltinId(id)) throw new Error('Built-in exercises cannot be archived.');
  update('exercises', id, { archived: archived ? 1 : 0 });
}

/** A free name based on `base` ("X copy", "X copy 2", ...), compared case-insensitively. */
function uniqueCustomName(base: string): string {
  const taken = new Set(
    db()
      .all<{ name: string }>(`SELECT name FROM exercises WHERE ${ALIVE}`)
      .map((r) => r.name.toLowerCase()),
  );
  const stem = base.trim().slice(0, 72);
  if (!taken.has(stem.toLowerCase())) return stem;
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`.toLowerCase())) return `${stem} ${n}`;
}

/**
 * Copies any exercise (built-in or custom) into a new custom exercise and returns its id.
 * Uses the user's preferences for reps/rest/load type, drops aliases (so search stays
 * unambiguous) and lists the source first among the copy's alternatives.
 */
export function duplicateExercise(id: string, overrides: Partial<ExerciseInput> = {}): string {
  const e = getEffectiveExercise(id);
  if (!e) throw new Error('Exercise not found');
  const input: ExerciseInput = { ...exerciseToInput(e), aliases: [], alternatives: [id, ...e.alternatives.filter((x) => x !== id)].slice(0, 12), name: uniqueCustomName(`${e.name} copy`), ...overrides };
  return saveCustomExercise(input);
}

export interface ExerciseUsage {
  /** Logged exercise entries (one per session the exercise appears in). */
  logs: number;
  sets: number;
  /** Template entries that use it. */
  templates: number;
  records: number;
  /** Part of the workout in progress. */
  inActiveWorkout: boolean;
  inUse: boolean;
}

/** Where an exercise is referenced. Anything here means it must be kept (archive instead of delete). */
export function exerciseUsage(id: string): ExerciseUsage {
  const count = (sql: string) => db().get<{ n: number }>(sql, [id])?.n ?? 0;
  const logs = count(`SELECT COUNT(*) n FROM exercise_logs WHERE exercise_id = ? AND ${ALIVE}`);
  const sets = count(`SELECT COUNT(*) n FROM sets WHERE exercise_id = ? AND ${ALIVE}`);
  const templates = count(`SELECT COUNT(*) n FROM template_exercises WHERE exercise_id = ? AND ${ALIVE}`);
  const records = count(`SELECT COUNT(*) n FROM personal_records WHERE exercise_id = ? AND ${ALIVE}`);
  const inActiveWorkout = !!db().get(`SELECT 1 FROM kv WHERE key = 'active_workout' AND value LIKE ?`, [`%${JSON.stringify(id)}%`]);
  return { logs, sets, templates, records, inActiveWorkout, inUse: logs + sets + templates + records > 0 || inActiveWorkout };
}

/**
 * "Delete" for custom exercises. Archives when the exercise is used anywhere (history, PRs,
 * templates, the workout in progress) so nothing that points at it breaks; otherwise deletes it
 * with the app's sync-safe soft delete, together with its favourite, preferences and saved
 * machine settings. Returns what happened. Throws for built-in exercises.
 */
export function deleteCustomExercise(id: string): 'deleted' | 'archived' {
  if (isBuiltinId(id)) throw new Error('Built-in exercises cannot be deleted.');
  if (!getExercise(id)) throw new Error('Exercise not found');
  if (exerciseUsage(id).inUse) {
    archiveExercise(id, true);
    return 'archived';
  }
  db().tx(() => {
    remove('exercises', id, { emit: false });
    removeWhere('exercise_favorites', 'id = ?', [id], { emit: false });
    removeWhere('exercise_prefs', 'id = ?', [id], { emit: false });
    removeWhere('equipment_settings', 'exercise_id = ?', [id], { emit: false });
    db().run('DELETE FROM exercise_muscles WHERE exercise_id = ?', [id]);
  });
  batch(() => emit(['exercises', 'exercise_favorites', 'exercise_prefs', 'equipment_settings']));
  return 'deleted';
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
  /** Lower-cased aliases. */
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
  archived: boolean;
  /** Pre-processed search data (see exerciseSearch.ts). */
  doc: SearchDoc;
}

const POPULARITY = new Map(POPULAR_EXERCISE_IDS.map((id, i) => [id, 1 - (i / POPULAR_EXERCISE_IDS.length) * 0.5]));

/** True for a built-in that duplicates another entry: kept for history, hidden from search and pickers. */
export function isHiddenBuiltin(id: string): boolean {
  return !!builtinMeta(id)?.canonicalId;
}

/**
 * Ids whose history belongs together: the exercise itself plus hidden duplicates that resolve to
 * it (or, for a hidden duplicate, its canonical entry and siblings). History, charts and PRs
 * for an exercise should query all of them.
 */
export function exerciseIdGroup(id: string): string[] {
  const canonical = builtinMeta(id)?.canonicalId ?? id;
  return [canonical, ...hiddenDuplicatesOf(canonical)];
}

let cache: { key: string; all: ExerciseIndexItem[]; visible: ExerciseIndexItem[] } | null = null;
/** Search docs only depend on an exercise's text and muscles, so they survive usage/favourite changes. */
const docCache = new Map<string, { sig: string; doc: SearchDoc }>();
let sharedVocabulary: { key: string; vocab: Vocabulary } | null = null;
const vocabularies = new WeakMap<readonly ExerciseIndexItem[], Vocabulary>();

function vocabularyFor(items: readonly ExerciseIndexItem[]): Vocabulary {
  if (cache && (items === cache.all || items === cache.visible)) {
    // One vocabulary per exercises-table version, shared by the visible and archived views.
    const key = `${tableVersion('exercises')}:${cache.all.length}`;
    if (sharedVocabulary?.key !== key) sharedVocabulary = { key, vocab: buildVocabulary(cache.all.map((i) => i.doc)) };
    return sharedVocabulary.vocab;
  }
  let v = vocabularies.get(items);
  if (!v) vocabularies.set(items, (v = buildVocabulary(items.map((i) => i.doc))));
  return v;
}

function searchDocFor(id: string, r: ExRow, source: Parameters<typeof buildSearchDoc>[0], popularity: number): SearchDoc {
  const sig = `${r.name}\u0000${r.aliases_json}\u0000${r.equipment}\u0000${r.primary_json}\u0000${r.secondary_json}\u0000${r.pattern}\u0000${r.category}\u0000${popularity}`;
  const hit = docCache.get(id);
  if (hit && hit.sig === sig) return hit.doc;
  const doc = buildSearchDoc(source, popularity);
  docCache.set(id, { sig, doc });
  return doc;
}

/**
 * Searchable exercises, sorted by name and cached until exercises, favourites or logs change.
 * Archived custom exercises and hidden built-in duplicates are left out unless
 * `includeArchived` is set (hidden duplicates are never included).
 */
export function exerciseIndex(opts: { includeArchived?: boolean } = {}): ExerciseIndexItem[] {
  const key = `${tableVersion('exercises')}:${tableVersion('exercise_favorites')}:${tableVersion('exercise_logs')}`;
  if (!cache || cache.key !== key) {
    const usage = new Map<string, { n: number; last: number }>();
    for (const u of db().all<{ exercise_id: string; n: number; last: number }>(`SELECT exercise_id, COUNT(*) n, MAX(performed_at) last FROM exercise_logs WHERE ${ALIVE} GROUP BY exercise_id`))
      usage.set(u.exercise_id, { n: u.n, last: u.last });
    const favs = new Set(
      db()
        .all<{ id: string }>(`SELECT id FROM exercise_favorites WHERE ${ALIVE}`)
        .map((r) => r.id),
    );
    const all = db()
      .all<ExRow>(`SELECT id, name, aliases_json, search_text, equipment, category, pattern, level, primary_json, secondary_json, is_builtin, archived FROM exercises WHERE ${ALIVE}`)
      .filter((r) => !(r.is_builtin && isHiddenBuiltin(String(r.id))))
      .map((r): ExerciseIndexItem => {
        const id = String(r.id);
        const rawAliases = parseJson<string[]>(r.aliases_json, []);
        const base = {
          name: String(r.name),
          aliases: rawAliases,
          equipment: r.equipment as EquipmentType,
          category: r.category as ExerciseCategory,
          pattern: r.pattern as MovementPattern,
          primary: parseJson<MuscleId[]>(r.primary_json, []),
          secondary: parseJson<MuscleId[]>(r.secondary_json, []),
        };
        return {
          ...base,
          id,
          lname: base.name.toLowerCase(),
          aliases: rawAliases.map((a) => a.toLowerCase()),
          search: String(r.search_text),
          level: r.level as Difficulty,
          isBuiltin: !!r.is_builtin,
          favorite: favs.has(id),
          uses: usage.get(id)?.n ?? 0,
          lastUsed: usage.get(id)?.last ?? null,
          archived: !!r.archived,
          doc: searchDocFor(id, r, base, r.is_builtin ? (POPULARITY.get(id) ?? 0) : 0),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    cache = { key, all, visible: all.filter((i) => !i.archived) };
  }
  return opts.includeArchived ? cache.all : cache.visible;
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
  /** Also match archived custom exercises (pass an index built with `includeArchived`). */
  includeArchived?: boolean;
  /** Only archived custom exercises (pass an index built with `includeArchived`). */
  archivedOnly?: boolean;
  sort?: 'relevance' | 'name' | 'frequent' | 'recent';
}

const DAY_MS = 86_400_000;

/** Personal signals added on top of text relevance: favourites and how often/recently it was logged. */
function personalBoost(it: ExerciseIndexItem, at: number): number {
  return Math.min(300, it.uses * 30) + (it.favorite ? 150 : 0) + (it.lastUsed && at - it.lastUsed < 30 * DAY_MS ? 50 : 0);
}

/**
 * Filters and ranks exercises. With a query, ranking is: exact name > exact alias > name prefix >
 * alias prefix > all words in the name > all words in name + aliases > muscle/equipment matches;
 * then common movements, then the user's own usage and favourites. See exerciseSearch.ts.
 */
export function searchExercises(f: ExerciseFilter, items: readonly ExerciseIndexItem[] = exerciseIndex()): ExerciseIndexItem[] {
  const q = f.query?.trim() ? prepareQuery(f.query, vocabularyFor(items)) : null;
  const at = now();
  const out: { it: ExerciseIndexItem; score: number }[] = [];
  for (const it of items) {
    if (f.archivedOnly ? !it.archived : it.archived && !f.includeArchived) continue;
    if (f.favoritesOnly && !it.favorite) continue;
    if (f.customOnly && it.isBuiltin) continue;
    if (f.equipment?.length && !f.equipment.includes(it.equipment)) continue;
    if (f.categories?.length && !f.categories.includes(it.category)) continue;
    if (f.patterns?.length && !f.patterns.includes(it.pattern)) continue;
    if (f.levels?.length && !f.levels.includes(it.level)) continue;
    if (f.muscles?.length && !f.muscles.some((m) => it.primary.includes(m) || it.secondary.includes(m))) continue;
    let score = 0;
    if (f.query?.trim()) {
      const s = q ? matchQuery(it.doc, q) : null;
      if (s == null) continue;
      score = s;
    } else score = it.doc.popularity * 400;
    if (f.muscles?.length && f.muscles.some((m) => it.primary.includes(m))) score += 30;
    score += personalBoost(it, at);
    out.push({ it, score });
  }
  const sort = f.sort ?? (q ? 'relevance' : 'name');
  const byName = (a: { it: ExerciseIndexItem }, b: { it: ExerciseIndexItem }) => a.it.name.length - b.it.name.length || a.it.name.localeCompare(b.it.name);
  if (sort === 'relevance') out.sort((a, b) => b.score - a.score || byName(a, b));
  else if (sort === 'frequent') out.sort((a, b) => b.it.uses - a.it.uses || b.score - a.score || byName(a, b));
  else if (sort === 'recent') out.sort((a, b) => (b.it.lastUsed ?? 0) - (a.it.lastUsed ?? 0) || b.score - a.score || byName(a, b));
  else out.sort((a, b) => a.it.name.localeCompare(b.it.name));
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
    // Same movement pattern and main muscle (common staples first), then, for custom exercises
    // without a specific pattern, the common staples for that muscle.
    const sameMuscle = new Set(
      db()
        .all<{ id: string }>(`SELECT exercise_id AS id FROM exercise_muscles WHERE role = 'primary' AND muscle = ?`, [e.primary[0]])
        .map((r) => r.id),
    );
    sameMuscle.delete(id);
    const specific = e.pattern !== 'other';
    if (specific) for (const p of POPULAR_EXERCISE_IDS) if (sameMuscle.has(p) && builtinMeta(p)?.pattern === e.pattern) ids.add(p);
    if (specific)
      for (const r of db().all<{ id: string }>(
        `SELECT e.id FROM exercises e JOIN exercise_muscles m ON m.exercise_id = e.id AND m.role = 'primary' AND m.muscle = ? WHERE e.pattern = ? AND e.id != ? AND e.archived = 0 AND e.${ALIVE} LIMIT 12`,
        [e.primary[0], e.pattern, id],
      ))
        ids.add(r.id);
    for (const p of POPULAR_EXERCISE_IDS) if (sameMuscle.has(p)) ids.add(p);
  }
  const map = getExercises([...ids]);
  return [...ids]
    .map((x) => map.get(x))
    .filter((x): x is Exercise => !!x && !x.archived && !(x.isBuiltin && isHiddenBuiltin(x.id)))
    .slice(0, limit);
}

export function invalidateExerciseIndex() {
  batch(() => emit('exercises'));
}
