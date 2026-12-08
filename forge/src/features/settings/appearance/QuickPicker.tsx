/**
 * Appearance quick picker for onboarding: a compact grid of colour families (Neutral, System,
 * Blue, Purple, Red, Orange, Green, Mono, Original) and a Dark / Light / Match device choice.
 * Every tap saves the preferences at once, so the whole app (onboarding included) re-themes
 * live. Layout settings are never changed; System also turns on its style bundle (glass panels,
 * subtle glow, display type, progression effects). Everything else lives in Settings › Appearance.
 *
 *   <AppearanceQuickPicker onChange={({ family, mode }) => …} />
 */
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { Segmented } from '@/ui/inputs';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

import { useScheme } from './hooks';
import { LookTile, useMeasuredWidth } from './LookGallery';
import { applyPatch, FAMILIES, familyOf, familyPatch, lookOf, quickModeOf, type LookFamily, type QuickMode } from './model';

export type { LookFamily, QuickMode } from './model';

export interface AppearanceQuickPickerProps {
  /** Called after a choice has been saved (the app has already re-themed). */
  onChange?: (choice: { family: LookFamily; mode: QuickMode }) => void;
  /** Families to offer, in this order (default: all nine). */
  families?: readonly LookFamily[];
  /** Tiles per row (default 4, or 3 when nine families are shown so the grid stays even). */
  columns?: number;
  style?: StyleProp<ViewStyle>;
}

const MODES: { value: QuickMode; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match device' },
];

export function AppearanceQuickPicker({ onChange, families, columns: cols, style }: AppearanceQuickPickerProps) {
  const { ui } = useTheme();
  const prefs = usePrefs();
  const scheme = useScheme();
  const state = lookOf(prefs);
  const mode = quickModeOf(state, scheme);
  const current = familyOf(state, scheme);
  const list = families ? FAMILIES.filter((f) => families.includes(f.key)).sort((a, b) => families.indexOf(a.key) - families.indexOf(b.key)) : FAMILIES;
  const columns = cols ?? (list.length % 3 === 0 && list.length % 4 !== 0 ? 3 : 4);
  const [width, onLayout] = useMeasuredWidth(358);
  const gap = space.sm;
  const tileW = Math.floor((width - gap * (columns - 1)) / columns);
  const choose = (family: LookFamily, m: QuickMode) => {
    updatePreferences(familyPatch(lookOf(prefs), family, m));
    onChange?.({ family, mode: m });
  };
  return (
    <View style={[{ gap: ui.gap }, style]}>
      <Segmented options={MODES} value={mode} onChange={(m) => choose(current ?? 'neutral', m)} accessibilityLabel="Dark or light" />
      <View onLayout={onLayout} accessibilityRole="radiogroup" accessibilityLabel="Colour" style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
        {list.map((f) => (
          <LookTile
            key={f.key}
            width={tileW}
            look={applyPatch(state, familyPatch(state, f.key, mode))}
            name={f.label}
            selected={current === f.key}
            onPress={() => choose(f.key, mode)}
            aspect={columns === 3 ? 0.98 : 1.15}
            variant="mini"
          />
        ))}
      </View>
    </View>
  );
}
