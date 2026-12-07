/** Small pieces shared by the builder's cards, sheets and panels. */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { cleanRepInput, parseRepTarget, setRepText, type RepTarget } from '@/core/training/builder';
import { TextField, type FieldProps } from '@/ui/inputs';
import { Icon, Row, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space, touch } from '@/ui/tokens';

/**
 * Says where a value comes from: the workout default ("Default") or the exercise's own value
 * ("Custom", with a way back to the default). Text, not colour alone.
 */
export function SourceTag({ inherited, hasDefault, onReset, label }: { inherited: boolean; hasDefault: boolean; onReset?: () => void; label: string }) {
  const { c } = useTheme();
  if (!hasDefault) return null;
  if (inherited)
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.surface3 }}>
        <Icon name="git-merge-outline" size={12} color={c.textMuted} />
        <Text variant="caption" tone="muted" weight="600">
          Workout default
        </Text>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} is custom. Use the workout default`}
      onPress={onReset}
      style={({ pressed }) => ({ minHeight: touch.min, marginVertical: -10, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.accentDim }}>
        <Text variant="caption" tone="accent" weight="700">
          Custom
        </Text>
        <Icon name="refresh" size={12} color={c.accent} />
      </View>
    </Pressable>
  );
}

/** Label row for a block in a sheet: title, optional trailing content. */
export function BlockTitle({ title, children, icon }: { title: string; children?: ReactNode; icon?: IconName }) {
  const { c } = useTheme();
  return (
    <Row justify="space-between" gap={space.sm} style={{ minHeight: 28 }}>
      <Row gap={6} style={{ flexShrink: 1 }}>
        {icon && <Icon name={icon} size={16} color={c.textMuted} />}
        <Text variant="smallStrong" tone="muted" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {title}
        </Text>
      </Row>
      {children}
    </Row>
  );
}

/**
 * Reps box that understands "6-8", "6–8", "6.8" and "10". Empty means "follow the exercise"
 * (its range is the placeholder). Commits only readable values.
 */
export function RepField({
  value,
  onChangeReps,
  placeholder,
  ...rest
}: Omit<FieldProps, 'value' | 'onChangeText' | 'onChange'> & { value: { targetReps: number | null; repMin?: number | null; repMax?: number | null }; onChangeReps: (v: RepTarget) => void }) {
  const shown = setRepText(value);
  const [text, setText] = useState(shown);
  useEffect(() => {
    // Keep what is being typed ("6-") intact; follow outside changes (bulk edits, copied sets).
    setText((t) => {
      const parsed = parseRepTarget(t);
      return parsed && setRepText(parsed) === shown ? t : shown;
    });
  }, [shown]);
  return (
    <TextField
      value={text}
      placeholder={placeholder}
      // A number pad everywhere; its decimal key types the range dash ("6.8" → "6–8").
      keyboardType="decimal-pad"
      inputMode="decimal"
      onChangeText={(t) => {
        const clean = cleanRepInput(t);
        setText(clean);
        const r = parseRepTarget(clean);
        if (r) onChangeReps(r);
      }}
      // Something unreadable ("6-") goes back to the last good value.
      onBlur={() => {
        if (!parseRepTarget(text)) setText(shown);
      }}
      {...rest}
    />
  );
}
