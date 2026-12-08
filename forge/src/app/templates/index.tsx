/**
 * My workouts: every saved workout as a card, filtered or grouped by collection, with start,
 * edit, duplicate, favourite, preview, move to collection and share. The Training tab lists
 * the first few; this is the full manager.
 */
import { router } from 'expo-router';

import { MyWorkouts } from '@/features/myworkouts/MyWorkouts';
import { Screen } from '@/ui/layout';
import { IconButton } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';

export default function MyWorkoutsScreen() {
  const { bp, contentWidth } = useBreakpoint();
  const phone = bp === 'phone';
  const cols = phone ? 1 : contentWidth >= 1280 ? 3 : 2;
  return (
    <Screen back title="My workouts" width="wide" right={<IconButton name="add" label="New workout" onPress={() => router.push({ pathname: '/templates/[id]', params: { id: 'new' } })} />}>
      <MyWorkouts cols={cols} wrapChips={!phone} header={false} />
    </Screen>
  );
}
