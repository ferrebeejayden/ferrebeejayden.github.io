/**
 * Option catalogues for the custom avatar (AvatarFigure, src/core/avatar/figure.ts). Each
 * option has a stable id (stored in profile.avatar_json, so never rename one), a plain label
 * for the builder and screen readers, and the few numbers the renderer needs. The drawing for
 * each id lives in render.ts (typed against these ids, so a missing drawing is a type error).
 *
 * Rules:
 * - Ids are append-only. Removing or renaming one would make saved avatars fall back to the
 *   default for that part (normalizeFigure), which is safe but loses the user's choice.
 * - Every list's first entry is not necessarily its default; DEFAULT_FIGURE names them.
 * - All art is original and drawn in code; nothing here refers to brands or real people.
 */
import type { AvatarFigure } from '@/core/avatar/figure';

export interface Option<Id extends string = string> {
  id: Id;
  label: string;
}

export interface ColorOption<Id extends string = string> extends Option<Id> {
  hex: string;
}

// ───────────── Face ─────────────

export const SKIN_TONES = [
  { id: 'very_light', label: 'Very light', hex: '#FBE4D6' },
  { id: 'light', label: 'Light', hex: '#F6D3BC' },
  { id: 'light_warm', label: 'Light warm', hex: '#F0C3A0' },
  { id: 'light_neutral', label: 'Light neutral', hex: '#E9BE9F' },
  { id: 'light_medium', label: 'Light medium', hex: '#DFAA82' },
  { id: 'medium_warm', label: 'Medium warm', hex: '#D29A6B' },
  { id: 'medium_olive', label: 'Medium olive', hex: '#C29263' },
  { id: 'medium', label: 'Medium', hex: '#B3794D' },
  { id: 'medium_deep', label: 'Medium deep', hex: '#996340' },
  { id: 'deep_warm', label: 'Deep warm', hex: '#7E4D2F' },
  { id: 'deep', label: 'Deep', hex: '#643B24' },
  { id: 'very_deep', label: 'Very deep', hex: '#4A2A1A' },
] as const satisfies readonly ColorOption[];

export const FACE_SHAPES = [
  { id: 'oval', label: 'Oval' },
  { id: 'round', label: 'Round' },
  { id: 'square', label: 'Square' },
  { id: 'heart', label: 'Heart' },
  { id: 'long', label: 'Long' },
  { id: 'diamond', label: 'Diamond' },
] as const satisfies readonly Option[];

export const EYES = [
  { id: 'round', label: 'Round' },
  { id: 'almond', label: 'Almond' },
  { id: 'wide', label: 'Wide' },
  { id: 'monolid', label: 'Monolid' },
  { id: 'hooded', label: 'Hooded' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'lashes', label: 'Lashes' },
  { id: 'happy', label: 'Smiling' },
] as const satisfies readonly Option[];

export const EYE_COLORS = [
  { id: 'dark_brown', label: 'Dark brown', hex: '#3A2216' },
  { id: 'brown', label: 'Brown', hex: '#6A4024' },
  { id: 'hazel', label: 'Hazel', hex: '#86683A' },
  { id: 'amber', label: 'Amber', hex: '#A8742A' },
  { id: 'green', label: 'Green', hex: '#4D7A4B' },
  { id: 'blue', label: 'Blue', hex: '#4677B5' },
  { id: 'grey', label: 'Grey', hex: '#788893' },
  { id: 'black', label: 'Black', hex: '#1B1615' },
] as const satisfies readonly ColorOption[];

export const BROWS = [
  { id: 'natural', label: 'Natural' },
  { id: 'straight', label: 'Straight' },
  { id: 'arched', label: 'Arched' },
  { id: 'thick', label: 'Thick' },
  { id: 'thin', label: 'Thin' },
  { id: 'focused', label: 'Focused' },
] as const satisfies readonly Option[];

export const MOUTHS = [
  { id: 'smile', label: 'Smile' },
  { id: 'grin', label: 'Big smile' },
  { id: 'laugh', label: 'Laugh' },
  { id: 'smirk', label: 'Smirk' },
  { id: 'calm', label: 'Calm' },
  { id: 'focused', label: 'Focused' },
  { id: 'surprised', label: 'Surprised' },
] as const satisfies readonly Option[];

