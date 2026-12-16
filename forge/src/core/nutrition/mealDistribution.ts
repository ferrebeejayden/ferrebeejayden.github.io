/**
 * Meal distribution (NU-15): how calories and protein spread over meal slots, per day on
 * average. Works for a meal plan (planned items) and for logged days (diary entries). Pure.
 */
export interface MealAmount {
  /** Meal slot id (breakfast, lunch, a custom slot id…). */
  meal: string;
  kcal: number;
  protein: number;
}

export interface SlotShare {
  id: string;
  name: string;
  /** Per-day averages. */
  kcal: number;
  protein: number;
  /** Shares of the day's totals, 0–1. */
  kcalShare: number;
  proteinShare: number;
}

export interface MealDistribution {
  slots: SlotShare[];
  /** Per-day averages over `days`. */
  kcal: number;
  protein: number;
  days: number;
}

const fin = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Sums `items` by slot and divides by `days` (days with any food, or the plan's length).
 * Slots come in `order`; meals not in it (removed custom slots) follow by name. Slots with
 * nothing in them are kept when they are in `order`, so an empty breakfast shows as 0.
 */
export function mealDistribution(items: readonly MealAmount[], order: readonly { id: string; name: string }[], days: number): MealDistribution {
  const d = days > 0 ? days : 1;
  const sums = new Map<string, { kcal: number; protein: number }>();
  for (const it of items) {
    const s = sums.get(it.meal) ?? { kcal: 0, protein: 0 };
    s.kcal += fin(it.kcal);
    s.protein += fin(it.protein);
    sums.set(it.meal, s);
  }
  const known = new Set(order.map((o) => o.id));
  const extra = [...sums.keys()].filter((k) => !known.has(k)).sort();
  const rows = [...order, ...extra.map((id) => ({ id, name: id ? id.charAt(0).toUpperCase() + id.slice(1) : 'Other' }))];
  const totalKcal = [...sums.values()].reduce((a, s) => a + s.kcal, 0);
  const totalProtein = [...sums.values()].reduce((a, s) => a + s.protein, 0);
  const slots = rows.map((r) => {
    const s = sums.get(r.id) ?? { kcal: 0, protein: 0 };
    return {
      id: r.id,
      name: r.name,
      kcal: Math.round((s.kcal / d) * 10) / 10,
      protein: Math.round((s.protein / d) * 10) / 10,
      kcalShare: totalKcal > 0 ? s.kcal / totalKcal : 0,
      proteinShare: totalProtein > 0 ? s.protein / totalProtein : 0,
    };
  });
  return { slots, kcal: Math.round((totalKcal / d) * 10) / 10, protein: Math.round((totalProtein / d) * 10) / 10, days: d };
}

/** The slot with the largest share of protein, and whether one slot carries more than half. */
export function proteinSkew(dist: MealDistribution): { id: string; share: number } | null {
  const top = [...dist.slots].sort((a, b) => b.proteinShare - a.proteinShare)[0];
  return top && top.proteinShare > 0.5 ? { id: top.id, share: top.proteinShare } : null;
}
