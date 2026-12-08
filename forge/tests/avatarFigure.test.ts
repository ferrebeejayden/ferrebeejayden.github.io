/**
 * Custom avatar (1.4): catalogue integrity, the figure drawing for every option, fallbacks for
 * unknown values, and the saved value surviving the database and a backup.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import type { AvatarFigure } from '@/core/avatar/figure';
import type { AvatarConfig } from '@/core/types';
import { exportBackup, parseBackup, restoreBackup, deleteAllData } from '@/db/repos/backup';
import { getProfile, updateProfile } from '@/db/repos/settings';
import {
  ACCESSORIES,
  BACKGROUNDS,
  BOTTOMS,
  BROWS,
  BUILDS,
  cleanAccessories,
  CLOTHING_COLORS,
  DEFAULT_FIGURE,
  describeFigure,
  EYE_COLORS,
  EYES,
  FACE_SHAPES,
  FACIAL_HAIR,
  FIELD_CATALOGS,
  HAIR_COLORS,
  HAIR_STYLES,
  HEIGHTS,
  isCovering,
  MOUTHS,
  normalizeFigure,
  POSES,
  randomFigure,
  sameFigure,
  SHOES,
  SKIN_TONES,
  toggleAccessory,
  TOPS,
  type FigureIdField,
} from '@/features/avatar/catalog';
import { pathIsValid } from '@/features/avatar/geometry';
import { drawFigure, figureSvg, focusBox, type FocusRegion } from '@/features/avatar/render';
import { SAMPLE_FIGURES } from '@/features/avatar/samples';
import { avatarKind, normalizeAvatar, sameAvatar } from '@/features/profile/avatar';

import { freshDb } from './helpers/db';

/** Small deterministic random source. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function expectDrawable(f: AvatarFigure) {
  for (const variant of ['full', 'bust'] as const) {
    const d = drawFigure(f, variant);
    expect(d.shapes.length).toBeGreaterThan(10);
    for (const s of d.shapes) {
      expect(pathIsValid(s.d), `${variant} ${JSON.stringify(f).slice(0, 80)}: ${s.d.slice(0, 60)}`).toBe(true);
      if (s.stroke) expect(s.sw).toBeGreaterThan(0);
      else expect(s.fill).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(d.viewBox.every(Number.isFinite)).toBe(true);
    expect(d.viewBox[2]).toBeGreaterThan(0);
  }
}

describe('avatar catalogue', () => {
  it('has at least the required choices', () => {
    expect(FACE_SHAPES.length).toBeGreaterThanOrEqual(4);
    expect(SKIN_TONES.length).toBeGreaterThanOrEqual(10);
    expect(EYES.length).toBeGreaterThanOrEqual(6);
    expect(EYE_COLORS.length).toBeGreaterThanOrEqual(4);
    expect(BROWS.length).toBeGreaterThanOrEqual(4);
    expect(MOUTHS.length).toBeGreaterThanOrEqual(5);
    expect(HAIR_STYLES.length).toBeGreaterThanOrEqual(14);
    expect(HAIR_COLORS.length).toBeGreaterThanOrEqual(10);
    expect(FACIAL_HAIR.length).toBeGreaterThanOrEqual(6);
    expect(FACIAL_HAIR.some((o) => o.id === 'none')).toBe(true);
    expect(BUILDS.length).toBeGreaterThanOrEqual(5);
    expect(HEIGHTS.length).toBeGreaterThanOrEqual(3);
    expect(TOPS.length).toBeGreaterThanOrEqual(8);
    expect(BOTTOMS.length).toBeGreaterThanOrEqual(5);
    expect(SHOES.length).toBeGreaterThanOrEqual(4);
    expect(POSES.length).toBeGreaterThanOrEqual(4);
    expect(BACKGROUNDS.length).toBeGreaterThanOrEqual(4);
    for (const id of ['glasses', 'sunglasses', 'cap', 'beanie', 'headband', 'earbuds', 'watch', 'wristbands', 'lifting_belt']) expect(ACCESSORIES.some((a) => a.id === id)).toBe(true);
    for (const id of ['bald', 'buzz', 'afro', 'braids', 'bun', 'long_straight', 'long_curly', 'coily_short', 'hijab']) expect(HAIR_STYLES.some((h) => h.id === id)).toBe(true);
    expect(TOPS.filter((t) => 'gym' in t && t.gym).length).toBeGreaterThanOrEqual(3);
  });

  it('has unique ids and labels in every list, and valid colours', () => {
    const lists = [...Object.values(FIELD_CATALOGS), ACCESSORIES] as readonly (readonly { id: string; label: string; hex?: string | null }[])[];
    for (const list of lists) {
      expect(new Set(list.map((o) => o.id)).size).toBe(list.length);
      expect(new Set(list.map((o) => o.label)).size).toBe(list.length);
      for (const o of list) {
        expect(o.id).toMatch(/^[a-z][a-z_]*$/);
        expect(o.label.trim()).toBe(o.label);
        if (o.hex != null) expect(o.hex).toMatch(/^#[0-9A-F]{6}$/i);
      }
    }
  });

  it('has a default that is complete and valid', () => {
    expect(normalizeFigure(DEFAULT_FIGURE)).toEqual(DEFAULT_FIGURE);
    for (const [key, list] of Object.entries(FIELD_CATALOGS) as [FigureIdField, readonly { id: string }[]][]) expect(list.some((o) => o.id === DEFAULT_FIGURE[key])).toBe(true);
    expect(Object.isFrozen(DEFAULT_FIGURE)).toBe(true);
  });

  it('draws every option of every part (full body and head and shoulders)', () => {
    for (const [key, list] of Object.entries(FIELD_CATALOGS) as [FigureIdField, readonly { id: string }[]][]) {
      for (const o of list) expectDrawable(normalizeFigure({ ...DEFAULT_FIGURE, [key]: o.id }));
    }
    for (const a of ACCESSORIES) expectDrawable(normalizeFigure({ ...DEFAULT_FIGURE, accessories: [a.id] }));
    for (const h of HEIGHTS) expectDrawable(normalizeFigure({ ...DEFAULT_FIGURE, height: h.value }));
  });

  it('draws every hairstyle with every build and pose, and the samples', () => {
    for (const hair of HAIR_STYLES) for (const build of BUILDS) expectDrawable(normalizeFigure({ ...DEFAULT_FIGURE, hair: hair.id, build: build.id }));
    for (const pose of POSES) for (const top of TOPS) expectDrawable(normalizeFigure({ ...DEFAULT_FIGURE, pose: pose.id, top: top.id }));
    for (const s of SAMPLE_FIGURES) expectDrawable(s.figure);
    expect(SAMPLE_FIGURES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(SAMPLE_FIGURES.map((s) => s.figure.skinTone)).size).toBeGreaterThanOrEqual(4);
  });

  it('makes valid random figures, never a hat over a head covering', () => {
    const rand = seeded(7);
    for (let i = 0; i < 150; i++) {
      const f = randomFigure(rand);
      expect(normalizeFigure(f)).toEqual(f);
      if (isCovering(f.hair)) expect(f.accessories.some((a) => ['cap', 'cap_back', 'beanie', 'headband'].includes(a))).toBe(false);
      expect(f.background).not.toBe('none');
      expectDrawable(f);
    }
    // Same seed, same figure.
    expect(randomFigure(seeded(3))).toEqual(randomFigure(seeded(3)));
  });

  it('frames every thumbnail region inside the drawing', () => {
    const regions: FocusRegion[] = ['head', 'face', 'eyes', 'mouth', 'torso', 'upper', 'waist', 'legs', 'feet', 'body'];
    for (const s of SAMPLE_FIGURES)
      for (const r of regions) {
        const [x, y, w, h] = focusBox(s.figure, r);
        expect([x, y, w, h].every(Number.isFinite)).toBe(true);
        expect(w).toBeGreaterThan(20);
        expect(h).toBeGreaterThan(20);
        if (r !== 'body') expect(w).toBe(h);
      }
  });

  it('caches drawings and keeps the head-and-shoulders version small', () => {
    const f = SAMPLE_FIGURES[0].figure;
    expect(drawFigure({ ...f })).toBe(drawFigure(JSON.parse(JSON.stringify(f)) as AvatarFigure));
    const full = drawFigure(f, 'full').shapes.length;
    const bust = drawFigure(f, 'bust').shapes.length;
    expect(bust).toBeLessThan(full);
    expect(full).toBeLessThan(140);
    expect(figureSvg(f, 'bust', { size: 40, round: true })).toMatch(/^<svg [^>]*viewBox=/);
  });

  it('describes a figure for screen readers', () => {
    expect(describeFigure(DEFAULT_FIGURE)).toBe('Custom avatar: dark brown short crop, medium warm skin, royal blue t-shirt, standing');
    const hijab = SAMPLE_FIGURES.find((s) => s.figure.hair === 'hijab')!.figure;
    expect(describeFigure(hijab)).toMatch(/^Custom avatar: \w+ hijab/);
  });
});

describe('normalizeFigure', () => {
  it('falls back to the default for unknown or missing parts, one part at a time', () => {
    const f = normalizeFigure({ v: 9, hair: 'mohawk_2030', skinTone: 'deep', top: 42, pose: null, extra: 'ignored', accessories: 'cap' });
    expect(f.hair).toBe(DEFAULT_FIGURE.hair);
    expect(f.skinTone).toBe('deep');
    expect(f.top).toBe(DEFAULT_FIGURE.top);
    expect(f.pose).toBe(DEFAULT_FIGURE.pose);
    expect(f.accessories).toEqual([]);
    expect(f.v).toBe(1);
    expect('extra' in f).toBe(false);
  });

  it('accepts anything without throwing', () => {
    for (const raw of [null, undefined, 3, 'figure', [], { height: 'tall' }, { accessories: [null, 7, {}] }]) expect(normalizeFigure(raw)).toEqual(DEFAULT_FIGURE);
  });

  it('clamps and rounds the height', () => {
    expect(normalizeFigure({ height: 1.7 }).height).toBe(1);
    expect(normalizeFigure({ height: -2 }).height).toBe(0);
    expect(normalizeFigure({ height: 0.333 }).height).toBe(0.33);
    expect(normalizeFigure({ height: Number.NaN }).height).toBe(0.5);
  });

  it('keeps one extra of each kind, known ones only, in catalogue order', () => {
    expect(cleanAccessories(['watch', 'sunglasses', 'glasses', 'nope', 'watch', 'cap'])).toEqual(['sunglasses', 'cap', 'watch']);
    expect(toggleAccessory(['glasses', 'watch'], 'sunglasses')).toEqual(['sunglasses', 'watch']);
    expect(toggleAccessory(['glasses', 'watch'], 'watch')).toEqual(['glasses']);
    expect(normalizeFigure({ accessories: ['beanie', 'cap'] }).accessories).toEqual(['beanie']);
  });

  it('keeps the optional colours valid', () => {
    expect(normalizeFigure({ coverColor: 'teal' }).coverColor).toBe('teal');
    expect(normalizeFigure({ coverColor: 'ultraviolet' }).coverColor).toBe(DEFAULT_FIGURE.coverColor);
    expect(CLOTHING_COLORS.some((c) => c.id === DEFAULT_FIGURE.accentColor)).toBe(true);
    expect(sameFigure({ ...DEFAULT_FIGURE, hair: 'unknown' } as AvatarFigure, DEFAULT_FIGURE)).toBe(true);
  });
});

describe('avatar config with a custom avatar', () => {
  const figure = SAMPLE_FIGURES[1].figure;

  it('keeps the custom avatar whatever kind is shown', () => {
    const asFigure = normalizeAvatar({ kind: 'figure', figure, color: null, initials: null })!;
    expect(asFigure).toEqual({ kind: 'figure', color: null, initials: null, figure });
    for (const kind of ['initials', 'none'] as const) {
      const v = normalizeAvatar({ ...asFigure, kind })!;
      expect(v.kind).toBe(kind);
      expect(v.figure).toEqual(figure);
    }
    const photo = normalizeAvatar({ ...asFigure, kind: 'photo', photoUri: 'file:///x/avatar.jpg' })!;
    expect(photo).toMatchObject({ kind: 'photo', photoUri: 'file:///x/avatar.jpg', figure });
    // A photo kind without a photo falls back to initials, still with the figure.
    expect(normalizeAvatar({ ...asFigure, kind: 'photo', photoUri: null })).toMatchObject({ kind: 'initials', figure });
    // Back to the custom avatar: the same figure as before.
    expect(normalizeAvatar({ ...normalizeAvatar({ ...asFigure, kind: 'none' })!, kind: 'figure' })).toEqual(asFigure);
  });

  it('normalises the figure inside and compares by value', () => {
    const odd = normalizeAvatar({ kind: 'figure', figure: { ...figure, hair: 'from_the_future' } as AvatarFigure })!;
    expect(odd.figure!.hair).toBe(DEFAULT_FIGURE.hair);
    expect(sameAvatar({ kind: 'figure', figure }, { kind: 'figure', figure: JSON.parse(JSON.stringify(figure)) as AvatarFigure })).toBe(true);
    expect(sameAvatar({ kind: 'figure', figure }, { kind: 'figure', figure: { ...figure, mouth: 'calm' } })).toBe(false);
    expect(normalizeAvatar({ kind: 'figure', figure: null })).toBeNull();
    expect(normalizeAvatar({ kind: 'none' })).toEqual({ kind: 'none', color: null, initials: null });
  });

  it('says which kind the editor shows', () => {
    expect(avatarKind(null)).toBe('initials');
    expect(avatarKind({ kind: 'figure', figure })).toBe('figure');
    expect(avatarKind({ kind: 'figure', figure: null })).toBe('initials');
    expect(avatarKind({ kind: 'photo', photoUri: null })).toBe('initials');
    expect(avatarKind({ kind: 'none' })).toBe('none');
  });

  describe('saved', () => {
    beforeEach(async () => {
      await freshDb();
    });

    it('round-trips through the database', () => {
      const v = normalizeAvatar({ kind: 'figure', figure, color: 'teal', initials: 'RU' }) as AvatarConfig;
      updateProfile({ avatar: v });
      expect(getProfile().avatar).toEqual(v);
      const none = normalizeAvatar({ ...v, kind: 'none' });
      updateProfile({ avatar: none });
      expect(getProfile().avatar).toEqual(none);
      expect(getProfile().avatar?.figure).toEqual(figure);
    });

    it('survives a backup export and restore', () => {
      const v = normalizeAvatar({ kind: 'figure', figure }) as AvatarConfig;
      updateProfile({ avatar: v, display_name: 'Runner' });
      const b = parseBackup(JSON.stringify(exportBackup()));
      if ('error' in b) throw new Error(b.error);
      expect(JSON.parse(String(b.tables.profile?.[0]?.avatar_json))).toEqual(v);
      deleteAllData();
      expect(getProfile().avatar).toBeNull();
      restoreBackup(b);
      expect(getProfile().avatar).toEqual(v);
      expect(getProfile().display_name).toBe('Runner');
    });
  });
});
