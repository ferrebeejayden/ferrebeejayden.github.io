/**
 * The custom avatar ("figure"): an original, locally drawn character the user builds from parts.
 * Stored inside `profile.avatar_json` (AvatarConfig.figure), so it syncs and is backed up with
 * the profile. Every value is an option id from the part catalogues (src/features/avatar),
 * which also define the defaults and how unknown ids from a newer version are handled
 * (normalizeFigure in src/features/avatar/catalog.ts; docs/15-AVATAR.md).
 * Pure types.
 */
export interface AvatarFigure {
  /** Format version of this object. */
  v: 1;
  skinTone: string;
  faceShape: string;
  eyes: string;
  eyeColor: string;
  brows: string;
  mouth: string;
  hair: string;
  hairColor: string;
  facialHair: string;
  /** Body proportions. */
  build: string;
  /** 0 (shorter) … 1 (taller), drawn proportionally. */
  height: number;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  shoes: string;
  shoesColor: string;
  /** Glasses, cap, headband, earbuds, watch… (option ids, drawn in catalogue order). */
  accessories: string[];
  pose: string;
  /** Backdrop behind the figure in round avatars. */
  background: string;
  /** Colour of a head covering (hijab, turban), from the clothing palette. Added in 1.4; optional. */
  coverColor?: string;
  /** Colour of caps, headbands, sweatbands, belts and similar extras. Added in 1.4; optional. */
  accentColor?: string;
}
