import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
  Share: { share: async () => ({ action: 'sharedAction' }), dismissedAction: 'dismissedAction' },
}));

import { shareMessage, shareText } from '@/services/share';

function stubNavigator(nav: { share?: (d: unknown) => Promise<void>; clipboard?: { writeText: (t: string) => Promise<void> } }) {
  vi.stubGlobal('navigator', nav);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shareText on the web (workout summary and history share)', () => {
  it('uses the share sheet when the browser has one', async () => {
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    stubNavigator({ share, clipboard: { writeText } });
    expect(await shareText({ title: 'Push', message: 'Push · 2026-11-16' })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'Push', text: 'Push · 2026-11-16' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('closing the share sheet is not an error: nothing is copied and nothing is said', async () => {
    const writeText = vi.fn(async () => {});
    stubNavigator({
      share: async () => {
        throw Object.assign(new Error('Share canceled'), { name: 'AbortError' });
      },
      clipboard: { writeText },
    });
    const o = await shareText({ title: 'Push', message: 'Push · 2026-11-16' });
    expect(o).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
    expect(shareMessage(o)).toBeNull();
  });

  it('copies to the clipboard where there is no share sheet (desktop browsers)', async () => {
    const writeText = vi.fn(async () => {});
    stubNavigator({ clipboard: { writeText } });
    const o = await shareText({ title: 'Push', message: 'Push · 2026-11-16' });
    expect(o).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Push · 2026-11-16');
    expect(shareMessage(o)).toMatch(/clipboard/);
  });
});
