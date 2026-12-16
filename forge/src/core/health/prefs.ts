/**
 * Health settings kept in `preferences` (migration v12 columns), parsed leniently so a damaged or
 * newer value never breaks a screen:
 *  - water_containers_json: the user's cups and bottles, which drive the water quick-add buttons;
 *  - health_visible_json:   what the Health tab shows, in which order, and whether readiness may
 *                           hold back progression (off unless the user turns it on);
 *  - measurement_kinds_json: the user's own measurement kinds (name, unit type, optional sides).
 *
 * Hiding something only changes what is shown: logged data is never deleted or rewritten.
 * Home has its own layout (dashboard_json), set separately.
 */
import { fromMl, toMl, trimNumber, type FluidUnit } from '../units';

// ───────────── Water containers ─────────────

export interface WaterContainer {
  id: string;
  name: string;
  /** Size in ml (canonical). */
  ml: number;
}

export const MAX_CONTAINERS = 8;
/** Same limits as a logged drink (hydration repo). */
export const CONTAINER_ML_RANGE: [number, number] = [10, 5000];

/**
 * The quick-add buttons before the user sets their own: a glass and a bottle in round numbers of
 * their unit (250 / 500 ml or 8 / 16 oz), as Forge offered before containers existed.
 */
export function defaultContainers(u: FluidUnit): WaterContainer[] {
  return u === 'ml'
    ? [
        { id: 'glass', name: 'Glass', ml: 250 },
        { id: 'bottle', name: 'Bottle', ml: 500 },
      ]
    : [
        { id: 'glass', name: 'Glass', ml: toMl(8, 'oz') },
        { id: 'bottle', name: 'Bottle', ml: toMl(16, 'oz') },
      ];
}

/** Saved containers, or null when none were saved (use the defaults for the unit). */
export function parseContainers(raw: unknown): WaterContainer[] | null {
  if (raw == null) return null;
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(v)) return null;
  const out: WaterContainer[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const ml = typeof o.ml === 'number' ? o.ml : Number(o.ml);
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 30) : '';
    const id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `c${out.length}`;
    if (!name || !Number.isFinite(ml) || ml < CONTAINER_ML_RANGE[0] || ml > CONTAINER_ML_RANGE[1] || out.some((c) => c.id === id)) continue;
    out.push({ id, name, ml: Math.round(ml * 10) / 10 });
    if (out.length >= MAX_CONTAINERS) break;
  }
  return out;
}

/** The containers to show: saved ones (possibly an empty list), else the defaults for the unit. */
export function containersFor(saved: WaterContainer[] | null, u: FluidUnit): WaterContainer[] {
  return saved ?? defaultContainers(u);
}

/** "Bottle · 750 ml" / "Bottle · 25.4 oz". */
export function containerLabel(c: WaterContainer, u: FluidUnit): string {
  return `${c.name} · ${containerSize(c.ml, u)}`;
}

/** Size in the user's unit, rounded for a button ("750 ml", "16 oz"). */
export function containerSize(ml: number, u: FluidUnit): string {
  return u === 'ml' ? `${Math.round(ml)} ml` : `${trimNumber(fromMl(ml, 'oz'), 1)} oz`;
}

/** Problem with a container being added or edited, or null. */
export function validateContainer(name: string, ml: number | null): string | null {
  if (!name.trim()) return 'Give it a name.';
  if (ml == null || !Number.isFinite(ml) || ml < CONTAINER_ML_RANGE[0] || ml > CONTAINER_ML_RANGE[1]) return 'Enter a size between 10 ml (0.3 oz) and 5,000 ml (169 oz).';
  return null;
}

// ───────────── Water goal ─────────────

/**
 * Limits for a custom daily goal, in ml (about 17–203 oz). There is no single recommended
 * amount: needs vary with body size, activity, heat and food, so the goal is the user's own.
 */
export const WATER_GOAL_RANGE: [number, number] = [500, 6000];

/** Problem with a custom water goal (ml), or null. */
export function validateWaterGoal(ml: number | null): string | null {
  if (ml == null || !Number.isFinite(ml)) return 'Enter an amount.';
  if (ml < WATER_GOAL_RANGE[0] || ml > WATER_GOAL_RANGE[1]) return 'Choose a goal between 500 ml (17 oz) and 6,000 ml (203 oz).';
  return null;
}

// ───────────── What the Health tab shows ─────────────

/** Rows the Health tab's Today section can show, in the default order. */
export const HEALTH_TODAY_ITEMS = ['readiness', 'steps', 'sleep', 'water', 'weight', 'heart', 'habits', 'supplements'] as const;
export type HealthTodayItem = (typeof HEALTH_TODAY_ITEMS)[number];

export const HEALTH_TODAY_LABELS: Record<HealthTodayItem, string> = {
  readiness: 'Readiness',
  steps: 'Steps',
  sleep: 'Sleep',
  water: 'Water',
  weight: 'Weight',
  heart: 'Resting heart rate',
  habits: 'Habits',
  supplements: 'Supplements',
};

export interface HealthDisplay {
  /** Every item, in the user's order (new items are appended). */
  order: HealthTodayItem[];
  /** Items the user switched off. Their data stays; their screens stay under "More health". */
  hidden: HealthTodayItem[];
  /**
   * Let a low readiness score hold back the suggested progression in workouts. Off unless the
   * user turns it on: by default readiness only makes a suggestion.
   */
  readinessHoldsProgression: boolean;
}

export const DEFAULT_HEALTH_DISPLAY: HealthDisplay = { order: [...HEALTH_TODAY_ITEMS], hidden: [], readinessHoldsProgression: false };

