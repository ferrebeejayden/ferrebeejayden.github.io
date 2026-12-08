import { useColorScheme } from 'react-native';

import type { Scheme } from './model';

/** The device's light or dark setting (dark when unknown), for Match device. */
export function useScheme(): Scheme {
  return useColorScheme() === 'light' ? 'light' : 'dark';
}
