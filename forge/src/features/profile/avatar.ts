/**
 * Pure helpers for the profile picture (no React, no files), unit tested: initials input,
 * the centre square to crop a photo to, the web size limit, and whether a draft differs from
 * the default (null = initials from the name on the theme accent).
 */
import type { AvatarConfig } from '@/core/types';
import { normalizeFigure } from '@/features/avatar/catalog';

/** Edge of the stored photo in pixels (enough for a 96 pt avatar at 2–3×). */
export const AVATAR_EDGE = 256;
/** Largest data URI kept for a web avatar (characters; about 60 KB). */
export const MAX_AVATAR_DATA_URI = 60_000;

/** Up to two letters or digits, upper-cased, spaces removed ("j l" → "JL", "é" stays). */
export function cleanInitials(input: string): string {
  const chars = [...input.replace(/\s+/g, '')].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  return chars.slice(0, 2).join('').toLocaleUpperCase();
}

/** The largest centred square of a width × height image. */
export function centerSquare(width: number, height: number): { originX: number; originY: number; width: number; height: number } {
  const side = Math.max(1, Math.floor(Math.min(width, height)));
  return { originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side };
}

export const fitsWebLimit = (dataUri: string) => dataUri.length <= MAX_AVATAR_DATA_URI;

/**
 * The value to save: null when it is the default (initials from the name, theme accent, no
 * photo, no custom avatar), so a later name change still updates the initials.
 *
 * A custom avatar (`figure`) is never dropped: it is kept (normalised) whatever kind is shown,
 * so switching to a photo, initials or none and back finds it again. A photo is only kept while
 * it is the kind shown (its file is deleted when it is replaced or removed).
 */
export function normalizeAvatar(a: AvatarConfig | null | undefined): AvatarConfig | null {
  if (!a) return null;
  const figure = a.figure ? normalizeFigure(a.figure) : null;
  const initials = a.initials ? cleanInitials(a.initials) || null : null;
  const color = a.color && a.color !== 'theme' ? a.color : null;
  const keep = figure ? { figure } : {};
  switch (a.kind) {
    case 'photo':
      return a.photoUri ? { kind: 'photo', photoUri: a.photoUri, color: a.color ?? null, initials, ...keep } : normalizeAvatar({ ...a, kind: 'initials', photoUri: null });
    case 'figure':
      return figure ? { kind: 'figure', color, initials, figure } : normalizeAvatar({ ...a, kind: 'initials' });
    case 'none':
      return { kind: 'none', color, initials, ...keep };
    default:
      if (!initials && !color && !figure) return null;
      return { kind: 'initials', initials, color, ...keep };
  }
}

export function sameAvatar(a: AvatarConfig | null | undefined, b: AvatarConfig | null | undefined): boolean {
  return JSON.stringify(normalizeAvatar(a)) === JSON.stringify(normalizeAvatar(b));
}

/** The kind the editor shows for a value (null = initials from the name). */
export function avatarKind(a: AvatarConfig | null | undefined): AvatarConfig['kind'] {
  if (!a) return 'initials';
  if (a.kind === 'photo') return a.photoUri ? 'photo' : 'initials';
  if (a.kind === 'figure') return a.figure ? 'figure' : 'initials';
  return a.kind === 'none' ? 'none' : 'initials';
}
