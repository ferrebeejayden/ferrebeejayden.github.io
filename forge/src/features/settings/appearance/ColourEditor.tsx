/**
 * Colour editor sheet for the accent, secondary, background and card colours: a live preview of
 * the app, quick swatches, a hex field and hue / saturation / lightness sliders. Swatches and a
 * complete hex save at once (the whole app re-themes behind the sheet); a slider shows its
 * colour in the preview while dragging and saves on release. If a colour has to be adjusted
 * for readable text, the note says what is shown instead.
 */
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { updatePreferences } from '@/db/repos/settings';
import { usePrefs } from '@/hooks/usePrefs';
import { normalizeHex } from '@/ui/color';
import { Sheet, TextField } from '@/ui/inputs';
import { Button, IconButton, Row, Text } from '@/ui/primitives';
import { useBreakpoint } from '@/ui/responsive';
import { useTheme } from '@/ui/theme';
import { CONTENT_MAX_WIDTH } from '@/ui/layout';
import { space, THEMES } from '@/ui/tokens';

import { LookPreview } from './LookPreview';
import { useScheme } from './hooks';
import { applyPatch, colourNotes, colourPatch, currentColour, hexToHsl, hslToHex, lookOf, modeOf, resetColourPatch, shownTheme, swatchesFor, type ColourRole, type Hsl } from './model';
import { ContrastNote, Swatch } from './parts';
import { Slider } from './Slider';

export const ROLE_TITLES: Record<ColourRole, string> = { accent: 'Accent colour', secondary: 'Secondary colour', background: 'Background', surface: 'Cards' };
const ROLE_HINTS: Record<ColourRole, string> = {
  accent: 'Buttons, selection and progress.',
  secondary: 'Supporting highlights: second chart series, streaks and badges.',
  background: 'The colour behind every screen.',
  surface: 'Cards, lists and sheets.',
};

export function ColourEditor({ role, onClose }: { role: ColourRole | null; onClose: () => void }) {
  return (
    <Sheet visible={!!role} onClose={onClose} title={role ? ROLE_TITLES[role] : undefined} footer={<Button title="Done" full onPress={onClose} />}>
      {role && <EditorBody key={role} role={role} />}
    </Sheet>
  );
}

const SIX = /^#?[0-9a-f]{6}$/i;

