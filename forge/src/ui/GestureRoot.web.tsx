/**
 * Web root view. On web react-native-gesture-handler's root is only a View plus a context its
 * own components read, and the app uses none of them there. Importing it would load the
 * handler and react-native-reanimated (about 0.9 MB of JavaScript) on every start-up.
 */
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

export function GestureRoot({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={style ?? { flex: 1 }}>{children}</View>;
}
