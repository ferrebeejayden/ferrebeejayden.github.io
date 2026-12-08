/**
 * Shareable workout card (pure): what goes on it, as plain content, and the same content drawn
 * as an SVG string that the share sheet previews and turns into a PNG. Nothing is uploaded.
 *
 * Privacy: body weight, notes, the gym's name and the exact start time are left off unless the
 * user switches them on, every time (the defaults are not remembered).
 */
import { formatDay, formatDuration, type DayKey } from '@/core/dates';
import { fromKg, trimNumber, type WeightUnit } from '@/core/units';
import type { MuscleId } from '@/core/types';
import { FIGURE_HEIGHT, FIGURE_WIDTH, figureMarkup } from '@/ui/muscleMapPaths';

export interface ShareOptions {
  date: boolean;
  duration: boolean;
  volume: boolean;
  prs: boolean;
  exercises: boolean;
  muscleMap: boolean;
  /** Private: off by default. */
  startTime: boolean;
  bodyweight: boolean;
  notes: boolean;
  gym: boolean;
  /** Level, XP gained and rank-ups (opt-in, off by default). */
  progression: boolean;
}

export type ShareOptionKey = keyof ShareOptions;

export const DEFAULT_SHARE_OPTIONS: Readonly<ShareOptions> = Object.freeze({
  date: true,
  duration: true,
  volume: true,
  prs: true,
  exercises: true,
  muscleMap: true,
  startTime: false,
  bodyweight: false,
  notes: false,
  gym: false,
  progression: false,
});

/** Fields that can identify or describe the person; never on by default. */
export const PRIVATE_SHARE_FIELDS: readonly ShareOptionKey[] = ['startTime', 'bodyweight', 'notes', 'gym'];

export const SHARE_OPTION_LABELS: Record<ShareOptionKey, string> = {
  date: 'Date',
  duration: 'Duration',
  volume: 'Volume',
  prs: 'Personal records',
  exercises: 'Exercises',
  muscleMap: 'Muscle map',
  startTime: 'Start time',
  bodyweight: 'Body weight',
  notes: 'Notes',
  gym: 'Gym name',
  progression: 'Progression',
};

export interface ShareSource {
  name: string;
  date: DayKey;
  startedAt: number;
  durationSec: number | null;
  volumeKg: number;
  unit: WeightUnit;
  workingSets: number;
  prs: { exercise: string; label: string; value: string }[];
  exercises: { name: string; detail: string }[];
  /** Colour per trained muscle (already resolved, e.g. muscle-group colours). */
  muscleFills: Partial<Record<MuscleId, string>>;
  /** "Chest" style group names trained, for the text version and the map's caption. */
  muscleGroups: string[];
  bodyweightKg: number | null;
  notes: string | null;
  gymName: string | null;
  /**
   * What the workout did for progression, when there is something to share and its switches are
   * on: the overall level after it (null with levels off), XP gained (null with levels off) and
   * rank-ups (empty with mastery off). Never health, body or food data.
   */
  progression?: ShareProgression | null;
}

export interface ShareProgression {
  level: number | null;
  xpGained: number | null;
  rankUps: { exercise: string; from: string; to: string }[];
}

export interface ShareCardContent {
  title: string;
  /** Date, time, gym and body weight, as allowed by the options. */
  meta: string[];
  stats: { label: string; value: string }[];
  prs: string[];
  /** Total PRs (the list may be shortened). */
  prCount: number;
  exercises: string[];
  moreExercises: number;
  muscleFills: Partial<Record<MuscleId, string>> | null;
  muscleGroups: string[];
  notes: string | null;
  /** "Level 7 · +133 XP" and "Barbell Bench Press: rank D → C", only with "Include progression" on. */
  progression: { line: string; rankUps: string[] } | null;
}

