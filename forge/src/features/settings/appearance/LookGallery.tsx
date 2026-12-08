/**
 * Preset looks as live miniatures, plus the Custom look. A look sets colours only; density,
 * corners, borders, navigation, widgets, text size and motion stay as the user set them (the
 * miniatures are drawn with those settings, so what you see is what you get). System also
 * brings its style (glass panels, glow, display type, effects), and its miniature shows it.
 */
import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';

import { haptic } from '@/services/haptics';
import { Icon, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { SYSTEM_STYLE, THEMES, type ThemeId } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { LookPreview } from './LookPreview';
import { applyPatch, hasCustomColours, PRESET_ORDER, seedCustomPatch, shownTheme, SYSTEM_LOOK, type LookState, type Scheme } from './model';

/** Miniatures are laid out at this width and scaled to the tile. */
export const PREVIEW_BASE_WIDTH = 224;
const GAP = 10;

/** Width of a container, measured after layout (with a first estimate so nothing jumps). */
export function useMeasuredWidth(estimate: number): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(0);
  return [w || estimate, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

export function LookGallery({ state, scheme, onPreset, onCustom }: { state: LookState; scheme: Scheme; onPreset: (id: ThemeId) => void; onCustom: () => void }) {
  const { ui } = useTheme();
  const { contentWidth, wide } = useBreakpoint();
  const [width, onLayout] = useMeasuredWidth(Math.min(contentWidth, 640) - 2 * ui.screenPad);
  const cols = wide || width >= 520 ? 4 : 3;
  const tileW = Math.floor((width - GAP * (cols - 1)) / cols);
  const system = state.theme === 'system';
  const shown = shownTheme(state, scheme);
  const customLook = state.theme === 'custom' ? state : hasCustomColours(state) ? { ...state, theme: 'custom' as const } : applyPatch(state, seedCustomPatch(state, scheme));
  return (
    <View onLayout={onLayout} accessibilityRole="radiogroup" accessibilityLabel="Looks" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      {PRESET_ORDER.map((id) => {
        const def = THEMES[id];
        const usedFor = system ? (state.appearance.systemDark === id ? 'In dark mode' : state.appearance.systemLight === id ? 'In light mode' : null) : null;
        const selected = system ? !!usedFor : shown === id;
        return (
          <LookTile
            key={id}
            width={tileW}
            // System brings its style with it, so its miniature shows that style.
            look={{ ...state, theme: id, accent: 'theme', appearance: { ...state.appearance, secondary: null, ...(id === SYSTEM_LOOK ? SYSTEM_STYLE : null) } }}
            name={def.name}
            caption={usedFor ?? def.description}
            selected={selected}
            onPress={() => onPreset(id)}
          />
        );
      })}
      <LookTile
        width={tileW}
        look={customLook}
        name="Custom"
        caption={state.theme === 'custom' ? 'Your colours' : hasCustomColours(state) ? 'Your saved colours' : `Start from ${shown === 'custom' ? 'your look' : THEMES[shown].name}`}
        selected={state.theme === 'custom'}
        onPress={onCustom}
        icon="color-palette"
      />
    </View>
  );
}

export function LookTile({
  width,
  look,
  name,
  caption,
  selected,
  onPress,
  icon,
  aspect = 1.22,
  variant = 'tile',
}: {
  width: number;
  look: LookState;
  name: string;
  caption?: string;
  selected: boolean;
  onPress: () => void;
  icon?: 'color-palette';
  aspect?: number;
  variant?: 'tile' | 'mini';
}) {
  const { c } = useTheme();
  const inner = width - 8;
  const height = Math.round(inner * aspect);
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={caption ? `${name}. ${caption}` : name}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ width, gap: 6, opacity: pressed ? 0.85 : 1, borderRadius: 16 })}
      {...insetFocus}
    >
      <View style={{ borderRadius: 16, borderWidth: 2, borderColor: selected ? c.text : 'transparent', padding: 2 }}>
        <LookPreview look={look} width={inner} height={height} scale={inner / PREVIEW_BASE_WIDTH} variant={variant} style={{ borderRadius: 12, borderWidth: 1, borderColor: c.border }} />
        {(selected || icon) && (
          <View
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              width: 24,
              height: 24,
              borderRadius: 12,
              backgroundColor: selected ? c.text : c.surface,
              borderWidth: selected ? 0 : 1,
              borderColor: c.borderStrong,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name={selected ? 'checkmark' : 'color-palette'} size={selected ? 16 : 14} color={selected ? c.bg : c.text} />
          </View>
        )}
      </View>
      <View style={{ paddingHorizontal: 2, gap: 1 }}>
        <Text variant="smallStrong" numberOfLines={1} weight={selected ? '800' : '600'}>
          {name}
        </Text>
        {caption && (
          <Text variant="caption" tone={selected ? 'default' : 'muted'} numberOfLines={2}>
            {caption}
          </Text>
        )}
      </View>
    </Pressable>
  );
}
