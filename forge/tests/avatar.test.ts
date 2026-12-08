import { describe, expect, it } from 'vitest';

import { AVATAR_EDGE, centerSquare, cleanInitials, fitsWebLimit, MAX_AVATAR_DATA_URI, normalizeAvatar, sameAvatar } from '@/features/profile/avatar';

describe('avatar initials', () => {
  it('keeps up to two letters or digits, upper-cased, without spaces', () => {
    expect(cleanInitials('jl')).toBe('JL');
    expect(cleanInitials(' j  l ')).toBe('JL');
    expect(cleanInitials('abc')).toBe('AB');
    expect(cleanInitials('a.b')).toBe('AB');
    expect(cleanInitials('7')).toBe('7');
    expect(cleanInitials('é')).toBe('É');
    expect(cleanInitials('!?')).toBe('');
  });
});

describe('avatar photo crop', () => {
  it('takes the centred square of landscape and portrait photos', () => {
    expect(centerSquare(4032, 3024)).toEqual({ originX: 504, originY: 0, width: 3024, height: 3024 });
    expect(centerSquare(1080, 1920)).toEqual({ originX: 0, originY: 420, width: 1080, height: 1080 });
    expect(centerSquare(500, 500)).toEqual({ originX: 0, originY: 0, width: 500, height: 500 });
  });

  it('limits a web avatar to about 60 KB', () => {
    expect(AVATAR_EDGE).toBe(256);
    expect(fitsWebLimit('data:image/jpeg;base64,' + 'A'.repeat(1000))).toBe(true);
    expect(fitsWebLimit('x'.repeat(MAX_AVATAR_DATA_URI + 1))).toBe(false);
    expect(MAX_AVATAR_DATA_URI).toBeLessThanOrEqual(61_440);
  });
});

describe('avatar value', () => {
  it('stores null for the default (name initials on the theme accent)', () => {
    expect(normalizeAvatar(null)).toBeNull();
    expect(normalizeAvatar({ kind: 'initials' })).toBeNull();
    expect(normalizeAvatar({ kind: 'initials', initials: '  ', color: null })).toBeNull();
    expect(normalizeAvatar({ kind: 'initials', color: 'theme' })).toBeNull();
    expect(normalizeAvatar({ kind: 'photo', photoUri: null })).toBeNull();
  });

  it('keeps custom initials, a colour or a photo', () => {
    expect(normalizeAvatar({ kind: 'initials', initials: 'jl' })).toEqual({ kind: 'initials', initials: 'JL', color: null });
    expect(normalizeAvatar({ kind: 'initials', color: 'teal' })).toEqual({ kind: 'initials', initials: null, color: 'teal' });
    expect(normalizeAvatar({ kind: 'photo', photoUri: 'data:image/jpeg;base64,AAA', color: 'red' })).toEqual({ kind: 'photo', photoUri: 'data:image/jpeg;base64,AAA', color: 'red', initials: null });
    // Removing the photo keeps the chosen colour.
    expect(normalizeAvatar({ kind: 'photo', photoUri: null, color: 'red' })).toEqual({ kind: 'initials', initials: null, color: 'red' });
  });

  it('compares drafts by what would be saved', () => {
    expect(sameAvatar(null, { kind: 'initials', initials: '' })).toBe(true);
    expect(sameAvatar({ kind: 'initials', initials: 'ab' }, { kind: 'initials', initials: 'AB', color: null })).toBe(true);
    expect(sameAvatar(null, { kind: 'initials', color: 'lime' })).toBe(false);
  });
});