const isItem = (x: unknown): x is HealthTodayItem => typeof x === 'string' && (HEALTH_TODAY_ITEMS as readonly string[]).includes(x);

/** Reads health_visible_json leniently: unknown items are dropped, missing ones appended visible. */
export function parseHealthDisplay(raw: unknown): HealthDisplay {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_HEALTH_DISPLAY, order: [...HEALTH_TODAY_ITEMS] };
  const o = v as Record<string, unknown>;
  const order: HealthTodayItem[] = [];
  for (const x of Array.isArray(o.order) ? o.order : []) if (isItem(x) && !order.includes(x)) order.push(x);
  for (const x of HEALTH_TODAY_ITEMS) if (!order.includes(x)) order.push(x);
  const hidden = [...new Set((Array.isArray(o.hidden) ? o.hidden : []).filter(isItem))];
  return { order, hidden, readinessHoldsProgression: o.readinessHoldsProgression === true };
}

/** The visible items in order. */
export function visibleItems(d: HealthDisplay): HealthTodayItem[] {
  return d.order.filter((x) => !d.hidden.includes(x));
}

export const isShown = (d: HealthDisplay, item: HealthTodayItem) => !d.hidden.includes(item);

/** Shows or hides one item (pure). */
export function setShown(d: HealthDisplay, item: HealthTodayItem, shown: boolean): HealthDisplay {
  const hidden = shown ? d.hidden.filter((x) => x !== item) : [...new Set([...d.hidden, item])];
  return { ...d, hidden };
}

/** Moves an item one place earlier (-1) or later (+1) in the order (pure). */
export function moveItem(d: HealthDisplay, item: HealthTodayItem, dir: -1 | 1): HealthDisplay {
  const order = [...d.order];
  const i = order.indexOf(item);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return d;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...d, order };
}

// ───────────── Custom measurement kinds ─────────────

/** length: stored in cm, shown in cm or in; percent: %; number: as entered, with an optional label. */
export const CUSTOM_UNIT_TYPES = ['length', 'percent', 'number'] as const;
export type CustomUnitType = (typeof CUSTOM_UNIT_TYPES)[number];

export const CUSTOM_UNIT_LABELS: Record<CustomUnitType, string> = { length: 'Length (cm or in)', percent: 'Percent (%)', number: 'Number' };

export interface CustomMeasurementKind {
  /** Stable id; readings are stored with body_measurements.kind = `custom:<id>`. */
  id: string;
  name: string;
  unit: CustomUnitType;
  /** Shown after the number for the "number" type ("mm", "points"). */
  unitLabel: string | null;
  /** Measured left and right separately. */
  sided: boolean;
  /** Removed from the list by the user. Readings are kept and the kind can be restored. */
  archived: boolean;
}

export const CUSTOM_KIND_PREFIX = 'custom:';
export const customKindKey = (id: string) => `${CUSTOM_KIND_PREFIX}${id}`;
export const isCustomKindKey = (kind: string) => kind.startsWith(CUSTOM_KIND_PREFIX);
export const customKindId = (kind: string) => (isCustomKindKey(kind) ? kind.slice(CUSTOM_KIND_PREFIX.length) : null);

/** Value limits in canonical units, to catch typos and unit mix-ups. */
export const CUSTOM_RANGES: Record<CustomUnitType, [number, number]> = { length: [0.5, 300], percent: [0, 100], number: [-1_000_000, 1_000_000] };

export function parseMeasurementKinds(raw: unknown): CustomMeasurementKind[] {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: CustomMeasurementKind[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim().slice(0, 40) : '';
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 40) : '';
    if (!id || !name || out.some((k) => k.id === id)) continue;
    const unit = (CUSTOM_UNIT_TYPES as readonly string[]).includes(o.unit as string) ? (o.unit as CustomUnitType) : 'number';
    const unitLabel = unit === 'number' && typeof o.unitLabel === 'string' && o.unitLabel.trim() ? o.unitLabel.trim().slice(0, 12) : null;
    out.push({ id, name, unit, unitLabel, sided: o.sided === true, archived: o.archived === true });
  }
  return out;
}

/** A new kind's id from its name ("Upper arm (flexed)" → "upper-arm-flexed-x7k2"), unique in `existing`. */
export function newKindId(name: string, existing: readonly CustomMeasurementKind[], rand: () => number = Math.random): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'measure';
  for (;;) {
    const id = `${base}-${Math.floor(rand() * 36 ** 4)
      .toString(36)
      .padStart(4, '0')}`;
    if (!existing.some((k) => k.id === id)) return id;
  }
}

export function validateKindName(name: string, existing: readonly CustomMeasurementKind[], builtinNames: readonly string[], selfId?: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return 'Give it a name.';
  if (builtinNames.some((b) => b.toLowerCase() === n)) return 'That one is already built in.';
  if (existing.some((k) => k.id !== selfId && !k.archived && k.name.toLowerCase() === n)) return 'You already have one with that name.';
  return null;
}

/** Problem with a reading (canonical units), or null. */
export function validateCustomValue(kind: Pick<CustomMeasurementKind, 'unit' | 'name'>, value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return 'Enter a number.';
  const [lo, hi] = CUSTOM_RANGES[kind.unit];
  if (value < lo || value > hi) return kind.unit === 'length' ? `${kind.name} looks out of range — check the unit.` : kind.unit === 'percent' ? 'Enter 0–100 %.' : 'That number looks out of range.';
  return null;
}
