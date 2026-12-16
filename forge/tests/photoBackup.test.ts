/**
 * Progress photos in exports (HH-8 / AW-19): the ZIP export, "Include progress photos" in a
 * full backup, restoring them without ever replacing a photo on the device, and missing files.
 * The ZIP is read back with a small reader written here, separate from the writer.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { crc32, safeZipName, zip } from '@/core/data/zip';
import { db } from '@/db/driver';
import { exportBackup, parseBackup, PORTABLE_TABLES } from '@/db/repos/backup';
import { addPhoto, deletePhoto, listPhotos } from '@/db/repos/body';
import { backupPhotos, estimatePhotos, fromBase64, photoFileName, photoZip, restorePhotos, sniffMime, toBase64, type PhotoIO } from '@/features/body/photoBackup';

import { freshDb } from './helpers/db';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3, 4, 5, 0xff, 0xd9]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([36, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0))));
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>');

/** In-memory image store standing in for the device's files or IndexedDB. */
function memoryIO(files: Record<string, Uint8Array> = {}): PhotoIO & { files: Record<string, Uint8Array> } {
  return {
    files,
    async read(uri) {
      return files[uri] ?? null;
    },
    async size(uri) {
      return files[uri]?.length ?? null;
    },
    async write(id, bytes) {
      const uri = `mem:${id}`;
      files[uri] = bytes;
      return uri;
    },
  };
}