// ───────────── Hair ─────────────

export interface HairOption extends Option {
  /** Covers the head (hijab, turban): hair colour, hats and facial hair rules differ. */
  covering?: boolean;
  /** How far above the crown the style reaches (for hats and framing), in figure units. */
  lift: number;
}

export const HAIR_STYLES = [
  { id: 'bald', label: 'Bald', lift: 0 },
  { id: 'buzz', label: 'Buzz cut', lift: 1 },
  { id: 'crew', label: 'Short crop', lift: 4 },
  { id: 'side_part', label: 'Side part', lift: 6 },
  { id: 'quiff', label: 'Quiff', lift: 12 },
  { id: 'curly_short', label: 'Short curls', lift: 8 },
  { id: 'coily_short', label: 'Short coils', lift: 7 },
  { id: 'afro', label: 'Afro', lift: 26 },
  { id: 'pixie', label: 'Pixie', lift: 5 },
  { id: 'bob', label: 'Bob', lift: 5 },
  { id: 'long_straight', label: 'Long straight', lift: 5 },
  { id: 'long_wavy', label: 'Long waves', lift: 6 },
  { id: 'long_curly', label: 'Long curls', lift: 10 },
  { id: 'ponytail', label: 'Ponytail', lift: 5 },
  { id: 'bun', label: 'Top bun', lift: 36 },
  { id: 'space_buns', label: 'Space buns', lift: 18 },
  { id: 'braids', label: 'Box braids', lift: 6 },
  { id: 'cornrows', label: 'Cornrows', lift: 2 },
  { id: 'locs', label: 'Locs', lift: 8 },
  { id: 'hijab', label: 'Hijab', lift: 6, covering: true },
  { id: 'turban', label: 'Turban', lift: 12, covering: true },
] as const satisfies readonly HairOption[];

export const HAIR_COLORS = [
  { id: 'black', label: 'Black', hex: '#1F1A19' },
  { id: 'dark_brown', label: 'Dark brown', hex: '#3A281E' },
  { id: 'brown', label: 'Brown', hex: '#5B3C27' },
  { id: 'light_brown', label: 'Light brown', hex: '#8A5D3B' },
  { id: 'auburn', label: 'Auburn', hex: '#8C3A22' },
  { id: 'copper', label: 'Copper', hex: '#BC5F2C' },
  { id: 'strawberry', label: 'Strawberry blonde', hex: '#D49461' },
  { id: 'blonde', label: 'Blonde', hex: '#DDB46A' },
  { id: 'platinum', label: 'Platinum', hex: '#EADDBE' },
  { id: 'grey', label: 'Grey', hex: '#9A9896' },
  { id: 'white', label: 'White', hex: '#E7E4E0' },
  { id: 'blue', label: 'Blue', hex: '#3F6CD2' },
  { id: 'teal', label: 'Teal', hex: '#2C9C8C' },
  { id: 'pink', label: 'Pink', hex: '#DE6AA2' },
  { id: 'purple', label: 'Purple', hex: '#7B55C6' },
  { id: 'red', label: 'Red', hex: '#BE2F3A' },
] as const satisfies readonly ColorOption[];

export const FACIAL_HAIR = [
  { id: 'none', label: 'None' },
  { id: 'stubble', label: 'Stubble' },
  { id: 'moustache', label: 'Moustache' },
  { id: 'goatee', label: 'Goatee' },
  { id: 'short_beard', label: 'Short beard' },
  { id: 'full_beard', label: 'Full beard' },
  { id: 'chin_strap', label: 'Chin strap' },
] as const satisfies readonly Option[];

// ───────────── Body ─────────────

/** Half-widths and limb radii in figure units (head is about 68 wide). */
export interface BuildOption extends Option {
  shoulder: number;
  chest: number;
  waist: number;
  hip: number;
  neck: number;
  upperArm: number;
  forearm: number;
  thigh: number;
  calf: number;
  /** 0–1: rounder chest line (curvy). */
  bust: number;
  /** 0–1: rounder middle (larger). */
  belly: number;
}

