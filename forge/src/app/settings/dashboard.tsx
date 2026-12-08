import { useState } from 'react';

import { HomeEditor } from '@/features/home/HomeEditor';
import { useToday } from '@/hooks/useToday';
import { Screen } from '@/ui/layout';

/**
 * Settings › Home dashboard: the same editor Home opens in place (add, remove, move and resize
 * widgets, layouts, restore default). Changes save as they're made.
 */
export default function DashboardSettings() {
  const t = useToday();
  const [dragging, setDragging] = useState(false);
  return (
    <Screen back title="Home dashboard" width="wide" scrollProps={{ scrollEnabled: !dragging }}>
      <HomeEditor date={t} onDragChange={setDragging} />
    </Screen>
  );
}
