import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ExerciseBrowser } from '@/features/exercises/ExerciseBrowser';
import { ScreenHeader } from '@/ui/layout';
import { Button } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function ExerciseLibrary() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg }}>
        <ScreenHeader back title="Exercises" right={<Button title="Create" icon="add" size="sm" variant="tonal" onPress={() => router.push('/exercises/edit')} />} />
      </View>
      <ExerciseBrowser onOpen={(id) => router.push({ pathname: '/exercises/[id]', params: { id } })} footerPad={insets.bottom + 40} />
    </View>
  );
}