export const BUILDS = [
  { id: 'slim', label: 'Slim', shoulder: 33, chest: 29, waist: 24, hip: 27, neck: 7.5, upperArm: 6.6, forearm: 5.6, thigh: 10.5, calf: 8, bust: 0, belly: 0 },
  { id: 'average', label: 'Average', shoulder: 37, chest: 33, waist: 29, hip: 30, neck: 8.5, upperArm: 7.8, forearm: 6.6, thigh: 12, calf: 9, bust: 0, belly: 0 },
  { id: 'athletic', label: 'Athletic', shoulder: 42, chest: 38, waist: 29, hip: 30, neck: 9.5, upperArm: 9.6, forearm: 7.8, thigh: 13.5, calf: 10, bust: 0, belly: 0 },
  { id: 'broad', label: 'Broad', shoulder: 46, chest: 43, waist: 37, hip: 35, neck: 11, upperArm: 11, forearm: 8.8, thigh: 15, calf: 11, bust: 0, belly: 0.2 },
  { id: 'curvy', label: 'Curvy', shoulder: 35, chest: 34, waist: 26, hip: 38, neck: 8, upperArm: 7.8, forearm: 6.5, thigh: 14.5, calf: 9.8, bust: 1, belly: 0 },
  { id: 'larger', label: 'Larger', shoulder: 43, chest: 43, waist: 44, hip: 44, neck: 10.5, upperArm: 11.5, forearm: 9.2, thigh: 16.5, calf: 12, bust: 0.4, belly: 1 },
] as const satisfies readonly BuildOption[];

/** Height steps offered in the builder (AvatarFigure.height is 0–1). */
export const HEIGHTS = [
  { value: 0, label: 'Shorter' },
  { value: 0.25, label: 'Short' },
  { value: 0.5, label: 'Average' },
  { value: 0.75, label: 'Tall' },
  { value: 1, label: 'Taller' },
] as const;

// ───────────── Clothes ─────────────

export type Sleeve = 'none' | 'cap' | 'short' | 'long';

export interface TopOption extends Option {
  sleeve: Sleeve;
  /** Where the hem sits: at the hips, or short (sports bra, crop top). */
  length: 'full' | 'crop' | 'bra';
  /** Gym kit (badged in the builder). */
  gym?: boolean;
}

export const TOPS = [
  { id: 'tee', label: 'T-shirt', sleeve: 'short', length: 'full', gym: true },
  { id: 'vneck', label: 'V-neck', sleeve: 'short', length: 'full' },
  { id: 'tank', label: 'Tank top', sleeve: 'none', length: 'full', gym: true },
  { id: 'stringer', label: 'Stringer', sleeve: 'none', length: 'full', gym: true },
  { id: 'sports_bra', label: 'Sports bra', sleeve: 'none', length: 'bra', gym: true },
  { id: 'crop_top', label: 'Crop top', sleeve: 'cap', length: 'crop', gym: true },
  { id: 'long_sleeve', label: 'Long sleeve', sleeve: 'long', length: 'full', gym: true },
  { id: 'compression', label: 'Compression top', sleeve: 'long', length: 'full', gym: true },
  { id: 'hoodie', label: 'Hoodie', sleeve: 'long', length: 'full' },
  { id: 'zip_jacket', label: 'Track jacket', sleeve: 'long', length: 'full', gym: true },
  { id: 'jersey', label: 'Jersey', sleeve: 'none', length: 'full', gym: true },
  { id: 'polo', label: 'Polo', sleeve: 'short', length: 'full' },
] as const satisfies readonly TopOption[];

export interface BottomOption extends Option {
  /** 0 = at the hips … 1 = to the ankle (where the leg is covered to). */
  cover: number;
  /** Extra width over the leg (0 = skin-tight). */
  ease: number;
  gym?: boolean;
}

