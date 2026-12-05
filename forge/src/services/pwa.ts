/**
 * PWA services (install prompt, service worker updates, storage persistence). The real
 * implementation is pwa.web.ts; on iOS/Android builds there is nothing to install or update
 * in-app, so these are inert.
 */
import { useSyncExternalStore } from 'react';

import type { ClientEnv } from './pwaEnv';

export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'uptodate' | 'error' | 'unavailable';

export interface PwaState {
  /** Service worker support + this is a PWA production build. */
  enabled: boolean;
  env: ClientEnv;
  canPrompt: boolean;
  installedNow: boolean;
  sw: 'none' | 'registering' | 'active' | 'error';
  swBuild: string | null;
  /** Release version of the update waiting to be applied (from its service worker), if known. */
  updateVersion: string | null;
  update: UpdateStatus;
  updateError: string | null;
  lastChecked: number | null;
  /** A newer version took over in another tab/window; this one is still running the old code. */
  updatedElsewhere: boolean;
  storage: { usage: number | null; quota: number | null; persisted: boolean | null; supported: boolean };
}

export const BUILD_ID = process.env.EXPO_PUBLIC_BUILD_ID ?? 'dev';
export const BUILD_TIME = process.env.EXPO_PUBLIC_BUILD_TIME ?? null;

const STATE: PwaState = {
  enabled: false,
  env: { platform: 'desktop', browser: 'other', standalone: true, iosVersion: null },
  canPrompt: false,
  installedNow: false,
  sw: 'none',
  swBuild: null,
  updateVersion: null,
  update: 'unavailable',
  updateError: null,
  lastChecked: null,
  updatedElsewhere: false,
  storage: { usage: null, quota: null, persisted: null, supported: false },
};

const noopSub = () => () => {};
export const pwaStore = { get: () => STATE, subscribe: noopSub };
export function usePwa(): PwaState {
  return useSyncExternalStore(pwaStore.subscribe, pwaStore.get, pwaStore.get);
}

export function initPwa(): void {}
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  return 'unavailable';
}
export async function checkForUpdate(): Promise<UpdateStatus> {
  return 'unavailable';
}
/** Activates a downloaded update and reloads. Resolves false when there is nothing to apply. */
export async function applyUpdate(): Promise<boolean> {
  return false;
}
export async function refreshStorage(): Promise<void> {}
export async function requestPersistence(): Promise<boolean | null> {
  return null;
}
/** Requests persistent storage once, after the first meaningful use (web only). */
export function maybeRequestPersistence(_reason: string): void {}
export function reloadApp(): void {}
