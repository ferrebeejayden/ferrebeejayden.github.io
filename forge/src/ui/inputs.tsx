import { forwardRef, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch as RNSwitch, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { plausibilityNote, type Measure } from '@/core/validation';
import { haptic } from '@/services/haptics';

import { mixColor } from './color';
import { CONTENT_MAX_WIDTH } from './layout';
import { PanelSheen } from './PanelSheen';
import { Button, Icon, Row, Text, type IconName } from './primitives';
import { useBreakpoint } from './responsive';
import { useTheme } from './theme';
import { radius, SEGMENT_BORDER, segmentsFit, space, touch } from './tokens';
import { useCurrentToast, useReservedBottom, useToastLayer } from './toastHooks';
import { hideToast, showToast, toastOffset } from './toastStore';
import { insetFocus, useWebKeyboard } from './web';

export interface FieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  error?: string | null;
  /** A soft warning (an unusual value); shown when there is no error. Saving is still allowed. */
  warning?: string | null;
  suffix?: string;
  icon?: IconName;
  containerStyle?: StyleProp<ViewStyle>;
}

export const TextField = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function TextField({ label, hint, error, warning, suffix, icon, containerStyle, style, multiline, ...rest }, ref) {
  const { c, textScale, ui } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ gap: 6, minWidth: 0 }, containerStyle]}>
      {label && (
        <Text variant="smallStrong" tone="muted">
          {label}
        </Text>
      )}
      <Row
        gap={space.sm}
        style={{
          backgroundColor: c.surface2,
          borderRadius: ui.controlRadius,
          borderWidth: 1,
          borderColor: error ? c.danger : warning ? c.warning : focus ? c.accent : c.border,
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
          accessibilityLabel={label ?? rest.placeholder}
          // minWidth 0: a web <input> has an intrinsic ~20-character width that otherwise pushes
          // narrow fields (times, sets) past the screen edge. The input fills the whole field
          // height, and reaches over the side padding where no icon or suffix sits, so the tap
          // target is the full box, not just the text line (the text stays where it was).
          style={[
            {
              flex: 1,
              minWidth: 0,
              alignSelf: 'stretch',
              marginLeft: icon ? 0 : -space.md,
              paddingLeft: icon ? 0 : space.md,
              marginRight: suffix ? 0 : -space.md,
              paddingRight: suffix ? 0 : space.md,
              color: c.text,
              fontSize: 16 * textScale,
              paddingVertical: multiline ? 12 : 8,
              minHeight: multiline ? 88 : touch.min + 2,
              textAlignVertical: multiline ? 'top' : 'center',
            },
            style,
          ]}
          {...rest}
          // After the spread, so a caller's handlers are composed with the focus ring, not replacing it.
          onFocus={(e) => {
            setFocus(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            rest.onBlur?.(e);
          }}
        />
        {suffix && (
          <Text variant="small" tone="muted">
            {suffix}
          </Text>
        )}
      </Row>
      {(error || warning || hint) && (
        <Text variant="caption" tone={error ? 'danger' : warning ? 'warning' : 'faint'} accessibilityLiveRegion={error || warning ? 'polite' : undefined}>
          {error || warning || hint}
        </Text>
      )}
    </View>
  );
});

/**
 * Numeric text field that commits a parsed number (or null) on change. Keeps its own
 * text state so partially-typed values like "72." aren't clobbered by re-renders.
 * `plausible` names what the number is (core/validation): an unusual or impossible value gets
 * a gentle note under the field. It never blocks typing; the data layer refuses impossible
 * values on save. `toBase` converts the shown unit to the measure's unit (e.g. lb → kg).
 */
