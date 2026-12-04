/**
 * Pure browser/platform detection and install instructions for the PWA install screen.
 * Kept free of DOM access so it can be unit-tested.
 */

export type InstallPlatform = 'ios' | 'android' | 'desktop';
export type BrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'inapp' | 'other';

export interface ClientEnv {
  platform: InstallPlatform;
  browser: BrowserKind;
  /** Running as an installed app (home-screen / standalone window). */
  standalone: boolean;
  /** iOS major version when known (null elsewhere). */
  iosVersion: number | null;
}

export interface EnvInput {
  userAgent: string;
  maxTouchPoints?: number;
  /** navigator.standalone (iOS Safari) */
  iosStandalone?: boolean;
  /** matchMedia('(display-mode: standalone)') or similar */
  displayStandalone?: boolean;
}

export function detectEnv({ userAgent: ua, maxTouchPoints = 0, iosStandalone, displayStandalone }: EnvInput): ClientEnv {
  const iPadOS = /Macintosh/.test(ua) && maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || iPadOS;
  const android = !ios && /Android/i.test(ua);
  const platform: InstallPlatform = ios ? 'ios' : android ? 'android' : 'desktop';
  let browser: BrowserKind = 'other';
  if (/FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|Snapchat|; wv\)/.test(ua)) browser = 'inapp';
  else if (/SamsungBrowser/.test(ua)) browser = 'samsung';
  else if (/EdgiOS|EdgA|Edg\//.test(ua)) browser = 'edge';
  else if (/FxiOS|Firefox\//.test(ua)) browser = 'firefox';
  else if (/CriOS|Chrome\/|Chromium\//.test(ua)) browser = 'chrome';
  else if (/Safari\//.test(ua) && /Version\//.test(ua)) browser = 'safari';
  else if (ios && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) browser = 'inapp';
  const v = /OS (\d+)[_.]\d+/.exec(ua);
  const iosVersion = ios ? (v ? Number(v[1]) : iPadOS ? Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) || null : null) : null;
  return { platform, browser, standalone: !!(iosStandalone || displayStandalone), iosVersion };
}

export interface InstallGuide {
  kind: 'installed' | 'prompt' | 'manual' | 'open-in-browser' | 'unsupported';
  title: string;
  steps: string[];
  note?: string;
}

/** What to show on the "Install & offline" screen. `canPrompt` = a beforeinstallprompt event is available. */
export function installGuide(env: ClientEnv, canPrompt: boolean): InstallGuide {
  if (env.standalone) return { kind: 'installed', title: 'Forge is installed', steps: [] };
  if (canPrompt) return { kind: 'prompt', title: 'Install Forge', steps: ['Tap “Install app” below, then confirm.'] };
  if (env.platform === 'ios') {
    if (env.browser === 'inapp')
      return {
        kind: 'open-in-browser',
        title: 'Open Forge in Safari',
        steps: [
          'This page is open inside another app, which can’t add it to your Home Screen.',
          'Tap the ··· or Share menu and choose “Open in Safari” (or copy the link into Safari).',
          'Then follow the steps shown there.',
        ],
      };
    if (env.browser === 'safari' || env.browser === 'other')
      return {
        kind: 'manual',
        title: 'Add Forge to your Home Screen',
        steps: [
          'Tap the Share button — the square with an arrow pointing up. On iOS 26 it is in the ··· menu next to the address bar; on older versions it is in the toolbar.',
          'Scroll down and tap “Add to Home Screen”. (If you don’t see it, tap “Edit Actions…” and add it.)',
          'Leave “Open as Web App” switched on if it is shown, then tap “Add”.',
          'Open Forge from the new Home Screen icon from now on.',
        ],
        note: 'Data you enter in a Safari tab and in the Home Screen app are stored separately on iPhone, so install first and then use the icon.',
      };
    return {
      kind: 'manual',
      title: 'Add Forge to your Home Screen',
      steps: ['Tap the Share button in the address bar.', 'Tap “Add to Home Screen”, then “Add”.', 'Open Forge from the new Home Screen icon from now on.'],
      note: 'Needs iOS 16.4 or later in this browser. In Safari it works on every recent iOS version.',
    };
  }
  if (env.platform === 'android') {
    if (env.browser === 'inapp') return { kind: 'open-in-browser', title: 'Open Forge in Chrome', steps: ['Open the ⋮ menu and choose “Open in Chrome” (or your browser).', 'Then install from there.'] };
    if (env.browser === 'samsung') return { kind: 'manual', title: 'Install Forge', steps: ['Tap the menu (☰) at the bottom.', 'Tap “Add page to” → “Home screen”, then “Add”.'] };
    if (env.browser === 'firefox') return { kind: 'manual', title: 'Install Forge', steps: ['Tap the ⋮ menu.', 'Tap “Add app to Home screen” (or “Install”), then confirm.'] };
    return { kind: 'manual', title: 'Install Forge', steps: ['Tap the ⋮ menu in Chrome.', 'Tap “Add to Home screen” → “Install” (or “Install app”), then confirm.'] };
  }
  if (env.browser === 'safari') return { kind: 'manual', title: 'Add Forge to the Dock', steps: ['In Safari choose File → Add to Dock… (macOS Sonoma or later).', 'Click “Add”. Forge then opens in its own window.'] };
  if (env.browser === 'chrome' || env.browser === 'edge')
    return { kind: 'manual', title: 'Install Forge', steps: ['Click the install icon at the right end of the address bar,', 'or open the browser menu → “Cast, save and share” / “Apps” → “Install Forge”.'] };
  return { kind: 'unsupported', title: 'Installing isn’t available in this browser', steps: ['Forge still works here, offline too. To install it as an app, open this page in Chrome or Edge (or Safari on a Mac).'] };
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
