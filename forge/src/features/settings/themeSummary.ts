/**
 * The current look in a few words and three colours, for the Appearance row on Profile:
 * "Midnight Blue", "Match device · Light", "Ember · Teal accent", "Custom". Pure (unit tested).
 */
import { ACCENTS, DEFAULT_APPEARANCE, resolvePalette, THEMES, type AccentChoice, type AccentKey, type Appearance, type ThemeId, type ThemePreference } from '@/ui/tokens';

export interface ThemeSummary {
  /** Theme actually shown (a preset id, or `custom`). */
  id: ThemeId | 'custom';
  /** Theme name ("Forge Original", "Custom"). */
  name: string;
  /** Short value for a settings row ("Match device · Light", "Ember · Teal accent"). */
  label: string;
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
  const name = r.id === 'custom' ? 'Custom' : THEMES[r.id].name;
  const ownAccent = r.id === 'custom' ? null : THEMES[r.id].accent;
  const matchDevice = pref === 'system';
  const parts = [matchDevice ? `Match device · ${name}` : name];
  if (choice === 'custom' && customAccent) parts.push('Custom accent');
  else if (choice !== 'theme' && choice !== 'custom' && choice !== ownAccent) parts.push(`${ACCENTS[choice].name} accent`);
  return { id: r.id, name, label: parts.join(' · '), swatch: [p.bg, p.surface, p.accent], matchDevice };
}
