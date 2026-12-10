import { describe, expect, it } from 'vitest';

import { getSlot, pickForSlot, SLOT_IDS, SLOTS, slotForExercise } from '@/core/training/slots';
import { exerciseLibrary } from '@/data/exercises/library';

const lib = exerciseLibrary();
const byId = new Map(lib.map((e) => [e.id, e]));
const eqOf = (id: string) => byId.get(id)?.equipment ?? null;

describe('movement slots', () => {
  it('recommend only canonical library exercises, without duplicates', () => {
    const missing: string[] = [];
    for (const id of SLOT_IDS) {
      const rec = SLOTS[id].recommended as readonly string[];
      expect(new Set(rec).size, `${id} has duplicate recommendations`).toBe(rec.length);
      for (const x of rec) if (!byId.has(x)) missing.push(`${id}: ${x}`);
    }
    expect(missing).toEqual([]);
  });

  it('recommended exercises train the slot (pattern or primary muscle matches)', () => {
    const off: string[] = [];
    for (const id of SLOT_IDS) {
      const slot = SLOTS[id];
      for (const x of slot.recommended as readonly string[]) {
        const e = byId.get(x)!;
        const ok = (slot.patterns as readonly string[]).includes(e.pattern) || slot.primary.some((m) => (e.primary as readonly string[]).includes(m));
        if (!ok) off.push(`${id}: ${x} (${e.pattern})`);
      }
    }
    expect(off).toEqual([]);
  });

  it('has sensible prescriptions', () => {
    for (const id of SLOT_IDS) {
      const s = SLOTS[id];
      expect(s.repMin).toBeLessThanOrEqual(s.repMax);
      expect(s.sets).toBeGreaterThanOrEqual(1);
      // Mobility drills and stretches flow from one to the next; everything else rests at least 45 s.
      expect(s.restSec).toBeGreaterThanOrEqual(s.group === 'Mobility' ? 15 : 45);
      if (s.compound) expect(s.restSec).toBeGreaterThanOrEqual(120);
    }
  });

  it('orders picks by equipment focus and respects available equipment', () => {
    const slot = SLOTS.upper_chest_press;
    const machines = pickForSlot(slot, eqOf, { focus: 'machines' });
    expect(['machine_selectorized', 'machine_plate', 'hammer_strength', 'mts']).toContain(eqOf(machines[0]!));
    const free = pickForSlot(slot, eqOf, { focus: 'free_weights' });
    expect(['barbell', 'dumbbell']).toContain(eqOf(free[0]!));
    const home = pickForSlot(slot, eqOf, { focus: 'home_dumbbell' });
    expect(home.every((x) => ['dumbbell', 'bodyweight', 'band', 'kettlebell'].includes(eqOf(x)!))).toBe(true);
    const onlyDb = pickForSlot(SLOTS.chest_press, eqOf, { available: new Set(['dumbbell']) });
    expect(onlyDb.every((x) => ['dumbbell', 'bodyweight'].includes(eqOf(x)!))).toBe(true);
    expect(pickForSlot(slot, eqOf, { exclude: new Set(['incline-press-dumbbell']) })).not.toContain('incline-press-dumbbell');
  });

  it('maps exercises back to their slot', () => {
    expect(slotForExercise(byId.get('lateral-raise-dumbbell')!)).toBe('side_delts');
    expect(slotForExercise(byId.get('incline-press-mts')!)).toBe('upper_chest_press');
    expect(slotForExercise(byId.get('leg-curl-seated')!)).toBe('hamstring_curl');
    expect(getSlot('nope')).toBeNull();
    expect(getSlot('triceps')?.label).toBe('Triceps');
  });
});
