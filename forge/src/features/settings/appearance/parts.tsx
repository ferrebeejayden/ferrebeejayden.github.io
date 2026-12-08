/**
 * Small pieces of Settings › Appearance: labelled choice rows, colour swatches, the contrast
 * note, and live samples of the navigation bar and Home widgets drawn with the current look.
 */
import { Platform, Pressable, View, type ViewStyle } from 'react-native';

import { haptic } from '@/services/haptics';
import { contrastRatio } from '@/ui/color';
import { IconTile } from '@/ui/components';
import { Segmented } from '@/ui/inputs';
import { NAV_SECTIONS } from '@/ui/nav';
import { FrameView } from '@/ui/PanelSheen';
import { Icon, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space, touch, widgetFrame } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import type { ColourNote } from './model';

/** Black or white, whichever reads better on `hex` (checkmarks on swatches). */
export function inkOn(hex: string): string {
  return contrastRatio('#0B0C0E', hex) >= contrastRatio('#FFFFFF', hex) ? '#0B0C0E' : '#FFFFFF';
}

/** A setting with a label (and hint) above a segmented control, for use inside a Group. */
export function ChoiceRow<T extends string>({ label, hint, value, options, onChange }: { label: string; hint?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm }}>
      <View style={{ gap: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        {hint && (
          <Text variant="small" tone="muted">
            {hint}
          </Text>
        )}
      </View>
      <Segmented options={options} value={value} onChange={onChange} accessibilityLabel={label} size="sm" />
    </View>
  );
}

/**
 * One round colour choice with a 44 pt target. Selection shows as a ring and a checkmark, not
 * colour alone; `icon` marks special entries ("Custom…").
 */
export function Swatch({ color, label, selected, onPress, icon }: { color: string; label: string; selected?: boolean; onPress: () => void; icon?: 'color-palette' | 'add' }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={!!selected}
      accessibilityLabel={label}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ width: touch.min + 4, height: touch.min + 4, alignItems: 'center', justifyContent: 'center', borderRadius: 999, opacity: pressed ? 0.75 : 1 })}
      {...insetFocus}
    >
      <View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: selected ? 2.5 : 0, borderColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: color, borderWidth: 1, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
          {selected ? <Icon name="checkmark" size={18} color={inkOn(color)} /> : icon ? <Icon name={icon} size={16} color={inkOn(color)} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const ROLE_WORD: Record<ColourNote['role'], string> = { accent: 'accent', secondary: 'secondary colour', background: 'background', surface: 'card colour' };

/** "Adjusted for readable text": the colour chosen, the colour shown, and why. */
export function ContrastNote({ note }: { note: ColourNote }) {
  const { c, ui } = useTheme();
  const chip = (hex: string) => <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: hex, borderWidth: 1, borderColor: c.borderStrong }} />;
  const why = note.role === 'background' || note.role === 'surface' ? 'so text on it stays readable' : 'so it reads clearly on your backgrounds';
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', padding: space.md, borderRadius: ui.controlRadius, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }}
    >
      <Icon name="contrast-outline" size={18} color={c.info} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text variant="smallStrong">Adjusted for readable text</Text>
        <Row gap={6} wrap>
          {chip(note.chosen)}
          <Text variant="caption" tone="muted">
            {note.chosen.toUpperCase()}
          </Text>
          <Icon name="arrow-forward" size={14} color={c.textMuted} />
          {chip(note.shown)}
          <Text variant="caption" tone="muted">
            {note.shown.toUpperCase()}
          </Text>
        </Row>
        <Text variant="caption" tone="muted">
          Your {ROLE_WORD[note.role]} is shown {lighterOrDarker(note.chosen, note.shown)} {why}.
        </Text>
      </View>
    </View>
  );
}

function lighterOrDarker(chosen: string, shown: string): string {
  return contrastRatio(shown, '#000000') > contrastRatio(chosen, '#000000') ? 'lighter' : 'darker';
}

/** Translucent bars blur what is under them on the web (as the real tab bar does). */
const webBlur = Platform.OS === 'web' ? ({ backdropFilter: 'saturate(180%) blur(20px)' } as unknown as ViewStyle) : null;

/**
 * The phone tab bar as it looks with the current navigation settings, over a strip of content
 * so a translucent bar shows the difference. Not interactive.
 */
export function NavBarSample({ height = 54, framed = true, backdrop = true }: { height?: number; framed?: boolean; backdrop?: boolean }) {
  const { c, ui } = useTheme();
  const translucent = ui.navStyle === 'translucent';
  const bar = (
    <View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height, flexDirection: 'row', backgroundColor: c.tabBar, borderTopWidth: 1, borderTopColor: c.border }, translucent && webBlur]}>
      {NAV_SECTIONS.map((s, i) => {
        const focused = i === 0;
        const showLabel = ui.navLabels === 'always' || (ui.navLabels === 'selected' && focused);
        return (
          <View key={s.key} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <View style={{ width: 48, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? c.accentSoft : 'transparent' }}>
              <Icon name={focused ? s.icon[1] : s.icon[0]} size={21} color={focused ? c.accent : c.textMuted} />
            </View>
            {showLabel && (
              <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, lineHeight: 13, color: focused ? c.text : c.textMuted, fontWeight: focused ? '600' : '500' }}>
                {s.label}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[{ height: backdrop ? height + 34 : height, backgroundColor: backdrop ? c.bg : 'transparent', overflow: 'hidden' }, framed && { borderRadius: ui.cardRadius, borderWidth: 1, borderColor: c.border }]}
    >
      {backdrop && (
        // Content scrolling under the bar.
        <View style={{ position: 'absolute', left: 12, right: 12, top: 10, height: height + 10, borderRadius: ui.controlRadius, backgroundColor: c.surface2, padding: 10, gap: 6 }}>
          <View style={{ width: '50%', height: 8, borderRadius: 4, backgroundColor: c.text }} />
          <View style={{ width: '75%', height: 6, borderRadius: 3, backgroundColor: c.textMuted }} />
          <View style={{ width: '40%', height: 6, borderRadius: 3, backgroundColor: c.accent }} />
        </View>
      )}
      {bar}
    </View>
  );
}

/** Two Home widgets drawn in the current widget and icon style. */
export function WidgetSample() {
  const { c, ui } = useTheme();
  const frame = widgetFrame(c, ui);
  const widget = (icon: 'footsteps' | 'moon', color: string, value: string, label: string) => (
    <FrameView frame={frame} style={{ flex: 1, minWidth: 0, gap: 8 }}>
      <Row gap={8}>
        <IconTile icon={icon} color={color} size={30} iconSize={16} />
        <Text variant="smallStrong" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </Text>
      </Row>
      <Text variant="h2" tabular>
        {value}
      </Text>
    </FrameView>
  );
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ flexDirection: 'row', gap: ui.gap }}>
      {widget('footsteps', c.success, '8,412', 'Steps')}
      {widget('moon', c.info, '7h 40m', 'Sleep')}
    </View>
  );
}
