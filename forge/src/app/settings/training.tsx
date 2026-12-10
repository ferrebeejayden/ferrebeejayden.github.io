import { useState } from 'react';
import { Platform } from 'react-native';

import { formatDuration } from '@/core/dates';
import { fromKg, STANDARD_PLATES_KG, STANDARD_PLATES_LB, toKg, trimNumber } from '@/core/units';
import { getPreferences, updatePreferences } from '@/db/repos/settings';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { notificationState, requestNotificationPermission, unlockRestAudio, playRestBeep, vibrate, type WebNotificationState } from '@/services/restAlert';
import { usePrefs } from '@/hooks/usePrefs';
import { NumberField, Segmented, Stepper, SwitchRow } from '@/ui/inputs';
import { Group, Screen } from '@/ui/layout';
import { Button, Chip, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const EXTRA_PLATES_LB = [100, 55, 1.25, 0.5];
const EXTRA_PLATES_KG = [50, 0.5, 0.25];

export default function TrainingSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'strength');
  const p = usePrefs();
  const u = p.unit_weight;
  const all = [...(u === 'kg' ? [...STANDARD_PLATES_KG, ...EXTRA_PLATES_KG] : [...STANDARD_PLATES_LB, ...EXTRA_PLATES_LB])].sort((a, b) => b - a);
  const plates = p.plates.length ? p.plates : u === 'kg' ? STANDARD_PLATES_KG : STANDARD_PLATES_LB;
  const [bar, setBar] = useState<number | null>(Number(trimNumber(fromKg(p.bar_weight_kg, u), 2)));

  return (
    <Screen back title="Workout settings" subtitle="Rest timer, barbell and plates">
      <InfoSection icon="timer-outline" iconColor={tone} title="Rest timer">
        <Segmented
          options={[
            { value: 'smart', label: 'Smart rest' },
            { value: 'fixed', label: 'Fixed' },
          ]}
          value={p.rest_strategy}
          onChange={(v) => updatePreferences({ rest_strategy: v })}
        />
        <Text variant="caption" tone="faint">
          {p.rest_strategy === 'smart'
            ? 'Smart rest suggests longer rests for heavy compound sets and shorter rests for isolation, warm-ups and supersets. You can always adjust or skip.'
            : 'Every set uses your default rest unless the exercise has its own rest time.'}
        </Text>
        {/* Visible labels: two bare "02:00" / "01:00" steppers did not say which rest they set. */}
        <Stepper showLabel label="Default rest" value={p.default_rest_sec} step={15} min={15} max={600} format={(v) => formatDuration(v)} onChange={(v) => updatePreferences({ default_rest_sec: v })} />
        <Stepper showLabel label="Warm-up rest" value={p.warmup_rest_sec} step={15} min={0} max={300} format={(v) => formatDuration(v)} onChange={(v) => updatePreferences({ warmup_rest_sec: v })} />
        <Group>
          <SwitchRow label="Start timer when a set is ticked" value={p.auto_rest_timer} onChange={(v) => updatePreferences({ auto_rest_timer: v })} />
          <SwitchRow label="Count up after rest ends" hint="Shows how long you've been resting past the target." value={p.timer_count_up} onChange={(v) => updatePreferences({ timer_count_up: v })} />
          <SwitchRow
            label="Keep screen on during workouts"
            hint={Platform.OS === 'web' ? 'Uses the browser’s screen wake lock while the workout is open (Chrome, Edge, Safari 16.4+). It is re-requested when you come back to the tab.' : undefined}
            value={p.keep_awake}
            onChange={(v) => updatePreferences({ keep_awake: v })}
          />
        </Group>
        {Platform.OS === 'web' && <WebRestAlerts />}
      </InfoSection>

      <InfoSection icon="game-controller-outline" iconColor={tone} title="Rest-time games">
        <Group>
          {/* Just for fun: games never give XP, levels, achievements or rewards (see docs/16-MINIGAMES.md). */}
          <SwitchRow
            label="Games while resting"
            hint={
              p.progression.gameFeatures
                ? 'Adds “Play while resting” to the rest timer: Snake, Plate Merge, Memory match and Reaction. Just for fun: no XP, levels or rewards.'
                : 'Off because game features are off in Settings → Progression.'
            }
            disabled={!p.progression.gameFeatures}
            value={p.progression.minigames}
            onChange={(v) => updatePreferences({ progression: { ...getPreferences().progression, minigames: v } })}
          />
        </Group>
      </InfoSection>

      <InfoSection icon="barbell-outline" iconColor={tone} title="Barbell & plates" hint="Used by the plate calculator and warm-up generator.">
        <NumberField label={`Bar weight (${u})`} value={bar} onChangeValue={setBar} onBlur={() => bar != null && bar >= 0 && updatePreferences({ bar_weight_kg: toKg(bar, u) })} />
        <Text variant="smallStrong">Plates available (per side)</Text>
        <Row gap={space.xs} wrap>
          {all.map((pl) => {
            const on = plates.includes(pl);
            return (
              <Chip
                key={pl}
                label={`${trimNumber(pl, 2)} ${u}`}
                selected={on}
                onPress={() => {
                  const next = on ? plates.filter((x) => x !== pl) : [...plates, pl];
                  if (next.length) updatePreferences({ plates: next.sort((a, b) => b - a) });
                }}
              />
            );
          })}
        </Row>
      </InfoSection>

      <InfoSection icon="trending-up-outline" iconColor={tone} title="Progression">
        <Text variant="small" tone="muted">
          Suggestions appear as targets inside the workout. Weight is never increased automatically: you decide each set. Change the method for an exercise from its menu during a workout, or when you edit a saved
          workout.
        </Text>
      </InfoSection>
    </Screen>
  );
}

/** Browser rest alerts: what works, and a button to allow notifications. */
function WebRestAlerts() {
  const [perm, setPerm] = useState<WebNotificationState>(() => notificationState());
  return (
    <Stack gap={space.xs}>
      <Text variant="smallStrong">Rest alerts in the browser</Text>
      <Text variant="caption" tone="muted">
        When rest ends Forge beeps (sound on) and vibrates where the phone supports it (Android). If Forge is open in another tab or behind another app and the browser is still running it, a notification is shown. iPhone
        and iPad pause web apps in the background, so there the alert comes when you return to Forge — the timer itself stays correct.
      </Text>
      <Row gap={space.sm} wrap>
        {perm === 'default' && (
          <Button
            title="Allow rest notifications"
            size="sm"
            variant="tonal"
            onPress={async () => {
              unlockRestAudio();
              setPerm(await requestNotificationPermission());
            }}
          />
        )}
        <Button
          title="Test alert"
          size="sm"
          variant="secondary"
          onPress={() => {
            unlockRestAudio();
            setTimeout(() => {
              playRestBeep();
              vibrate();
            }, 150);
          }}
        />
      </Row>
      {perm === 'granted' && (
        <Text variant="caption" tone="success">
          Notifications allowed.
        </Text>
      )}
      {perm === 'denied' && (
        <Text variant="caption" tone="warning">
          Notifications are blocked for this site — change it in the browser’s site settings.
        </Text>
      )}
      {perm === 'unsupported' && (
        <Text variant="caption" tone="faint">
          This browser doesn’t offer notifications here (on iPhone they need Forge added to the Home Screen, iOS 16.4+).
        </Text>
      )}
    </Stack>
  );
}
