/**
 * Cross-screen "pick a food" bridge. An editor (recipe, meal plan) registers a handler and
 * opens search in pick mode; the food detail screen completes the pick with the chosen
 * amount and dismisses back to the editor.
 */
export interface PickedFood {
  foodId: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
}

type Handler = (p: PickedFood) => void;

let current: Handler | null = null;

export function beginPick(handler: Handler): void {
  current = handler;
}

/** Delivers the pick. Returns false when no editor is waiting (e.g. after a reload). */
export function completePick(p: PickedFood): boolean {
  const h = current;
  current = null;
  if (!h) return false;
  h(p);
  return true;
}

export function cancelPick(): void {
  current = null;
}

export const hasPendingPick = () => current != null;
