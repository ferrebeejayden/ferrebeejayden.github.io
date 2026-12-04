import { forwardRef, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, Switch as RNSwitch, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptic } from '@/services/haptics';

import { Button, Icon, Row, Text, type IconName } from './primitives';
import { useTheme } from './theme';
import { radius, space, touch } from './tokens';

export interface FieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  error?: string | null;
  suffix?: string;
  icon?: IconName;
  containerStyle?: StyleProp<ViewStyle>;
}

export const TextField = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function TextField({ label, hint, error, suffix, icon, containerStyle, style, multiline, ...rest }, ref) {
  const { c, textScale } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label && (
        <Text variant="smallStrong" tone="muted">
          {label}
        </Text>
      )}
      <Row
        gap={space.sm}
        style={{
          backgroundColor: c.surface2,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: error ? c.danger : focus ? c.accent : c.border,
          paddingHorizontal: space.md,
          minHeight: touch.min + 4,
          alignItems: multiline ? 'flex-start' : 'center',
        }}
      >
        {icon && <Icon name={icon} size={18} color={c.textMuted} style={multiline ? { marginTop: 12 } : undefined} />}
        <TextInput
          ref={ref}
          placeholderTextColor={c.textFaint}
          selectionColor={c.accent}
          multiline={multiline}
          onFocus={(e) => {
            setFocus(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            rest.onBlur?.(e);
          }}
          style={[
            {
              flex: 1,
              minWidth: 0,
              alignSelf: multiline ? undefined : 'stretch',
              color: c.text,
              fontSize: 16 * textScale,
              paddingVertical: multiline ? 12 : 8,
              minHeight: multiline ? 88 : undefined,
              textAlignVertical: multiline ? 'top' : 'center',
            },
            style,
          ]}
          {...rest}
        />
        {suffix && (
          <Text variant="small" tone="muted">
            {suffix}
          </Text>
        )}
      </Row>
      {(error || hint) && (
        <Text variant="caption" tone={error ? 'danger' : 'faint'}>
          {error || hint}
        </Text>
      )}
    </View>
  );
});

/**
 * Numeric text field that commits a parsed number (or null) on change. Keeps its own
 * text state so partially-typed values like "72." aren't clobbered by re-renders.
 */
export function NumberField({
  value,
  onChangeValue,
  decimals = 2,
  allowEmpty = true,
  ...rest
}: Omit<FieldProps, 'value' | 'onChangeText'> & { value: number | null | undefined; onChangeValue: (v: number | null) => void; decimals?: number; allowEmpty?: boolean }) {
  const fmt = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '' : String(Number(v.toFixed(decimals))));
  const [text, setText] = useState(fmt(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(fmt(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextField
      keyboardType="decimal-pad"
      inputMode="decimal"
      value={text}
      onChangeText={(t) => {
        const clean = t.replace(',', '.').replace(/[^0-9.\-]/g, '');
        setText(clean);
        const n = clean === '' || clean === '.' || clean === '-' ? null : Number(clean);
        const v = n != null && Number.isFinite(n) ? n : null;
        if (v == null && !allowEmpty) return;
        last.current = v;
        onChangeValue(v);
      }}
      {...rest}
    />
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  style,
  size = 'md',
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
}) {
  const { c } = useTheme();
  return (
    <Row gap={4} style={[{ backgroundColor: c.surface2, borderRadius: radius.lg, padding: 4 }, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const sel = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sel }}
            onPress={() => {
              haptic('selection');
              onChange(o.value);
            }}
            style={{ flex: 1, minHeight: size === 'sm' ? 32 : touch.min, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? c.surface3 : 'transparent', paddingHorizontal: 6 }}
          >
            <Text variant="smallStrong" color={sel ? c.text : c.textMuted} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </Row>
  );
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = -Infinity,
  max = Infinity,
  format,
  label,
  large,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  format?: (v: number) => string;
  label?: string;
  large?: boolean;
}) {
  const { c } = useTheme();
  const box = large ? touch.large : touch.min;
  const btn = (delta: number, icon: IconName, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => {
        haptic('selection');
        onChange(Math.min(max, Math.max(min, Number((value + delta).toFixed(4)))));
      }}
      style={({ pressed }) => ({ width: box, height: box, borderRadius: radius.md, backgroundColor: pressed ? c.surface3 : c.surface2, alignItems: 'center', justifyContent: 'center' })}
    >
      <Icon name={icon} size={20} color={c.text} />
    </Pressable>
  );
  return (
    <Row gap={space.sm} accessibilityLabel={label}>
      {btn(-step, 'remove', `Decrease ${label ?? ''}`)}
      <Text variant={large ? 'metric' : 'h2'} tabular style={{ minWidth: 64, textAlign: 'center' }}>
        {format ? format(value) : String(value)}
      </Text>
      {btn(step, 'add', `Increase ${label ?? ''}`)}
    </Row>
  );
}

