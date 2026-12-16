/**
 * Minimal zip reader for one job: finding one file inside a large zip (the Apple Health
 * export.zip) and streaming it out, without reading the whole archive into memory. Uses only web
 * platform APIs (Blob.slice, ReadableStream, DecompressionStream), so it runs in browsers and in
 * Node 18+ (tests/appleExport.test.ts builds zips in the test).
 *
 * Supports stored (method 0) and deflated (method 8) entries, and zip64 archives (files over
 * 4 GB, which large Health exports can be). Encrypted entries are refused.
 */

export class ZipError extends Error {}

export interface ZipEntry {
  name: string;
  flags: number;
  /** 0 = stored, 8 = deflate. */
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

const EOCD = 0x06054b50;
const EOCD64_LOCATOR = 0x07064b50;
const EOCD64 = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;

export const NO_UNZIP_MESSAGE = 'This browser can’t unzip the export. Unzip export.zip on your device, then choose the export.xml inside.';

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);
/** 64-bit little-endian as a Number (exact up to 2^53, far beyond any real file). */
const u64 = (v: DataView, o: number) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;

async function view(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

/** True when the blob starts with a zip local-file header ("PK\3\4"). */
export async function looksLikeZip(blob: Blob): Promise<boolean> {
  if (blob.size < 4) return false;
  return u32(await view(blob, 0, 4), 0) === LOCAL;
}

/** Lists the entries of a zip from its central directory. */
export async function listZip(blob: Blob): Promise<ZipEntry[]> {
  const tailLen = Math.min(blob.size, 22 + 0xffff);
  const tailStart = blob.size - tailLen;
  const tail = await view(blob, tailStart, blob.size);
  let p = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (u32(tail, i) === EOCD) {
      p = i;
      break;
    }
  }
  if (p < 0) throw new ZipError('This isn’t a zip file, or it didn’t download completely.');
  let count = u16(tail, p + 10);
  let cdSize = u32(tail, p + 12);
  let cdOffset = u32(tail, p + 16);
  if (count === 0xffff || cdSize === MAX32 || cdOffset === MAX32) {
    const locAt = tailStart + p - 20;
    const loc = locAt >= 0 ? await view(blob, locAt, locAt + 20) : null;
    if (!loc || u32(loc, 0) !== EOCD64_LOCATOR) throw new ZipError('The zip file is damaged.');
    const at = u64(loc, 8);
    const e64 = await view(blob, at, at + 56);
    if (e64.byteLength < 56 || u32(e64, 0) !== EOCD64) throw new ZipError('The zip file is damaged.');
    count = u64(e64, 32);
    cdSize = u64(e64, 40);
    cdOffset = u64(e64, 48);
  }
  if (cdOffset + cdSize > blob.size) throw new ZipError('The zip file is incomplete.');
  const cd = await view(blob, cdOffset, cdOffset + cdSize);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  let o = 0;
  for (let i = 0; i < count; i++) {
    if (o + 46 > cd.byteLength || u32(cd, o) !== CENTRAL) throw new ZipError('The zip file is damaged.');
    const flags = u16(cd, o + 8);
    const method = u16(cd, o + 10);
    let compressedSize = u32(cd, o + 20);
    let size = u32(cd, o + 24);
    const nameLen = u16(cd, o + 28);
    const extraLen = u16(cd, o + 30);
    const commentLen = u16(cd, o + 32);
    let localOffset = u32(cd, o + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + o + 46, nameLen));
    // Zip64 extra field: 64-bit values for whichever header fields are 0xFFFFFFFF, in this order.
    let e = o + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = u16(cd, e);
      const len = u16(cd, e + 2);
      if (id === 0x0001) {
        let f = e + 4;
        if (size === MAX32) {
          size = u64(cd, f);
          f += 8;
        }
        if (compressedSize === MAX32) {
          compressedSize = u64(cd, f);
          f += 8;
        }
        if (localOffset === MAX32) localOffset = u64(cd, f);
      }
      e += 4 + len;
    }
    out.push({ name, flags, method, compressedSize, size, localOffset });
    o = extraEnd + commentLen;
  }
  return out;
}

/**
 * The entry's contents as a stream of bytes, decompressed. `onRead` gets the number of
 * compressed bytes read so far (for progress).
 */
export async function openZipEntry(blob: Blob, entry: ZipEntry, onRead?: (compressedBytes: number) => void): Promise<ReadableStream<Uint8Array>> {
  if (entry.flags & 1) throw new ZipError('This zip is password-protected.');
  if (entry.method !== 0 && entry.method !== 8) throw new ZipError('This zip uses a kind of compression Forge can’t read. Unzip it on your device, then choose the export.xml inside.');
  if (entry.method === 8 && typeof DecompressionStream === 'undefined') throw new ZipError(NO_UNZIP_MESSAGE);
  const h = await view(blob, entry.localOffset, entry.localOffset + 30);
  if (h.byteLength < 30 || u32(h, 0) !== LOCAL) throw new ZipError('The zip file is damaged.');
  const start = entry.localOffset + 30 + u16(h, 26) + u16(h, 28);
  let raw = blob.slice(start, start + entry.compressedSize).stream() as ReadableStream<Uint8Array>;
  if (onRead) {
    let n = 0;
    raw = raw.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctl) {
          n += chunk.byteLength;
          onRead(n);
          ctl.enqueue(chunk);
        },
      }),
    );
  }
  return entry.method === 0 ? raw : raw.pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
}
