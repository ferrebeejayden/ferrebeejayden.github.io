import { router } from 'expo-router';

import type { ExerciseLookup, PlanSession } from '@/core/training/planTypes';
import { emptyDraft } from '@/core/workout';
import { toTemplateExercises } from '@/db/repos/premade';
import { buildDraftExercise, currentBuildContext } from '@/features/workout/build';
import { useWorkout } from '@/state/workout';
import { confirm, toast } from '@/ui/inputs';

/**
 * Starts a premade (or customised) session right away without saving it to My workouts.
 * Loads and progression come from the user's history for each exercise, as for any workout.
 */
export function startPlanSession(s: PlanSession, lookup: ExerciseLookup): void {
  const w = useWorkout.getState();
  if (w.draft) {
    void confirm({ title: 'Workout in progress', message: `Finish or discard “${w.draft.name}” before starting another. Open it now?`, confirm: 'Open workout' }).then((ok) => ok && router.push('/workout'));
    return;
  }
  const ctx = currentBuildContext();
  const d = emptyDraft(s.name);
  d.gymId = ctx.gymId;
  for (const te of toTemplateExercises(s, lookup)) {
    const e = buildDraftExercise(te.exerciseId, ctx, te);
    if (e) d.exercises.push(e);
  }
  if (!d.exercises.length) {
    toast('None of these exercises are available');
    return;
  }
  useWorkout.getState().startDraft(d);
  router.push('/workout');
}
