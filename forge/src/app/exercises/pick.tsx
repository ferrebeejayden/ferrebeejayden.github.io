import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ExerciseBrowser } from '@/features/exercises/ExerciseBrowser';
import { hasPendingPick, pendingPickEquipment, resolvePick, takeCreatedExercise } from '@/features/exercises/picker';
import { useWorkout } from '@/state/workout';
import { toast } from '@/ui/inputs';
import { ScreenHeader } from '@/ui/layout';
import { Button, Row } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { useToastBottom } from '@/ui/toastHooks';
import { space, touch } from '@/ui/tokens';

export default function PickExercise() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // `preferred`: comma-separated exercise ids shown first as "From your workout" when replacing.
  // `gym`: gym whose unavailable equipment is left out of the suggestions.
  // `tpl`: the saved workout being swapped in (its own place decides the suggestions).
  const p = useLocalSearchParams<{ multi?: string; replacing?: string; title?: string; preferred?: string; gym?: string; tpl?: string }>();
  // Replacing from the workout in progress: its saved workout, when the caller didn't say.
  const [templateId] = useState(() => {
    if (p.tpl) return p.tpl;
    const d = p.replacing ? useWorkout.getState().draft : null;
    return d?.templateId && d.exercises.some((e) => e.exerciseId === p.replacing) ? d.templateId : null;
  });
  const [equipment] = useState(pendingPickEquipment);
  const multi = p.multi === '1';
  const preferred = useMemo(
    () =>
      (p.preferred ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [p.preferred],
  );
  const [sel, setSel] = useState<string[]>([]);

  useEffect(() => {
    // Opened without a pending request (e.g. deep link / reload) → nothing to return to.
    if (!hasPendingPick()) router.back();
  }, []);

  const done = (ids: string[], superset = false) => {
    router.back();
    resolvePick({ ids, superset });
  };

  // Back from "New": a single pick uses the new exercise right away; multi-select adds it to the selection.
  useFocusEffect(
    useCallback(() => {
      const id = takeCreatedExercise();
      if (!id) return;
      if (multi) {
        setSel((s) => (s.includes(id) ? s : [...s, id]));
        toast('New exercise selected');
      } else if (hasPendingPick()) setTimeout(() => done([id]), 0);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [multi]),
  );

  // Toasts clear the floating "Add" buttons.
  useToastBottom(multi && sel.length > 0 ? Math.max(insets.bottom, space.md) + touch.min + 2 : null, useIsFocused());

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top || space.md }}>
      <View style={{ paddingHorizontal: space.lg }}>
        <ScreenHeader
          close
          title={p.title || (multi ? 'Add exercises' : 'Choose exercise')}
          large={false}
          right={<Button title="New" icon="add" size="sm" variant="ghost" style={{ height: touch.min }} onPress={() => router.push({ pathname: '/exercises/edit', params: { from: 'pick' } })} />}
        />
      </View>
      <ExerciseBrowser
        selectable
        multi={multi}
        selected={sel}
        replacing={p.replacing || null}
        preferred={preferred}
        gymId={p.gym || null}
        templateId={templateId}
        equipment={equipment}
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
