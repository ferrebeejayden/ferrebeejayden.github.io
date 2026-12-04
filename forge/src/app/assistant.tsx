import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native';

import type { AiTask } from '@shared/aiTools';

import { updatePreferences } from '@/db/repos/settings';
import { parseProposal } from '@/features/assistant/actions';
import { suggestions } from '@/features/assistant/context';
import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { pickAssistantPhoto } from '@/services/ai/photo';
import { useAssistant, type ChatItem } from '@/state/assistant';
import { useWorkout } from '@/state/workout';
import { Sheet, TextField, toast } from '@/ui/inputs';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Badge, Button, Card, Chip, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const TOOL_NAMES: Record<string, string> = {
  search_exercises: 'exercise library',
  get_training_history: 'workouts',
  get_exercise_progress: 'exercise progress',
  get_weekly_volume: 'weekly volume',
  get_nutrition_log: 'food log',
  search_foods: 'food database',
  get_body_metrics: 'body metrics',
  get_sleep_recovery: 'sleep & recovery',
  get_activity: 'activity',
};

/** Minimal formatting for model text: **bold** and "- " bullets. */
function Rich({ text }: { text: string }) {
  return (
    <Stack gap={4}>
      {text.split('\n').map((line, i) => {
        const bullet = /^\s*[-*•]\s+/.test(line);
        const body = bullet ? line.replace(/^\s*[-*•]\s+/, '') : line.replace(/^#+\s*/, '');
        if (!body.trim()) return <View key={i} style={{ height: 2 }} />;
        const parts = body.split('**');
        return (
          <Text key={i} variant="body" style={bullet ? { paddingLeft: space.md } : undefined}>
            {bullet ? '•  ' : ''}
            {parts.map((p, j) => (
              <Text key={j} variant={j % 2 ? 'bodyStrong' : 'body'}>
                {p}
              </Text>
            ))}
          </Text>
        );
      })}
    </Stack>
  );
}

function ActionsCard({ item }: { item: ChatItem }) {
  const { c } = useTheme();
  const status = useAssistant((s) => s.conv?.actionStatus ?? {});
  const applyAction = useAssistant((s) => s.applyAction);
  const dismissAction = useAssistant((s) => s.dismissAction);
  const undoAction = useAssistant((s) => s.undoAction);
  const canUndo = useAssistant((s) => s.conv?.undo ?? {});
  const parsed = useMemo(() => parseProposal(item.proposal), [item.proposal]);
  const pending = parsed.actions.filter((a) => !a.invalid && !status[`${item.id}:${a.key}`]);
  const apply = (key: string) => {
    const msg = applyAction(item.id, key);
    toast(msg ?? 'Could not apply that change');
  };
  return (
    <Card level={2} style={{ borderWidth: 1, borderColor: c.borderStrong }}>
      <Stack gap={space.sm}>
        <Row gap={space.xs}>
          <Icon name="checkmark-done-outline" size={18} color={c.accent} />
          <Text variant="smallStrong" style={{ flex: 1 }}>
            {item.text}
          </Text>
        </Row>
        {parsed.actions.map((a) => {
          const st = status[`${item.id}:${a.key}`];
          return (
            <View key={a.key} style={{ borderRadius: radius.md, backgroundColor: c.surface, padding: space.md, gap: space.xs, opacity: st === 'dismissed' ? 0.5 : 1 }}>
              <Row justify="space-between" align="flex-start">
                <Stack gap={2} style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{a.title}</Text>
                  <Text variant="small" tone={a.invalid ? 'warning' : 'muted'}>
                    {a.detail}
                  </Text>
                </Stack>
                {a.estimated && !st && <Badge label="Estimate" tone="warning" />}
              </Row>
              {a.invalid ? (
                <Text variant="caption" tone="faint">
                  Not applied: Forge only saves values that pass its checks.
                </Text>
              ) : st ? (
                <Row gap={space.xs}>
                  <Icon
                    name={st === 'applied' ? 'checkmark-circle' : st === 'failed' ? 'alert-circle' : st === 'undone' ? 'arrow-undo-outline' : 'close-circle-outline'}
                    size={16}
                    color={st === 'applied' ? c.success : st === 'failed' ? c.danger : c.textMuted}
                  />
                  <Text variant="caption" tone={st === 'applied' ? 'success' : 'muted'} style={{ flex: 1 }}>
                    {st === 'applied' ? 'Saved' : st === 'failed' ? 'Failed to save' : st === 'undone' ? 'Undone' : 'Dismissed'}
                  </Text>
                  {st === 'applied' && canUndo[`${item.id}:${a.key}`] && (
                    <Button
                      title="Undo"
                      size="sm"
                      variant="ghost"
                      icon="arrow-undo-outline"
                      onPress={() => toast(undoAction(item.id, a.key) ? 'Undone' : 'This can no longer be undone here. Edit it from its screen instead.')}
                    />
                  )}
                </Row>
              ) : (
                <Row gap={space.sm}>
                  <Button title="Apply" size="sm" icon="checkmark" onPress={() => apply(a.key)} />
                  <Button title="Dismiss" size="sm" variant="ghost" onPress={() => dismissAction(item.id, a.key)} />
                </Row>
              )}
            </View>
          );
        })}
        {pending.length > 1 && (
          <Button title={`Apply all ${pending.length}`} variant="secondary" size="sm" onPress={() => (pending.forEach((a) => applyAction(item.id, a.key)), toast(`${pending.length} changes saved`))} />
        )}
      </Stack>
    </Card>
  );
}

function Bubble({ item, onRetry }: { item: ChatItem; onRetry: () => void }) {
  const { c } = useTheme();
  if (item.role === 'actions') return <ActionsCard item={item} />;
  if (item.role === 'notice')
    return (
      <Text variant="caption" tone="faint" center>
        {item.text}
      </Text>
    );
  if (item.role === 'error')
    return (
      <Card level={2}>
        <Row gap={space.sm} align="flex-start">
          <Icon name="cloud-offline-outline" size={18} color={c.warning} />
          <Stack gap={space.xs} style={{ flex: 1 }}>
            <Text variant="small">{item.text}</Text>
            <Button title="Try again" size="sm" variant="secondary" onPress={onRetry} style={{ alignSelf: 'flex-start' }} />
          </Stack>
        </Row>
      </Card>
    );
  const mine = item.role === 'user';
  return (
    <Stack gap={4} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
      {item.tools?.length ? (
        <Text variant="caption" tone="faint">
          Looked at: {item.tools.map((t) => TOOL_NAMES[t] ?? t).join(', ')}
        </Text>
      ) : null}
      <View
        style={{
          maxWidth: '88%',
          backgroundColor: mine ? c.accentDim : c.surface,
          borderRadius: radius.lg,
          borderBottomRightRadius: mine ? radius.sm : radius.lg,
          borderBottomLeftRadius: mine ? radius.lg : radius.sm,
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
        }}
      >
        {item.photo && (
          <Row gap={4}>
            <Icon name="camera-outline" size={14} color={c.textMuted} />
            <Text variant="caption" tone="muted">
              Photo attached
            </Text>
          </Row>
        )}
        {mine ? <Text variant="body">{item.text}</Text> : <Rich text={item.text} />}
      </View>
    </Stack>
  );
}

function ConsentCard() {
  const prefs = usePrefs();
  const allowed = Object.entries(prefs.ai_permissions)
    .filter(([, v]) => v)
    .map(([k]) => k.replace('_', ' & '));
  return (
    <Card>
      <Stack gap={space.sm}>
        <Text variant="h2">Turn on the assistant?</Text>
        <Text variant="small" tone="muted">
          The assistant answers questions about your training and nutrition, builds workouts, and turns sentences like “bench 80 for 8” into logs you confirm.
        </Text>
        <Stack gap={4}>
          <Text variant="smallStrong">What is sent</Text>
          <Text variant="small" tone="muted">
            Your messages, plus only the data you allow ({allowed.join(', ') || 'none yet'}). It goes to Forge's server and then to {prefs.ai_provider === 'openai' ? 'OpenAI' : 'Anthropic'} to generate a reply. It is not
            used for advertising or sold.
          </Text>
          <Text variant="smallStrong">What never happens</Text>
          <Text variant="small" tone="muted">
            Nothing is saved to your log until you tap Apply. Everything else in Forge works without the assistant or a connection.
          </Text>
        </Stack>
        <Row gap={space.sm}>
          <Button title="Turn on" onPress={() => updatePreferences({ ai_enabled: true })} style={{ flex: 1 }} />
          <Button title="Choose data" variant="secondary" onPress={() => router.push('/settings/ai')} style={{ flex: 1 }} />
        </Row>
      </Stack>
    </Card>
  );
}

export default function Assistant() {
  const { c } = useTheme();
  const prefs = usePrefs();
  const params = useLocalSearchParams<{ text?: string; task?: string; photo?: string }>();
  const { conv, busy, status, load, send, stop, clear } = useAssistant();
  const hasDraft = useWorkout((s) => !!s.draft);
  const [draft, setDraft] = useState(params.text ?? '');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sentParam = useRef(false);
  const available = aiAvailable();
  const ready = prefs.ai_enabled && available;
  const task: AiTask = params.task === 'log' ? 'log' : 'chat';
  const [photoSheet, setPhotoSheet] = useState(false);
  const openedPhoto = useRef(false);

  useEffect(load, [load]);
  useEffect(() => {
    if (ready && params.text && params.task === 'log' && !sentParam.current) {
      sentParam.current = true;
      setDraft('');
      void send(params.text, { task });
    }
  }, [ready, params.text, params.task, send, task]);

  useEffect(() => {
    if (ready && params.photo && !openedPhoto.current) {
      openedPhoto.current = true;
      setPhotoSheet(true);
    }
  }, [ready, params.photo]);

  const attachPhoto = async (source: 'camera' | 'library') => {
    setPhotoSheet(false);
    const r = await pickAssistantPhoto(source);
    if (!r.ok) {
      if (r.reason === 'denied') toast(source === 'camera' ? 'Camera access is off for Forge in system settings' : 'Photo access is off for Forge in system settings');
      else if (r.reason === 'too_large') toast('That photo is too large to send');
      else if (r.reason === 'error') toast('Could not use that photo');
      return;
    }
    const t = draft;
    setDraft('');
    void send(t, { task, image: r.image });
  };

  const submit = (t = draft) => {
    if (!t.trim() || busy) return;
    setDraft('');
    void send(t, { task });
  };
  const items = conv?.items ?? [];
  const lastUser = [...items].reverse().find((i) => i.role === 'user');
  const perms = conv?.permissions ?? prefs.ai_permissions;

  return (
    <Screen
      back
      title="Assistant"
      largeTitle={false}
      scroll={false}
      right={
        <>
          {!!items.length && <IconButton name="create-outline" label="New conversation" onPress={clear} disabled={busy} />}
          <IconButton name="options-outline" label="Assistant settings" onPress={() => router.push('/settings/ai')} />
        </>
      }
      footer={
        ready ? (
          <Stack gap={space.xs}>
            <Row gap={space.sm} align="flex-end">
              <IconButton name="camera-outline" label="Attach a food photo" size={26} onPress={() => setPhotoSheet(true)} disabled={busy} />
              <TextField
                containerStyle={{ flex: 1 }}
                value={draft}
                onChangeText={setDraft}
                placeholder={hasDraft ? '“Incline press 70 for 7”' : 'Ask or log anything'}
                multiline
                maxLength={2000}
                returnKeyType="send"
                blurOnSubmit
                onSubmitEditing={() => submit()}
                accessibilityLabel="Message"
              />
              {busy ? (
                <IconButton name="stop-circle" label="Stop" size={30} color={c.danger} onPress={stop} />
              ) : (
                <IconButton name="arrow-up-circle" label="Send" size={34} color={draft.trim() ? c.accent : c.textFaint} onPress={() => submit()} disabled={!draft.trim()} />
              )}
            </Row>
            <Text variant="caption" tone="faint" center>
              AI can be wrong. Nothing is saved until you tap Apply. Not medical advice.
            </Text>
            <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Food photo">
              <Stack gap={space.md}>
                <Text variant="small" tone="muted">
                  The assistant estimates what’s on the plate, or reads a nutrition label, and prepares entries for you to check. Photo estimates are rough, so adjust portions before applying. The photo is sent with this
                  one message and isn’t stored.
                </Text>
                <Group>
                  {Platform.OS !== 'web' && <ListRow icon="camera-outline" title="Take photo" onPress={() => void attachPhoto('camera')} />}
                  <ListRow icon="images-outline" title="Choose from library" onPress={() => void attachPhoto('library')} />
                </Group>
              </Stack>
            </Sheet>
          </Stack>
        ) : undefined
      }
    >
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: space.md, paddingBottom: space.lg }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
      >
        {!available ? (
          <Card>
            <Stack gap={space.sm}>
              <Row gap={space.sm}>
                <Icon name="cloud-offline-outline" color={c.warning} />
                <Text variant="h3">Assistant isn’t available</Text>
              </Row>
              <Text variant="small" tone="muted">
                The assistant runs on Forge’s online service, and this version of the app isn’t connected to it. Your logs stay on this device.
              </Text>
              <Text variant="small" tone="muted">
                Everything else works offline, including quick logging in a workout (“70 for 8”).
              </Text>
              {__DEV__ && (
                <Text variant="caption" tone="faint">
                  Developers: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to enable it. AI keys are never stored in the app.
                </Text>
              )}
            </Stack>
          </Card>
        ) : !prefs.ai_enabled ? (
          <ConsentCard />
        ) : null}

        {ready && !items.length && (
          <Stack gap={space.md} style={{ paddingTop: space.lg }}>
            <Stack gap={space.xs} style={{ alignItems: 'center' }}>
              <Icon name="sparkles" size={28} color={c.accent} />
              <Text variant="h2" center>
                How can I help?
              </Text>
              <Text variant="small" tone="muted" center>
                I can see:{' '}
                {Object.entries(perms)
                  .filter(([, v]) => v)
                  .map(([k]) => k.replace('_', ' & '))
                  .join(', ') || 'only your messages'}
                .
              </Text>
            </Stack>
            <Row gap={space.xs} wrap justify="center">
              {suggestions(perms, hasDraft).map((s) => (
                <Chip key={s} label={s} onPress={() => submit(s)} style={{ minHeight: 44 }} />
              ))}
            </Row>
          </Stack>
        )}

        {items.map((i) => (
          <Bubble key={i.id} item={i} onRetry={() => lastUser && void send(lastUser.text)} />
        ))}

        {busy && (
          <Row gap={space.sm} accessibilityLiveRegion="polite">
            <ActivityIndicator color={c.accent} />
            <Text variant="small" tone="muted">
              {status ?? 'Thinking'}…
            </Text>
          </Row>
        )}
      </ScrollView>
    </Screen>
  );
}