export const BOTTOMS = [
  { id: 'shorts', label: 'Gym shorts', cover: 0.42, ease: 4.5, gym: true },
  { id: 'running_shorts', label: 'Running shorts', cover: 0.26, ease: 4, gym: true },
  { id: 'bike_shorts', label: 'Bike shorts', cover: 0.5, ease: 0.8, gym: true },
  { id: 'leggings', label: 'Leggings', cover: 1, ease: 0.8, gym: true },
  { id: 'joggers', label: 'Joggers', cover: 1, ease: 3.6, gym: true },
  { id: 'track_pants', label: 'Track pants', cover: 1, ease: 3, gym: true },
  { id: 'jeans', label: 'Jeans', cover: 1, ease: 2.6 },
  { id: 'skirt', label: 'Sports skirt', cover: 0.36, ease: 0, gym: true },
] as const satisfies readonly BottomOption[];

export const SHOES = [
  { id: 'trainers', label: 'Trainers' },
  { id: 'runners', label: 'Running shoes' },
  { id: 'high_tops', label: 'High-tops' },
  { id: 'lifters', label: 'Lifting shoes' },
  { id: 'slides', label: 'Slides' },
  { id: 'boots', label: 'Boots' },
] as const satisfies readonly Option[];

/** Colours offered for clothes, shoes, head coverings and accessories. */
export const CLOTHING_COLORS = [
  { id: 'black', label: 'Black', hex: '#2A2B30' },
  { id: 'charcoal', label: 'Charcoal', hex: '#4A4D55' },
  { id: 'grey', label: 'Grey', hex: '#959CA6' },
  { id: 'white', label: 'White', hex: '#F1F2F4' },
  { id: 'navy', label: 'Navy', hex: '#24345E' },
  { id: 'royal', label: 'Royal blue', hex: '#3060D0' },
  { id: 'sky', label: 'Sky blue', hex: '#6AA8E6' },
  { id: 'teal', label: 'Teal', hex: '#1F9A89' },
  { id: 'forest', label: 'Forest green', hex: '#2F6A47' },
  { id: 'lime', label: 'Lime', hex: '#A4D44C' },
  { id: 'yellow', label: 'Yellow', hex: '#F1C13C' },
  { id: 'orange', label: 'Orange', hex: '#EC7A31' },
  { id: 'red', label: 'Red', hex: '#D33C3E' },
  { id: 'maroon', label: 'Maroon', hex: '#7B2433' },
  { id: 'pink', label: 'Pink', hex: '#E67CA8' },
  { id: 'lilac', label: 'Lilac', hex: '#B49BE4' },
  { id: 'purple', label: 'Purple', hex: '#7754C6' },
  { id: 'khaki', label: 'Khaki', hex: '#C2A878' },
  { id: 'denim', label: 'Denim', hex: '#41608F' },
] as const satisfies readonly ColorOption[];

// ───────────── Extras ─────────────

export interface AccessoryOption extends Option {
  /** Only one accessory per group is worn (picking another replaces it). */
  group: 'eyewear' | 'hat' | 'ears' | 'earrings' | 'neck' | 'wrist' | 'waist' | 'shoulder';
  /** Where the builder thumbnail looks. */
  focus: 'head' | 'torso' | 'waist';
  /** Coloured with the accessories colour. */
  tinted?: boolean;
}

export const ACCESSORIES = [
  { id: 'glasses', label: 'Round glasses', group: 'eyewear', focus: 'head' },
  { id: 'glasses_square', label: 'Square glasses', group: 'eyewear', focus: 'head' },
  { id: 'sunglasses', label: 'Sunglasses', group: 'eyewear', focus: 'head' },
  { id: 'cap', label: 'Cap', group: 'hat', focus: 'head', tinted: true },
  { id: 'cap_back', label: 'Cap, backwards', group: 'hat', focus: 'head', tinted: true },
  { id: 'beanie', label: 'Beanie', group: 'hat', focus: 'head', tinted: true },
  { id: 'headband', label: 'Headband', group: 'hat', focus: 'head', tinted: true },
  { id: 'headphones', label: 'Headphones', group: 'ears', focus: 'head', tinted: true },
  { id: 'earbuds', label: 'Earbuds', group: 'ears', focus: 'head' },
  { id: 'earrings', label: 'Earrings', group: 'earrings', focus: 'head' },
  { id: 'necklace', label: 'Necklace', group: 'neck', focus: 'torso' },
  { id: 'watch', label: 'Watch', group: 'wrist', focus: 'torso' },
  { id: 'fitness_band', label: 'Fitness band', group: 'wrist', focus: 'torso', tinted: true },
  { id: 'wristbands', label: 'Sweatbands', group: 'wrist', focus: 'torso', tinted: true },
  { id: 'lifting_belt', label: 'Lifting belt', group: 'waist', focus: 'waist', tinted: true },
  { id: 'towel', label: 'Gym towel', group: 'shoulder', focus: 'torso', tinted: true },
] as const satisfies readonly AccessoryOption[];