export function NumberField({
  value,
  onChangeValue,
  decimals = 2,
  allowEmpty = true,
  plausible,
  toBase,
  ...rest
}: Omit<FieldProps, 'value' | 'onChangeText'> & {
  value: number | null | undefined;
  onChangeValue: (v: number | null) => void;
  decimals?: number;
  allowEmpty?: boolean;
  plausible?: Measure;
  toBase?: (v: number) => number;
}) {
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
  const shown = text === '' || text === '.' || text === '-' ? null : Number(text);
  const warning = plausible && shown != null ? plausibilityNote(plausible, toBase ? toBase(shown) : shown) : null;
  return (
    <TextField
      keyboardType="decimal-pad"
      inputMode="decimal"
      warning={warning}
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
  accessibilityLabel,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
  accessibilityLabel?: string;
}) {
  const { c, ui, textScale } = useTheme();
  const [width, setWidth] = useState(0);
  // Equal segments when every label fits; otherwise widths follow the labels, so "Dates" or
  // "Volume (kg)" aren't cut off on a 360 pt phone.
  const equal =
    width === 0 ||
    segmentsFit(
      width,
      options.map((o) => o.label),
      textScale,
    );
  // Each segment is a full-height 44 pt target; the selected "pill" is drawn inside it.
  return (
    <Row
      gap={0}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      style={[{ backgroundColor: c.surface2, borderRadius: ui.controlRadius + 4 }, style]}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((o) => {
        const sel = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="tab"
            aria-selected={sel}
            accessibilityLabel={o.label}
            onPress={() => {
              haptic('selection');
              onChange(o.value);
            }}
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: equal ? 0 : 'auto', minHeight: touch.min + (size === 'sm' ? 0 : 2), padding: 4, borderRadius: ui.controlRadius + 4, justifyContent: 'center' }}
            {...insetFocus}
          >
            <View
              style={{
                flex: 1,
                minHeight: size === 'sm' ? 32 : 38,
                borderRadius: ui.controlRadius,
                alignItems: 'center',
                justifyContent: 'center',
                // The selected pill is outlined in the accent (≥ 3:1 on the track in every theme,
                // tests/selectedState.test.ts): its raised fill alone is about 1.1:1, too faint to see.
                backgroundColor: sel ? c.surface3 : 'transparent',
                borderWidth: SEGMENT_BORDER,
                borderColor: sel ? c.accent : 'transparent',
                paddingHorizontal: 6,
              }}
            >
              <Text variant="smallStrong" color={sel ? c.text : c.textMuted} numberOfLines={1}>
                {o.label}
              </Text>
            </View>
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
  showLabel,
  hint,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  format?: (v: number) => string;
  label?: string;
  large?: boolean;
  /** Render `label` (and `hint`) visibly to the left of the control instead of only for screen readers. */
  showLabel?: boolean;
  hint?: string;
}) {
  const { c } = useTheme();
  const box = large ? touch.large : touch.min;
  const shown = format ? format(value) : String(value);
  const btn = (delta: number, icon: IconName, a11y: string) => {
    const next = Math.min(max, Math.max(min, Number((value + delta).toFixed(4))));
    const disabled = next === value;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y}
        aria-disabled={!!disabled}
        disabled={disabled}
        onPress={() => {
          haptic('selection');
          onChange(next);
        }}
        style={({ pressed }) => ({ width: box, height: box, borderRadius: radius.md, backgroundColor: pressed ? c.surface3 : c.surface2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 })}
      >
        <Icon name={icon} size={20} color={c.text} />
      </Pressable>
    );
  };
  const control = (
    <Row gap={space.sm} accessibilityLabel={label ? `${label}: ${shown}` : undefined}>
      {btn(-step, 'remove', `Decrease ${label ?? ''}`.trim())}
      <Text variant={large ? 'metric' : 'h2'} tabular style={{ minWidth: showLabel ? 56 : 64, textAlign: 'center' }} accessibilityLiveRegion="polite">
        {shown}
      </Text>
      {btn(step, 'add', `Increase ${label ?? ''}`.trim())}
    </Row>
  );
  if (!showLabel || !label) return control;
  return (
    <Row gap={space.md} justify="space-between" style={{ minHeight: touch.min + 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong">{label}</Text>
        {hint && (
          <Text variant="small" tone="muted">
            {hint}
          </Text>
        )}
      </View>
      {control}
    </Row>
  );
}

const webTransition = Platform.OS === 'web' ? ({ transitionProperty: 'background-color, transform', transitionDuration: '160ms' } as object) : {};

/** Visual on/off switch drawn in the theme (react-native-web's Switch is 40 × 20 and ignores most colours). */
function SwitchVisual({ value, disabled }: { value: boolean; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width: 50,
          height: 30,
          borderRadius: 15,
          padding: 3,
          backgroundColor: value ? c.accent : c.surface3,
          opacity: disabled ? 0.45 : 1,
          borderWidth: c.mode === 'light' && !value ? 1 : 0,
          borderColor: c.borderStrong,
        },
        webTransition,
      ]}
    >
      <View
        style={[
          {
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: value ? (c.mode === 'light' ? '#fff' : c.onAccent) : c.mode === 'light' ? '#fff' : '#D8DCE2',
            transform: [{ translateX: value ? 20 : 0 }],
            marginTop: c.mode === 'light' && !value ? -1 : 0,
            marginLeft: c.mode === 'light' && !value ? -1 : 0,
          },
          { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
          webTransition,
        ]}
      />
    </View>
  );
}

