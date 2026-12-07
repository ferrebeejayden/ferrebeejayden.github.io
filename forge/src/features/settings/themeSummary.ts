/**
 * The current look in a few words and three colours, for the Appearance row on Profile:
 * "Midnight Blue", "Match device · Light", "Ember · Teal accent". Pure (unit tested).
 */
import { ACCENTS, palette, resolveTheme, THEMES, type AccentChoice, type AccentKey, type ThemeId, type ThemePreference } from '@/ui/tokens';

export interface ThemeSummary {
  /** Theme actually shown. */
  id: ThemeId;
  /** Theme name ("Forge Original"). */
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
): ThemeSummary {
  const id = resolveTheme(pref, systemScheme ?? 'dark');
  const def = THEMES[id];
  const choice: AccentChoice = accent === 'custom' ? 'custom' : accent && accent in ACCENTS ? (accent as AccentKey) : 'theme';
  const p = palette(id, choice, customAccent);
  const matchDevice = pref === 'system';
  const parts = [matchDevice ? `Match device · ${def.name}` : def.name];
  if (choice === 'custom' && customAccent) parts.push('Custom accent');
  else if (choice !== 'theme' && choice !== 'custom' && choice !== def.accent) parts.push(`${ACCENTS[choice].name} accent`);
  return { id, name: def.name, label: parts.join(' · '), swatch: [p.bg, p.surface, p.accent], matchDevice };
}