export const POSES = [
  { id: 'standing', label: 'Standing' },
  { id: 'flex', label: 'Flexing' },
  { id: 'arms_crossed', label: 'Arms crossed' },
  { id: 'wave', label: 'Waving' },
  { id: 'thumbs_up', label: 'Thumbs up' },
  { id: 'hands_on_hips', label: 'Hands on hips' },
] as const satisfies readonly Option[];

export interface BackgroundOption extends Option {
  /** Main colour; null = none (the screen or avatar colour shows through). */
  hex: string | null;
  /** Second colour for the simple scenes. */
  hex2?: string;
  scene?: 'gym' | 'sunrise' | 'dots';
}

export const BACKGROUNDS = [
  { id: 'none', label: 'None', hex: null },
  { id: 'sky', label: 'Sky', hex: '#BFDDF5' },
  { id: 'mint', label: 'Mint', hex: '#BCE8D6' },
  { id: 'peach', label: 'Peach', hex: '#F8D2BC' },
  { id: 'lilac', label: 'Lilac', hex: '#DCCFF5' },
  { id: 'lemon', label: 'Lemon', hex: '#F6E8A8' },
  { id: 'slate', label: 'Slate', hex: '#3A4352' },
  { id: 'night', label: 'Night', hex: '#1E2440', hex2: '#2E3760', scene: 'dots' },
  { id: 'gym', label: 'Gym', hex: '#D9DEE6', hex2: '#8A93A3', scene: 'gym' },
  { id: 'sunrise', label: 'Sunrise', hex: '#FBD9B0', hex2: '#F39A6B', scene: 'sunrise' },
] as const satisfies readonly BackgroundOption[];

// ───────────── Ids, defaults, normalising ─────────────

type Ids<T extends readonly { id: string }[]> = T[number]['id'];
export type SkinToneId = Ids<typeof SKIN_TONES>;
export type FaceShapeId = Ids<typeof FACE_SHAPES>;
export type EyesId = Ids<typeof EYES>;
export type EyeColorId = Ids<typeof EYE_COLORS>;
export type BrowsId = Ids<typeof BROWS>;
export type MouthId = Ids<typeof MOUTHS>;
export type HairId = Ids<typeof HAIR_STYLES>;
export type HairColorId = Ids<typeof HAIR_COLORS>;
export type FacialHairId = Ids<typeof FACIAL_HAIR>;
export type BuildId = Ids<typeof BUILDS>;
export type TopId = Ids<typeof TOPS>;
export type BottomId = Ids<typeof BOTTOMS>;
export type ShoesId = Ids<typeof SHOES>;
export type ClothingColorId = Ids<typeof CLOTHING_COLORS>;
export type AccessoryId = Ids<typeof ACCESSORIES>;
export type PoseId = Ids<typeof POSES>;
export type BackgroundId = Ids<typeof BACKGROUNDS>;

/**
 * Which catalogue each AvatarFigure field takes its ids from (the colour fields share the
 * clothing palette). Used by normalizeFigure and the integrity tests.
 */
