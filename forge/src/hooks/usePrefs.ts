import { getPreferences, getProfile, type Preferences, type Profile } from '@/db/repos/settings';

import { useLive } from './useLive';

export function usePrefs(): Preferences {
  return useLive(getPreferences, [], ['preferences']);
}

export function useProfile(): Profile {
  return useLive(getProfile, [], ['profile']);
}
