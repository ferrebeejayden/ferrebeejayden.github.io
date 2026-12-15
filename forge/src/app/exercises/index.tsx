import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MUSCLES, type MuscleId } from '@/core/types';
import { ExerciseBrowser } from '@/features/exercises/ExerciseBrowser';
import { importExercise } from '@/features/exercises/share';
import { Sheet, TextField, toast } from '@/ui/inputs';
import { ScreenHeader } from '@/ui/layout';
import { Button, IconButton, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch } from '@/ui/tokens';

export default function ExerciseLibrary() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { muscle } = useLocalSearchParams<{ muscle?: string }>();
  const initialMuscle = MUSCLES.includes(muscle as MuscleId) ? (muscle as MuscleId) : null;
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState<string | null>(null);

  const runImport = () => {
    const r = importExercise(pasted);
    if (r.status === 'invalid') return setError(r.error);
    setImporting(false);
    setPasted('');
    setError(null);
    toast(
      r.status === 'created' ? `${r.name} added to your exercises` : r.status === 'builtin' ? `${r.name} is already in the library` : r.restored ? `${r.name} restored from your archive` : `You already have ${r.name}`,
    );
    router.push({ pathname: '/exercises/[id]', params: { id: r.id } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg }}>
        <ScreenHeader
          back
          title="Exercises"
          right={
            <>
              <IconButton name="download-outline" label="Import a shared exercise" onPress={() => setImporting(true)} />
              {/* The header row reaches space.sm past the content so icon buttons line up; a filled button must not. */}
              <Button title="Create" icon="add" size="sm" variant="tonal" style={{ height: touch.min, marginRight: space.sm }} onPress={() => router.push('/exercises/edit')} />
            </>
          }
        />
      </View>
      <ExerciseBrowser onOpen={(id) => router.push({ pathname: '/exercises/[id]', params: { id } })} footerPad={insets.bottom + 40} initialMuscle={initialMuscle} />
      <Sheet visible={importing} onClose={() => setImporting(false)} title="Import exercise" footer={<Button title="Import" full disabled={!pasted.trim()} onPress={runImport} />}>
        <Stack gap={space.sm}>
          <Text variant="small" tone="muted">
            Paste a message from Share exercise. If you already have it, Forge opens your copy instead of adding a duplicate.
          </Text>
          <TextField
            label="Shared exercise"
            multiline
            value={pasted}
            onChangeText={(v) => (setPasted(v), setError(null))}
            placeholder="Paste the whole message here"
            autoCorrect={false}
            autoCapitalize="none"
            error={error ?? undefined}
          />
        </Stack>
      </Sheet>
    </View>
  );
}
