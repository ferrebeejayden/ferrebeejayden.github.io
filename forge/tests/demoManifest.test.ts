/**
 * The demonstration manifest (src/data/exercises/demoManifest.json): every image file that ships
 * has an entry with a licence and attribution, no entry points at a missing file, the compact
 * lists the app reads agree with it, statuses and dates are valid, video links are only ever
 * "not reviewed" with a recorded oEmbed check, and the credits screen text is built from it.
 *
 * Expected values come from the files on disk, the verification log and hand-written literals,
 * not from the code under test.
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXERCISES } from '@/data/exercises';
import { EVERKINETIC_COMMIT, EVERKINETIC_IMAGES, FRAME_ALIGN, FRAME_LABELS } from '@/data/exercises/demoImageList';
import { demoImageFor, demoImageIds } from '@/data/exercises/demoImages';
import { VIDEO_LINKS } from '@/data/exercises/demoVideoList';
import { unreviewedVideoFor, unreviewedVideoIds, VERIFIED_VIDEOS } from '@/data/exercises/videos';
import { byName, creditsSummary, formatManifestDate, imageCreditLine, originalNames, videoCreditLine, type DemoManifest } from '@/features/exercises/demoCredits';

const ROOT = join(__dirname, '..');
const PUBLIC = join(ROOT, 'public');
const M = JSON.parse(readFileSync(join(ROOT, 'src/data/exercises/demoManifest.json'), 'utf8')) as DemoManifest;
const LOG12 = JSON.parse(readFileSync(join(ROOT, 'docs/qa/phase12-demonstrations-log.json'), 'utf8')) as {
  checkedOn: string;
  top200: string[];
  videoChecks: { leads: { exerciseId: string; videoId: string; included: boolean; oembed?: { httpStatus: number; title: string; channel: string; checkedAt: string } }[] };
};
const BUILTIN = new Map(EXERCISES.map((e) => [e.id, e]));
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TODAY = '2026-12-16';

/** Every file under public/demos, as paths relative to public/ with forward slashes. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(relative(PUBLIC, p).split('\\').join('/'));
  }
  return out;
}
const SHIPPED_IMAGES = filesUnder(join(PUBLIC, 'demos')).filter((p) => /\.(webp|png|jpe?g|gif|avif|svg)$/i.test(p));

describe('demonstration manifest: files and attribution', () => {
  it('has an entry with a licence and attribution for every shipped image file', () => {
    expect(SHIPPED_IMAGES.length).toBe(196);
    const byPath = new Map(M.images.flatMap((e) => e.files.map((f) => [f.path, e] as const)));
    for (const path of SHIPPED_IMAGES) {
      const e = byPath.get(path);
      expect(e, `${path} has a manifest entry`).toBeDefined();
      expect(e!.licence, path).toBe('CC BY-SA 4.0');
      expect(e!.licenceUrl, path).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
      expect(e!.attribution, path).toBe('Image: Everkinetic (Greg Priday), CC BY-SA 4.0. Cropped, resized and converted to WebP.');
      expect(e!.originalFiles.length, path).toBe(2);
    }
  });

  it('has no entry that points at a missing file', () => {
    for (const e of M.images) {
      expect(
        e.files.map((f) => f.role),
        e.exerciseId,
      ).toEqual(['start', 'end']);
      for (const f of e.files) {
        expect(f.path, e.exerciseId).toBe(`demos/v1/everkinetic/${e.exerciseId}-${f.role}.webp`);
        expect(existsSync(join(PUBLIC, f.path)), f.path).toBe(true);
      }
    }
    for (const e of M.notShipped) {
      expect(e.files, `${e.exerciseId} is not shipped`).toEqual([]);
      expect(existsSync(join(PUBLIC, `demos/v1/everkinetic/${e.exerciseId}-start.webp`)), e.exerciseId).toBe(false);
    }
  });

  it('names the original files at the pinned commit and keeps the share-alike notice', () => {
    const ek = M.sources.everkinetic;
    expect(ek.commit).toBe(EVERKINETIC_COMMIT);
    expect(ek.sourceUrl).toBe(`https://github.com/everkinetic/data/tree/${EVERKINETIC_COMMIT}`);
    expect(ek.fileUrl).toBe(`https://github.com/everkinetic/data/blob/${EVERKINETIC_COMMIT}/`);
    expect(ek.shareAlike).toBe(true);
    expect(ek.notice).toContain('same licence (CC BY-SA 4.0)');
    expect(ek.notice).toContain('does not endorse');
    for (const e of [...M.images, ...M.notShipped]) for (const f of e.originalFiles) expect(f.file, e.exerciseId).toMatch(new RegExp(`^src/images-web/${e.sourceSet}-\\d\\.png$`));
    const attribution = readFileSync(join(PUBLIC, 'demos/v1/everkinetic/ATTRIBUTION.txt'), 'utf8');
    for (const e of M.images)
      for (const f of e.files) {
        const original = e.originalFiles.find((o) => o.role === f.role)!.file;
        expect(attribution).toContain(`${f.path.split('/').pop()} <- ${ek.fileUrl}${original}`);
      }
  });

  it('maps every entry to a real, visible built-in under its current name', () => {
    for (const e of [...M.images, ...M.videos, ...M.notShipped]) {
      const ex = BUILTIN.get(e.exerciseId);
      expect(ex, e.exerciseId).toBeDefined();
      expect(ex!.canonicalId, e.exerciseId).toBeFalsy();
      expect(e.exerciseName, e.exerciseId).toBe(ex!.name);
    }
    const ids = M.images.map((e) => e.exerciseId);
    expect(new Set(ids).size).toBe(ids.length);
    const vids = M.videos.map((e) => e.exerciseId);
    expect(new Set(vids).size).toBe(vids.length);
  });
});

describe('demonstration manifest: statuses and dates', () => {
  it('uses only the three defined statuses, each where it belongs', () => {
    expect(Object.keys(M.statuses).sort()).toEqual(['not-reviewed', 'plausible', 'verified-by-review']);
    for (const e of M.images) expect(e.verification.status, e.exerciseId).toBe('verified-by-review');
    for (const e of M.notShipped) expect(e.verification.status, e.exerciseId).toBe('plausible');
    for (const e of M.videos) expect(e.verification.status, e.exerciseId).toBe('not-reviewed');
  });

  it('dates every check, notes what was seen and names a log that exists', () => {
    for (const e of [...M.images, ...M.videos, ...M.notShipped]) {
      const v = e.verification;
      expect(v.date, e.exerciseId).toMatch(ISO_DAY);
      expect(v.date >= '2026-12-01' && v.date <= TODAY, `${e.exerciseId} ${v.date}`).toBe(true);
      expect(v.notes.trim().length, e.exerciseId).toBeGreaterThan(20);
      expect(v.log, e.exerciseId).toMatch(/^docs\/qa\/phase(11\.1|12)-demonstrations-log\.json$/);
      expect(existsSync(join(ROOT, v.log)), v.log).toBe(true);
    }
  });
});

describe('demonstration manifest: the compact lists agree with it', () => {
  it('lists the same illustrations, sets and frames', () => {
    expect(Object.keys(EVERKINETIC_IMAGES).sort()).toEqual(M.images.map((e) => e.exerciseId).sort());
    expect(demoImageIds()).toHaveLength(98);
    for (const e of M.images) {
      const [set, start, end] = EVERKINETIC_IMAGES[e.exerciseId];
      expect(set, e.exerciseId).toBe(e.sourceSet);
      expect(e.originalFiles, e.exerciseId).toEqual([
        { role: 'start', file: `src/images-web/${set}-${start}.png` },
        { role: 'end', file: `src/images-web/${set}-${end}.png` },
      ]);
    }
  });

  it('carries the frame labels', () => {
    const labelled = M.images.filter((e) => e.frameLabels);
    expect(Object.keys(FRAME_LABELS).sort()).toEqual(labelled.map((e) => e.exerciseId).sort());
    for (const e of labelled) expect([...FRAME_LABELS[e.exerciseId]]).toEqual(e.frameLabels);
    expect(demoImageFor('biceps-curl-dumbbell-alternating')!.labels).toEqual(['One arm', 'Other arm']);
    expect(demoImageFor('bench-press-barbell')!.labels).toEqual(['Start', 'End']);
  });

  it('derives each alignment from the two crop boxes', () => {
    expect(Object.keys(FRAME_ALIGN).sort()).toEqual(M.images.map((e) => e.exerciseId).sort());
    for (const e of M.images) {
      const [a, b] = e.files.map((f) => f.crop!);
      expect(a, e.exerciseId).toHaveLength(4);
      // crop = [left, top, right, bottom] on the original canvas; the union is their bounding box.
      const x0 = Math.min(a[0], b[0]);
      const y0 = Math.min(a[1], b[1]);
      const expected = [Math.max(a[2], b[2]) - x0, Math.max(a[3], b[3]) - y0, a[0] - x0, a[1] - y0, a[2] - a[0], a[3] - a[1], b[0] - x0, b[1] - y0, b[2] - b[0], b[3] - b[1]];
      expect([...FRAME_ALIGN[e.exerciseId]], e.exerciseId).toEqual(expected);
      expect(e.align, e.exerciseId).toEqual(expected);
    }
  });

  it('turns an alignment into shares of the union box', () => {
    // ab-wheel-barbell: crops [134,6,826,680] and [9,48,951,639] → union 942 × 674.
    const al = demoImageFor('ab-wheel-barbell')!.align!;
    expect(al.aspect).toBeCloseTo(942 / 674, 10);
    expect(al.boxes[0].left).toBeCloseTo(125 / 942, 10);
    expect(al.boxes[0].top).toBe(0);
    expect(al.boxes[0].width).toBeCloseTo(692 / 942, 10);
    expect(al.boxes[0].height).toBe(1);
    expect(al.boxes[1].left).toBe(0);
    expect(al.boxes[1].top).toBeCloseTo(42 / 674, 10);
    expect(al.boxes[1].width).toBe(1);
    expect(al.boxes[1].height).toBeCloseTo(591 / 674, 10);
    for (const id of demoImageIds()) {
      const { boxes } = demoImageFor(id)!.align!;
      for (const b of boxes) {
        expect(b.left >= 0 && b.top >= 0 && b.width > 0 && b.height > 0, id).toBe(true);
        expect(b.left + b.width <= 1 + 1e-9 && b.top + b.height <= 1 + 1e-9, id).toBe(true);
      }
    }
  });

  it('lists the same video links', () => {
    expect(Object.keys(VIDEO_LINKS).sort()).toEqual(M.videos.map((v) => v.exerciseId).sort());
    expect(unreviewedVideoIds()).toHaveLength(37);
    for (const v of M.videos) {
      expect([...VIDEO_LINKS[v.exerciseId]], v.exerciseId).toEqual([v.videoId, v.title, v.channel, v.verification.date]);
      expect(unreviewedVideoFor(v.exerciseId)).toEqual({ videoId: v.videoId, title: v.title, channel: v.channel, checkedOn: v.verification.date, url: v.url });
    }
    expect(unreviewedVideoFor('not-an-exercise')).toBeNull();
    expect(unreviewedVideoFor('__proto__')).toBeNull();
    expect(unreviewedVideoFor('toString')).toBeNull();
  });
});

describe('demonstration manifest: video links', () => {
  it('records an oEmbed check (200, embeddable, dated) for every link and builds only watch URLs', () => {
    for (const v of M.videos) {
      expect(v.videoId, v.exerciseId).toMatch(/^[A-Za-z0-9_-]{11}$/);
      expect(v.url, v.exerciseId).toBe(`https://www.youtube.com/watch?v=${v.videoId}`);
      expect(v.availability.method).toBe('YouTube oEmbed');
      expect(v.availability.httpStatus, v.exerciseId).toBe(200);
      expect(v.availability.embeddable, v.exerciseId).toBe(true);
      expect(v.availability.checkedAt, v.exerciseId).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      expect(v.availability.checkedAt.slice(0, 10)).toBe(v.verification.date);
      expect(v.licence).toBe('YouTube Terms of Service (embedded player)');
      expect(v.attribution).toBe(`Video: ${v.channel} (YouTube)`);
      expect(v.title.trim().length).toBeGreaterThan(5);
    }
  });

  it('includes exactly the leads the log marks as included, with the title YouTube returned', () => {
    const included = LOG12.videoChecks.leads.filter((l) => l.included);
    expect(included).toHaveLength(37);
    expect(LOG12.videoChecks.leads).toHaveLength(79);
    expect(included.map((l) => l.exerciseId).sort()).toEqual(M.videos.map((v) => v.exerciseId).sort());
    for (const l of included) {
      const v = M.videos.find((x) => x.exerciseId === l.exerciseId)!;
      expect(l.oembed?.httpStatus, l.exerciseId).toBe(200);
      expect(v.videoId).toBe(l.videoId);
      expect(v.title).toBe(l.oembed!.title);
      expect(v.channel).toBe(l.oembed!.channel);
    }
    for (const l of LOG12.videoChecks.leads.filter((x) => !x.included)) expect(unreviewedVideoFor(l.exerciseId), l.exerciseId).toBeNull();
  });

  it('never presents a video as verified', () => {
    expect(Object.keys(VERIFIED_VIDEOS)).toHaveLength(0);
    expect(M.videos.every((v) => v.verification.status === 'not-reviewed')).toBe(true);
    const card = readFileSync(join(ROOT, 'src/features/exercises/ExerciseVideos.tsx'), 'utf8');
    expect(card).toContain('heading="Video link (not reviewed by Forge)"');
    expect(card).toContain('Forge has not watched the video');
  });
});

describe('demonstration coverage of the most used exercises', () => {
  // Counted by hand from the log's top-200 list (docs/qa/phase12-demonstrations.md): 1.5.1 had
  // 47 of the top 100 and 53 of the top 200 illustrated; Phase 12 adds 5 in ranks 144–190.
  it('illustrates 47 of the top 100 and 58 of the top 200', () => {
    expect(LOG12.top200).toHaveLength(200);
    const has = (id: string) => demoImageFor(id) != null;
    expect(LOG12.top200.slice(0, 100).filter(has)).toHaveLength(47);
    expect(LOG12.top200.filter(has)).toHaveLength(58);
  });

  it('has a video link for 24 of the top 100 and 37 of the top 200', () => {
    const has = (id: string) => unreviewedVideoFor(id) != null;
    expect(LOG12.top200.slice(0, 100).filter(has)).toHaveLength(24);
    expect(LOG12.top200.filter(has)).toHaveLength(37);
  });
});

describe('demonstration credits (built from the manifest)', () => {
  it('summarises what ships', () => {
    const s = creditsSummary(M);
    expect(s.illustrated).toBe(SHIPPED_IMAGES.length / 2);
    expect(s.files).toBe(SHIPPED_IMAGES.length);
    expect(s.videoLinks).toBe(37);
    expect(s.byStatus).toEqual({ 'verified-by-review': 98, plausible: 1, 'not-reviewed': 37 });
    expect(s.licences).toEqual([
      { licence: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', count: 98 },
      { licence: 'YouTube Terms of Service (embedded player)', url: 'https://www.youtube.com/t/terms', count: 37 },
    ]);
  });

  it('formats dates and lines', () => {
    expect(formatManifestDate('2026-12-16')).toBe('16 Dec 2026');
    expect(formatManifestDate('2026-01-05T03:00:00Z')).toBe('5 Jan 2026');
    expect(formatManifestDate('2026-13-01')).toBe('2026-13-01');
    expect(formatManifestDate('soon')).toBe('soon');
    const hip = M.images.find((e) => e.exerciseId === 'hip-adduction-cable')!;
    expect(originalNames(hip)).toBe('hip-adduction-2.png and hip-adduction-1.png');
    expect(imageCreditLine(hip)).toBe('hip-adduction-2.png and hip-adduction-1.png · Verified by review, 16 Dec 2026');
    const arnold = M.videos.find((v) => v.exerciseId === 'arnold-press')!;
    expect(videoCreditLine(arnold)).toBe("“How to Properly Perform the Arnold Press (You're Doing It WRONG)” by Gerardi Performance · Not reviewed · link checked 16 Dec 2026");
  });

  it('sorts lists by exercise name', () => {
    const rows = [
      { exerciseId: 'b', exerciseName: 'Squat' },
      { exerciseId: 'a', exerciseName: 'arnold press' },
      { exerciseId: 'c', exerciseName: 'Bench' },
      { exerciseId: 'd', exerciseName: 'Bench' },
    ];
    expect(byName(rows).map((r) => r.exerciseId)).toEqual(['a', 'c', 'd', 'b']);
    expect(rows.map((r) => r.exerciseId)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('is reached from About & privacy and is the only importer of the full manifest', () => {
    const about = readFileSync(join(ROOT, 'src/app/settings/about.tsx'), 'utf8');
    expect(about).toContain("router.push('/settings/credits')");
    const credits = readFileSync(join(ROOT, 'src/app/settings/credits.tsx'), 'utf8');
    expect(credits).toContain("from '@/data/exercises/demoManifest.json'");
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && /(from\s+|import\(\s*|require\(\s*)['"][^'"]*demoManifest(\.json)?['"]/.test(readFileSync(p, 'utf8'))) importers.push(relative(ROOT, p).split('\\').join('/'));
      }
    };
    walk(join(ROOT, 'src'));
    // Other files mention it in comments only; the app's first download keeps the compact lists.
    expect(importers).toEqual(['src/app/settings/credits.tsx']);
  });
});
