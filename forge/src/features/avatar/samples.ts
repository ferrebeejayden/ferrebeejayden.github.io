/**
 * Sample avatars (diverse skin tones, builds, hair and kit) used by the preview generator,
 * the screenshots and the tests. Invented characters, not based on anyone.
 */
import type { AvatarFigure } from '@/core/avatar/figure';

import { DEFAULT_FIGURE } from './catalog';

const f = (patch: Partial<AvatarFigure>): AvatarFigure => ({ ...DEFAULT_FIGURE, accessories: [], ...patch });

export const SAMPLE_FIGURES: { name: string; figure: AvatarFigure }[] = [
  {
    name: 'Coach',
    figure: f({ skinTone: 'deep', faceShape: 'square', hair: 'coily_short', hairColor: 'black', facialHair: 'short_beard', build: 'athletic', height: 0.75, top: 'tank', topColor: 'black', bottom: 'shorts', bottomColor: 'charcoal', shoes: 'trainers', shoesColor: 'white', accessories: ['watch'], pose: 'flex', background: 'gym', mouth: 'grin', brows: 'thick', eyes: 'almond', eyeColor: 'dark_brown' }),
  },
  {
    name: 'Runner',
    figure: f({ skinTone: 'light', faceShape: 'heart', hair: 'ponytail', hairColor: 'copper', eyes: 'lashes', eyeColor: 'green', brows: 'arched', mouth: 'smile', build: 'slim', height: 0.5, top: 'sports_bra', topColor: 'teal', bottom: 'leggings', bottomColor: 'black', shoes: 'runners', shoesColor: 'white', accessories: ['earbuds', 'fitness_band'], pose: 'wave', background: 'mint', accentColor: 'pink' }),
  },
  {
    name: 'Lifter',
    figure: f({ skinTone: 'medium_olive', faceShape: 'round', hair: 'hijab', coverColor: 'maroon', eyes: 'round', eyeColor: 'hazel', brows: 'natural', mouth: 'grin', build: 'curvy', height: 0.25, top: 'long_sleeve', topColor: 'lilac', bottom: 'joggers', bottomColor: 'navy', shoes: 'lifters', shoesColor: 'black', accessories: ['lifting_belt'], accentColor: 'black', pose: 'hands_on_hips', background: 'lilac' }),
  },
  {
    name: 'Weekend walker',
    figure: f({ skinTone: 'very_light', faceShape: 'long', hair: 'side_part', hairColor: 'grey', facialHair: 'moustache', eyes: 'hooded', eyeColor: 'blue', brows: 'straight', mouth: 'calm', build: 'larger', height: 0.6, top: 'polo', topColor: 'forest', bottom: 'jeans', bottomColor: 'denim', shoes: 'trainers', shoesColor: 'grey', accessories: ['glasses_square', 'cap'], accentColor: 'navy', pose: 'thumbs_up', background: 'sunrise' }),
  },
  {
    name: 'Team captain',
    figure: f({ skinTone: 'very_deep', faceShape: 'oval', hair: 'braids', hairColor: 'black', eyes: 'wide', eyeColor: 'dark_brown', brows: 'natural', mouth: 'laugh', build: 'average', height: 0.55, top: 'jersey', topColor: 'royal', bottom: 'running_shorts', bottomColor: 'royal', shoes: 'high_tops', shoesColor: 'white', accessories: ['earrings', 'wristbands'], accentColor: 'yellow', pose: 'arms_crossed', background: 'sky' }),
  },
  {
    name: 'Night owl',
    figure: f({ skinTone: 'light_medium', faceShape: 'diamond', hair: 'turban', coverColor: 'orange', facialHair: 'full_beard', hairColor: 'black', eyes: 'relaxed', eyeColor: 'brown', brows: 'thick', mouth: 'smile', build: 'broad', height: 0.85, top: 'hoodie', topColor: 'charcoal', bottom: 'track_pants', bottomColor: 'black', shoes: 'boots', shoesColor: 'khaki', accessories: ['watch'], accentColor: 'red', pose: 'standing', background: 'night' }),
  },
  {
    name: 'Climber',
    figure: f({ skinTone: 'medium', faceShape: 'oval', hair: 'afro', hairColor: 'dark_brown', eyes: 'happy', eyeColor: 'brown', brows: 'natural', mouth: 'grin', build: 'athletic', height: 0.4, top: 'crop_top', topColor: 'orange', bottom: 'bike_shorts', bottomColor: 'black', shoes: 'slides', shoesColor: 'black', accessories: ['sunglasses', 'necklace'], pose: 'wave', background: 'peach' }),
  },
  {
    name: 'Commuter',
    figure: f({ skinTone: 'light_warm', faceShape: 'square', hair: 'quiff', hairColor: 'blonde', facialHair: 'stubble', eyes: 'monolid', eyeColor: 'black', brows: 'focused', mouth: 'smirk', build: 'average', height: 0.65, top: 'zip_jacket', topColor: 'navy', bottom: 'joggers', bottomColor: 'grey', shoes: 'runners', shoesColor: 'black', accessories: ['towel', 'beanie'], accentColor: 'lime', pose: 'standing', background: 'slate' }),
  },
];
