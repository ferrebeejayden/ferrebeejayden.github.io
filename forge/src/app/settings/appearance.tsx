/**
 * Settings › Appearance: preset looks with live miniatures, colours (mode, accent, secondary,
 * custom background and cards), style (panels, glow, type, progression effects, with a live
 * preview of the progression components), layout, text and motion, navigation, widgets and
 * Match device.
 * Every change saves at once and re-themes the whole app. The rules for what each control
 * writes are in features/settings/appearance/model.ts (unit tested).
 */
import { useState } from 'react';
import { View } from 'react-native';

import { updatePreferences, type Preferences } from '@/db/repos/settings';
import { ColourEditor } from '@/features/settings/appearance/ColourEditor';
import { useScheme } from '@/features/settings/appearance/hooks';
import { LookGallery } from '@/features/settings/appearance/LookGallery';
import {
  accentKeyOf,
  accentKeyPatch,
  applyPatch,
  colourName,
  colourNotes,
  customTilePatch,
  isDefaultLayout,
  isDefaultStyle,
  lookOf,
  matchDevicePatch,
  MODE_LABELS,
  modeOf,
  modePatch,
  paletteOf,
  presetPatch,
  PRESET_ORDER,
  resetAllPatch,
  resetLayoutPatch,
  resetStylePatch,
  secondaryOf,
  shownTheme,
  type ColourRole,
  type LookState,
  type Scheme,
} from '@/features/settings/appearance/model';
import { ChoiceRow, ContrastNote, NavBarSample, Swatch, WidgetSample } from '@/features/settings/appearance/parts';
import { ProgressionSample } from '@/features/settings/appearance/ProgressionSample';
import { usePrefs } from '@/hooks/usePrefs';
import { IconTile } from '@/ui/components';
import { confirm, Segmented, Stepper, SwitchRow } from '@/ui/inputs';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Badge, Button, Card, Chip, ProgressBar, Row, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { ACCENTS, accentName, space, THEMES, type AccentKey, type Appearance, type ThemeId, type ThemeMode } from '@/ui/tokens';

const MODE_OPTIONS: { value: ThemeMode; label: string }[] = (['dark', 'light', 'oled'] as const).map((m) => ({ value: m, label: MODE_LABELS[m] }));
const DARK_LOOKS = PRESET_ORDER.filter((id) => THEMES[id].mode !== 'light');
const LIGHT_LOOKS = PRESET_ORDER.filter((id) => THEMES[id].mode === 'light');

