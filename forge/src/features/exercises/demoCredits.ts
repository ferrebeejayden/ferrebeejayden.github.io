/**
 * The demonstration manifest (data/exercises/demoManifest.json, written by
 * scripts/demo-images.py) as types, and the pure helpers the Demonstration credits screen
 * (app/settings/credits.tsx) builds its text from. Every line on that screen comes from the
 * manifest, so the credits cannot drift from what ships.
 *
 * Only the credits screen imports the manifest itself, so the full file stays out of the
 * app's first download (it is loaded with that screen).
 */
import { MONTHS_SHORT } from '@/core/dates';

export type DemoStatus = 'verified-by-review' | 'plausible' | 'not-reviewed';

export interface ManifestVerification {
  status: DemoStatus;
  /** 'YYYY-MM-DD'. */
  date: string;
  notes: string;
  /** The log (under docs/qa/) with the full record of what was seen. */
  log: string;
}

export interface ManifestImage {
  exerciseId: string;
  exerciseName: string;
  media: 'image-pair';
  source: 'everkinetic';
  /** Base name of the original set, e.g. 'ab-rollout-on-knees-with-barbell'. */
  sourceSet: string;
  licence: string;
  licenceUrl: string;
  attribution: string;
  originalFiles: { role: 'start' | 'end'; file: string }[];
  /** Shipped files (empty for entries that are not shipped). */
  files: { role: 'start' | 'end'; path: string; crop?: number[] }[];
  frameLabels?: string[];
  align?: number[];
  verification: ManifestVerification;
}

export interface ManifestVideo {
  exerciseId: string;
  exerciseName: string;
  media: 'video-link';
  source: 'youtube';
  videoId: string;
  url: string;
  title: string;
  channel: string;
  licence: string;
  licenceUrl: string;
  attribution: string;
  lead: string;
  availability: { method: string; httpStatus: number; embeddable: boolean; checkedAt: string };
  verification: ManifestVerification;
}

export interface ManifestImageSource {
  name: string;
  author: string;
  repository: string;
  commit: string;
  sourceUrl: string;
  fileUrl: string;
  licence: string;
  licenceUrl: string;
  licenceEvidence: string;
  changes: string;
  shareAlike: boolean;
  notice: string;
}

export interface ManifestVideoSource {
  name: string;
  licence: string;
  licenceUrl: string;
  notice: string;
  leads: { name: string; repository: string; commit: string; licence: string };
}

export interface DemoManifest {
  about: string;
  schema: number;
  statuses: Record<DemoStatus, string>;
  methods: Record<string, string>;
  sources: { everkinetic: ManifestImageSource; youtube: ManifestVideoSource };
  images: ManifestImage[];
  videos: ManifestVideo[];
  notShipped: ManifestImage[];
}

/** Short names for the verification statuses, as the credits screen shows them. */
export const STATUS_LABELS: Readonly<Record<DemoStatus, string>> = {
  'verified-by-review': 'Verified by review',
  plausible: 'Plausible, not shipped',
  'not-reviewed': 'Not reviewed',
};

/** '2026-12-16' → '16 Dec 2026' (the text as given if it is not a date). */
export function formatManifestDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return iso;
  return `${Number(m[3])} ${MONTHS_SHORT[month - 1]} ${m[1]}`;
}

/** The original file names of an illustration, without folders: 'a-1.png and a-2.png'. */
export function originalNames(e: Pick<ManifestImage, 'originalFiles'>): string {
  return e.originalFiles.map((f) => f.file.split('/').pop() ?? f.file).join(' and ');
}

/** One line under an illustrated exercise: original files, status and date. */
export function imageCreditLine(e: ManifestImage): string {
  return `${originalNames(e)} · ${STATUS_LABELS[e.verification.status]}, ${formatManifestDate(e.verification.date)}`;
}

/** One line under a video link: title, channel and when the link was checked. */
export function videoCreditLine(v: ManifestVideo): string {
  return `“${v.title}” by ${v.channel} · ${STATUS_LABELS[v.verification.status]} · link checked ${formatManifestDate(v.verification.date)}`;
}

export interface CreditsSummary {
  /** Exercises with a shipped illustration. */
  illustrated: number;
  /** Image files shipped. */
  files: number;
  videoLinks: number;
  byStatus: Record<DemoStatus, number>;
  /** Shipped items per licence, most used first. */
  licences: { licence: string; url: string; count: number }[];
}

export function creditsSummary(m: DemoManifest): CreditsSummary {
  const byStatus: Record<DemoStatus, number> = { 'verified-by-review': 0, plausible: 0, 'not-reviewed': 0 };
  for (const e of [...m.images, ...m.videos, ...m.notShipped]) byStatus[e.verification.status] += 1;
  const licences = new Map<string, { licence: string; url: string; count: number }>();
  for (const e of [...m.images, ...m.videos]) {
    const l = licences.get(e.licence) ?? { licence: e.licence, url: e.licenceUrl, count: 0 };
    l.count += 1;
    licences.set(e.licence, l);
  }
  return {
    illustrated: m.images.length,
    files: m.images.reduce((n, e) => n + e.files.length, 0),
    videoLinks: m.videos.length,
    byStatus,
    licences: [...licences.values()].sort((a, b) => b.count - a.count || a.licence.localeCompare(b.licence)),
  };
}

/** Entries sorted by exercise name (then id), for the lists on the credits screen. */
export function byName<T extends { exerciseName: string; exerciseId: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName, 'en') || a.exerciseId.localeCompare(b.exerciseId));
}
