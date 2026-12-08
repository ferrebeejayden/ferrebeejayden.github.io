/**
 * Shareable card for an earned achievement (pure): the badge, its title, tier, what it took and
 * the day it was earned, drawn as a standalone SVG the share path turns into a PNG
 * (features/summary/shareImage). Same size as the workout card. Nothing about health, body
 * weight, food or photos is ever on it: only the achievement itself.
 */
import type { AchievementIcon, AchievementTier } from '@/core/progression/achievements';
import type { DayKey } from '@/core/dates';
import { escapeXml, fitText, SHARE_CARD_SIZE, wrapText } from '@/features/summary/shareCard';
import { achievementBadgeSvg, type BadgeColors } from '@/ui/progression/achievementArt';

import { earnedDate, tierText } from './model';

export interface AchievementCardContent {
  title: string;
  description: string;
  icon: AchievementIcon;
  tier: AchievementTier;
  /** "Tier 3 of 5 · Established". */
  tierLine: string;
  /** "Earned December 8, 2026". */
  earnedLine: string;
}

export function achievementCardContent(a: { title: string; description: string; icon: AchievementIcon; tier: AchievementTier }, earnedOn: DayKey): AchievementCardContent {
  return { title: a.title, description: a.description, icon: a.icon, tier: a.tier, tierLine: tierText(a.tier), earnedLine: `Earned ${earnedDate(earnedOn, 'full')}` };
}

/** Plain-text version ("Share as text"). */
export function achievementCardText(c: AchievementCardContent): string {
  return [`Achievement: ${c.title}`, c.description, `${c.earnedLine} · ${c.tierLine}`, '', 'Earned with Forge'].join('\n');
}

export interface AchievementCardColors {
  bg: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  badge: BadgeColors;
}

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

/** The card as a standalone SVG document (1080 × 1350). */
export function achievementCardSvg(c: AchievementCardContent, colors: AchievementCardColors): string {
  const { width: W, height: H } = SHARE_CARD_SIZE;
  const pad = 72;
  const inner = W - pad * 2;
  const t = (x: number, y: number, text: string, size: number, fill: string, extra = '') =>
    `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(text)}</text>`;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${colors.bg}"/>`);
  out.push(t(pad, 120, 'FORGE', 30, colors.accent, 'font-weight="800" letter-spacing="6"'));
  out.push(t(W - pad, 120, 'ACHIEVEMENT', 24, colors.textMuted, 'font-weight="700" letter-spacing="4" text-anchor="end"'));
  // The badge on a soft panel.
  const badge = 400;
  const by = 190;
  out.push(`<rect x="${pad}" y="${by - 20}" width="${inner}" height="${badge + 40}" rx="40" fill="${colors.surface}" stroke="${colors.border}" stroke-width="2"/>`);
  out.push(achievementBadgeSvg(c.icon, c.tier, colors.badge, { x: (W - badge) / 2, y: by, size: badge }));
  let y = by + badge + 130;
  for (const line of wrapText(c.title, inner, 72, 2, true)) {
    out.push(t(W / 2, y, line, 72, colors.text, 'font-weight="800" text-anchor="middle"'));
    y += 84;
  }
  out.push(t(W / 2, y - 18, fitText(c.tierLine, inner, 32), 32, colors.badge.stroke, 'font-weight="700" text-anchor="middle"'));
  y += 50;
  for (const line of wrapText(c.description, inner - 40, 34, 3)) {
    out.push(t(W / 2, y, line, 34, colors.textMuted, 'text-anchor="middle"'));
    y += 48;
  }
  const footerY = H - 64;
  out.push(t(W / 2, footerY - 90, fitText(c.earnedLine, inner, 34), 34, colors.text, 'font-weight="700" text-anchor="middle"'));
  out.push(`<line x1="${pad}" y1="${footerY - 36}" x2="${W - pad}" y2="${footerY - 36}" stroke="${colors.border}" stroke-width="2"/>`);
  out.push(t(pad, footerY, 'Earned with Forge', 26, colors.textMuted));
  out.push('</svg>');
  return out.join('');
}

/** "forge-achievement-10-workouts.png" */
export function achievementFilename(title: string): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'achievement';
  return `forge-achievement-${slug}.png`;
}
