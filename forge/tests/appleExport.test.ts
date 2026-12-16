/**
 * Apple Health export import (HH-16): the streaming tag scanner, the zip reader, what is read
 * from a synthetic export (tests/fixtures/apple-health-export.xml, written by hand in the
 * export's layout, not taken from a device), and the import rules: preview changes nothing,
 * repeat imports don't duplicate, entries made in Forge are never touched, deletions stick.
 * Expected values are worked out by hand in the comments.
 */
import { readFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';

import { XmlTagScanner, attrValue, decodeEntities, parseAppleDate, parseAppleExportChunks, parseAttrs, readAppleExport, stepsByDay, type AppleExportData } from '@/core/health/appleExport';
import { listZip } from '@/core/health/zip';
import { db } from '@/db/driver';
import { listMeasurements, logMeasurement } from '@/db/repos/body';
import { appleHealthEntryCount, applyAppleExport, deleteCardio, effectiveMetric, listCardio, listMobility, previewAppleExport, upsertActivityDay } from '@/db/repos/health';

import { freshDb } from './helpers/db';

const XML = readFileSync(new URL('./fixtures/apple-health-export.xml', import.meta.url), 'utf8');
const utc = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m);
const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const chunks = (s: string, size: number) => Array.from({ length: Math.ceil(s.length / size) }, (_, i) => s.slice(i * size, (i + 1) * size));

describe('tag scanner', () => {
  const scan = (parts: string[], names = ['a', '/a', 'b']) => {
    const out: [string, string, boolean][] = [];
    const s = new XmlTagScanner(new Set(names), (n, body, self) => out.push([n, body.trim(), self]));
    for (const p of parts) s.push(p);
    return out;
  };

  it('finds wanted tags, skips comments, CDATA, declarations and other tags', () => {
    const doc = `<?xml version="1.0"?><!DOCTYPE r [<!ELEMENT a ANY><!-- don't <a x="1"/> -->]><r><a x="1" y='2'/><c/><![CDATA[<a x="9"/>]]><b k="v > w">t</b><a z="3"></a></r>`;
    expect(scan([doc])).toEqual([
      ['a', 'x="1" y=\'2\'', true],
      ['b', 'k="v > w"', false],
      ['a', 'z="3"', false],
      ['/a', '', false],
    ]);
  });

  it('gives the same tags whatever the chunk size', () => {
    const doc = `<!-- a > b --><a q="x>y" r="&amp;"/>\n<b\n  k="1"\n/><a></a><!DOCTYPE x [<!ELEMENT y ANY>]><a s='it"s'/>`;
    const whole = scan([doc]);
    expect(whole).toHaveLength(5);
    for (const size of [1, 2, 3, 5, 7, 13]) expect(scan(chunks(doc, size))).toEqual(whole);
  });

  it('decodes entities and reads attributes', () => {
    expect(decodeEntities('Tom &amp; Jerry&#8217;s &lt;3 &#x2014; &quot;x&quot; &apos;y&apos;')).toBe('Tom & Jerry’s <3 — "x" \'y\'');
    expect(decodeEntities('no entities')).toBe('no entities');
    expect(parseAttrs(' type="T" value=\'5\' sourceName="A &amp; B"')).toEqual({ type: 'T', value: '5', sourceName: 'A & B' });
    expect(attrValue(' sourceType="x" type="Wanted"', 'type')).toBe('Wanted');
    expect(attrValue(' value="1"', 'type')).toBeUndefined();
  });

  it('parses export dates with their offset, keeping the day as written', () => {
    // 07:12 at +01:00 is 06:12 UTC.
    expect(parseAppleDate('2026-03-01 07:12:00 +0100')).toEqual({ ms: Date.UTC(2026, 2, 1, 6, 12), day: '2026-03-01' });
    // 23:30 at −05:00 is 04:30 UTC the next day; the day stays the 1st.
    expect(parseAppleDate('2026-03-01 23:30:00 -0500')).toEqual({ ms: Date.UTC(2026, 2, 2, 4, 30), day: '2026-03-01' });
    expect(parseAppleDate('2026-03-01 10:00:00 Z')?.ms).toBe(Date.UTC(2026, 2, 1, 10));
    expect(parseAppleDate('2026-13-01 10:00:00 +0000')).toBeNull();
    expect(parseAppleDate('yesterday')).toBeNull();
    expect(parseAppleDate(undefined)).toBeNull();
  });

  it('takes the highest single-source step total per day (no double counting)', () => {
    const m = new Map([
      ['2026-12-14|Phone', 5500],
      ['2026-12-14|Watch', 6200],
      ['2026-12-15|Phone', 300],
      ['2026-12-16|Broken', 250000],
    ]);
    expect(stepsByDay(m)).toEqual([
      { date: '2026-12-14', steps: 6200 },
      { date: '2026-12-15', steps: 300 },
    ]);
  });
});

