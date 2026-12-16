#!/usr/bin/env python3
"""
Builds Forge's exercise demonstrations from the verification logs:

  docs/qa/phase11.1-demonstrations-log.json   (1.5.1: 90 illustrations)
  docs/qa/phase12-demonstrations-log.json     (1.6.0: more illustrations, video link checks)

    python3 -I scripts/demo-images.py --everkinetic /path/to/everkinetic-data-checkout

It writes:

  public/demos/v1/everkinetic/<id>-start.webp, <id>-end.webp   the served frames
  public/demos/v1/everkinetic/ATTRIBUTION.txt                   licence and original of every file
  src/data/exercises/demoManifest.json                          the manifest (source, licence,
      original files, mapping, attribution, verification status, date and notes for every
      illustration and video link; the credits screen is built from it)
  src/data/exercises/demoImageList.ts                           compact id -> frames list for the app
  src/data/exercises/demoVideoList.ts                           compact id -> video link list for the app

Needs Python 3 and Pillow (with WebP support). Not part of the app build: the outputs are
committed. Run it again only after changing a log.

How to add an illustration (see docs/14-EXERCISE-EDUCATION.md, section 2):
  1. Open both frames and check the movement, equipment, start position and execution against
     Forge's written steps for that exact exercise id. Never map by file name alone.
  2. Add an entry to "verified" in the newest log (what you saw, start and end frame, each
     file's SHA-256, status "verified-by-review" and the date), or to "plausible" / "rejected".
  3. Run this script and `npx vitest run tests/demoImages.test.ts tests/demoManifest.test.ts`.

The script refuses a source file whose SHA-256 differs from the log, so only files that were
looked at can be converted. Video links are copied only from oEmbed-checked leads marked
"included"; they are never marked verified, because nobody has watched them.
"""
import argparse
import hashlib
import json
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGS = [
    os.path.join(ROOT, 'docs', 'qa', 'phase11.1-demonstrations-log.json'),
    os.path.join(ROOT, 'docs', 'qa', 'phase12-demonstrations-log.json'),
]
OUT_DIR = os.path.join(ROOT, 'public', 'demos', 'v1', 'everkinetic')
DATA = os.path.join(ROOT, 'src', 'data', 'exercises')
MANIFEST = os.path.join(DATA, 'demoManifest.json')
IMAGE_LIST = os.path.join(DATA, 'demoImageList.ts')
VIDEO_LIST = os.path.join(DATA, 'demoVideoList.ts')

EDGE = 400  # longest side of a converted frame, in pixels
QUALITY = 75  # WebP quality
PAD = 0.04  # white margin kept around the drawing, as a share of its longest side

YOUTUBE_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
STATUSES = ('verified-by-review', 'plausible', 'not-reviewed')
IMAGE_METHOD = "Both frames opened and compared with Forge's written steps for this exercise: movement, equipment, start position and execution."
VIDEO_METHOD = "YouTube oEmbed answered 200 (the video exists and may be embedded) and its title names the same exercise and equipment. Nobody has watched it."


