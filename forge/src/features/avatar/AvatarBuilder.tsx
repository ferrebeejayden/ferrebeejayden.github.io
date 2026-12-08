/**
 * Custom avatar builder (controlled). A live preview stays at the top (the full figure and how
 * it looks on the profile), category tabs below it, and the options for the chosen tab scroll
 * underneath: picture tiles that show your own avatar wearing each option, and colour swatches.
 * Every target is at least 44 pt and labelled for screen readers. It saves nothing itself.
 *
 * Tiles draw the current figure with that one option changed, cropped to the part that
 * matters (focusBox); the head parts use the cheaper head-and-shoulders drawing. Drawings are
 * cached in render.ts, so switching back and forth costs nothing.
 */
import { memo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';

import type { AvatarFigure } from '@/core/avatar/figure';
import { haptic } from '@/services/haptics';
import { Avatar } from '@/ui/Avatar';
import { toast } from '@/ui/inputs';
import { Button, Chip, Icon, Row, Stack, Text, type IconName } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';
import { insetFocus } from '@/ui/web';

import { AvatarFigureView } from './AvatarFigureView';
import {
  ACCESSORIES,
  BACKGROUNDS,
  BOTTOMS,
  BROWS,
  BUILDS,
  CLOTHING_COLORS,
  DEFAULT_FIGURE,
  EYE_COLORS,
  EYES,
  FACE_SHAPES,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  HEIGHTS,
  isCovering,
  MOUTHS,
  normalizeFigure,
  POSES,
  randomFigure,
  sameFigure,
  SHOES,
  SKIN_TONES,
  toggleAccessory,
  TOPS,
  type AccessoryId,
} from './catalog';
import { SwatchGroup } from './controls';
import { focusBox, type FocusRegion } from './render';

export type BuilderTab = 'face' | 'hair' | 'body' | 'clothes' | 'extras' | 'pose';

const TABS: { id: BuilderTab; label: string; icon: IconName }[] = [
  { id: 'face', label: 'Face', icon: 'happy-outline' },
  { id: 'hair', label: 'Hair', icon: 'cut-outline' },
  { id: 'body', label: 'Body', icon: 'body-outline' },
  { id: 'clothes', label: 'Clothes', icon: 'shirt-outline' },
  { id: 'extras', label: 'Extras', icon: 'glasses-outline' },
  { id: 'pose', label: 'Pose', icon: 'hand-left-outline' },
];

type Region = FocusRegion;
const HEAD_REGIONS: readonly Region[] = ['head', 'face', 'eyes', 'mouth'];
const GAP = 8;
/** Smallest tile edge: four across on a 360 pt phone. */
const MIN_TILE = 74;

export function AvatarBuilder({ value, onChange, initialTab = 'face' }: { value: AvatarFigure; onChange: (f: AvatarFigure) => void; initialTab?: BuilderTab }) {
  const { c } = useTheme();
  const { height: winH } = useWindowDimensions();
  const [tab, setTab] = useState<BuilderTab>(initialTab);
  const [width, setWidth] = useState(0);
  const fig = normalizeFigure(value);
  const set = (patch: Partial<AvatarFigure>) => onChange(normalizeFigure({ ...fig, ...patch }));
  // A smaller preview on short phones, so a good share of the options stays in view.
  const previewH = Math.round(Math.max(164, Math.min(250, winH * 0.25)));

  const randomise = () => {
    const before = fig;
    haptic('light');
    onChange(randomFigure());
    toast('Random avatar made', { label: 'Undo', onPress: () => onChange(before) });
  };
  const reset = () => {
    const before = fig;
    onChange(normalizeFigure(DEFAULT_FIGURE));
    toast('Avatar reset', { label: 'Undo', onPress: () => onChange(before) });
  };

  const covering = isCovering(fig.hair);
  const thumb = (patch: Partial<AvatarFigure>): AvatarFigure => ({ ...fig, background: 'none', ...patch });
  const grid = { width, onSelect: (patch: Partial<AvatarFigure>) => set(patch) };
  const clothing = CLOTHING_COLORS.map((o) => ({ id: o.id, label: o.label, hex: o.hex }));

  const sections: Record<BuilderTab, ReactNode> = {
    face: (
      <>
        <Section title="Skin tone">
          <SwatchGroup label="Skin tone" options={SKIN_TONES} value={fig.skinTone} onChange={(id) => set({ skinTone: id })} />
        </Section>
        <Section title="Face shape">
          <OptionGrid {...grid} label="Face shape" options={FACE_SHAPES} selected={(id) => fig.faceShape === id} pick={(id) => ({ faceShape: id })} figure={(id) => thumb({ faceShape: id, hair: covering ? fig.hair : 'bald', facialHair: 'none', accessories: [] })} region="face" />
        </Section>
        <Section title="Eyes">
          <OptionGrid {...grid} label="Eyes" options={EYES} selected={(id) => fig.eyes === id} pick={(id) => ({ eyes: id })} figure={(id) => thumb({ eyes: id, accessories: [] })} region="eyes" />
        </Section>
        <Section title="Eye colour">
          <SwatchGroup label="Eye colour" options={EYE_COLORS} value={fig.eyeColor} onChange={(id) => set({ eyeColor: id })} />
        </Section>
        <Section title="Eyebrows">
          <OptionGrid {...grid} label="Eyebrows" options={BROWS} selected={(id) => fig.brows === id} pick={(id) => ({ brows: id })} figure={(id) => thumb({ brows: id, accessories: [] })} region="eyes" />
        </Section>
        <Section title="Expression">
          <OptionGrid {...grid} label="Expression" options={MOUTHS} selected={(id) => fig.mouth === id} pick={(id) => ({ mouth: id })} figure={(id) => thumb({ mouth: id })} region="mouth" />
        </Section>
      </>
    ),
    hair: (
      <>
        <Section title="Hairstyle" hint="Includes head coverings.">
          <OptionGrid {...grid} label="Hairstyle" options={HAIR_STYLES} selected={(id) => fig.hair === id} pick={(id) => ({ hair: id })} figure={(id) => thumb({ hair: id })} region="head" />
        </Section>
        {covering ? (
          <Section title="Covering colour">
            <SwatchGroup label="Covering colour" options={clothing} value={fig.coverColor ?? 'navy'} onChange={(id) => set({ coverColor: id })} />
          </Section>
        ) : null}
        <Section title={covering ? 'Hair colour (eyebrows and beard)' : 'Hair colour'}>
          <SwatchGroup label="Hair colour" options={HAIR_COLORS} value={fig.hairColor} onChange={(id) => set({ hairColor: id })} />
        </Section>
        <Section title="Facial hair">
          <OptionGrid {...grid} label="Facial hair" options={FACIAL_HAIR} selected={(id) => fig.facialHair === id} pick={(id) => ({ facialHair: id })} figure={(id) => thumb({ facialHair: id })} region="face" />
        </Section>
      </>
    ),
    body: (
      <>
        <Section title="Build">
          <OptionGrid {...grid} label="Build" options={BUILDS} selected={(id) => fig.build === id} pick={(id) => ({ build: id })} figure={(id) => thumb({ build: id, pose: 'standing' })} region="body" />
        </Section>
        <Section title="Height" hint="Changes the figure only; your real height is in your profile.">
          <Row gap={GAP} wrap accessibilityLabel="Height">
            {HEIGHTS.map((h) => (
              <Chip key={h.value} label={h.label} selected={Math.abs(fig.height - h.value) < 0.13} onPress={() => set({ height: h.value })} />
            ))}
          </Row>
        </Section>
      </>
    ),
    clothes: (
      <>
        <Section title="Top">
          <OptionGrid {...grid} label="Top" options={TOPS} selected={(id) => fig.top === id} pick={(id) => ({ top: id })} figure={(id) => thumb({ top: id, pose: 'standing', accessories: [] })} region="torso" />
        </Section>
        <Section title="Top colour">
          <SwatchGroup label="Top colour" options={clothing} value={fig.topColor} onChange={(id) => set({ topColor: id })} />
        </Section>
        <Section title="Bottoms">
          <OptionGrid {...grid} label="Bottoms" options={BOTTOMS} selected={(id) => fig.bottom === id} pick={(id) => ({ bottom: id })} figure={(id) => thumb({ bottom: id, pose: 'standing', accessories: [] })} region="legs" />
        </Section>
        <Section title="Bottoms colour">
          <SwatchGroup label="Bottoms colour" options={clothing} value={fig.bottomColor} onChange={(id) => set({ bottomColor: id })} />
        </Section>
        <Section title="Shoes">
          <OptionGrid {...grid} label="Shoes" options={SHOES} selected={(id) => fig.shoes === id} pick={(id) => ({ shoes: id })} figure={(id) => thumb({ shoes: id })} region="feet" />
        </Section>
        <Section title="Shoe colour">
          <SwatchGroup label="Shoe colour" options={clothing} value={fig.shoesColor} onChange={(id) => set({ shoesColor: id })} />
        </Section>
      </>
    ),
    extras: (
      <>
        <Section title="Extras" hint="Wear as many as you like; one of each kind (sunglasses replace glasses).">
          <OptionGrid
            {...grid}
            multi
            label="Extras"
            options={ACCESSORIES}
            selected={(id) => fig.accessories.includes(id)}
            pick={(id) => ({ accessories: toggleAccessory(fig.accessories, id as AccessoryId) })}
            figure={(id) => thumb({ accessories: fig.accessories.includes(id) ? fig.accessories : toggleAccessory(fig.accessories, id as AccessoryId), pose: 'standing' })}
            region={(id) => ACCESSORIES.find((a) => a.id === id)?.focus ?? 'head'}
          />
        </Section>
        <Section title="Extras colour" hint="Caps, headbands, headphones, bands, belts and towels.">
          <SwatchGroup label="Extras colour" options={clothing} value={fig.accentColor ?? 'red'} onChange={(id) => set({ accentColor: id })} />
        </Section>
      </>
    ),
    pose: (
      <>
        <Section title="Pose">
          <OptionGrid {...grid} label="Pose" options={POSES} selected={(id) => fig.pose === id} pick={(id) => ({ pose: id })} figure={(id) => thumb({ pose: id })} region="upper" />
        </Section>
        <Section title="Background">
          <OptionGrid {...grid} backdrop label="Background" options={BACKGROUNDS} selected={(id) => fig.background === id} pick={(id) => ({ background: id })} figure={(id) => ({ ...fig, background: id })} region="head" />
        </Section>
      </>
    ),
  };

  return (
    <View style={{ flex: 1 }}>
      <Row gap={space.md} align="center" style={{ paddingBottom: space.sm }}>
        <AvatarFigureView figure={fig} size={previewH} radius={20} />
        <Stack gap={space.sm} style={{ flex: 1, alignItems: 'flex-start' }}>
          <Text variant="caption" tone="muted">
            On your profile
          </Text>
          <Row gap={space.sm} align="flex-end">
            <Avatar avatar={{ kind: 'figure', figure: fig }} size={64} label="Preview on your profile" />
            <Avatar avatar={{ kind: 'figure', figure: fig }} size={36} label="Preview in lists" />
          </Row>
          <View style={{ height: space.xs }} />
          <Button title="Randomise" icon="shuffle" variant="secondary" size="sm" onPress={randomise} accessibilityHint="Makes a new random avatar. You can undo it." />
          <Button title="Reset" icon="refresh" variant="ghost" size="sm" disabled={sameFigure(fig, DEFAULT_FIGURE)} onPress={reset} />
        </Stack>
      </Row>

      <View accessibilityRole="tablist" accessibilityLabel="Avatar parts" style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: c.border }}>
        {TABS.map((t) => {
          const sel = t.id === tab;
          return (
            <Pressable
              key={t.id}
              accessibilityRole="tab"
              aria-selected={sel}
              accessibilityState={{ selected: sel }}
              accessibilityLabel={t.label}
              onPress={() => {
                haptic('selection');
                setTab(t.id);
              }}
              style={({ pressed }) => ({ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: pressed ? 0.6 : 1, borderBottomWidth: 3, borderBottomColor: sel ? c.accent : 'transparent', marginBottom: -1 })}
              {...insetFocus}
            >
              <Icon name={t.icon} size={20} color={sel ? c.accent : c.textMuted} />
              <Text variant="caption" color={sel ? c.text : c.textMuted} weight={sel ? '700' : '500'} numberOfLines={1}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView key={tab} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: space.md, paddingBottom: space.xxl, gap: space.xl }} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
        {sections[tab]}
      </ScrollView>
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <View style={{ gap: 2 }}>
        <Text variant="smallStrong" accessibilityRole="header">
          {title}
        </Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      {children}
    </Stack>
  );
}

interface GridProps {
  label: string;
  options: readonly { id: string; label: string }[];
  selected: (id: string) => boolean;
  /** The change picking this option makes. */
  pick: (id: string) => Partial<AvatarFigure>;
  onSelect: (patch: Partial<AvatarFigure>) => void;
  /** The figure the tile shows for this option. */
  figure: (id: string) => AvatarFigure;
  region: Region | ((id: string) => Region);
  width: number;
  /** Several can be on at once (checkboxes instead of radios). */
  multi?: boolean;
  /** Show the figure's backdrop (background choices). */
  backdrop?: boolean;
}

function OptionGrid({ label, options, selected, pick, onSelect, figure, region, width, multi, backdrop }: GridProps) {
  if (width <= 0) return null;
  // Whole-body tiles get three to a row so the builds are big enough to tell apart.
  const cols = region === 'body' ? 3 : Math.max(3, Math.floor((width + GAP) / (MIN_TILE + GAP)));
  const tile = Math.floor((width - GAP * (cols - 1)) / cols);
  return (
    <View accessibilityRole={multi ? undefined : 'radiogroup'} accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      {options.map((o) => {
        const r = typeof region === 'function' ? region(o.id) : region;
        return <Tile key={o.id} label={o.label} selected={selected(o.id)} multi={!!multi} backdrop={!!backdrop} figure={figure(o.id)} region={r} size={tile} onPress={() => onSelect(pick(o.id))} />;
      })}
    </View>
  );
}

const Tile = memo(function Tile({ label, selected, multi, backdrop, figure, region, size, onPress }: { label: string; selected: boolean; multi: boolean; backdrop: boolean; figure: AvatarFigure; region: Region; size: number; onPress: () => void }) {
  const { c } = useTheme();
  const box = focusBox(figure, region);
  const variant = HEAD_REGIONS.includes(region) ? 'bust' : 'full';
  // Whole-body tiles are taller than wide (builds); every other window is square.
  const tileH = region === 'body' ? Math.round(size * 1.3) : size;
  const inner = tileH - 6;
  const h = box[3] >= box[2] ? inner : inner * (box[3] / box[2]);
  // A soft light tile in every theme: the art is drawn for light backdrops and dark clothes
  // would vanish on a dark one.
  const tileBg = c.mode === 'light' ? '#E9EDF2' : '#DCE2EA';
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityLabel={label}
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      style={({ pressed }) => ({ width: size, gap: 4, opacity: pressed ? 0.75 : 1 })}
      {...insetFocus}
    >
      <View style={{ width: size, height: tileH, borderRadius: 16, backgroundColor: backdrop ? c.surface2 : tileBg, borderWidth: 2.5, borderColor: selected ? c.accent : c.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <AvatarFigureView figure={figure} variant={variant} box={box} size={h} backdrop={backdrop} radius={backdrop ? 12 : 0} accessibilityLabel="" />
        {selected ? (
          <View style={{ position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="checkmark" size={14} color={c.onAccent} />
          </View>
        ) : null}
      </View>
      <Text variant="caption" tone={selected ? 'default' : 'muted'} weight={selected ? '700' : '500'} numberOfLines={2} center style={{ lineHeight: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
});