describe('reading the synthetic export', () => {
  const data = parseAppleExportChunks([XML]);

  it('finds the export root', () => {
    expect(data.sawHealthData).toBe(true);
  });

  it('reads daily steps: highest single source per day, commented-out record ignored', () => {
    // 14th: phone 3000 + 2500 = 5500, watch 4000 + 2200 = 6200 → 6200. 15th: 8000 (the day as
    // written, although 23:30 +0100 is 22:30 UTC). The 99999 record is inside a comment.
    expect(data.steps).toEqual([
      { date: '2026-12-14', steps: 6200 },
      { date: '2026-12-15', steps: 8000 },
    ]);
  });

  it('averages resting heart rate per day and drops implausible values', () => {
    // 14th: (52 + 54) / 2 = 53. 15th: 51. 13th: 300 bpm is skipped.
    expect(data.restingHr).toEqual([
      { date: '2026-12-14', bpm: 53 },
      { date: '2026-12-15', bpm: 51 },
    ]);
  });

  it('reads weigh-ins in kg, lb and st; skips Forge’s own and implausible ones', () => {
    // 177.25 lb × 0.45359237 = 80.39924758 kg; 12.6 st × 6.35029318 = 80.01369407 kg.
    expect(data.weights.map((w) => w.at)).toEqual([utc(14, 7), utc(14, 7, 5), utc(15, 7)]);
    expect(data.weights[0].kg).toBeCloseTo(80.4, 9);
    expect(data.weights[1].kg).toBeCloseTo(80.39924758, 7);
    expect(data.weights[2].kg).toBeCloseTo(80.01369407, 7);
    expect(data.weights.map((w) => w.id)).toEqual([`ahx:weight:${utc(14, 7)}:8040`, `ahx:weight:${utc(14, 7, 5)}:8040`, `ahx:weight:${utc(15, 7)}:8001`]);
  });

  it('builds sleep sessions with stages and the same ids as the iPhone sync', () => {
    // Night: in bed 22:30–06:30 (480 min); asleep core 120 + deep 60 + REM 60 + core 180 = 420;
    // light (core) 300, awake 15. Nap 13:00–13:40, no stages: 40 min.
    const night = { start: utc(14, 22, 30), end: utc(15, 6, 30), asleepMin: 420, inBedMin: 480, deepMin: 60, remMin: 60, lightMin: 300, awakeMin: 15 };
    const nap = { start: utc(15, 13), end: utc(15, 13, 40), asleepMin: 40, inBedMin: 40, deepMin: null, remMin: null, lightMin: null, awakeMin: null };
    // Ids use the local day of waking; the longer session that day gets the plain id.
    const nightDay = localDay(night.end);
    const napDay = localDay(nap.end);
    const napStart = new Date(nap.start);
    const napId = nightDay === napDay ? `sleep:${napDay}:${pad(napStart.getHours())}${pad(napStart.getMinutes())}` : `sleep:${napDay}`;
    expect(data.sleep).toEqual([
      { id: `sleep:${nightDay}`, ...night },
      { id: napId, ...nap },
    ]);
  });

  it('reads workouts from attributes, statistics or activity statistics', () => {
    expect(data.workouts).toEqual([
      // Unknown type → other; no totals.
      { id: `ahx:workout:${utc(12, 10)}:Climbing`, activity: 'other', type: 'Climbing', start: utc(12, 10), end: utc(12, 11), durationSec: 3600, distanceM: null, kcal: null, avgHr: null, maxHr: null },
      // Stated duration 30 min (not the 32 min between start and end, which includes a pause).
      { id: `ahx:workout:${utc(14, 18)}:Running`, activity: 'running', type: 'Running', start: utc(14, 18), end: utc(14, 18, 32), durationSec: 1800, distanceM: 5200, kcal: 320, avgHr: 150, maxHr: 171 },
      // 12.5 mi × 1609.344 = 20116.8 m (counted once, not again from the activity);
      // 1255.2 kJ ÷ 4.184 = 300 kcal; no duration attribute → 45 min between start and end.
      { id: `ahx:workout:${utc(15, 8)}:Cycling`, activity: 'cycling', type: 'Cycling', start: utc(15, 8), end: utc(15, 8, 45), durationSec: 2700, distanceM: 20117, kcal: 300, avgHr: null, maxHr: null },
      // 0.5 hr; distance only in the activity's statistics.
      { id: `ahx:workout:${utc(15, 12)}:Swimming`, activity: 'swimming', type: 'Swimming', start: utc(15, 12), end: utc(15, 12, 35), durationSec: 1800, distanceM: 1000, kcal: null, avgHr: null, maxHr: null },
      { id: `ahx:workout:${utc(15, 19)}:Yoga`, activity: 'yoga', type: 'Yoga', start: utc(15, 19), end: utc(15, 19, 20), durationSec: 1200, distanceM: null, kcal: 80, avgHr: null, maxHr: null },
    ]);
  });

  it('counts what it skipped', () => {
    // Strength: 1 workout. From Forge: the 81 kg weigh-in and the walk. Unreadable: 300 bpm, 5 kg.
    // The forge_id inside a heart-rate record (not read) counts for nothing.
    expect(data.skipped).toEqual({ strength: 1, fromForge: 2, unreadable: 2 });
  });

  it('gives exactly the same result for any chunk size', () => {
    const whole = parseAppleExportChunks([XML]);
    for (const size of [1, 7, 64, 333, 4096]) expect(parseAppleExportChunks(chunks(XML, size))).toEqual(whole);
  });
});