function EditorBody({ role }: { role: ColourRole }) {
  const { textScale } = useTheme();
  const prefs = usePrefs();
  const scheme = useScheme();
  const { width: winW, wide } = useBreakpoint();
  const state = lookOf(prefs);
  const committed = currentColour(state, role, scheme);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? committed;
  const [hsl, setHsl] = useState<Hsl>(() => hexToHsl(committed));
  const [text, setText] = useState(committed.toUpperCase());

  // A colour saved elsewhere (a swatch, the hex field, another device): move the sliders and the
  // hex field to it, unless the sliders produced it (keeps the hue of greys where it was left).
  // Partly typed hex stays as typed: it doesn't change the saved colour.
  useEffect(() => {
    if (draft) return;
    setHsl((h) => (hslToHex(h) === committed ? h : hexToHsl(committed)));
    setText(committed.toUpperCase());
  }, [committed, draft]);

  const preview = draft ? applyPatch(state, colourPatch(state, role, draft, scheme)) : state;
  const mode = modeOf(preview, scheme);
  const notes = colourNotes(preview, scheme).filter((n) => n.role === role);
  const id = shownTheme(state, scheme);
  const becomesCustom = (role === 'background' || role === 'surface') && id !== 'custom';

  const commit = (hex: string) => {
    updatePreferences(colourPatch(lookOf(prefs), role, hex, scheme));
    setDraft(null);
  };
  const fromSlider = (next: Hsl) => {
    setHsl(next);
    const hex = hslToHex(next);
    setDraft(hex);
    setText(hex.toUpperCase());
  };
  const commitSlider = (next: Hsl) => commit(hslToHex(next));

  const onText = (t: string) => {
    setText(t);
    if (SIX.test(t.trim())) {
      const v = normalizeHex(t)!;
      setHsl(hexToHsl(v));
      commit(v);
    }
  };
  // Return / Done also accepts three-digit hex (#38F).
  const finishText = () => {
    const v = normalizeHex(text);
    if (v && v !== committed) {
      setHsl(hexToHsl(v));
      commit(v);
    } else if (!v) setText(committed.toUpperCase());
  };
  const textError = text.trim().length >= 7 && !normalizeHex(text) ? 'Use six hex digits, like #3A86FF' : undefined;

  const previewW = Math.min(winW, wide ? 560 : CONTENT_MAX_WIDTH) - 2 * space.lg;
  const swatches = swatchesFor(role, mode);
  const own = role === 'accent' || role === 'secondary';
  const canReset = own ? (role === 'accent' ? state.accent !== 'theme' : state.appearance.secondary !== null) : id === 'custom' && state.appearance[role] !== null;
  const hueTrack = Array.from({ length: 24 }, (_, i) => hslToHex({ h: i * 15, s: Math.max(hsl.s, 0.55), l: Math.min(0.62, Math.max(0.4, hsl.l)) }));
  const satTrack = Array.from({ length: 10 }, (_, i) => hslToHex({ h: hsl.h, s: i / 9, l: hsl.l }));
  const lightTrack = Array.from({ length: 12 }, (_, i) => hslToHex({ h: hsl.h, s: hsl.s, l: i / 11 }));

  return (
    <View style={{ gap: space.md }}>
      <Text variant="small" tone="muted">
        {ROLE_HINTS[role]}
        {becomesCustom ? ` Changing it makes a custom look based on ${THEMES[id as keyof typeof THEMES].name}.` : ''}
      </Text>
      <LookPreview look={preview} width={previewW} height={150} scale={0.62} variant="wide" textScale={textScale} style={{ borderRadius: 16, borderWidth: 1, borderColor: 'rgba(127,127,127,0.35)' }} />
      {notes.map((n) => (
        <ContrastNote key={n.role} note={n} />
      ))}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={`${ROLE_TITLES[role]} suggestions`} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg - 2 }}>
        {swatches.map((h) => (
          <Swatch
            key={h}
            color={h}
            label={`Use ${h.toUpperCase()}`}
            selected={h.toLowerCase() === shown.toLowerCase()}
            onPress={() => {
              setHsl(hexToHsl(h));
              commit(h);
            }}
          />
        ))}
      </ScrollView>
      <Row gap={space.md} align="flex-start">
        <View style={{ width: 46, height: 46, marginTop: 24, borderRadius: 12, backgroundColor: shown, borderWidth: 1, borderColor: 'rgba(127,127,127,0.45)' }} />
        <TextField
          label="Hex colour"
          value={text}
          onChangeText={onText}
          onSubmitEditing={finishText}
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          maxLength={7}
          placeholder="#3A86FF"
          returnKeyType="done"
          error={textError}
          containerStyle={{ flex: 1 }}
        />
        {canReset && (
          <View style={{ marginTop: 26 }}>
            <IconButton
              name="refresh"
              label={own ? 'Use the look’s own colour' : 'Use the default'}
              bg="rgba(127,127,127,0.16)"
              onPress={() => {
                setDraft(null);
                updatePreferences(resetColourPatch(lookOf(prefs), role));
              }}
            />
          </View>
        )}
      </Row>
      <Slider label="Hue" value={Math.round(hsl.h)} min={0} max={359} step={1} bigStep={15} format={(v) => `${v}°`} track={hueTrack} thumbColor={shown} onChange={(v) => fromSlider({ ...hsl, h: v })} onCommit={(v) => commitSlider({ ...hsl, h: v })} />
      <Slider label="Saturation" value={Math.round(hsl.s * 100)} min={0} max={100} format={(v) => `${v}%`} track={satTrack} thumbColor={shown} onChange={(v) => fromSlider({ ...hsl, s: v / 100 })} onCommit={(v) => commitSlider({ ...hsl, s: v / 100 })} />
      <Slider label="Lightness" value={Math.round(hsl.l * 100)} min={0} max={100} format={(v) => `${v}%`} track={lightTrack} thumbColor={shown} onChange={(v) => fromSlider({ ...hsl, l: v / 100 })} onCommit={(v) => commitSlider({ ...hsl, l: v / 100 })} />
    </View>
  );
}
