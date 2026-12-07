import { useState } from 'react';

import { DashboardEditor } from '@/features/home/DashboardEditor';
import { Screen } from '@/ui/layout';

/** Settings › Home dashboard: show, hide, reorder and resize Home widgets. */
export default function DashboardSettings() {
  const [dragging, setDragging] = useState(false);
  return (
    <Screen back title="Home dashboard" scrollProps={{ scrollEnabled: !dragging }}>
      <DashboardEditor onDragChange={setDragging} />
    </Screen>
  );
}
