import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ExerciseBrowser } from '@/features/exercises/ExerciseBrowser';
import { hasPendingPick, resolvePick } from '@/features/exercises/picker';
import { ScreenHeader } from '@/ui/layout';
import { Button, Row } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

export default function PickExercise() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ multi?: string; replacing?: string; title?: string }>();
  const multi = p.multi === '1';
  const [sel, setSel] = useState<string[]>([]);

  useEffect(() => {
    // Opened without a pending request (e.g. deep link / reload) → nothing to return to.
    if (!hasPendingPick()) router.back();
  }, []);

  const done = (ids: string[], superset = false) => {
    router.back();
    resolvePick({ ids, superset });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top || space.md }}>
      <View style={{ paddingHorizontal: space.lg }}>
        <ScreenHeader close title={p.title || (multi ? 'Add exercises' : 'Choose exercise')} large={false} right={<Button title="New" icon="add" size="sm" variant="ghost" onPress={() => router.push('/exercises/edit')} />} />
      </View>
      <ExerciseBrowser
        selectable
        multi={multi}
        selected={sel}
        replacing={p.replacing || null}
        onToggle={(id) => (multi ? setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])) : done([id]))}
        onOpen={(id) => router.push({ pathname: '/exercises/[id]', params: { id } })}
      />
      {multi && sel.length > 0 && (
        <Row gap={space.sm} style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: Math.max(insets.bottom, space.md) }}>
          {sel.length > 1 && <Button title="Add as superset" variant="secondary" onPress={() => done(sel, true)} style={{ flex: 1 }} />}
          <Button title={`Add ${sel.length}`} onPress={() => done(sel)} style={{ flex: 1 }} />
        </Row>
      )}
    </View>
  );
}
