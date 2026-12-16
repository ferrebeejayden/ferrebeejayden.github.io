import { describe, expect, it } from 'vitest';

import { splitFoodName } from '@/core/nutrition/foodName';
import { decodeReferenceFoods } from '@/data/foods';

describe('splitFoodName', () => {
  it('heads with what the food is and keeps the rest in order', () => {
    expect(splitFoodName('Chicken, breast, meat only, cooked, roasted')).toEqual({ head: 'Chicken, breast', detail: 'meat only, cooked, roasted' });
    expect(splitFoodName('Beef, ground, 80% lean meat / 20% fat, raw')).toEqual({ head: 'Beef, ground', detail: '80% lean meat / 20% fat, raw' });
    expect(splitFoodName('Yogurt, Greek, plain, nonfat')).toEqual({ head: 'Yogurt, Greek', detail: 'plain, nonfat' });
  });

  it('moves a classification segment behind the cut it hides, without dropping it', () => {
    expect(splitFoodName('Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, grilled')).toEqual({
      head: 'Chicken, breast',
      detail: 'broiler or fryers, skinless, boneless, meat only, cooked, grilled',
    });
    expect(splitFoodName('Pork, fresh, loin, tenderloin, separable lean only, cooked, roasted')).toEqual({
      head: 'Pork, loin',
      detail: 'fresh, tenderloin, separable lean only, cooked, roasted',
    });
  });

  it('keeps a state second segment out of the head', () => {
    expect(splitFoodName('Spinach, frozen, chopped or leaf, cooked, boiled')).toEqual({ head: 'Spinach', detail: 'frozen, chopped or leaf, cooked, boiled' });
  });

  it('leaves short names whole and respects commas inside parentheses', () => {
    expect(splitFoodName('Bananas, raw')).toEqual({ head: 'Bananas, raw', detail: '' });
    expect(splitFoodName('Oats')).toEqual({ head: 'Oats', detail: '' });
    expect(splitFoodName('Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained')).toEqual({
      head: 'Chickpeas (garbanzo beans, bengal gram)',
      detail: 'mature seeds, canned, drained',
    });
  });

  it('never loses or adds a word for any bundled reference food', async () => {
    const json = (await import('../assets/data/foods.json')).default;
    const foods = decodeReferenceFoods(json as never);
    const words = (s: string) => s.split(/[\s,]+/).filter(Boolean).sort().join(' ');
    for (const f of foods) {
      const { head, detail } = splitFoodName(f.name);
      expect(head.length).toBeGreaterThan(0);
      expect(words(`${head}, ${detail}`)).toBe(words(f.name));
    }
  });
});
