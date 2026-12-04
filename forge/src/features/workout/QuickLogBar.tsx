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

const EXAMPLES = ['same again', 'failure', 'add a set', 'next exercise', 'skip rest', 'undo'];

/**
 * Type or dictate sets in plain language ("60 for 11", "70x8", "same again", "next
 * exercise"). Runs entirely on the device, offline; voice uses the keyboard's dictation (no
 * extra permissions). The optional assistant is only offered when it has been turned on.
 */
export function QuickLogBar({ onClose, onFinish }: { onClose: () => void; onFinish: () => void }) {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const [res, setRes] = useState<QuickLogResult | null>(null);
  const aiOn = usePrefs().ai_enabled && aiAvailable();

  const submit = (t = text) => {
    if (!t.trim()) return;
    const r = quickLog(t);
    setRes(r);
    haptic(r.ok ? 'success' : 'warning');
    if (r.ok) setText('');
    if (r.action === 'finish') onFinish();
  };

  return (
    <View style={{ gap: space.xs }}>
      {res ? (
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
      ) : (
        <Row gap={space.xs} wrap>
          {EXAMPLES.map((e) => (
            <Chip key={e} label={e} onPress={() => submit(e)} />
          ))}
        </Row>
      )}
      <Row gap={space.xs}>
        <TextInput
          autoFocus
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => submit()}
          placeholder="e.g. 70x8 · 40 per side for 10 warm-up"
          placeholderTextColor={c.textFaint}
          returnKeyType="send"
          enterKeyHint="send"
          autoCapitalize="none"
          autoCorrect={false}
          submitBehavior="submit"
          accessibilityLabel="Describe your set"
          style={{ flex: 1, minWidth: 0, height: 48, borderRadius: radius.pill, backgroundColor: c.surface, color: c.text, paddingHorizontal: space.md, fontSize: 16 }}
        />
        <Pressable
          onPress={() => submit()}
          accessibilityRole="button"
          accessibilityLabel="Log it"
          style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="arrow-up" size={22} color={c.onAccent} />
        </Pressable>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close quick log" style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={22} color={c.textMuted} />
        </Pressable>
      </Row>
      <Text variant="caption" tone="faint">
        Works offline. Tap the keyboard’s microphone to dictate. Nothing is logged unless you said it.
      </Text>
    </View>
  );
}
