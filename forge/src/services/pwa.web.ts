/**
 * Web PWA services: registers the service worker built by scripts/build-pwa.mjs, tracks
 * updates (never reloading on its own), captures the Android/desktop install prompt and
 * manages persistent storage.
 */
import { useSyncExternalStore } from 'react';

import { subscribe as onTables } from '@/db/bus';

import { detectEnv } from './pwaEnv';
import type { PwaState, UpdateStatus } from './pwa';

export type { PwaState, UpdateStatus } from './pwa';
export const BUILD_ID = process.env.EXPO_PUBLIC_BUILD_ID ?? 'dev';
export const BUILD_TIME = process.env.EXPO_PUBLIC_BUILD_TIME ?? null;
const BASE = process.env.EXPO_BASE_URL ?? '';
const PWA_BUILD = process.env.EXPO_PUBLIC_PWA === '1' && process.env.NODE_ENV === 'production';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type W = Window & { __forgeInstallPrompt?: InstallPromptEvent | null };

function readEnv() {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { standalone?: boolean });
  const standaloneMq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches);
  return detectEnv({ userAgent: nav?.userAgent ?? '', maxTouchPoints: nav?.maxTouchPoints ?? 0, iosStandalone: nav?.standalone, displayStandalone: standaloneMq });
}

let state: PwaState = {
  enabled: false,
  env: readEnv(),
  canPrompt: false,
  installedNow: false,
  sw: 'none',
  swBuild: null,
  updateVersion: null,
  update: 'idle',
  updateError: null,
  lastChecked: null,
  updatedElsewhere: false,
  storage: { usage: null, quota: null, persisted: null, supported: typeof navigator !== 'undefined' && !!navigator.storage?.estimate },
};
const listeners = new Set<() => void>();
function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}
export const pwaStore = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export function usePwa(): PwaState {
  return useSyncExternalStore(pwaStore.subscribe, pwaStore.get, pwaStore.get);
}

let reg: ServiceWorkerRegistration | null = null;
let installEvent: InstallPromptEvent | null = null;
let reloadRequested = false;
let started = false;
let lastAutoCheck = 0;

function trackInstalling(w: ServiceWorker | null) {
  if (!w) return;
  set({ update: navigator.serviceWorker.controller ? 'downloading' : state.update });
  w.addEventListener('statechange', () => {
    if (w.state === 'installed') {
      // With a controller this is an update waiting for the user; without one it's the first install.
      if (navigator.serviceWorker.controller && reg?.waiting) {
        set({ update: 'ready', updateError: null });
        void readWaitingVersion();
      }
    } else if (w.state === 'activated') {
      void readSwBuild();
      if (state.update !== 'ready') set({ sw: 'active' });
    } else if (w.state === 'redundant' && state.update === 'downloading') {
      set({ update: 'error', updateError: 'The update could not be downloaded completely. Forge will try again later.' });
    }
  });
}

function askVersion(sw: ServiceWorker): Promise<{ build?: string; version?: string }> {
  const ch = new MessageChannel();
  const got = new Promise<{ build?: string; version?: string }>((resolve) => {
    ch.port1.onmessage = (e) => resolve(e.data as { build?: string; version?: string });
    setTimeout(() => resolve({}), 2000);
  });
  sw.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
  return got;
}

async function readSwBuild() {
  const ctl = navigator.serviceWorker?.controller ?? reg?.active;
  if (!ctl) return;
  const v = await askVersion(ctl);
  if (v.build) set({ swBuild: v.build });
}

/** The waiting update's release version, shown on the "Update ready" notice. */
async function readWaitingVersion() {
  const w = reg?.waiting;
  if (!w) return;
  const v = await askVersion(w);
  if (v.version) set({ updateVersion: v.version });
}