export default function AppearanceScreen() {
  const p = usePrefs();
  const scheme = useScheme();
  const [editing, setEditing] = useState<ColourRole | null>(null);
  const state = lookOf(p);
  const a = p.appearance;
  const system = p.theme === 'system';
  const mode = modeOf(state, scheme);
  const notes = colourNotes(state, scheme);
  const notesFor = (...roles: ColourRole[]) => notes.filter((n) => roles.includes(n.role)).map((n) => <ContrastNote key={n.role} note={n} />);
  const save = (patch: Partial<Preferences>) => updatePreferences(patch);
  const setA = (patch: Partial<Appearance>) => save({ appearance: { ...a, ...patch } });
  const reset = async () => {
    const ok = await confirm({
      title: 'Reset appearance?',
      message: 'Graphite with its steel-blue accent, the standard layout, 100% text and full motion. Saved custom colours are cleared.',
      confirm: 'Reset',
      destructive: true,
    });
    if (ok) save(resetAllPatch());
  };

  return (
    <Screen back title="Appearance" subtitle="Colours, layout and motion for the whole app, saved on this device." width="narrow">
      <Section
        title="Look"
        hint={system ? 'Match device is on: a dark look sets the one used in dark mode, a light look the one used in light mode.' : 'Looks change colours only. Your layout, text and motion settings stay as they are.'}
      >
        <LookGallery state={state} scheme={scheme} onPreset={(id) => save(presetPatch(state, id))} onCustom={() => save(customTilePatch(state, scheme))} />
      </Section>

      <Section title="Colours">
        {system ? (
          <Text variant="small" tone="muted">
            Light or dark follows your device (Match device, below).
          </Text>
        ) : (
          <Segmented options={MODE_OPTIONS} value={mode} onChange={(m) => save(modePatch(state, m, scheme))} accessibilityLabel="Light, dark or true black" />
        )}
        <AccentRow role="accent" state={state} scheme={scheme} onCustom={() => setEditing('accent')} />
        {notesFor('accent')}
        <AccentRow role="secondary" state={state} scheme={scheme} onCustom={() => setEditing('secondary')} />
        {notesFor('secondary')}
        {system ? (
          <Text variant="small" tone="muted">
            Custom background and card colours are available when Match device is off.
          </Text>
        ) : (
          <SurfaceRows state={state} scheme={scheme} onEdit={setEditing} />
        )}
        {notesFor('background', 'surface')}
      </Section>

      <Section title="Style" hint="Panels, glow, type and effects for every look. Choosing System turns them on." action={isDefaultStyle(a) ? undefined : 'Reset'} onAction={() => save(resetStylePatch(state))}>
        <ProgressionSample />
        <Group>
          <ChoiceRow
            label="Panels"
            hint="Glass: layered, see-through panels with a fine glowing edge."
            value={a.panels}
            onChange={(v) => setA({ panels: v })}
            options={[
              { value: 'solid', label: 'Solid' },
              { value: 'glass', label: 'Glass' },
            ]}
          />
          <ChoiceRow
            label="Glow"
            hint="A soft light on progress, main buttons and badges."
            value={a.glow}
            onChange={(v) => setA({ glow: v })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'subtle', label: 'Subtle' },
              { value: 'strong', label: 'Strong' },
            ]}
          />
          <ChoiceRow
            label="Headings and numbers"
            hint="Display uses a squared typeface for headings, levels and figures. Other text stays the same."
            value={a.typography}
            onChange={(v) => setA({ typography: v })}
            options={[
              { value: 'system', label: 'Standard' },
              { value: 'display', label: 'Display' },
            ]}
          />
          <SwitchRow
            label="Progression effects"
            hint={a.motion === 'full' ? 'A holographic sheen on levels, ranks and XP bars.' : 'A holographic sheen on levels, ranks and XP bars. It stays still while Animation is reduced or off.'}
            value={a.effects === 'on'}
            onChange={(on) => setA({ effects: on ? 'on' : 'off' })}
          />
        </Group>
      </Section>

      <Section title="Layout" action={isDefaultLayout(a) ? undefined : 'Reset'} onAction={() => save(resetLayoutPatch(state))}>
        <SampleCard />
        <Group>
          <ChoiceRow
            label="Density"
            value={a.density}
            onChange={(v) => setA({ density: v })}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'comfortable', label: 'Standard' },
              { value: 'spacious', label: 'Spacious' },
            ]}
          />
          <ChoiceRow
            label="Corners"
            value={a.radius}
            onChange={(v) => setA({ radius: v })}
            options={[
              { value: 'sharp', label: 'Sharp' },
              { value: 'subtle', label: 'Soft' },
              { value: 'default', label: 'Medium' },
              { value: 'round', label: 'Round' },
            ]}
          />
          <ChoiceRow
            label="Card borders"
            value={a.borders}
            onChange={(v) => setA({ borders: v })}
            options={[
              { value: 'none', label: 'None' },
              { value: 'subtle', label: 'Subtle' },
              { value: 'strong', label: 'Strong' },
            ]}
          />
        </Group>
      </Section>

      <Section title="Text & motion">
        <Group>
          <View style={{ paddingHorizontal: space.lg, paddingVertical: space.xs }}>
            <Stepper
              showLabel
              label="Text size"
              hint="Scales text across the app."
              value={Math.round(p.text_scale * 100)}
              step={10}
              min={80}
              max={150}
              format={(v) => `${v}%`}
              onChange={(v) => save({ text_scale: v / 100 })}
            />
          </View>
          <ChoiceRow
            label="Animation"
            hint="Your device’s reduce-motion setting is always respected too."
            value={a.motion}
            onChange={(v) => setA({ motion: v })}
            options={[
              { value: 'full', label: 'Full' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </Group>
        <Group>
          <SwitchRow label="Haptics" hint="Vibration feedback for set completion and timers." value={p.haptics} onChange={(v) => save({ haptics: v })} />
          <SwitchRow label="Sounds" hint="Rest timer sound when the app is open." value={p.sounds} onChange={(v) => save({ sounds: v })} />
        </Group>
      </Section>

      <Section title="Navigation">
        <NavBarSample />
        <Group>
          <ChoiceRow
            label="Tab labels"
            value={a.navLabels}
            onChange={(v) => setA({ navLabels: v })}
            options={[
              { value: 'always', label: 'Always' },
              { value: 'selected', label: 'Selected' },
              { value: 'hidden', label: 'Hidden' },
            ]}
          />
          <ChoiceRow
            label="Tab bar"
            hint="Translucent lets content show through, blurred."
            value={a.navStyle}
            onChange={(v) => setA({ navStyle: v })}
            options={[
              { value: 'solid', label: 'Solid' },
              { value: 'translucent', label: 'Translucent' },
            ]}
          />
        </Group>
      </Section>

      <Section title="Widgets" hint="Home widgets and stat tiles.">
        <WidgetSample />
        <Group>
          <ChoiceRow
            label="Style"
            value={a.widgets}
            onChange={(v) => setA({ widgets: v })}
            options={[
              { value: 'filled', label: 'Filled' },
              { value: 'outlined', label: 'Outlined' },
              { value: 'minimal', label: 'Minimal' },
            ]}
          />
          <ChoiceRow
            label="Icons"
            hint="Colour tints the tile, Subtle colours only the icon, Mono is neutral."
            value={a.icons}
            onChange={(v) => setA({ icons: v })}
            options={[
              { value: 'colour', label: 'Colour' },
              { value: 'subtle', label: 'Subtle' },
              { value: 'mono', label: 'Mono' },
            ]}
          />
        </Group>
      </Section>

      <Section title="Match device">
        <Group>
          <SwitchRow label="Match device" hint="Use a dark look or a light look with your device’s setting." value={system} onChange={(on) => save(matchDevicePatch(state, on, scheme))} />
        </Group>
        {system && (
          <>
            <LookChips label="In dark mode" ids={DARK_LOOKS} value={a.systemDark} onChange={(id) => setA({ systemDark: id })} />
            <LookChips label="In light mode" ids={LIGHT_LOOKS} value={a.systemLight} onChange={(id) => setA({ systemLight: id })} />
          </>
        )}
      </Section>

      <Section>
        <Button title="Reset appearance to default" variant="secondary" icon="refresh" onPress={() => void reset()} />
      </Section>

      <ColourEditor role={editing} onClose={() => setEditing(null)} />
    </Screen>
  );
}

/** Accent or secondary: the nine presets fitted to the current look, and a custom colour. */
function AccentRow({ role, state, scheme, onCustom }: { role: 'accent' | 'secondary'; state: LookState; scheme: Scheme; onCustom: () => void }) {
  const { c } = useTheme();
  const current = role === 'accent' ? accentKeyOf(state, scheme) : secondaryOf(state, scheme);
  const custom = !(current in ACCENTS);
  // Looks with their own colours name them ("Electric blue" on System).
  const shown = shownTheme(state, scheme);
  const nameOf = (k: AccentKey) => accentName(shown, k, role);
  const fitted = (key: AccentKey) => {
    const look = paletteOf(applyPatch(state, accentKeyPatch(state, role, key, scheme)), scheme).c;
    return role === 'accent' ? look.accent : look.accent2;
  };
  const shownNow = role === 'accent' ? c.accent : c.accent2;
  const title = role === 'accent' ? 'Accent' : 'Secondary';
  return (
    <View style={{ gap: 4 }}>
      <Row justify="space-between">
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" tone="muted">
          {custom ? `Custom · ${shownNow.toUpperCase()}` : nameOf(current as AccentKey)}
        </Text>
      </Row>
      <Text variant="caption" tone="muted">
        {role === 'accent' ? 'Buttons, selection and progress.' : 'Supporting highlights, such as a second chart series.'}
      </Text>
      <Row gap={0} wrap accessibilityRole="radiogroup" accessibilityLabel={`${title} colour`} style={{ marginHorizontal: -2 }}>
        {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
          <Swatch key={k} color={fitted(k)} label={nameOf(k)} selected={!custom && current === k} onPress={() => updatePreferences(accentKeyPatch(state, role, k, scheme))} />
        ))}
        <Swatch color={custom ? shownNow : c.surface3} label={custom ? `Custom colour ${shownNow.toUpperCase()}. Edit` : 'Custom colour…'} selected={custom} icon="color-palette" onPress={onCustom} />
      </Row>
    </View>
  );
}

