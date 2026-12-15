/**
 * Checked exercise illustrations (data/exercises/demoImages.ts): every mapping is a real built-in,
 * matches the verification log entry by entry (docs/qa/phase11.1-demonstrations-log.json), carries
 * a licence and credit, and has small WebP files on disk. Videos stay unverified search links.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXERCISES } from '@/data/exercises';
import { EVERKINETIC_COMMIT, EVERKINETIC_IMAGES } from '@/data/exercises/demoImageList';
import { DEMO_IMAGE_DIR, DEMO_IMAGE_SOURCES, demoImageFor, demoImageIds, demoImageUrl } from '@/data/exercises/demoImages';
import { POPULAR_EXERCISE_IDS } from '@/data/exercises/popular';
import { VERIFIED_VIDEOS } from '@/data/exercises/videos';
import { educationCoverage } from '@/features/exercises/education';

const ROOT = join(__dirname, '..');
const PUBLIC = join(ROOT, 'public');
const FOLDER = join(PUBLIC, DEMO_IMAGE_DIR, 'everkinetic');

interface LogFrame {
  role: 'start' | 'end';
  file: string;
  sha256: string;
}
interface LogEntry {
  exerciseId: string;
  exerciseName: string;
  popularRank: number | null;
  source: string;
  sourceName: string;
  frames?: LogFrame[];
  saw: string;
  match: boolean;
  reason?: string;
}
const LOG = JSON.parse(readFileSync(join(ROOT, 'docs/qa/phase11.1-demonstrations-log.json'), 'utf8')) as {
  sources: Record<string, { licence: string; licenceUrl: string; commit: string; author: string; changes: string }>;
  counts: { verified: number; verifiedPopular: number; rejected: number };
  verified: LogEntry[];
  rejected: LogEntry[];
};

const BY_ID = new Map(EXERCISES.map((e) => [e.id, e]));
const IDS = demoImageIds();
/** Ceiling per converted frame: they are about 4–14 KB. */
const MAX_FRAME_BYTES = 20 * 1024;

