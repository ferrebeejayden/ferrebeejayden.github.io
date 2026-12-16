import type { DataCategory } from '@shared/aiTools';
import { useEffect } from 'react';

import { updatePreferences, type AiPermissions } from '@/db/repos/settings';
import { SNAPSHOT_DESCRIPTION } from '@/features/assistant/context';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { useAssistant } from '@/state/assistant';
import { confirm, Segmented, SwitchRow, toast } from '@/ui/inputs';
import { EmptyState, Group, Screen } from '@/ui/layout';
import { Button, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const CATEGORIES: { key: DataCategory; label: string }[] = [
  { key: 'profile', label: 'Profile & goal' },
  { key: 'training', label: 'Training history' },
  { key: 'nutrition', label: 'Food log & targets' },
  { key: 'body', label: 'Body weight & measurements' },
  { key: 'sleep_recovery', label: 'Sleep, heart rate & recovery' },
  { key: 'activity', label: 'Steps & cardio' },
];

export default function AiSettings() {
  const { c } = useTheme();
  const tone = toneColor(c, 'info');
  const prefs = usePrefs();
  const conv = useAssistant((s) => s.conv);
  const clear = useAssistant((s) => s.clear);
  const load = useAssistant((s) => s.load);
  useEffect(load, [load]);
  const setPerm = (k: DataCategory, v: boolean) => updatePreferences({ ai_permissions: { ...prefs.ai_permissions, [k]: v } as AiPermissions });
  const deleteConversation = async () => {
    if (await confirm({ title: 'Delete conversation?', message: 'Removes the messages stored on this device. Anything you applied stays in your log.', confirm: 'Delete', destructive: true })) {
      clear();
      toast('Conversation deleted');
    }
  };

  // Without a server there is nothing to switch on or choose: say so, and keep only what still
  // matters (deleting a conversation saved while a server was set up).
  if (!aiAvailable())
    return (
      <Screen back title="AI assistant">
        <EmptyState
          icon="cloud-offline-outline"
          title="Not available in this copy of Forge"
          message={'The assistant needs an online service that whoever hosts Forge has to set up, and this copy doesn’t have one. Nothing is sent anywhere. Everything else works without it, including quick logging in a workout (“70\u00a0for\u00a08”).'}
        />
        {conv && (
          <InfoSection icon="chatbubbles-outline" iconColor={tone} title="Saved conversation">
            <Button title="Delete conversation" variant="danger" onPress={deleteConversation} />
          </InfoSection>
        )}
      </Screen>
    );

  return (
    <Screen back title="AI assistant" subtitle="Optional, off by default, and limited to what you allow">
      <Group>
        <SwitchRow
          label="Use the assistant"
          value={prefs.ai_enabled}
          onChange={(v) => updatePreferences({ ai_enabled: v })}
          hint="Off by default. Turning it off stops all requests; your data stays on this device."
          icon="sparkles-outline"
        />
      </Group>

      <InfoSection icon="server-outline" iconColor={tone} title="Provider" hint="Keys live only on Forge's server, never in the app.">
        <Segmented
          options={[
            { value: 'anthropic', label: 'Anthropic (Claude)' },
            { value: 'openai', label: 'OpenAI' },
          ]}
          value={prefs.ai_provider}
          onChange={(v) => updatePreferences({ ai_provider: v })}
        />
        <Text variant="caption" tone="faint">
          Applies to new conversations. The server may not have every provider enabled.
        </Text>
      </InfoSection>

      <InfoSection icon="eye-outline" iconColor={tone} title="What the assistant can see" hint="Applies to new conversations. Read only: it cannot change anything without your confirmation.">
        <Group>
          {CATEGORIES.map((cat) => (
            <SwitchRow key={cat.key} label={cat.label} value={!!prefs.ai_permissions[cat.key]} onChange={(v) => setPerm(cat.key, v)} hint={SNAPSHOT_DESCRIPTION[cat.key]} />
          ))}
        </Group>
        <Text variant="caption" tone="faint">
          Always sent: {SNAPSHOT_DESCRIPTION.always}
        </Text>
      </InfoSection>

      <InfoSection icon="help-circle-outline" iconColor={tone} title="How it works">
        <Stack gap={space.xs}>
          {[
            'Your message and a short summary of the data you allow go to Forge’s server, which forwards them to the provider and returns the reply.',
            'When the assistant needs details (say, your last 4 weeks of bench press), it asks the app, and the app answers from this device only within the categories above.',
            'Anything that would change your data (logging a set, a meal or your weight, creating a workout, changing targets) is shown as a card. Nothing is saved until you tap Apply.',
            'Calorie targets below safe minimums, out-of-range values and invented history are rejected by the app, whatever the assistant suggests.',
            'Health data is never used for advertising or sold. Conversations are stored on this device; Forge’s server keeps only request counts for rate limiting.',
          ].map((t) => (
            <Text key={t} variant="small" tone="muted">
              • {t}
            </Text>
          ))}
        </Stack>
      </InfoSection>

      <InfoSection icon="chatbubbles-outline" iconColor={tone} title="Conversation">
        <Text variant="small" tone="muted">
          {conv ? `${conv.items.filter((i) => i.role === 'user').length} messages in the current conversation${conv.model ? ` · ${conv.model}` : ''}.` : 'No saved conversation.'}
        </Text>
        <Button
          title="Delete conversation"
          variant="danger"
          disabled={!conv}
          onPress={deleteConversation}
        />
      </InfoSection>
    </Screen>
  );
}