export const FIELD_CATALOGS = {
  skinTone: SKIN_TONES,
  faceShape: FACE_SHAPES,
  eyes: EYES,
  eyeColor: EYE_COLORS,
  brows: BROWS,
  mouth: MOUTHS,
  hair: HAIR_STYLES,
  hairColor: HAIR_COLORS,
  facialHair: FACIAL_HAIR,
  build: BUILDS,
  top: TOPS,
  topColor: CLOTHING_COLORS,
  bottom: BOTTOMS,
  bottomColor: CLOTHING_COLORS,
  shoes: SHOES,
  shoesColor: CLOTHING_COLORS,
  pose: POSES,
  background: BACKGROUNDS,
  coverColor: CLOTHING_COLORS,
  accentColor: CLOTHING_COLORS,
} as const satisfies Record<string, readonly { id: string }[]>;

export type FigureIdField = keyof typeof FIELD_CATALOGS;

/** A friendly starting point: not meant to look like anyone in particular. */
export const DEFAULT_FIGURE: Readonly<AvatarFigure> = Object.freeze({
  v: 1,
  skinTone: 'medium_warm',
  faceShape: 'oval',
  eyes: 'round',
  eyeColor: 'brown',
  brows: 'natural',
  mouth: 'smile',
  hair: 'crew',
  hairColor: 'dark_brown',
  facialHair: 'none',
  build: 'average',
  height: 0.5,
  top: 'tee',
  topColor: 'royal',
  bottom: 'shorts',
  bottomColor: 'charcoal',
  shoes: 'trainers',
  shoesColor: 'white',
  accessories: [],
  pose: 'standing',
  background: 'sky',
  coverColor: 'navy',
  accentColor: 'red',
} satisfies AvatarFigure);

const byId = new Map<readonly { id: string }[], Map<string, { id: string }>>();
function index<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  let m = byId.get(list) as Map<string, T> | undefined;
  if (!m) {
    m = new Map(list.map((o) => [o.id, o]));
    byId.set(list, m);
  }
  return m;
}

/** The option for an id, or undefined when this version doesn't know it. */
export function findOption<T extends { id: string }>(list: readonly T[], id: string | null | undefined): T | undefined {
  return id == null ? undefined : index(list).get(id);
}

/** The option for an id, falling back to the default option of that list. */
export function optionOr<T extends { id: string }>(list: readonly T[], id: string | null | undefined, fallback: string): T {
  return findOption(list, id) ?? findOption(list, fallback) ?? list[0];
}

export const accessoryGroup = (id: string) => findOption(ACCESSORIES, id)?.group;

/**
 * Accessories as stored: known ids only, no duplicates, one per group (the first listed wins),
 * in catalogue order so the drawing order is stable.
 */
export function cleanAccessories(ids: unknown): AccessoryId[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const groups = new Set<string>();
  const out: AccessoryId[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string' || seen.has(raw)) continue;
    const opt = findOption(ACCESSORIES, raw);
    if (!opt || groups.has(opt.group)) continue;
    seen.add(raw);
    groups.add(opt.group);
    out.push(opt.id);
  }
  const order = new Map(ACCESSORIES.map((a, i) => [a.id as string, i]));
  return out.sort((a, b) => order.get(a)! - order.get(b)!);
}

/** Toggles an accessory: adding one replaces any other in its group. */
export function toggleAccessory(current: readonly string[], id: AccessoryId): AccessoryId[] {
  const list = cleanAccessories(current);
  if (list.includes(id)) return list.filter((a) => a !== id);
  const group = accessoryGroup(id);
  return cleanAccessories([id, ...list.filter((a) => accessoryGroup(a) !== group)]);
}

/**
 * A complete, valid figure from anything (a saved value, a newer version's value, a partial
 * draft). Unknown ids fall back to the default for that part; nothing throws.
 */
export function normalizeFigure(raw: unknown): AvatarFigure {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { v: 1 };
  for (const key of Object.keys(FIELD_CATALOGS) as FigureIdField[]) {
    const v = src[key];
    out[key] = typeof v === 'string' && findOption(FIELD_CATALOGS[key] as readonly { id: string }[], v) ? v : DEFAULT_FIGURE[key];
  }
  const h = typeof src.height === 'number' ? src.height : Number.NaN;
  out.height = Number.isFinite(h) ? Math.round(Math.max(0, Math.min(1, h)) * 100) / 100 : DEFAULT_FIGURE.height;
  out.accessories = cleanAccessories(src.accessories);
  return out as unknown as AvatarFigure;
}