async function register() {
  if (!PWA_BUILD || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) {
    set({ enabled: false, update: 'unavailable' });
    return;
  }
  set({ enabled: true, sw: 'registering' });
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadRequested) window.location.reload();
    else if (hadController) set({ updatedElsewhere: true, update: 'ready' });
    else {
      set({ sw: 'active' });
      void readSwBuild();
    }
  });
  try {
    reg = await navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/`, updateViaCache: 'none' });
  } catch (e) {
    set({ sw: 'error', update: 'unavailable', updateError: e instanceof Error ? e.message : String(e) });
    return;
  }
  if (reg.active) set({ sw: 'active' });
  if (reg.waiting && navigator.serviceWorker.controller) {
    set({ update: 'ready' });
    void readWaitingVersion();
  }
  trackInstalling(reg.installing);
  reg.addEventListener('updatefound', () => trackInstalling(reg?.installing ?? null));
  void navigator.serviceWorker.ready.then(() => {
    set({ sw: 'active' });
    void readSwBuild();
  });
  // Look for updates when the app comes back to the foreground (at most every 30 minutes).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastAutoCheck > 30 * 60_000) {
      lastAutoCheck = Date.now();
      void reg?.update().catch(() => {});
    }
  });
}

export function initPwa(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const w = window as W;
  if (w.__forgeInstallPrompt) {
    installEvent = w.__forgeInstallPrompt;
    set({ canPrompt: true });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    w.__forgeInstallPrompt = null;
    set({ canPrompt: false, installedNow: true });
  });
  try {
    window.matchMedia('(display-mode: standalone)').addEventListener('change', () => set({ env: readEnv() }));
  } catch {
    // old Safari: no change events on MediaQueryList
  }
  // Register after the page has loaded so precaching doesn't compete with the first render.
  if (document.readyState === 'complete') void register();
  else window.addEventListener('load', () => void register(), { once: true });
  void refreshStorage();
  // First meaningful use: something the user would hate to lose was saved.
  const off = onTables(['workout_sessions', 'food_entries', 'body_measurements', 'sleep_records', 'workout_templates'], () => {
    off();
    maybeRequestPersistence('first save');
  });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const ev = installEvent;
  if (!ev) return 'unavailable';
  installEvent = null;
  (window as W).__forgeInstallPrompt = null;
  set({ canPrompt: false });
  await ev.prompt();
  const choice = await ev.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  if (choice.outcome === 'accepted') {
    set({ installedNow: true });
    maybeRequestPersistence('installed');
  }
  return choice.outcome;
}

export async function checkForUpdate(): Promise<UpdateStatus> {
  if (!reg) return state.update;
  if (state.update === 'ready') return 'ready';
  set({ update: 'checking', updateError: null });
  try {
    await reg.update();
  } catch (e) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    set({ update: 'error', updateError: offline ? 'You’re offline. Forge will check again when you’re back online.' : e instanceof Error ? e.message : String(e), lastChecked: Date.now() });
    return 'error';
  }
  lastAutoCheck = Date.now();
  if (reg.waiting && navigator.serviceWorker.controller) {
    set({ update: 'ready', lastChecked: Date.now() });
    void readWaitingVersion();
  } else if (reg.installing) {
    trackInstalling(reg.installing);
    set({ update: 'downloading', lastChecked: Date.now() });
  } else set({ update: 'uptodate', lastChecked: Date.now() });
  return state.update;
}

export async function applyUpdate(): Promise<boolean> {
  const waiting = reg?.waiting;
  if (!waiting) {
    if (state.updatedElsewhere) {
      window.location.reload();
      return true;
    }
    return false;
  }
  reloadRequested = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
  // If the browser doesn't report the switch, reload anyway: the user asked for it.
  setTimeout(() => window.location.reload(), 4000);
  return true;
}

export function reloadApp(): void {
  window.location.reload();
}

export async function refreshStorage(): Promise<void> {
  const s = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!s?.estimate) return set({ storage: { ...state.storage, supported: false } });
  try {
    const [est, persisted] = await Promise.all([s.estimate(), s.persisted ? s.persisted() : Promise.resolve(null)]);
    set({ storage: { usage: est.usage ?? null, quota: est.quota ?? null, persisted, supported: true } });
  } catch {
    set({ storage: { ...state.storage, supported: true } });
  }
}

export async function requestPersistence(): Promise<boolean | null> {
  const s = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!s?.persist) return null;
  try {
    const granted = await s.persist();
    await refreshStorage();
    return granted;
  } catch {
    return null;
  }
}

const PERSIST_KEY = 'forge.persist.lastRequest';
let askedThisSession = false;
/**
 * Asks for persistent storage after the first meaningful use (not at launch: Firefox shows a
 * permission prompt). Chrome and Safari decide silently (installed apps are normally granted).
 * Re-asks at most once a day while not yet persisted, because the browser's answer can change
 * after the app is installed.
 */
export function maybeRequestPersistence(_reason: string): void {
  if (askedThisSession) return;
  askedThisSession = true;
  void (async () => {
    const s = typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (!s?.persist) return;
    if (s.persisted && (await s.persisted().catch(() => false))) return void refreshStorage();
    try {
      const last = Number(localStorage.getItem(PERSIST_KEY) ?? 0);
      if (Date.now() - last < 24 * 3600_000) return;
      localStorage.setItem(PERSIST_KEY, String(Date.now()));
    } catch {
      // localStorage blocked: ask once per session
    }
    await requestPersistence();
  })();
}
