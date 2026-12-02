/** Apple Health is iOS-only; see appleHealth.ios.ts for the HealthKit adapter. */
import { unavailableProvider } from './types';

export const appleHealth = unavailableProvider('apple_health', 'Apple Health', 'ios', 'Apple Health is only available on iPhone.');
