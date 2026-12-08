/**
 * Small controls shared by the profile picture editor and the avatar builder: a 44 pt colour
 * swatch (radio) and a wrapping group of them.
 */
import { Pressable, View } from 'react-native';

import { haptic } from '@/services/haptics';
import { contrastRatio } from '@/ui/color';
import { Icon, Row } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { insetFocus } from '@/ui/web';

/** Dark or white, whichever reads better on the colour. */
export const inkOn = (hex: string) => (contrastRatio('#0B0C0E', hex) >= contrastRatio('#FFFFFF', hex) ? '#0B0C0E' : '#FFFFFF');

/** A 44 pt colour choice with a check on the selected one. */
export function Swatch({ color, label, selected, onPress, color2 }: { color: string; label: string; selected: boolean; onPress: () => void; color2?: string | null }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}
      {...insetFocus}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: color, borderWidth: selected ? 3 : 1, borderColor: selected ? c.text : c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
        {/* A second colour (scenes) as the lower half. */}
        {color2 ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%', backgroundColor: color2 }} /> : null}
        {selected && <Icon name="checkmark" size={18} color={inkOn(color)} />}
      </View>
    </Pressable>
  );
}

export interface SwatchChoice {
  id: string;
  label: string;
  hex: string;
  hex2?: string | null;
}

/** A labelled radio group of swatches that wraps onto as many rows as it needs. */
export function SwatchGroup({ label, options, value, onChange }: { label: string; options: readonly SwatchChoice[]; value: string; onChange: (id: string) => void }) {
  return (
    <Row gap={2} wrap accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => (
        <Swatch key={o.id} color={o.hex} color2={o.hex2} label={o.label} selected={o.id === value} onPress={() => onChange(o.id)} />
      ))}
    </Row>
  );
}