describe('exercise illustrations: mapping', () => {
  it('maps only real, visible built-in exercises', () => {
    expect(IDS.length).toBeGreaterThan(0);
    for (const id of IDS) {
      const ex = BY_ID.get(id);
      expect(ex, `${id} is a built-in exercise`).toBeDefined();
      expect(ex!.canonicalId, `${id} is not a hidden duplicate`).toBeFalsy();
    }
  });

  it('is exactly the verified entries of the log, frame for frame', () => {
    const verified = LOG.verified.filter((e) => e.match);
    expect(verified).toHaveLength(LOG.verified.length);
    expect(IDS).toEqual(verified.map((e) => e.exerciseId).sort());
    expect(LOG.counts.verified).toBe(IDS.length);
    for (const e of verified) {
      const [name, start, end] = EVERKINETIC_IMAGES[e.exerciseId];
      expect(e.source).toBe('everkinetic');
      expect(name, e.exerciseId).toBe(e.sourceName);
      expect(e.exerciseName, e.exerciseId).toBe(BY_ID.get(e.exerciseId)!.name);
      expect(e.saw.trim().length, `${e.exerciseId}: what was seen is recorded`).toBeGreaterThan(20);
      expect(e.frames!.map((f) => f.role)).toEqual(['start', 'end']);
      expect(e.frames!.map((f) => f.file)).toEqual([`src/images-web/${name}-${start}.png`, `src/images-web/${name}-${end}.png`]);
      for (const f of e.frames!) expect(f.sha256, `${e.exerciseId} ${f.role}`).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('maps nothing that was looked at and rejected', () => {
    expect(LOG.rejected.length).toBe(LOG.counts.rejected);
    for (const e of LOG.rejected) {
      expect(e.match).toBe(false);
      expect(e.reason?.trim().length, `${e.exerciseId}: rejection reason`).toBeGreaterThan(5);
      expect(demoImageFor(e.exerciseId), `${e.exerciseId} was rejected`).toBeNull();
    }
  });

  it('counts the popular exercises that gained one', () => {
    const popular = POPULAR_EXERCISE_IDS.filter((id) => demoImageFor(id));
    expect(popular).toHaveLength(LOG.counts.verifiedPopular);
    for (const e of LOG.verified) expect(e.popularRank != null, e.exerciseId).toBe(POPULAR_EXERCISE_IDS.includes(e.exerciseId));
  });

  it('never returns one for unknown ids or inherited keys', () => {
    expect(demoImageFor('not-an-exercise')).toBeNull();
    expect(demoImageFor('toString')).toBeNull();
    expect(demoImageFor('__proto__')).toBeNull();
    expect(demoImageFor('constructor')).toBeNull();
  });
});

describe('exercise illustrations: licence and attribution', () => {
  it('gives every illustration a source with licence, author, link and changes', () => {
    for (const id of IDS) {
      const img = demoImageFor(id)!;
      const s = img.source;
      expect(s.licence, id).toBe('CC BY-SA 4.0');
      expect(s.licenceUrl, id).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
      expect(s.author.trim().length, id).toBeGreaterThan(0);
      expect(s.shareAlike, id).toBe(true);
      expect(s.changes.trim().length, id).toBeGreaterThan(0);
      expect(s.sourceUrl, id).toContain(EVERKINETIC_COMMIT);
      expect(img.credit, id).toContain(s.name);
      expect(img.credit, id).toContain(s.author);
      expect(img.credit, id).toContain(s.licence);
      for (const f of img.frames) expect(f.original, id).toMatch(new RegExp(`^https://github\\.com/everkinetic/data/blob/${EVERKINETIC_COMMIT}/src/images-web/[a-z0-9-]+-\\d\\.png$`));
    }
  });

  it('agrees with the log about the source', () => {
    const s = LOG.sources.everkinetic;
    expect(s.commit).toBe(EVERKINETIC_COMMIT);
    expect(s.licence).toBe(DEMO_IMAGE_SOURCES.everkinetic.licence);
    expect(s.licenceUrl).toBe(DEMO_IMAGE_SOURCES.everkinetic.licenceUrl);
    expect(s.author).toContain(DEMO_IMAGE_SOURCES.everkinetic.author);
  });

  it('ships an attribution file naming the licence and the original of every file', () => {
    const text = readFileSync(join(FOLDER, 'ATTRIBUTION.txt'), 'utf8');
    expect(text).toContain('CC BY-SA 4.0');
    expect(text).toContain('Greg Priday');
    expect(text).toContain('same licence');
    for (const id of IDS) for (const f of demoImageFor(id)!.frames) expect(text).toContain(`${f.path.split('/').pop()} <- ${f.original}`);
  });
});

describe('exercise illustrations: files', () => {
  it('has a small WebP on disk for every frame, and nothing else', () => {
    const expected = new Set<string>(['ATTRIBUTION.txt']);
    let total = 0;
    for (const id of IDS) {
      for (const f of demoImageFor(id)!.frames) {
        const file = join(PUBLIC, f.path);
        expect(existsSync(file), f.path).toBe(true);
        const buf = readFileSync(file);
        expect(buf.subarray(0, 4).toString('latin1') + buf.subarray(8, 12).toString('latin1'), f.path).toBe('RIFFWEBP');
        const size = statSync(file).size;
        expect(size, f.path).toBeLessThan(MAX_FRAME_BYTES);
        total += size;
        expected.add(f.path.split('/').pop()!);
      }
    }
    expect(new Set(readdirSync(FOLDER))).toEqual(expected);
    expect(total).toBeLessThan(2 * 1024 * 1024);
  });

  it('builds URLs under the app base', () => {
    const path = demoImageFor('push-up')!.frames[0].path;
    expect(path).toBe('demos/v1/everkinetic/push-up-start.webp');
    expect(demoImageUrl(path, '/forge')).toBe('/forge/demos/v1/everkinetic/push-up-start.webp');
    expect(demoImageUrl(path, '/forge/')).toBe('/forge/demos/v1/everkinetic/push-up-start.webp');
    expect(demoImageUrl(path, '')).toBe('/demos/v1/everkinetic/push-up-start.webp');
  });
});

describe('demonstrations: nothing presented as a verified video', () => {
  it('keeps the verified video list empty and videos as labelled search links', () => {
    expect(Object.keys(VERIFIED_VIDEOS)).toHaveLength(0);
    const videos = readFileSync(join(ROOT, 'src/features/exercises/ExerciseVideos.tsx'), 'utf8');
    expect(videos).toContain('results not checked by Forge');
    for (const id of IDS) {
      const img = demoImageFor(id)!;
      for (const f of img.frames) expect(`${f.path} ${f.original}`).not.toMatch(/youtube|youtu\.be|vimeo/i);
    }
  });

  it('counts illustrations in the education coverage', () => {
    const visible = EXERCISES.filter((e) => !e.canonicalId);
    const cov = educationCoverage(visible);
    expect(cov.illustration).toBe(IDS.length);
    expect(cov.verifiedVideo).toBe(0);
    expect(cov.searchFallback).toBe(cov.exercises);
  });
});
