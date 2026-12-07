/**
 * Session rating. Stored as before in `workout_sessions.rating` (an integer 1–5; earlier
 * versions showed the same five steps as faces), so every rating ever saved keeps its meaning.
 */
export const RATING_LABELS = ['Very poor', 'Poor', 'Average', 'Good', 'Excellent'] as const;
export type RatingLabel = (typeof RATING_LABELS)[number];
export type Rating = 1 | 2 | 3 | 4 | 5;

export const RATINGS: readonly Rating[] = [1, 2, 3, 4, 5];

/** A stored value as a 1–5 rating, or null when unset or not a valid rating. */
export function normalizeRating(v: unknown): Rating | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 5 ? (r as Rating) : null;
}

/** "Good" for 4; null when there is no valid rating. */
export function ratingLabel(v: unknown): RatingLabel | null {
  const r = normalizeRating(v);
  return r == null ? null : RATING_LABELS[r - 1];
}

/** Screen-reader text, e.g. "Good, 4 of 5". */
export const ratingA11y = (r: Rating) => `${RATING_LABELS[r - 1]}, ${r} of 5`;