/** Independent ZIP reader: walks the central directory and returns name → stored bytes. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, data);
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

beforeEach(async () => {
  await freshDb();
});

describe('ZIP writer', () => {
  it('uses the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it('stores files a reader can open, with safe names', () => {
    const z = zip([
      { name: 'a.txt', data: 'hello' },
      { name: '../../etc/passwd', data: 'x' },
      { name: '/abs\\win:name?.txt', data: new Uint8Array([1, 2]) },
    ]);
    const files = unzip(z);
    expect([...files.keys()]).toEqual(['a.txt', 'etc/passwd', 'abs/winname.txt']);
    expect(new TextDecoder().decode(files.get('a.txt'))).toBe('hello');
    expect(safeZipName('..')).toBe('file');
  });
});

describe('image checks', () => {
  it('knows images by their bytes', () => {
    expect(sniffMime(JPEG)).toBe('image/jpeg');
    expect(sniffMime(PNG)).toBe('image/png');
    expect(sniffMime(WEBP)).toBe('image/webp');
    expect(sniffMime(HTML)).toBeNull();
    expect(sniffMime(new TextEncoder().encode('<svg onload="x"/>'))).toBeNull();
    expect(sniffMime(new Uint8Array())).toBeNull();
  });
  it('base64 round trip', () => {
    const big = new Uint8Array(100_000).map((_, i) => (i * 7) % 256);
    expect(fromBase64(toBase64(big))).toEqual(big);
    expect(toBase64(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('/9j/');
    expect(fromBase64('not base64 !!!')).toBeNull();
  });
});

describe('Export photos', () => {
  it('puts the images and a list in a ZIP, and lists missing files', async () => {
    const io = memoryIO({ 'file:///a.jpg': JPEG, 'file:///b.png': PNG });
    const a = addPhoto({ date: '2026-11-01', uri: 'file:///a.jpg', pose: 'front', weight_kg: 80, notes: '=cmd()' });
    const b = addPhoto({ date: '2026-12-01', uri: 'file:///b.png', pose: 'side', weight_kg: null, notes: null });
    addPhoto({ date: '2026-12-02', uri: 'file:///gone.jpg', pose: 'back', weight_kg: null, notes: null });
    const r = await photoZip(io, new Date(Date.UTC(2026, 11, 3)));
    expect(r.count).toBe(2);
    expect(r.missing).toEqual(['2026-12-02 (back)']);
    const files = unzip(r.zip);
    const fa = `photos/2026-11-01_front_${a.replace(/-/g, '').slice(0, 8)}.jpg`;
    const fb = `photos/2026-12-01_side_${b.replace(/-/g, '').slice(0, 8)}.png`;
    expect([...files.keys()].sort()).toEqual([fa, fb, 'README.txt', 'photos.csv', 'photos.json'].sort());
    expect(files.get(fa)).toEqual(JPEG);
    const list = JSON.parse(new TextDecoder().decode(files.get('photos.json'))) as { photos: { date: string; file: string | null; missing: boolean }[] };
    expect(list.photos.map((p) => [p.date, p.missing])).toEqual([
      ['2026-11-01', false],
      ['2026-12-01', false],
      ['2026-12-02', true],
    ]);
    const csv = new TextDecoder().decode(files.get('photos.csv'));
    expect(csv).toContain("'=cmd()"); // formula guard
    expect(csv).toContain('2026-12-02,back,,,missing');
    expect(new TextDecoder().decode(files.get('README.txt'))).toContain('1 photo(s) could not be found');
  });
  it('an empty list still makes a valid ZIP', async () => {
    const r = await photoZip(memoryIO());
    expect(r.count).toBe(0);
    expect([...unzip(r.zip).keys()].sort()).toEqual(['README.txt', 'photos.csv', 'photos.json']);
  });
  it('file names are safe whatever the id', () => {
    expect(photoFileName({ id: '../../x/y', date: '2026-01-01', pose: 'front' }, 'image/png')).toBe('2026-01-01_front_xy.png');
  });
});

describe('Include progress photos in a backup', () => {
  it('estimates the size and flags files too large to restore', async () => {
    addPhoto({ date: '2026-11-01', uri: 'file:///a.jpg', pose: 'front', weight_kg: null, notes: null });
    addPhoto({ date: '2026-11-02', uri: 'file:///missing.jpg', pose: 'front', weight_kg: null, notes: null });
    const io = memoryIO({ 'file:///a.jpg': JPEG });
    expect(await estimatePhotos(io)).toEqual({ count: 1, bytes: JPEG.length, missing: 1, tooLarge: false });
    expect((await estimatePhotos(io, 150_000_000)).tooLarge).toBe(true);
  });

  it('round trip: photos come back on a new device and are never doubled or brought back', async () => {
    const io = memoryIO({ 'file:///a.jpg': JPEG, 'file:///b.png': PNG });
    const a = addPhoto({ date: '2026-11-01', uri: 'file:///a.jpg', pose: 'front', weight_kg: 80.5, notes: 'Start' });
    addPhoto({ date: '2026-12-01', uri: 'file:///b.png', pose: 'other', weight_kg: null, notes: null });
    addPhoto({ date: '2026-12-02', uri: 'file:///gone.jpg', pose: 'back', weight_kg: null, notes: null });
    const { photos, missing } = await backupPhotos(io);
    expect(missing).toBe(1);
    expect(exportBackup().photos).toBeUndefined(); // only when chosen
    const text = JSON.stringify({ ...exportBackup(), photos });
    expect(text).not.toContain('file:///'); // device paths never leave

    await freshDb();
    const parsed = parseBackup(text);
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.photos).toHaveLength(2);
    const target = memoryIO();
    const r = await restorePhotos(parsed.photos!, target);
    expect(r).toEqual({ added: expect.arrayContaining([a]), skipped: 0, invalid: 0 });
    expect(r.added).toHaveLength(2);
    const restored = listPhotos().find((p) => p.id === a)!;
    expect(restored).toMatchObject({ date: '2026-11-01', pose: 'front', weight_kg: 80.5, notes: 'Start', uri: `mem:${a}` });
    expect(target.files[`mem:${a}`]).toEqual(JPEG);

    // Again: nothing new. After deleting one here, it isn't brought back.
    expect((await restorePhotos(parsed.photos!, target)).skipped).toBe(2);
    deletePhoto(a);
    expect((await restorePhotos(parsed.photos!, target)).added).toEqual([]);
    expect(listPhotos().map((p) => p.id)).not.toContain(a);
  });

  it('refuses things that are not the images they claim to be', async () => {
    const base = { date: '2026-11-01', pose: 'front', weight_kg: null, notes: null, created_at: 1, updated_at: 1 };
    const r = await restorePhotos(
      [
        { ...base, id: 'html', mime: 'image/jpeg', data: toBase64(HTML) },
        { ...base, id: 'liar', mime: 'image/png', data: toBase64(JPEG), created_at: 2 },
        { ...base, id: 'junk', mime: 'image/jpeg', data: '!!!', created_at: 3 },
        { ...base, id: 'ok', mime: 'image/webp', data: toBase64(WEBP), created_at: 4 },
      ],
      memoryIO(),
    );
    expect(r).toEqual({ added: ['ok'], skipped: 0, invalid: 3 });
    expect(db().get<{ n: number }>('SELECT COUNT(*) AS n FROM progress_photos')!.n).toBe(1);
  });

  it('photos are never part of sync', () => {
    expect(PORTABLE_TABLES).not.toContain('progress_photos');
  });

  it('a damaged photos section is dropped, the rest of the backup still restores', () => {
    const b = { ...exportBackup(), photos: [{ id: 'x', date: 'nope', mime: 'image/jpeg', data: 'AAAA' }, 'junk', { id: 'y', date: '2026-01-01', mime: 'text/html', data: 'AAAA' }] };
    const parsed = parseBackup(JSON.stringify(b));
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.photos).toBeUndefined();
  });
});