export const sameFigure = (a: AvatarFigure | null | undefined, b: AvatarFigure | null | undefined) => JSON.stringify(a ? normalizeFigure(a) : null) === JSON.stringify(b ? normalizeFigure(b) : null);

export const isCovering = (hair: string) => !!(findOption(HAIR_STYLES, hair) as HairOption | undefined)?.covering;

/** Hex for a colour option id (clothing palette), falling back to the given default id. */
export const clothingHex = (id: string | undefined, fallback: ClothingColorId) => optionOr(CLOTHING_COLORS, id, fallback).hex;

/** Plain description of a figure for screen readers ("Custom avatar: short crop, dark brown hair, …"). */
export function describeFigure(f: AvatarFigure): string {
  const n = normalizeFigure(f);
  const hair = optionOr(HAIR_STYLES, n.hair, DEFAULT_FIGURE.hair) as HairOption;
  const parts = [
    hair.covering ? `${optionOr(CLOTHING_COLORS, n.coverColor, 'navy').label.toLowerCase()} ${hair.label.toLowerCase()}` : `${hair.id === 'bald' ? 'bald' : `${optionOr(HAIR_COLORS, n.hairColor, 'dark_brown').label.toLowerCase()} ${hair.label.toLowerCase()}`}`,
    `${optionOr(SKIN_TONES, n.skinTone, 'medium_warm').label.toLowerCase()} skin`,
    `${optionOr(CLOTHING_COLORS, n.topColor, 'royal').label.toLowerCase()} ${optionOr(TOPS, n.top, 'tee').label.toLowerCase()}`,
    optionOr(POSES, n.pose, 'standing').label.toLowerCase(),
  ];
  return `Custom avatar: ${parts.join(', ')}`;
}

/**
 * A random, friendly-looking figure (the builder's Randomise button): mostly natural hair
 * colours, cheerful expressions, at most two extras and never a hat over a head covering.
 */
export function randomFigure(rand: () => number = Math.random): AvatarFigure {
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const ids = (list: readonly { id: string }[]) => list.map((o) => o.id);
  const natural = ['black', 'dark_brown', 'brown', 'light_brown', 'auburn', 'copper', 'strawberry', 'blonde', 'platinum', 'grey'];
  const hair = pick(ids(HAIR_STYLES));
  const covering = isCovering(hair);
  const extras = ids(ACCESSORIES).filter((a) => !(covering && accessoryGroup(a) === 'hat'));
  const accessories: string[] = [];
  for (let i = 0, n = Math.floor(rand() * 3); i < n; i++) accessories.push(pick(extras));
  const clothing = ids(CLOTHING_COLORS);
  return normalizeFigure({
    v: 1,
    skinTone: pick(ids(SKIN_TONES)),
    faceShape: pick(ids(FACE_SHAPES)),
    eyes: pick(ids(EYES)),
    eyeColor: pick(ids(EYE_COLORS)),
    brows: pick(ids(BROWS)),
    mouth: pick(['smile', 'grin', 'laugh', 'smile', 'calm', 'smirk']),
    hair,
    hairColor: rand() < 0.85 ? pick(natural) : pick(ids(HAIR_COLORS)),
    facialHair: rand() < 0.6 ? 'none' : pick(ids(FACIAL_HAIR)),
    build: pick(ids(BUILDS)),
    height: pick(HEIGHTS.map((h) => h.value)),
    top: pick(ids(TOPS)),
    topColor: pick(clothing),
    bottom: pick(ids(BOTTOMS)),
    bottomColor: pick(['black', 'charcoal', 'grey', 'navy', 'denim', 'khaki', ...clothing]),
    shoes: pick(ids(SHOES)),
    shoesColor: pick(['white', 'black', 'grey', ...clothing]),
    accessories: cleanAccessories(accessories),
    pose: pick(ids(POSES)),
    background: pick(ids(BACKGROUNDS).filter((b) => b !== 'none')),
    coverColor: pick(clothing),
    accentColor: pick(clothing),
  });
}