export function SwitchRow({ label, value, onChange, hint, icon }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; icon?: IconName }) {
  const { c } = useTheme();
  const toggle = (v: boolean) => {
    haptic('selection');
    onChange(v);
  };
  // The whole row is the control (≥ 44 pt). On web the switch is drawn, not a second focus stop.
  return (
    <Pressable
      onPress={() => toggle(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{ minHeight: 56, paddingHorizontal: space.lg, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.md }}
    >
      {icon && (
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={c.accent} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        {hint && (
          <Text variant="small" tone="muted">
            {hint}
          </Text>
        )}
      </View>
      {Platform.OS === 'web' ? (
        <View
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? c.accent : c.surface3, alignItems: value ? 'flex-end' : 'flex-start' }}
        >
          <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c.mode === 'light' || !value ? '#fff' : c.onAccent }} />
        </View>
      ) : (
        <RNSwitch value={value} onValueChange={toggle} trackColor={{ true: c.accent, false: c.surface3 }} thumbColor={c.mode === 'light' ? '#fff' : value ? c.onAccent : '#ddd'} accessibilityLabel={label} />
      )}
    </Pressable>
  );
}

/** Bottom sheet built on Modal (works on iOS, Android and web). */
export function Sheet({ visible, onClose, title, children, footer, maxHeight = 0.88 }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode; maxHeight?: number }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: c.overlay }} onPress={onClose} accessibilityLabel="Dismiss" />
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          maxHeight: `${maxHeight * 100}%`,
          backgroundColor: c.surface,
          borderTopLeftRadius: radius.xxl,
          borderTopRightRadius: radius.xxl,
          paddingBottom: Math.max(insets.bottom, space.lg),
        }}
      >
        <View style={{ alignItems: 'center', paddingTop: 8 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.surface3 }} />
        </View>
        {title && (
          <Row justify="space-between" style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
            <Text variant="h2">{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={{ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', margin: -9 }}>
              <Icon name="close-circle" size={26} color={c.textFaint} />
            </Pressable>
          </Row>
        )}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.md }}>
          {children}
        </ScrollView>
        {footer && <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>{footer}</View>}
      </View>
    </Modal>
  );
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirm?: string;
  cancel?: string;
  destructive?: boolean;
}

/** Imperative confirm dialog (cross-platform, themed). Mount <DialogHost/> once at the root. */
type DialogState = (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
let setDialogState: ((s: DialogState) => void) | null = null;

export function confirm(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!setDialogState) return resolve(false);
    setDialogState({ ...opts, resolve });
  });
}

