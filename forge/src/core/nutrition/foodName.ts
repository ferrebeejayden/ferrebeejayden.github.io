/**
 * Reference food names (USDA style) read from general to specific: "Chicken, broiler or fryers,
 * breast, skinless, boneless, meat only, cooked, grilled". Lists show the part that says what the
 * food is ("Chicken, breast") with emphasis and the rest after it, quieter. No word is dropped or
 * changed; at most one classification segment moves behind the part it was hiding.
 */

/** Second segments that describe the state, not the food: the head stays the first segment. */
const STATE = new Set([
  'raw',
  'cooked',
  'canned',
  'frozen',
  'frozen concentrate',
  'dried',
  'dehydrated',
  'baked',
  'cured',
  'prepared',
  'unprepared',
  'mature seeds',
  'immature seeds',
]);

/** Classification segments that hide the cut: "Chicken, broiler or fryers, breast" heads as "Chicken, breast". */
const CLASS = new Set(['broiler or fryers', 'broilers or fryers', 'fresh']);

/** Splits on commas outside parentheses ("Chickpeas (garbanzo beans, bengal gram), canned"). */
function segments(name: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of name) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

export interface FoodNameParts {
  /** What the food is: "Chicken, breast". */
  head: string;
  /** Everything else, in the original order: "meat only, cooked, roasted". Empty when there is nothing more. */
  detail: string;
}

/**
 * Head and detail of a food name. Names with fewer than three segments ("Bananas, raw") stay
 * whole in the head; so does anything that isn't comma-separated.
 */
export function splitFoodName(name: string): FoodNameParts {
  const parts = segments(name);
  if (parts.length < 3) return { head: name.trim(), detail: '' };
  const [first, second, third, ...rest] = parts as [string, string, string, ...string[]];
  const s2 = second.toLowerCase();
  if (STATE.has(s2)) return { head: first, detail: [second, third, ...rest].join(', ') };
  if (CLASS.has(s2) && rest.length > 0 && !STATE.has(third.toLowerCase())) {
    return { head: `${first}, ${third}`, detail: [second, ...rest].join(', ') };
  }
  return { head: `${first}, ${second}`, detail: [third, ...rest].join(', ') };
}
