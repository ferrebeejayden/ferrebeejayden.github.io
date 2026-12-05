/**
 * Which Forge this is: the release version (package.json / app.json, e.g. 1.1.0) and, on the
 * web, the build id stamped by scripts/build-pwa.mjs (date + commit, e.g. 20261205.155323-ebd5cb6).
 */
import Constants from 'expo-constants';

import { BUILD_ID, BUILD_TIME } from './pwa';

export const APP_VERSION: string = process.env.EXPO_PUBLIC_APP_VERSION || Constants.expoConfig?.version || '0.0.0';
export { BUILD_ID, BUILD_TIME };

/** "1.1.0 · build 20261205.155323-ebd5cb6" */
export const versionLine = () => `${APP_VERSION} · build ${BUILD_ID}`;