/** The progression lines for the card, or null when there is nothing to put on it. */
export function shareProgressionLines(p: ShareProgression | null | undefined): ShareCardContent['progression'] {
  if (!p) return null;
  const parts: string[] = [];
  if (p.level != null && p.level >= 1) parts.push(`Level ${p.level}`);
  if (p.xpGained != null && p.xpGained > 0) parts.push(`+${Math.round(p.xpGained).toLocaleString('en-US')} XP`);
  const rankUps = p.rankUps.map((r) => `${r.exercise}: rank ${r.from} → ${r.to}`);
  if (!parts.length && !rankUps.length) return null;
  return { line: parts.join(' · '), rankUps };
}

const two = (n: number) => String(n).padStart(2, '0');

export function shareCardContent(src: ShareSource, opts: ShareOptions = DEFAULT_SHARE_OPTIONS, limits = { prs: 3, exercises: 7 }): ShareCardContent {
  const meta: string[] = [];
  if (opts.date) meta.push(formatDay(src.date, 'long'));
  if (opts.startTime) {
    const d = new Date(src.startedAt);
    meta.push(`${two(d.getHours())}:${two(d.getMinutes())}`);
  }
  if (opts.gym && src.gymName) meta.push(src.gymName);
  if (opts.bodyweight && src.bodyweightKg) meta.push(`Body weight ${trimNumber(fromKg(src.bodyweightKg, src.unit), 1)} ${src.unit}`);
  const stats: ShareCardContent['stats'] = [];
  if (opts.duration && src.durationSec) stats.push({ label: 'Duration', value: formatDuration(src.durationSec) });
  if (opts.volume && src.volumeKg > 0) stats.push({ label: `Volume (${src.unit})`, value: Math.round(fromKg(src.volumeKg, src.unit)).toLocaleString('en-US') });
  stats.push({ label: 'Working sets', value: String(src.workingSets) });
  if (opts.prs && src.prs.length) stats.push({ label: src.prs.length === 1 ? 'Record' : 'Records', value: String(src.prs.length) });
  const exercises = opts.exercises ? src.exercises.slice(0, limits.exercises).map((e) => (e.detail ? `${e.name} · ${e.detail}` : e.name)) : [];
  return {
    title: src.name.trim() || 'Workout',
    meta,
    stats: stats.slice(0, 4),
    prs: opts.prs ? src.prs.slice(0, limits.prs).map((p) => `${p.exercise} · ${p.label} ${p.value}`) : [],
    prCount: opts.prs ? src.prs.length : 0,
    exercises,
    moreExercises: opts.exercises ? Math.max(0, src.exercises.length - exercises.length) : 0,
    muscleFills: opts.muscleMap && Object.keys(src.muscleFills).length ? src.muscleFills : null,
    muscleGroups: opts.muscleMap ? src.muscleGroups : [],
    notes: opts.notes && src.notes?.trim() ? src.notes.trim() : null,
    progression: opts.progression ? shareProgressionLines(src.progression) : null,
  };
}

/** Plain-text version of the card (the share sheet's "Share as text"). */
export function shareCardText(c: ShareCardContent): string {
  const lines = [c.title];
  if (c.meta.length) lines.push(c.meta.join(' · '));
  if (c.stats.length) lines.push(c.stats.map((s) => `${s.label}: ${s.value}`).join(' · '));
  if (c.progression) lines.push(...[c.progression.line, ...c.progression.rankUps].filter(Boolean));
  if (c.prs.length) lines.push('', 'Personal records', ...c.prs.map((p) => `• ${p}`), ...(c.prCount > c.prs.length ? [`• and ${c.prCount - c.prs.length} more`] : []));
  if (c.exercises.length) lines.push('', ...c.exercises, ...(c.moreExercises ? [`and ${c.moreExercises} more`] : []));
  if (c.muscleGroups.length) lines.push('', `Muscles: ${c.muscleGroups.join(', ')}`);
  if (c.notes) lines.push('', c.notes);
  lines.push('', 'Logged with Forge');
  return lines.join('\n');
}

export interface ShareCardColors {
  bg: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  gold: string;
  /** Untrained muscles on the map. */
  muscleBase: string;
  /** Silhouette (head, hands). */
  muscleBody: string;
}

