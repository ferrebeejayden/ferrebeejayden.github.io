import { flushNow } from '@/db/open';
import { applyUpdate } from '@/services/pwa';
import { useWorkout } from '@/state/workout';
import { confirm } from '@/ui/inputs';

/**
 * User-initiated restart into a downloaded update. Warns first when a workout is in progress
 * (the draft is saved and reopens after the restart), saves everything, then switches.
 */
export async function restartToUpdate(): Promise<boolean> {
  if (useWorkout.getState().draft) {
    const ok = await confirm({
      title: 'Workout in progress',
      message: 'Your workout is saved on this device and will reopen exactly where you left it after the restart. The rest timer keeps counting. Restart now to finish updating?',
      confirm: 'Restart now',
      cancel: 'Later',
    });
    if (!ok) return false;
  }
  const saved = await flushNow();
  if (!saved) {
    const ok = await confirm({
      title: 'Latest changes aren’t saved yet',
      message: 'Forge couldn’t save your most recent changes to this device. If you restart now they may be lost. Free up storage or try again first.',
      confirm: 'Restart anyway',
      cancel: 'Not now',
      destructive: true,
    });
    if (!ok) return false;
  }
  return applyUpdate();
}
