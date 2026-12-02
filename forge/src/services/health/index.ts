/**
 * Health integrations entry point: provider registry, connect / disconnect, sync and optional
 * write-back of Forge entries. Everything runs on-device; no health data is sent anywhere.
 */
import { Platform } from 'react-native';

import { appleHealth } from './appleHealth';
import { healthConnect } from './healthConnect';
import { getConnection, removeImportedData, setConnection, syncProvider, type SyncResult } from './sync';
import { READ_SCOPES, type HealthProvider, type HealthScope, type HealthSourceId, type WorkoutSample } from './types';

export * from './types';
export { getConnection, setConnection, summarize, connectionKey, type ConnectionState, type SyncResult } from './sync';

export const PROVIDERS: HealthProvider[] = [appleHealth, healthConnect];

export const providerFor = (id: HealthSourceId) => PROVIDERS.find((p) => p.id === id)!;

/** The provider that can work on this platform (Apple Health on iOS, Health Connect on Android). */
export function nativeProvider(): HealthProvider | null {
  return Platform.OS === 'ios' ? appleHealth : Platform.OS === 'android' ? healthConnect : null;
}

/** Requests permissions, marks the connection enabled and runs a first sync. */
export async function connect(id: HealthSourceId, read: HealthScope[] = READ_SCOPES, write: HealthScope[] = []): Promise<{ ok: boolean; result?: SyncResult; error?: string }> {
  const p = providerFor(id);
  const st = await p.status();
  if (!st.available) return { ok: false, error: st.reason };
  try {
    const ok = await p.requestPermissions(read, write);
    if (!ok) return { ok: false, error: 'Permission was not granted.' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const prev = getConnection(id);
  setConnection(id, { enabled: true, read, write, connectedAt: prev.connectedAt ?? Date.now() });
  const result = await syncProvider(p, { scopes: read });
  return { ok: true, result };
}

/** Stops syncing. Optionally removes everything previously imported from this source. */
export function disconnect(id: HealthSourceId, opts: { removeData?: boolean } = {}): number {
  setConnection(id, { enabled: false });
  return opts.removeData ? removeImportedData(id) : 0;
}

export async function syncNow(id: HealthSourceId): Promise<SyncResult> {
  return syncProvider(providerFor(id));
}

/** Syncs connected providers whose last sync is older than `minIntervalMs` (fire-and-forget). */
export async function maybeAutoSync(minIntervalMs = 3 * 3600000): Promise<void> {
  const p = nativeProvider();
  if (!p) return;
  const c = getConnection(p.id);
  if (!c.enabled || (c.lastSyncAt && Date.now() - c.lastSyncAt < minIntervalMs)) return;
  try {
    await syncProvider(p);
  } catch {
    // offline-first: a failed background sync is not an error for the user
  }
}

function writers(scope: HealthScope): HealthProvider[] {
  const p = nativeProvider();
  if (!p) return [];
  const c = getConnection(p.id);
  return c.enabled && c.write.includes(scope) ? [p] : [];
}

/** Best-effort write-backs (only when the user enabled writing for that type). */
export async function exportWeight(kg: number, at: number, localId: string): Promise<void> {
  for (const p of writers('weight')) await p.writeWeight?.(kg, at, localId).catch(() => false);
}
export async function exportWorkout(w: Omit<WorkoutSample, 'id' | 'fromThisApp'>, localId: string): Promise<void> {
  for (const p of writers('workouts')) await p.writeWorkout?.(w, localId).catch(() => false);
}
export async function exportWater(ml: number, at: number, localId: string): Promise<void> {
  for (const p of writers('water')) await p.writeWater?.(ml, at, localId).catch(() => false);
}