/** Background and card colours: open the editor (a preset becomes a custom look on the first change). */
function SurfaceRows({ state, scheme, onEdit }: { state: LookState; scheme: Scheme; onEdit: (role: ColourRole) => void }) {
  const { c } = useTheme();
  const id = shownTheme(state, scheme);
  const custom = id === 'custom';
  const from = custom ? null : THEMES[id].name;
  const oled = modeOf(state, scheme) === 'oled';
  const chip = (hex: string) => <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: hex, borderWidth: 1, borderColor: c.borderStrong }} />;
  const sub = (hex: string) => (custom ? colourName(hex) : `From ${from} · tap to customise`);
  return (
    <Group>
      {oled ? (
        <ListRow title="Background" subtitle="Pure black in True black" left={chip(c.bg)} value="#000000" />
      ) : (
        <ListRow title="Background" subtitle={sub(c.bg)} left={chip(c.bg)} value={c.bg.toUpperCase()} onPress={() => onEdit('background')} />
      )}
      <ListRow title="Cards" subtitle={sub(c.surface)} left={chip(c.surface)} value={c.surface.toUpperCase()} onPress={() => onEdit('surface')} />
    </Group>
  );
}

/** A sample card that follows density, corners and borders. */
function SampleCard() {
  const { c } = useTheme();
  return (
    <Card style={{ gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Row gap={12}>
        <IconTile icon="barbell" color={c.muscle.Chest} size={36} iconSize={18} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            Bench press
          </Text>
          <Text variant="small" tone="muted" numberOfLines={1}>
            4 × 8 · 80 kg
          </Text>
        </View>
        <Badge label="PR" tone="gold" />
      </Row>
      <ProgressBar value={0.62} />
    </Card>
  );
}

function LookChips({ label, ids, value, onChange }: { label: string; ids: readonly ThemeId[]; value: ThemeId; onChange: (id: ThemeId) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="smallStrong" tone="muted">
        {label}
      </Text>
      <Row gap={space.sm} wrap accessibilityRole="radiogroup" accessibilityLabel={label}>
        {ids.map((id) => (
          <Chip key={id} label={THEMES[id].name} selected={value === id} icon={value === id ? 'checkmark' : undefined} onPress={() => onChange(id)} />
        ))}
      </Row>
    </View>
  );
}
