import { router } from 'expo-router';

import { EmptyState, Screen } from '@/ui/layout';

/** Training plan library (premade plans and the guided plan builder). */
export default function PlansScreen() {
  return (
    <Screen title="Explore training plans" back width="wide">
      <EmptyState icon="calendar-outline" title="Training plans" message="Premade plans are on the way." action="Build a training plan" onAction={() => router.push('/programs/edit')} />
    </Screen>
  );
}