export function DialogHost() {
  const { c } = useTheme();
  const [state, setState] = useState<DialogState>(null);
  useEffect(() => {
    setDialogState = setState;
    return () => {
      setDialogState = null;
    };
  }, []);
  const close = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
  };
  // Mounted only while open: react-native-web appends a Modal's portal to <body> when it first
  // renders, so an always-mounted dialog would sit underneath any Sheet opened later (e.g. "Delete?"
  // from inside an edit sheet was invisible on web and the button looked dead).
  if (!state) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => close(false)}>
      <View style={{ flex: 1, backgroundColor: c.overlay, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
        <View style={{ width: '100%', maxWidth: 380, backgroundColor: c.surface, borderRadius: radius.xxl, padding: space.xl, gap: space.md }}>
          <Text variant="h2">{state?.title}</Text>
          {state?.message && (
            <Text variant="body" tone="muted">
              {state.message}
            </Text>
          )}
          <Row gap={space.sm} style={{ marginTop: space.sm }}>
            <Button title={state?.cancel ?? 'Cancel'} variant="secondary" style={{ flex: 1 }} onPress={() => close(false)} />
            <Button title={state?.confirm ?? 'OK'} variant={state?.destructive ? 'danger' : 'primary'} style={{ flex: 1 }} onPress={() => close(true)} />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

/** Lightweight toast with optional action (e.g. Undo). Mount <ToastHost/> once. */
type ToastState = { message: string; action?: string; onAction?: () => void; id: number } | null;
let pushToast: ((t: Omit<NonNullable<ToastState>, 'id'>) => void) | null = null;
export function toast(message: string, action?: { label: string; onPress: () => void }) {
  pushToast?.({ message, action: action?.label, onAction: action?.onPress });
}

export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [t, setT] = useState<ToastState>(null);
  useEffect(() => {
    pushToast = (x) => setT({ ...x, id: Date.now() });
    return () => {
      pushToast = null;
    };
  }, []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.action ? 5000 : 2600);
    return () => clearTimeout(h);
  }, [t]);
  if (!t) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: insets.bottom + 90, alignItems: 'center' }}>
      <Row
        gap={space.md}
        style={{
          backgroundColor: c.mode === 'light' ? '#1B1E24' : c.surface3,
          borderRadius: radius.lg,
          paddingHorizontal: space.lg,
          paddingVertical: space.md,
          maxWidth: 520,
          shadowColor: '#000',
          shadowOpacity: 0.3,
          shadowRadius: 12,
          elevation: 6,
        }}
      >
        <Text variant="small" color="#F2F4F7" style={{ flexShrink: 1 }}>
          {t.message}
        </Text>
        {t.action && (
          <Pressable
            onPress={() => {
              t.onAction?.();
              setT(null);
            }}
            hitSlop={10}
            accessibilityRole="button"
            // hitSlop is ignored on web; a real 44-pt box, pulled back so the toast keeps its size.
            style={{ minHeight: touch.min, minWidth: touch.min, alignItems: 'center', justifyContent: 'center', marginVertical: -12 }}
          >
            <Text variant="smallStrong" color={c.mode === 'light' ? '#C6F36B' : c.accent}>
              {t.action}
            </Text>
          </Pressable>
        )}
      </Row>
    </View>
  );
}

export function OptionList<T extends string>({ options, value, onChange, multi }: { options: { value: T; label: string; hint?: string; icon?: IconName }[]; value: T | T[]; onChange: (v: T) => void; multi?: boolean }) {
  const { c } = useTheme();
  const isSel = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <View style={{ gap: space.sm }}>
      {options.map((o) => {
        const sel = isSel(o.value);
        return (
          <Pressable
            key={o.value}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: sel }}
            onPress={() => {
              haptic('selection');
              onChange(o.value);
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.md,
              padding: space.md,
              minHeight: 56,
              borderRadius: radius.lg,
              backgroundColor: sel ? c.accentDim : c.surface2,
              borderWidth: 1.5,
              borderColor: sel ? c.accent : 'transparent',
              opacity: pressed ? 0.85 : 1,
            })}
          >
            {o.icon && <Icon name={o.icon} size={20} color={sel ? c.accent : c.textMuted} />}
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{o.label}</Text>
              {o.hint && (
                <Text variant="small" tone="muted">
                  {o.hint}
                </Text>
              )}
            </View>
            <Icon name={sel ? (multi ? 'checkbox' : 'radio-button-on') : multi ? 'square-outline' : 'radio-button-off'} size={22} color={sel ? c.accent : c.textFaint} />
          </Pressable>
        );
      })}
    </View>
  );
}
