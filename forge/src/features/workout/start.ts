import { router } from 'expo-router';

import { useWorkout } from '@/state/workout';
import { confirm } from '@/ui/inputs';

/** Start a template workout (asks first if another workout is in progress). */
export function startTemplateFlow(templateId: string, opts: { scheduledId?: string | null; programId?: string | null; deload?: boolean } = {}) {
  const w = useWorkout.getState();
  const go = () => {
    if (useWorkout.getState().startTemplate(templateId, opts)) router.push('/workout');
  };
  if (w.draft) {
    void confirm({ title: 'Workout in progress', message: `Finish or discard “${w.draft.name}” before starting another. Open it now?`, confirm: 'Open workout' }).then((ok) => ok && router.push('/workout'));
    return;
  }
  go();
}

/** Start (or resume) an empty workout. */
export function startEmptyFlow() {
  if (useWorkout.getState().draft) return router.push('/workout');
  useWorkout.getState().startEmpty();
  router.push('/workout');
}

