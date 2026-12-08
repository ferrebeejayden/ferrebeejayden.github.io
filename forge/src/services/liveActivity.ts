/** Live Activity bridge — no-op outside iOS (see liveActivity.ios.tsx). */
export interface RestActivityProps {
  startedAt: number;
  endsAt: number;
  title: string;
  subtitle: string;
  paused: boolean;
  remainingSec: number;
  /** The user's accent as `#rrggbb` (fitted for a dark background). */
  accent?: string;
}

export function startRestActivity(_p: RestActivityProps): void {}
export function updateRestActivity(_p: RestActivityProps): void {}
export function endRestActivity(): void {}
export const liveActivitiesSupported = false;
