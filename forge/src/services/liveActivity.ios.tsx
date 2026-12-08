/**
 * iOS Lock Screen / Dynamic Island rest timer (expo-widgets Live Activity).
 * Requires a development build (not Expo Go) and iOS 16.2+. The countdown text is rendered
 * by SwiftUI (`timerInterval`), so it keeps ticking while the app is suspended.
 */
import { HStack, Text, VStack, Spacer } from '@expo/ui/swift-ui';
import { font, foregroundStyle, monospacedDigit } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivity } from 'expo-widgets';

import type { RestActivityProps } from './liveActivity';

export type { RestActivityProps };

const RestTimerActivity = createLiveActivity<RestActivityProps>('RestTimer', (p) => {
  'widget';
  const tint = p.accent ?? '#8AA9E3';
  const range = { lower: new Date(p.startedAt), upper: new Date(p.endsAt) };
  const mm = Math.floor(p.remainingSec / 60);
  const ss = String(p.remainingSec % 60).padStart(2, '0');
  const timer = p.paused ? (
    <Text modifiers={[monospacedDigit(), font({ size: 34, weight: 'bold' })]}>{`${mm}:${ss}`}</Text>
  ) : (
    <Text timerInterval={range} countsDown modifiers={[monospacedDigit(), font({ size: 34, weight: 'bold' }), foregroundStyle(tint)]} />
  );
  return {
    banner: (
      <HStack>
        <VStack alignment="leading">
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(tint)]}>{p.paused ? 'REST PAUSED' : 'REST'}</Text>
          <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{p.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{p.subtitle}</Text>
        </VStack>
        <Spacer />
        {timer}
      </HStack>
    ),
    compactLeading: <Text modifiers={[foregroundStyle(tint), font({ size: 13, weight: 'semibold' })]}>Rest</Text>,
    compactTrailing: p.paused ? <Text modifiers={[monospacedDigit()]}>{`${mm}:${ss}`}</Text> : <Text timerInterval={range} countsDown modifiers={[monospacedDigit(), foregroundStyle(tint)]} />,
    minimal: p.paused ? <Text>{`${mm}`}</Text> : <Text timerInterval={range} countsDown modifiers={[monospacedDigit(), font({ size: 12 })]} />,
    expandedLeading: <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{p.title}</Text>,
    expandedTrailing: timer,
    expandedBottom: <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{p.subtitle}</Text>,
  };
});

let current: LiveActivity<RestActivityProps> | null = null;

export const liveActivitiesSupported = true;

export function startRestActivity(p: RestActivityProps): void {
  try {
    if (current) {
      void current.update(p, new Date(p.endsAt + 60_000));
      return;
    }
    current = RestTimerActivity.start(p, 'forge://workout', new Date(p.endsAt + 60_000));
  } catch {
    current = null; // Live Activities disabled by the user or unsupported device.
  }
}

export function updateRestActivity(p: RestActivityProps): void {
  if (!current) return startRestActivity(p);
  try {
    void current.update(p, new Date(p.endsAt + 60_000));
  } catch {
    current = null;
  }
}

export function endRestActivity(): void {
  const a = current;
  current = null;
  try {
    void a?.end('immediate');
  } catch {
    // ignore
  }
}