def sha256(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def convert(src, dest):
    """Converts one frame; returns (bytes written, crop box (x0, y0, x1, y1) in the original's pixels)."""
    im = Image.open(src).convert('L')
    crop = (0, 0, im.width, im.height)
    # Crop to the drawing (anything darker than near-white) plus a small margin.
    box = im.point(lambda v: 255 if v < 245 else 0).getbbox()
    if box:
        pad = max(8, int(max(box[2] - box[0], box[3] - box[1]) * PAD))
        crop = (max(0, box[0] - pad), max(0, box[1] - pad), min(im.width, box[2] + pad), min(im.height, box[3] + pad))
        im = im.crop(crop)
    im.thumbnail((EDGE, EDGE), Image.LANCZOS)
    im.save(dest, 'WEBP', quality=QUALITY, method=6)
    return os.path.getsize(dest), crop


def alignment(a, b):
    """Where the two cropped frames sit on their shared original canvas: [union width, union height,
    then x, y, width, height of each frame inside the union], in original pixels. The app uses it
    to fade between the frames at one scale, as the artist placed them, without new files."""
    ux0, uy0 = min(a[0], b[0]), min(a[1], b[1])
    ux1, uy1 = max(a[2], b[2]), max(a[3], b[3])
    out = [ux1 - ux0, uy1 - uy0]
    for c in (a, b):
        out += [c[0] - ux0, c[1] - uy0, c[2] - c[0], c[3] - c[1]]
    return out


def ts_string(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def ts_key(k):
    return k if re.fullmatch(r'[A-Za-z_$][A-Za-z0-9_$]*', k) else ts_string(k)  # as Prettier writes it


def frame_number(file):
    return int(file.rsplit('-', 1)[1].split('.')[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--everkinetic', required=True, help='checkout of github.com/everkinetic/data at the commit in the logs')
    args = ap.parse_args()

    logs = [(os.path.relpath(p, ROOT), json.load(open(p, encoding='utf-8'))) for p in LOGS]
    src = logs[0][1]['sources']['everkinetic']
    for rel, log in logs:
        s = log['sources'].get('everkinetic')
        if s and (s['commit'] != src['commit'] or s['licence'] != src['licence']):
            sys.exit(f'{rel}: Everkinetic source differs from the first log')
    credit = 'Image: Everkinetic (Greg Priday), CC BY-SA 4.0. Cropped, resized and converted to WebP.'
    blob = f"{src['repository']}/blob/{src['commit']}/"

    # ── Illustrations ──
    entries, seen = [], set()
    for rel, log in logs:
        for e in log['verified']:
            if not e.get('match') or e['source'] != 'everkinetic':
                continue
            if e['exerciseId'] in seen:
                sys.exit(f"{e['exerciseId']}: listed twice")
            seen.add(e['exerciseId'])
            entries.append((rel, log, e))
    entries.sort(key=lambda r: r[2]['exerciseId'])

    os.makedirs(OUT_DIR, exist_ok=True)
    keep, total, images = set(), 0, []
    for rel, log, e in entries:
        fid = e['exerciseId']
        status = e.get('status', 'verified-by-review')
        if status != 'verified-by-review':
            sys.exit(f'{fid}: only verified-by-review illustrations are shipped')
        files, crops, canvases = [], [], set()
        for fr in e['frames']:
            path = os.path.join(args.everkinetic, fr['file'])
            if sha256(path) != fr['sha256']:
                sys.exit(f"{fid}: {fr['file']} does not match the SHA-256 in {rel}; look at it again before using it")
            name = f"{fid}-{fr['role']}.webp"
            size, crop = convert(path, os.path.join(OUT_DIR, name))
            total += size
            crops.append(crop)
            canvases.add(Image.open(path).size)
            keep.add(name)
            files.append({'role': fr['role'], 'path': f'demos/v1/everkinetic/{name}', 'crop': list(crop)})
        if len(canvases) != 1:
            sys.exit(f'{fid}: the two frames are drawn on different canvases, so they cannot be faded into each other')
        notes = e['saw'] + (f" {e['notes']}" if e.get('notes') else '')
        images.append({
            'exerciseId': fid,
            'exerciseName': e['exerciseName'],
            'media': 'image-pair',
            'source': 'everkinetic',
            'sourceSet': e['sourceName'],
            'licence': src['licence'],
            'licenceUrl': src['licenceUrl'],
            'attribution': credit,
            'originalFiles': [{'role': fr['role'], 'file': fr['file']} for fr in e['frames']],
            'files': files,
            **({'frameLabels': e['frameLabels']} if e.get('frameLabels') else {}),
            'align': alignment(*crops),
            'verification': {'status': status, 'date': e.get('reviewedOn', log['checkedOn']), 'notes': notes, 'log': rel},
        })
    for f in os.listdir(OUT_DIR):
        if f.endswith('.webp') and f not in keep:
            os.remove(os.path.join(OUT_DIR, f))

    not_shipped = []
    for rel, log in logs:
        for e in log.get('plausible', []):
            not_shipped.append({
                'exerciseId': e['exerciseId'],
                'exerciseName': e['exerciseName'],
                'media': 'image-pair',
                'source': 'everkinetic',
                'sourceSet': e['sourceName'],
                'licence': src['licence'],
                'licenceUrl': src['licenceUrl'],
                'attribution': credit,
                'originalFiles': [{'role': fr['role'], 'file': fr['file']} for fr in e['frames']],
                'files': [],
                'verification': {'status': 'plausible', 'date': e['reviewedOn'], 'notes': e['saw'] + ' ' + e['notes'], 'log': rel},
            })

    # ── Video links (leads checked with oEmbed; never verified) ──
    videos = []
    lead_src = None
    for rel, log in logs:
        checks = log.get('videoChecks')
        if not checks:
            continue
        lead_src = log['sources']['kinetic-place']
        for l in checks['leads']:
            if not l.get('included'):
                continue
            o = l['oembed']
            if not o or o['httpStatus'] != 200 or not YOUTUBE_ID.match(l['videoId']):
                sys.exit(f"{l['exerciseId']}: an included link needs a 200 oEmbed answer and a valid id")
            videos.append({
                'exerciseId': l['exerciseId'],
                'exerciseName': l['exerciseName'],
                'media': 'video-link',
                'source': 'youtube',
                'videoId': l['videoId'],
                'url': f"https://www.youtube.com/watch?v={l['videoId']}",
                'title': o['title'],
                'channel': o['channel'],
                'licence': 'YouTube Terms of Service (embedded player)',
                'licenceUrl': 'https://www.youtube.com/t/terms',
                'attribution': f"Video: {o['channel']} (YouTube)",
                'lead': f"{lead_src['name']}@{lead_src['commit'][:7]}",
                'availability': {'method': 'YouTube oEmbed', 'httpStatus': 200, 'embeddable': True, 'checkedAt': o['checkedAt']},
                'verification': {'status': 'not-reviewed', 'date': o['checkedAt'][:10], 'notes': l['reason'], 'log': rel},
            })
    videos.sort(key=lambda v: v['exerciseId'])
    if len({v['exerciseId'] for v in videos}) != len(videos):
        sys.exit('more than one video link for an exercise')

    manifest = {
        'about': "Forge's demonstration manifest: every illustration and video link shown for a built-in exercise, with its source, licence, original files, attribution and how it was checked. Generated by scripts/demo-images.py from the verification logs; do not edit by hand. The Demonstration credits screen (Settings > About & privacy) is built from this file.",
        'schema': 1,
        'statuses': logs[-1][1]['statuses'],
        'methods': {'image-pair': IMAGE_METHOD, 'video-link': VIDEO_METHOD},
        'sources': {
            'everkinetic': {
                'name': 'Everkinetic',
                'author': 'Greg Priday',
                'repository': src['repository'],
                'commit': src['commit'],
                'sourceUrl': f"{src['repository']}/tree/{src['commit']}",
                'fileUrl': blob,
                'licence': src['licence'],
                'licenceUrl': src['licenceUrl'],
                'licenceEvidence': src['licenceEvidence'],
                'changes': src['changes'],
                'shareAlike': True,
                'notice': 'The adapted images are shared under the same licence (CC BY-SA 4.0). Everkinetic does not endorse Forge.',
            },
            'youtube': {
                'name': 'YouTube',
                'licence': 'YouTube Terms of Service (embedded player)',
                'licenceUrl': 'https://www.youtube.com/t/terms',
                'notice': "The videos belong to their channels. Forge links to them and, on the web, plays them in YouTube's own privacy-enhanced player after a tap; it never downloads, copies or hosts them.",
                'leads': {k: lead_src[k] for k in ('name', 'repository', 'commit', 'licence')} if lead_src else None,
            },
        },
        'images': images,
        'videos': videos,
        'notShipped': not_shipped,
    }
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write('\n')

    with open(os.path.join(OUT_DIR, 'ATTRIBUTION.txt'), 'w', encoding='utf-8') as f:
        f.write(
            'Exercise illustrations in this folder: Everkinetic, created by Greg Priday\n'
            f"({src['repository']}, commit {src['commit']}).\n"
            'Licensed under CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/\n'
            f"Changes made for Forge: {src['changes']}\n"
            'These adapted files are shared under the same licence (CC BY-SA 4.0).\n'
            'Everkinetic does not endorse Forge.\n\n'
            'File <- source file\n'
        )
        for img in images:
            for fr, orig in zip(img['files'], img['originalFiles']):
                f.write(f"{fr['path'].split('/')[-1]} <- {blob}{orig['file']}\n")

    header = [
        '/**',
        ' * Generated by scripts/demo-images.py from the verification logs (docs/qa/*-demonstrations-log.json),',
        ' * the same run that writes demoManifest.json. Do not edit by hand: change a log (only after',
        ' * looking at the images) and run the script again.',
        ' *',
    ]
    lines = header + [
        ' * Built-in exercise id → [Everkinetic image name, start frame, end frame]. The converted files are',
        ' * public/demos/v1/everkinetic/<id>-start.webp and <id>-end.webp.',
        ' */',
        f"export const EVERKINETIC_COMMIT = '{src['commit']}';",
        '',
        'export const EVERKINETIC_IMAGES: Readonly<Record<string, readonly [name: string, start: number, end: number]>> = {',
    ]
    lines += [f"  {ts_key(i['exerciseId'])}: [{ts_string(i['sourceSet'])}, {frame_number(i['originalFiles'][0]['file'])}, {frame_number(i['originalFiles'][1]['file'])}]," for i in images]
    lines += ['};', '', '/** Frame captions where "Start" and "End" would be wrong (alternating exercises). */']
    align_lines = [
        '',
        '/**',
        ' * Where each converted frame sits on the original canvas, so the two can be faded into each other at',
        ' * one scale: [union width, union height, start x, y, width, height, end x, y, width, height], in the',
        " * original drawing's pixels (see alignment() in scripts/demo-images.py).",
        ' */',
        'export const FRAME_ALIGN: Readonly<Record<string, readonly number[]>> = {',
    ]
    align_lines += [f"  {ts_key(i['exerciseId'])}: [{', '.join(str(n) for n in i['align'])}]," for i in images]
    align_lines += ['};', '']
    labelled = [i for i in images if i.get('frameLabels')]
    lines += ['export const FRAME_LABELS: Readonly<Record<string, readonly [first: string, second: string]>> = {']
    lines += [f"  {ts_key(i['exerciseId'])}: [{ts_string(i['frameLabels'][0])}, {ts_string(i['frameLabels'][1])}]," for i in labelled]
    lines += ['};'] + align_lines
    with open(IMAGE_LIST, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))

    lines = header + [
        ' * Built-in exercise id → [YouTube video id, title, channel, day the link was checked]. These are',
        ' * NOT verified demonstrations: the link was checked with YouTube oEmbed (it exists and may be',
        ' * embedded) and its title names the exercise, but nobody watched the video.',
        ' */',
        'export const VIDEO_LINKS: Readonly<Record<string, readonly [videoId: string, title: string, channel: string, checkedOn: string]>> = {',
    ]
    lines += [f"  {ts_key(v['exerciseId'])}: [{ts_string(v['videoId'])}, {ts_string(v['title'])}, {ts_string(v['channel'])}, {ts_string(v['verification']['date'])}]," for v in videos]
    lines += ['};', '']
    with open(VIDEO_LIST, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))

    print(f'{len(images)} illustrated exercises, {len(keep)} files, {total / 1024:.1f} KB in {os.path.relpath(OUT_DIR, ROOT)}; '
          f'{len(videos)} video links (not reviewed); {len(not_shipped)} plausible, not shipped')


if __name__ == '__main__':
    main()