/**
 * Stand-alone on/off control with a 44 pt target. Native platforms use the system switch;
 * the web draws a themed one (role="switch", Space/Enter toggle it).
 */
export function Toggle({ value, onChange, label, disabled }: { value: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const { c } = useTheme();
  if (Platform.OS !== 'web')
    return (
      <RNSwitch
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          haptic('selection');
          onChange(v);
        }}
        trackColor={{ true: c.accent, false: c.surface3 }}
        thumbColor={c.mode === 'light' ? '#fff' : value ? c.onAccent : '#ddd'}
        accessibilityLabel={label}
      />
    );
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={value}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={() => {
        haptic('selection');
        onChange(!value);
      }}
      style={{ minWidth: 56, minHeight: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill }}
    >
      <SwitchVisual value={value} disabled={disabled} />
    </Pressable>
  );
}

/** Settings row with a switch. The whole row toggles (a 56 pt target, not just the switch). */
export function SwitchRow({ label, value, onChange, hint, icon, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; icon?: IconName; disabled?: boolean }) {
  const { c } = useTheme();
  const web = Platform.OS === 'web';
  const toggle = () => {
    if (disabled) return;
    haptic('selection');
    onChange(!value);
  };
  const body = (
    <>
      {icon && (
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.surface3, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={c.accent} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong">{label}</Text>
        {hint && (
          <Text variant="small" tone="muted">
            {hint}
          </Text>
        )}
      </View>
    </>
  );
  const rowStyle = ({ pressed }: { pressed: boolean }): ViewStyle => ({
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: pressed && !disabled ? c.surface2 : 'transparent',
  });
  if (web)
    return (
      <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={hint} aria-checked={value} aria-disabled={!!disabled} disabled={disabled} onPress={toggle} style={rowStyle} {...insetFocus}>
        {body}
        <SwitchVisual value={value} disabled={disabled} />
      </Pressable>
    );
  // Native: the system switch stays the accessible control; tapping the label toggles too.
  return (
    <Pressable accessible={false} onPress={toggle} style={rowStyle}>
      {body}
      <RNSwitch
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          haptic('selection');
          onChange(v);
        }}
        trackColor={{ true: c.accent, false: c.surface3 }}
        thumbColor={c.mode === 'light' ? '#fff' : value ? c.onAccent : '#ddd'}
        accessibilityLabel={label}
        accessibilityHint={hint}
      />
    </Pressable>
  );
}

/**
 * Bottom sheet built on Modal (works on iOS, Android and web). On wide screens it is centred
 * at the content width; on the web it rises above the on-screen keyboard so inputs stay visible.
 */
