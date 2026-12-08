/**
 * The current look in a few words and three colours, for the Appearance row on Profile:
 * "Midnight Blue", "Match device · Light", "Ember · Teal accent", "Custom · Navy". Pure (unit tested).
 */
import { ACCENTS, DEFAULT_APPEARANCE, resolvePalette, THEMES, type AccentChoice, type AccentKey, type Appearance, type ThemeId, type ThemePreference } from '@/ui/tokens';

import { colourName, MODE_LABELS } from './appearance/model';

export interface ThemeSummary {
  /** Theme actually shown (a preset id, or `custom`). */
  id: ThemeId | 'custom';
  /** Theme name ("Forge Original", "Custom"). */
  name: string;
  /** Short value for a settings row ("Match device · Light", "Ember · Teal accent", "Custom · Navy"). */
  label: string;
  /** A sentence for screen readers ("Custom dark look: navy background, indigo cards, violet accent."). */
  description: string;
  /** Background, card and accent of the theme as shown, for a small swatch. */
  swatch: [bg: string, card: string, accent: string];
  matchDevice: boolean;
}

export function themeSummary(
  pref: ThemePreference | string | null | undefined,
  accent: AccentChoice | string | null | undefined,
  customAccent: string | null | undefined,
  systemScheme: 'light' | 'dark' | null | undefined,
  appearance: Appearance = DEFAULT_APPEARANCE,
): ThemeSummary {
  const choice: AccentChoice = accent === 'custom' ? 'custom' : accent && accent in ACCENTS ? (accent as AccentKey) : 'theme';
  const r = resolvePalette({ pref, accent: choice, customAccent, appearance, systemScheme: systemScheme ?? 'dark' });
  const p = r.c;
  const def = r.id === 'custom' ? null : THEMES[r.id];
  const custom = !def;
  const name = def ? def.name : 'Custom';
  const ownAccent: AccentKey = def ? def.accent : 'steel';
  const matchDevice = pref === 'system';
  const parts = [matchDevice ? `Match device · ${name}` : name];
  // A custom look is named by its background ("Custom · Navy"), or by its mode before one is chosen.
  if (custom) {
    if (appearance.mode === 'oled') parts.push(MODE_LABELS.oled);
    else if (appearance.background) parts.push(colourName(p.bg));
    else if (appearance.mode === 'light') parts.push(MODE_LABELS.light);
  }
  const accentName = choice === 'custom' && customAccent ? 'Custom accent' : choice !== 'theme' && choice !== 'custom' && choice !== ownAccent ? `${ACCENTS[choice].name} accent` : null;
  if (accentName) parts.push(accentName);
  const accentKey: AccentKey = choice === 'theme' || choice === 'custom' ? ownAccent : choice;
  const accentWord = (choice === 'custom' && customAccent ? 'custom' : ACCENTS[accentKey].name).toLowerCase();
  const description = def
    ? `${matchDevice ? 'Matches your device. ' : ''}${name}: ${def.description.toLowerCase()}${accentName ? `, ${accentWord} accent` : ''}.`
    : `Custom ${MODE_LABELS[appearance.mode].toLowerCase()} look: ${colourName(p.bg).toLowerCase()} background, ${colourName(p.surface).toLowerCase()} cards, ${accentWord} accent.`;
  return { id: r.id, name, label: parts.join(' · '), description, swatch: [p.bg, p.surface, p.accent], matchDevice };
}
