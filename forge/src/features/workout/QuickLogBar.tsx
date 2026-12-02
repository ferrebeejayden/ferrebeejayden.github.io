import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { usePrefs } from '@/hooks/usePrefs';
import { aiAvailable } from '@/services/ai/client';
import { haptic } from '@/services/haptics';
import { useWorkout } from '@/state/workout';
import { Chip, Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

import { quickLog, type QuickLogResult } from './quickLog';

/**
 * Type or dictate sets in plain language ("60 for 11", "Got 7"). Voice uses the system
 * keyboard's dictation (no extra permissions); works offline.
 */
export function QuickLogBar() {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const [res, setRes] = useState<QuickLogResult | null>(null);
  const [open, setOpen] = useState(false);
  const aiOn = usePrefs().ai_enabled && aiAvailable();

  const submit = (t = text) => {
    if (!t.trim()) return;
    const r = quickLog(t);
    setRes(r);
    haptic(r.ok ? 'success' : 'warning');
    if (r.ok) setText('');
  };

  if (!open)
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Log sets by typing or voice"
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 44, borderRadius: radius.pill, backgroundColor: c.surface, paddingHorizontal: space.md }}
      >
        <Icon name="chatbubble-ellipses-outline" size={18} color={c.accent} />
        <Text variant="small" tone="muted">
          Log by voice or text — “60 for 11”, “Got 7”
        </Text>
      </Pressable>
    );

  return (
    <View style={{ gap: space.xs }}>
      {res && (
        <View style={{ gap: space.xs }}>
          <Text variant="small" tone={res.ok ? 'accent' : 'warning'} accessibilityLiveRegion="polite">
            {res.message}
          </Text>
          {res.candidates?.length ? (
            <Row gap={space.xs} wrap>
              {res.candidates.map((cnd) => (
                <Chip
                  key={cnd.id}
                  label={cnd.name}
                  onPress={() => {
                    const ids = useWorkout.getState().addExercises([cnd.id]);
                    setRes({ ok: true, message: ids.length ? `Added ${cnd.name}. Now say the set.` : 'Couldn’t add it.' });
                  }}
                />
              ))}
            </Row>
          ) : null}
          {!res.ok && aiOn && text.trim() ? <Chip icon="sparkles-outline" label="Ask the assistant" onPress={() => router.push({ pathname: '/assistant', params: { text: text.trim(), task: 'log' } })} /> : null}
        </View>
      )}
      <Row gap={space.xs}>
        <TextInput
          autoFocus
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => submit()}
          placeholder="e.g. Incline press, warm-up 40 per side for 10"
          placeholderTextColor={c.textFaint}
          returnKeyType="send"
          blurOnSubmit={false}
          accessibilityLabel="Describe your set"
          style={{ flex: 1, height: 44, borderRadius: radius.pill, backgroundColor: c.surface, color: c.text, paddingHorizontal: space.md, fontSize: 15 }}
        />
        <Pressable
          onPress={() => submit()}
          accessibilityRole="button"
          accessibilityLabel="Log it"
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="arrow-up" size={20} color={c.onAccent} />
        </Pressable>
        <Pressable onPress={() => (setOpen(false), setRes(null))} accessibilityRole="button" accessibilityLabel="Close quick log" style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={20} color={c.textMuted} />
        </Pressable>
      </Row>
      <Text variant="caption" tone="faint">
        Tip: tap the microphone on your keyboard to dictate. Nothing is logged unless you said it.
      </Text>
    </View>
  );
}