export const SHARE_CARD_SIZE = { width: 1080, height: 1350 } as const;

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);
}

/** Rough text width for the system sans-serif (no layout engine here): ~0.56 em per character. */
const textWidth = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.6 : 0.54);

/** Cuts text to fit `width` px, ending with an ellipsis. */
export function fitText(s: string, width: number, size: number, bold = false): string {
  if (textWidth(s, size, bold) <= width) return s;
  let out = s;
  while (out.length > 1 && textWidth(`${out}…`, size, bold) > width) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** Up to `lines` lines of word-wrapped text. */
export function wrapText(s: string, width: number, size: number, lines: number, bold = false): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;
  while (i < words.length && out.length < lines) {
    let cur = words[i++];
    while (i < words.length && textWidth(`${cur} ${words[i]}`, size, bold) <= width) cur += ` ${words[i++]}`;
    out.push(cur);
  }
  // Words left over: the last line ends in an ellipsis.
  if (i < words.length && out.length) out[out.length - 1] = fitText(`${out[out.length - 1]} ${words.slice(i).join(' ')}`, width, size, bold);
  return out.map((l) => fitText(l, width, size, bold));
}

/** The card as a standalone SVG document (1080 × 1350). */
export function shareCardSvg(c: ShareCardContent, colors: ShareCardColors): string {
  const { width: W, height: H } = SHARE_CARD_SIZE;
  const pad = 72;
  const inner = W - pad * 2;
  const t = (x: number, y: number, text: string, size: number, fill: string, extra = '') =>
    `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(text)}</text>`;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${colors.bg}"/>`);
  // Header: wordmark, title and the meta line (date, and any private details switched on).
  out.push(t(pad, 120, 'FORGE', 30, colors.accent, 'font-weight="800" letter-spacing="6"'));
  let y = 212;
  for (const line of wrapText(c.title, inner, 68, 2, true)) {
    out.push(t(pad, y, line, 68, colors.text, 'font-weight="800"'));
    y += 80;
  }
  if (c.meta.length) {
    out.push(t(pad, y - 14, fitText(c.meta.join(' · '), inner, 30), 30, colors.textMuted));
    y += 40;
  }
  y += 8;
  // Stat tiles.
  if (c.stats.length) {
    const gap = 20;
    const n = c.stats.length;
    const tw = (inner - gap * (n - 1)) / n;
    c.stats.forEach((s, i) => {
      const x = pad + i * (tw + gap);
      out.push(`<rect x="${x}" y="${y}" width="${tw}" height="150" rx="28" fill="${colors.surface}" stroke="${colors.border}" stroke-width="2"/>`);
      out.push(t(x + 28, y + 56, fitText(s.label, tw - 56, 26), 26, colors.textMuted));
      out.push(t(x + 28, y + 118, fitText(s.value, tw - 56, 52, true), 52, colors.text, 'font-weight="800"'));
    });
    y += 150 + 52;
  }
  // Progression (opt-in): the level plate, XP gained and up to two rank-ups.
  if (c.progression) {
    const ranks = c.progression.rankUps.slice(0, 2);
    const h = 96 + ranks.length * 40;
    out.push(`<rect x="${pad}" y="${y - 20}" width="${inner}" height="${h}" rx="28" fill="${colors.surface}" stroke="${colors.accent}" stroke-opacity="0.55" stroke-width="2"/>`);
    out.push(`<path d="M${pad + 28} ${y + 6} l14 -14 h28 l14 14 v28 l-14 14 h-28 l-14 -14 z" fill="none" stroke="${colors.accent}" stroke-width="3"/>`);
    out.push(`<path d="M${pad + 56} ${y + 2} l12 12 h-7 v12 h-10 v-12 h-7 z" fill="${colors.accent}"/>`);
    out.push(t(pad + 116, y + 30, fitText(c.progression.line || 'Progression', inner - 150, 36, true), 36, colors.text, 'font-weight="800"'));
    let ry = y + 30;
    for (const r of ranks) {
      ry += 40;
      out.push(t(pad + 116, ry, fitText(r, inner - 150, 28), 28, colors.textMuted));
    }
    y += h + 36;
  }
  const footerY = H - 64;
  const mapW = c.muscleFills ? 340 : 0;
  const colW = c.muscleFills ? inner - mapW - 40 : inner;
  const bodyTop = y;
  // Records.
  if (c.prs.length) {
    out.push(
      `<g transform="translate(${pad + 18} ${y - 12})"><circle r="22" fill="${colors.gold}" opacity="0.18"/><path d="M-9 -10h18v6a9 9 0 0 1-18 0z M-3 5h6v5h5v4h-16v-4h5z" fill="${colors.gold}"/></g>`,
    );
    out.push(t(pad + 54, y, c.prCount === 1 ? '1 personal record' : `${c.prCount} personal records`, 32, colors.gold, 'font-weight="700"'));
    y += 52;
    for (const p of c.prs) {
      out.push(t(pad, y, fitText(p, colW, 28), 28, colors.text));
      y += 42;
    }
    if (c.prCount > c.prs.length) {
      out.push(t(pad, y, `and ${c.prCount - c.prs.length} more`, 26, colors.textMuted));
      y += 40;
    }
    y += 24;
  }
  // Exercises (as many as fit above the notes and footer).
  const notesLines = c.notes ? wrapText(c.notes, inner, 28, 3) : [];
  const limit = footerY - 60 - (notesLines.length ? notesLines.length * 40 + 30 : 0);
  if (c.exercises.length) {
    out.push(t(pad, y, 'EXERCISES', 24, colors.textMuted, 'font-weight="700" letter-spacing="3"'));
    y += 48;
    let shown = 0;
    for (const e of c.exercises) {
      if (y > limit) break;
      out.push(t(pad, y, fitText(e, colW, 30), 30, colors.text));
      y += 46;
      shown++;
    }
    const more = c.exercises.length - shown + c.moreExercises;
    if (more > 0 && y <= limit + 46) {
      out.push(t(pad, y, `and ${more} more`, 26, colors.textMuted));
      y += 40;
    }
  }
  // Muscle map, front and back, on the right of the lists.
  if (c.muscleFills) {
    const fx = W - pad - mapW;
    const scale = mapW / (FIGURE_WIDTH * 2);
    const mapH = FIGURE_HEIGHT * scale;
    const my = Math.min(bodyTop, footerY - 80 - mapH - 60);
    const figColors = { base: colors.muscleBase, outline: colors.bg, body: colors.muscleBody };
    out.push(`<g transform="translate(${fx} ${my}) scale(${scale})">${figureMarkup('front', c.muscleFills, figColors)}</g>`);
    out.push(`<g transform="translate(${fx + FIGURE_WIDTH * scale} ${my}) scale(${scale})">${figureMarkup('back', c.muscleFills, figColors)}</g>`);
    if (c.muscleGroups.length) {
      const lines = wrapText(c.muscleGroups.join(' · '), mapW, 24, 2);
      lines.forEach((l, i) => out.push(t(fx + mapW / 2, my + mapH + 44 + i * 32, l, 24, colors.textMuted, 'text-anchor="middle"')));
    }
  }
  // Notes, only when switched on.
  if (notesLines.length) {
    let ny = footerY - 60 - (notesLines.length - 1) * 40;
    for (const l of notesLines) {
      out.push(t(pad, ny, l, 28, colors.textMuted, 'font-style="italic"'));
      ny += 40;
    }
  }
  out.push(`<line x1="${pad}" y1="${footerY - 36}" x2="${W - pad}" y2="${footerY - 36}" stroke="${colors.border}" stroke-width="2"/>`);
  out.push(t(pad, footerY, 'Logged with Forge', 26, colors.textMuted));
  out.push('</svg>');
  return out.join('');
}
