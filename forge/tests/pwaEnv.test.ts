import { describe, expect, it } from 'vitest';

import { detectEnv, formatBytes, installGuide } from '@/services/pwaEnv';

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0.0',
  iphoneWebview: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  pixelChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
  androidWebview: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
};

describe('detectEnv', () => {
  it('recognises iPhone browsers', () => {
    expect(detectEnv({ userAgent: UA.iphoneSafari })).toEqual({ platform: 'ios', browser: 'safari', standalone: false, iosVersion: 18 });
    expect(detectEnv({ userAgent: UA.iphoneChrome }).browser).toBe('chrome');
    expect(detectEnv({ userAgent: UA.iphoneInstagram }).browser).toBe('inapp');
    expect(detectEnv({ userAgent: UA.iphoneWebview }).browser).toBe('inapp');
    expect(detectEnv({ userAgent: UA.iphoneSafari, iosStandalone: true }).standalone).toBe(true);
  });

  it('treats an iPad in desktop mode as iOS (touch points), but a Mac as desktop', () => {
    expect(detectEnv({ userAgent: UA.ipadDesktopMode, maxTouchPoints: 5 })).toMatchObject({ platform: 'ios', browser: 'safari', iosVersion: 18 });
    expect(detectEnv({ userAgent: UA.macSafari, maxTouchPoints: 0 })).toMatchObject({ platform: 'desktop', browser: 'safari', iosVersion: null });
  });

  it('recognises Android and desktop browsers', () => {
    expect(detectEnv({ userAgent: UA.pixelChrome })).toMatchObject({ platform: 'android', browser: 'chrome' });
    expect(detectEnv({ userAgent: UA.samsung }).browser).toBe('samsung');
    expect(detectEnv({ userAgent: UA.androidWebview }).browser).toBe('inapp');
    expect(detectEnv({ userAgent: UA.winEdge })).toMatchObject({ platform: 'desktop', browser: 'edge' });
    expect(detectEnv({ userAgent: UA.linuxFirefox })).toMatchObject({ platform: 'desktop', browser: 'firefox' });
    expect(detectEnv({ userAgent: UA.pixelChrome, displayStandalone: true }).standalone).toBe(true);
  });
});

describe('installGuide', () => {
  const env = (ua: string, extra: object = {}) => detectEnv({ userAgent: ua, ...extra });

  it('says installed when running standalone', () => {
    expect(installGuide(env(UA.iphoneSafari, { iosStandalone: true }), false).kind).toBe('installed');
    expect(installGuide(env(UA.pixelChrome, { displayStandalone: true }), true).kind).toBe('installed');
  });

  it('offers the one-tap install when the browser supports it', () => {
    expect(installGuide(env(UA.pixelChrome), true).kind).toBe('prompt');
    expect(installGuide(env(UA.winEdge), true).kind).toBe('prompt');
  });

  it('gives Safari Share → Add to Home Screen steps on iPhone', () => {
    const g = installGuide(env(UA.iphoneSafari), false);
    expect(g.kind).toBe('manual');
    expect(g.steps.join(' ')).toMatch(/Share/);
    expect(g.steps.join(' ')).toMatch(/Add to Home Screen/);
    expect(g.note).toMatch(/separately/);
  });

  it('sends in-app browsers to Safari / Chrome', () => {
    expect(installGuide(env(UA.iphoneInstagram), false)).toMatchObject({ kind: 'open-in-browser', title: 'Open Forge in Safari' });
    expect(installGuide(env(UA.androidWebview), false)).toMatchObject({ kind: 'open-in-browser', title: 'Open Forge in Chrome' });
  });

  it('has manual steps for Android browsers without the prompt and a fallback for Firefox desktop', () => {
    expect(installGuide(env(UA.pixelChrome), false).steps.join(' ')).toMatch(/Add to Home screen|Install/);
    expect(installGuide(env(UA.samsung), false).steps.join(' ')).toMatch(/Home screen/);
    expect(installGuide(env(UA.macSafari), false).title).toMatch(/Dock/);
    expect(installGuide(env(UA.linuxFirefox), false).kind).toBe('unsupported');
  });
});

describe('formatBytes', () => {
  it('formats sizes', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(31_870_976)).toBe('30.4 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
  });
});