// ───────────── Files and zips ─────────────

function u64(b: Buffer, o: number, v: number) {
  b.writeUInt32LE(v % 2 ** 32, o);
  b.writeUInt32LE(Math.floor(v / 2 ** 32), o + 4);
}

/** A zip built by hand (local headers, central directory, end record; optional zip64 records). */
function makeZip(files: { name: string; data: Buffer; method?: 0 | 8; flags?: number }[], zip64 = false): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const method = f.method ?? 8;
    const body = method === 8 ? deflateRawSync(f.data) : f.data;
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(f.flags ?? 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(24, 2);
      u64(extra, 4, f.data.length);
      u64(extra, 12, body.length);
      u64(extra, 20, offset);
    }
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(45, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(f.flags ?? 0, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(zip64 ? 0xffffffff : body.length, 20);
    c.writeUInt32LE(zip64 ? 0xffffffff : f.data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    parts.push(local, name, body);
    central.push(c, name, extra);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  parts.push(cd);
  if (zip64) {
    const e = Buffer.alloc(56);
    e.writeUInt32LE(0x06064b50, 0);
    u64(e, 4, 44);
    e.writeUInt16LE(45, 12);
    e.writeUInt16LE(45, 14);
    u64(e, 24, files.length);
    u64(e, 32, files.length);
    u64(e, 40, cd.length);
    u64(e, 48, offset);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    u64(loc, 8, offset + cd.length);
    loc.writeUInt32LE(1, 16);
    parts.push(e, loc);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : cd.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  parts.push(end);
  return Buffer.concat(parts);
}

const blob = (b: Buffer | string) => new Blob([typeof b === 'string' ? b : new Uint8Array(b)]);
const EXPORT_FILES = (method: 0 | 8) => [
  { name: 'apple_health_export/export_cda.xml', data: Buffer.from('<ClinicalDocument/>'), method: 0 as const },
  { name: 'apple_health_export/workout-routes/route_1.gpx', data: Buffer.from('<gpx/>'.repeat(50)) },
  { name: 'apple_health_export/export.xml', data: Buffer.from(XML, 'utf8'), method },
];

describe('readAppleExport', () => {
  const { sawHealthData: _, ...expected } = parseAppleExportChunks([XML]);

  it('reads export.xml chosen directly', async () => {
    const progress: number[] = [];
    expect(await readAppleExport(blob(XML), { onProgress: (f) => progress.push(f) })).toEqual(expected);
    expect(progress[progress.length - 1]).toBe(1);
  });

  it('reads export.xml from a zip, deflated or stored, ignoring export_cda.xml', async () => {
    expect(await readAppleExport(blob(makeZip(EXPORT_FILES(8))))).toEqual(expected);
    expect(await readAppleExport(blob(makeZip(EXPORT_FILES(0))))).toEqual(expected);
  });

  it('reads zip64 archives', async () => {
    const z = makeZip(EXPORT_FILES(8), true);
    const entries = await listZip(blob(z));
    expect(entries.map((e) => e.name)).toEqual(EXPORT_FILES(8).map((f) => f.name));
    expect(entries[2].size).toBe(Buffer.byteLength(XML, 'utf8'));
    expect(await readAppleExport(blob(z))).toEqual(expected);
  });

  it('streams a large file in many chunks with the same totals', async () => {
    // 6,000 step records over 30 days from two sources: phone i % 97, watch i % 89 + 1.
    const lines: string[] = [];
    const phone = new Map<string, number>();
    const watch = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      const day = `2026-11-${pad((i % 30) + 1)}`;
      lines.push(`<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Phone" unit="count" startDate="${day} 10:00:00 +0000" endDate="${day} 10:05:00 +0000" value="${i % 97}"/>`);
      lines.push(`<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Watch" unit="count" startDate="${day} 10:00:00 +0000" endDate="${day} 10:05:00 +0000" value="${(i % 89) + 1}"/>`);
      phone.set(day, (phone.get(day) ?? 0) + (i % 97));
      watch.set(day, (watch.get(day) ?? 0) + (i % 89) + 1);
    }
    const big = `<?xml version="1.0"?>\n<HealthData locale="en">\n${lines.join('\n')}\n</HealthData>\n`;
    expect(big.length).toBeGreaterThan(400000);
    const want = [...phone.keys()].sort().map((d) => ({ date: d, steps: Math.max(phone.get(d)!, watch.get(d)!) }));
    expect((await readAppleExport(blob(big))).steps).toEqual(want);
    expect((await readAppleExport(blob(makeZip([{ name: 'export.xml', data: Buffer.from(big) }])))).steps).toEqual(want);
  });

  it('explains files it can’t use', async () => {
    await expect(readAppleExport(blob(makeZip([{ name: 'photos/a.jpg', data: Buffer.from('x') }])))).rejects.toThrow('There’s no export.xml in this zip.');
    await expect(readAppleExport(blob(makeZip([{ name: 'export.xml', data: Buffer.from(XML), flags: 1 }])))).rejects.toThrow('password-protected');
    await expect(readAppleExport(blob('Date,Steps\n2026-01-01,5000\n'))).rejects.toThrow('doesn’t look like an Apple Health export');
    await expect(readAppleExport(blob('<?xml version="1.0"?><gpx></gpx>'))).rejects.toThrow('doesn’t look like an Apple Health export');
    const z = makeZip(EXPORT_FILES(8));
    await expect(readAppleExport(blob(z.subarray(0, z.length - 30)))).rejects.toThrow('didn’t download completely');
  });
});

// ───────────── Saving ─────────────

const count = (table: string, where = '1=1') => db().get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)!.n;

describe('applyAppleExport / previewAppleExport', () => {
  let data: AppleExportData;
  beforeEach(async () => {
    await freshDb();
    const { sawHealthData: _, ...d } = parseAppleExportChunks([XML]);
    data = d;
  });

  it('preview reports what an import would do and changes nothing', () => {
    const p = previewAppleExport(data);
    // Steps 2 days; resting HR 2 days; weigh-ins 80.4 and the 12.6 st one (the 177.25 lb reading
    // 5 minutes after 80.4 kg is the same weigh-in); sleep 2; workouts 5.
    expect(p.sections).toEqual({
      steps: { added: 2, updated: 0, skipped: 0 },
      restingHr: { added: 2, updated: 0, skipped: 0 },
      weight: { added: 2, updated: 0, skipped: 1 },
      sleep: { added: 2, updated: 0, skipped: 0 },
      workouts: { added: 5, updated: 0, skipped: 0 },
    });
    expect([p.added, p.updated, p.skipped]).toEqual([13, 0, 1]);
    for (const t of ['activity_days', 'body_measurements', 'sleep_records', 'cardio_sessions']) expect(count(t)).toBe(0);
    expect(applyAppleExport(data)).toEqual(p);
  });

  it('imports with the Apple Health label and is idempotent', () => {
    applyAppleExport(data);
    expect(effectiveMetric('2026-12-14', '2026-12-15', 'steps')).toEqual(
      new Map([
        ['2026-12-14', { value: 6200, source: 'apple_health' }],
        ['2026-12-15', { value: 8000, source: 'apple_health' }],
      ]),
    );
    expect(effectiveMetric('2026-12-14', '2026-12-14', 'resting_hr').get('2026-12-14')?.value).toBe(53);
    const w = listMeasurements('weight');
    expect(w.map((r) => [r.value, r.measured_at, r.source])).toEqual(
      expect.arrayContaining([
        [80.4, utc(14, 7), 'apple_health'],
        [80.01, utc(15, 7), 'apple_health'],
      ]),
    );
    expect(w).toHaveLength(2);
    const night = db().get<Record<string, number>>(`SELECT * FROM sleep_records WHERE bed_at = ?`, [utc(14, 22, 30)])!;
    expect(night).toMatchObject({ wake_at: utc(15, 6, 30), duration_min: 420, deep_min: 60, rem_min: 60, light_min: 300, awake_min: 15, date: localDay(utc(15, 6, 30)), source: 'apple_health' });
    const run = listCardio().find((r) => r.activity === 'running')!;
    // 5.2 km in 30 min = 10.4 km/h.
    expect(run).toMatchObject({ duration_sec: 1800, distance_m: 5200, kcal: 320, kcal_estimated: 0, avg_hr: 150, max_hr: 171, avg_speed_kmh: 10.4, source: 'apple_health' });
    const climb = listCardio().find((r) => r.activity === 'other')!;
    expect(climb.kcal_estimated).toBe(1);
    expect(climb.kcal).toBeGreaterThan(0);
    // Yoga goes to Mobility, with no calories.
    expect(listMobility()).toEqual([expect.objectContaining({ activity: 'yoga', duration_sec: 1200, kcal: null, kcal_estimated: 0 })]);
    expect(appleHealthEntryCount()).toBe(2 + 2 + 2 + 5);

    const again = applyAppleExport(data);
    expect([again.added, again.updated, again.skipped]).toEqual([0, 0, 14]);
    expect(count('activity_days')).toBe(2);
    expect(count('body_measurements')).toBe(2);
    expect(count('sleep_records')).toBe(2);
    expect(count('cardio_sessions')).toBe(5);
  });

  it('never changes entries made in Forge, and skips the same weigh-in', () => {
    upsertActivityDay('2026-12-14', 'manual', { steps: 1234 }, { resurrect: true });
    // Typed in 3 minutes after the scale's 12.6 st (80.01 kg) reading.
    logMeasurement({ kind: 'weight', value: 80.0, at: utc(15, 7, 3) });
    const r = applyAppleExport(data);
    expect(r.sections.weight).toEqual({ added: 1, updated: 0, skipped: 2 });
    expect(db().get<{ steps: number }>(`SELECT steps FROM activity_days WHERE date = '2026-12-14' AND source = 'manual'`)!.steps).toBe(1234);
    // Manual wins by default.
    expect(effectiveMetric('2026-12-14', '2026-12-14', 'steps').get('2026-12-14')).toEqual({ value: 1234, source: 'manual' });
    expect(listMeasurements('weight').find((m) => m.source === 'manual')).toMatchObject({ value: 80, measured_at: utc(15, 7, 3) });
  });

  it('only raises a day’s steps, fills resting HR only where missing', () => {
    applyAppleExport(data);
    const lower = { ...data, steps: [{ date: '2026-12-14', steps: 5000 }], restingHr: [{ date: '2026-12-14', bpm: 60 }], weights: [], sleep: [], workouts: [] };
    expect(applyAppleExport(lower).sections).toMatchObject({ steps: { added: 0, updated: 0, skipped: 1 }, restingHr: { added: 0, updated: 0, skipped: 1 } });
    const higher = { ...lower, steps: [{ date: '2026-12-14', steps: 9000 }] };
    expect(applyAppleExport(higher).sections.steps).toEqual({ added: 0, updated: 1, skipped: 0 });
    expect(db().get<{ steps: number; resting_hr: number }>(`SELECT steps, resting_hr FROM activity_days WHERE date = '2026-12-14' AND source = 'apple_health'`)).toEqual({ steps: 9000, resting_hr: 53 });
  });

  it('keeps deletions and can leave workouts out', () => {
    applyAppleExport(data, { workouts: false });
    expect(count('cardio_sessions')).toBe(0);
    applyAppleExport(data);
    const run = listCardio().find((r) => r.activity === 'running')!;
    deleteCardio(run.id);
    const r = applyAppleExport(data);
    expect(r.sections.workouts).toEqual({ added: 0, updated: 0, skipped: 5 });
    expect(listCardio().some((x) => x.activity === 'running')).toBe(false);
  });

  it('merges with a night already synced from the iPhone (same id), not a duplicate', () => {
    const night = data.sleep.find((s) => s.asleepMin === 420)!;
    db().run(`INSERT INTO sleep_records (id, date, bed_at, wake_at, duration_min, source, source_id, created_at, updated_at) VALUES ('x', ?, ?, ?, 400, 'apple_health', ?, 1, 1)`, [
      localDay(night.end),
      night.start,
      night.end,
      night.id,
    ]);
    const r = applyAppleExport(data);
    expect(r.sections.sleep).toEqual({ added: 1, updated: 1, skipped: 0 });
    expect(count('sleep_records')).toBe(2);
    expect(db().get<{ duration_min: number }>(`SELECT duration_min FROM sleep_records WHERE id = 'x'`)!.duration_min).toBe(420);
  });
});
