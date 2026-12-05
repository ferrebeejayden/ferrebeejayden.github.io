/**
 * Device and app details for problem reports and device-test results. Deliberately contains no
 * personal data: no name, no workouts, no food, no body measurements.
 */
import { Platform } from 'react-native';

import { LATEST_VERSION } from '@/db/migrations';
import { persistState } from '@/db/persistence';
import { lastMigration } from '@/db/safeMigrate';
import { pwaStore } from '@/services/pwa';
import { formatBytes } from '@/services/pwaEnv';
import { APP_VERSION, BUILD_ID } from '@/services/version';

export function diagnostics(at: Date = new Date()): string[] {
  const pwa = pwaStore.get();
  const persist = persistState.get();
  const m = lastMigration();
  const web = Platform.OS === 'web' && typeof window !== 'undefined';
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const lines = [
    `Forge ${APP_VERSION}, build ${BUILD_ID}`,
    `Data format v${m?.to ?? LATEST_VERSION}${m?.newerThanApp ? ' (saved by a newer version)' : ''}`,
    web
      ? `Running as: ${pwa.env.standalone || pwa.installedNow ? 'installed app' : 'browser tab'} · ${pwa.env.platform}${pwa.env.iosVersion ? ` (iOS ${pwa.env.iosVersion})` : ''} · ${pwa.env.browser}`
      : `Running as: ${Platform.OS} app`,
  ];
  if (web) {
    lines.push(`Screen: ${window.innerWidth}×${window.innerHeight} at ${window.devicePixelRatio || 1}x`);
    lines.push(`Online: ${nav?.onLine === false ? 'no' : 'yes'} · offline copy: ${pwa.sw}${pwa.swBuild && pwa.swBuild !== BUILD_ID ? ` (${pwa.swBuild} waiting)` : ''} · update: ${pwa.update}`);
    const st = pwa.storage;
    lines.push(`Storage: ${st.persisted == null ? 'protection unknown' : st.persisted ? 'persistent' : 'best effort'}${st.usage != null ? ` · ${formatBytes(st.usage)} used` : ''} · saving ${persist.mode}/${persist.status}`);
    if (nav?.userAgent) lines.push(`Browser: ${nav.userAgent}`);
  }
  lines.push(`Time: ${at.toISOString()} (UTC${at.getTimezoneOffset() <= 0 ? '+' : '−'}${Math.abs(at.getTimezoneOffset() / 60)})`);
  return lines;
}