export function Sheet({ visible, onClose, title, children, footer, maxHeight = 0.88 }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode; maxHeight?: number }) {
  const { c, reduceMotion, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useWebKeyboard();
  const kbOpen = keyboard.inset > 0 && keyboard.visibleHeight != null;
  // Tablets and desktop: a centred dialog rather than a sheet stretched along the bottom edge.
  const { wide } = useBreakpoint();
  return (
    <Modal visible={visible} transparent animationType={reduceMotion || wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: c.overlay }} onPress={onClose} accessibilityLabel="Dismiss" accessible={false} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none"
        style={{ position: 'absolute', left: 0, right: 0, bottom: keyboard.inset, top: 0, justifyContent: wide ? 'center' : 'flex-end', alignItems: 'center', padding: wide ? space.xxl : 0 }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: wide ? 560 : CONTENT_MAX_WIDTH,
            maxHeight: kbOpen ? keyboard.visibleHeight! - Math.max(insets.top, space.md) : `${maxHeight * 100}%`,
            backgroundColor: c.surface,
            borderRadius: wide ? ui.sheetRadius : 0,
            borderTopLeftRadius: ui.sheetRadius,
            borderTopRightRadius: ui.sheetRadius,
            borderWidth: wide ? 1 : 0,
            borderColor: c.border,
            paddingBottom: kbOpen ? space.sm : wide ? space.lg : Math.max(insets.bottom, space.lg),
          }}
        >
          {/* Glass panels: the sheet stays opaque (content behind it would hurt reading) but gets the luminous edge. */}
          {ui.panels === 'glass' && <PanelSheen radius={ui.sheetRadius} borderWidth={wide ? 1 : 0} edgeInside={!wide} />}
          {wide ? (
            <View style={{ height: space.sm }} />
          ) : (
            <View style={{ alignItems: 'center', paddingTop: 8 }}>
              <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.surface3 }} />
            </View>
          )}
          {title && (
            <Row justify="space-between" style={{ paddingLeft: space.lg, paddingRight: space.sm, paddingTop: space.xs }}>
              <Text variant="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
                {title}
              </Text>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={({ pressed }) => ({ width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, opacity: pressed ? 0.6 : 1 })}
              >
                <Icon name="close-circle" size={28} color={c.textMuted} />
              </Pressable>
            </Row>
          )}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: title ? space.xs : space.md, paddingBottom: space.md, gap: space.md }}>
            {children}
          </ScrollView>
          {footer && <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
      {/* Toasts raised while the sheet is open would be hidden under it: show them above it. */}
      {visible && <ToastHost inSheet />}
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
        <View accessibilityViewIsModal accessibilityRole="alert" style={{ width: '100%', maxWidth: 380, backgroundColor: c.surface, borderRadius: radius.xxl, padding: space.xl, gap: space.md }}>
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

/**
 * Lightweight toast with optional action (e.g. Undo). Mount <ToastHost/> once at the root;
 * every Sheet carries its own layer. Placement rules are in toastStore.ts: above whatever bar
 * the focused screen registered with `useToastBottom`, or at the top while a sheet is open.
 */
export function toast(message: string, action?: { label: string; onPress: () => void }) {
  showToast(message, action);
}

export function ToastHost({ inSheet = false }: { inSheet?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useWebKeyboard();
  const top = useToastLayer();
  const t = useCurrentToast();
  const reserved = useReservedBottom();
  if (!t || !top) return null;
  const pos: ViewStyle = inSheet ? { top: Math.max(insets.top, space.md) + space.sm } : { bottom: Math.max(toastOffset(reserved, insets.bottom), keyboard.inset + space.sm) };
  return (
    <View pointerEvents="box-none" style={[{ position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' }, pos]}>
      <Row
        key={t.id}
        gap={space.md}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: c.mode === 'light' ? '#1B1E24' : c.surface3,
          borderRadius: radius.lg,
          paddingHorizontal: space.lg,
          paddingVertical: space.md,
          maxWidth: 520,
          minHeight: touch.min,
          borderWidth: c.mode === 'light' ? 0 : 1,
          borderColor: c.borderStrong,
          shadowColor: '#000',
          shadowOpacity: 0.3,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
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
              hideToast(t.id);
            }}
            accessibilityRole="button"
            accessibilityLabel={t.action}
            style={{ minHeight: touch.min, minWidth: touch.min, marginVertical: -space.md, marginRight: -space.sm, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text variant="smallStrong" color={c.mode === 'light' ? mixColor(c.accent, '#FFFFFF', 0.5) : c.accent}>
              {t.action}
            </Text>
          </Pressable>
        )}
      </Row>
    </View>
  );
}

export function OptionList<T extends string>({ options, value, onChange, multi }: { options: { value: T; label: string; hint?: string; icon?: IconName }[]; value: T | T[]; onChange: (v: T) => void; multi?: boolean }) {
  const { c, ui } = useTheme();
  const isSel = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <View style={{ gap: space.sm }}>
      {options.map((o) => {
        const sel = isSel(o.value);
        return (
          <Pressable
            key={o.value}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            aria-checked={sel}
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
              borderRadius: ui.controlRadius,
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
