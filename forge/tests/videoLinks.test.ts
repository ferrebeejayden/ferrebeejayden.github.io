import { describe, expect, it } from 'vitest';

import { embedHostFor, embedUrlFor, parseStartTime, parseVideoLink, validateVideoUrl, VIDEO_URL_MAX, videoSearchQuery, videoSiteName, youtubeSearchUrl } from '@/core/videoLinks';

const ID = 'dQw4w9WgXcQ';

describe('validateVideoUrl', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['  https://youtu.be/dQw4w9WgXcQ  ', 'https://youtu.be/dQw4w9WgXcQ'],
    ['youtube.com/shorts/dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ'],
    ['HTTPS://Vimeo.com/76979871', 'HTTPS://Vimeo.com/76979871'],
    ['https://example.org/videos/leg-press.mp4', 'https://example.org/videos/leg-press.mp4'],
    ['https://gym.example.co.uk:8443/a?b=c#d', 'https://gym.example.co.uk:8443/a?b=c#d'],
  ])('accepts %s', (input, url) => {
    expect(validateVideoUrl(input)).toEqual({ ok: true, url });
  });

  it.each([
    ['', 'Paste a link'],
    ['   ', 'Paste a link'],
    ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'secure link'],
    ['javascript:alert(1)', 'Only https'],
    ['data:text/html,<b>hi</b>', 'Only https'],
    ['ftp://example.org/a.mp4', 'Only https'],
    ['file:///etc/passwd', 'Only https'],
    ['https://www.you tube.com/watch', 'spaces'],
    ['https://example.org/a\nb', 'spaces'],
    ['https://example.org/\u0000', 'spaces'],
    ['https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ', 'doesn’t look like'],
    ['https://user:pass@example.org/', 'doesn’t look like'],
    ['https://localhost/video', 'doesn’t look like'],
    ['https://192.168.0.10/video', 'doesn’t look like'],
    ['https://-bad-.example.org/', 'doesn’t look like'],
    ['https://exa_mple.org/', 'doesn’t look like'],
    ['https://', 'doesn’t look like'],
    ['not a link', 'spaces'],
  ])('refuses %j', (input, message) => {
    const r = validateVideoUrl(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(message);
  });

  it('refuses links over the length limit, and accepts one at it', () => {
    const base = 'https://example.org/';
    expect(validateVideoUrl(base + 'a'.repeat(VIDEO_URL_MAX - base.length)).ok).toBe(true);
    const r = validateVideoUrl(base + 'a'.repeat(VIDEO_URL_MAX - base.length + 1));
    expect(r).toEqual({ ok: false, error: expect.stringContaining('too long') });
  });
});

describe('parseVideoLink', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123&index=2`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abcdef`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/shorts/${ID}/`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    `https://www.youtube.com/live/${ID}`,
    `https://WWW.YOUTUBE.COM/watch?v=${ID}`,
  ])('finds the YouTube id in %s', (url) => {
    expect(parseVideoLink(url)).toMatchObject({ kind: 'youtube', id: ID, url });
  });

  it('reads YouTube start times in seconds and h/m/s form', () => {
    expect(parseVideoLink(`https://youtu.be/${ID}?t=95`)).toMatchObject({ startSec: 95 });
    expect(parseVideoLink(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)).toMatchObject({ startSec: 90 });
    expect(parseVideoLink(`https://www.youtube.com/embed/${ID}?start=42`)).toMatchObject({ startSec: 42 });
    expect(parseVideoLink(`https://youtu.be/${ID}?t=abc`)).toMatchObject({ startSec: null });
    expect(parseStartTime('1h2m3s')).toBe(3723);
    expect(parseStartTime('0')).toBeNull();
    expect(parseStartTime('')).toBeNull();
    expect(parseStartTime('5x')).toBeNull();
  });

  it.each([
    // Look-alike hosts are just links.
    [`https://youtube.com.evil.example/watch?v=${ID}`, 'youtube.com.evil.example'],
    [`https://notyoutube.com/watch?v=${ID}`, 'notyoutube.com'],
    [`https://youtu.be.example.org/${ID}`, 'youtu.be.example.org'],
    // YouTube pages that are not one video.
    ['https://www.youtube.com/results?search_query=squat', 'youtube.com'],
    ['https://www.youtube.com/@somechannel', 'youtube.com'],
    ['https://www.youtube.com/playlist?list=PL123', 'youtube.com'],
    // Ids of the wrong length or with other characters.
    ['https://www.youtube.com/watch?v=short', 'youtube.com'],
    [`https://www.youtube.com/watch?v=${ID}x`, 'youtube.com'],
    ['https://youtu.be/dQw4w9WgX!Q', 'youtu.be'],
    [`https://www.youtube.com/shorts/${ID}/extra`, 'youtube.com'],
    // Vimeo pages that are not one video.
    ['https://vimeo.com/channels/staffpicks', 'vimeo.com'],
    ['https://vimeo.com/abc', 'vimeo.com'],
  ])('treats %s as a plain link', (url, host) => {
    expect(parseVideoLink(url)).toEqual({ kind: 'link', host, url });
  });

  it.each([
    ['https://vimeo.com/76979871', '76979871', null],
    ['https://www.vimeo.com/76979871', '76979871', null],
    ['https://vimeo.com/76979871/8272103f6e', '76979871', '8272103f6e'],
    ['https://vimeo.com/channels/staffpicks/76979871', '76979871', null],
    ['https://vimeo.com/groups/name/videos/76979871', '76979871', null],
    ['https://vimeo.com/showcase/123/video/76979871', '76979871', null],
    ['https://player.vimeo.com/video/76979871', '76979871', null],
    ['https://player.vimeo.com/video/76979871?h=8272103f6e&badge=0', '76979871', '8272103f6e'],
  ])('finds the Vimeo id in %s', (url, id, hash) => {
    expect(parseVideoLink(url)).toEqual({ kind: 'vimeo', id, hash, url });
  });

  it('ignores an invalid Vimeo hash rather than passing it on', () => {
    expect(parseVideoLink('https://player.vimeo.com/video/76979871?h=<script>')).toMatchObject({ kind: 'vimeo', hash: null });
    expect(parseVideoLink('https://vimeo.com/76979871/not-a-hash')).toMatchObject({ kind: 'link' });
  });

  it('returns null for anything that is not an https link', () => {
    expect(parseVideoLink('http://youtu.be/' + ID)).toBeNull();
    expect(parseVideoLink('youtu.be/' + ID)).toBeNull();
    expect(parseVideoLink('')).toBeNull();
  });
});

describe('embedded players', () => {
  it('uses the privacy-enhanced YouTube host and Vimeo do-not-track', () => {
    expect(embedUrlFor(parseVideoLink(`https://www.youtube.com/watch?v=${ID}`)!)).toBe(`https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1`);
    expect(embedUrlFor(parseVideoLink(`https://youtu.be/${ID}?t=1m`)!)).toBe(`https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&start=60`);
    expect(embedUrlFor(parseVideoLink('https://vimeo.com/76979871/8272103f6e')!)).toBe('https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e');
    expect(embedUrlFor(parseVideoLink('https://vimeo.com/76979871')!)).toBe('https://player.vimeo.com/video/76979871?dnt=1');
  });

  it('has no player for other links', () => {
    const link = parseVideoLink('https://example.org/a.mp4')!;
    expect(embedUrlFor(link)).toBeNull();
    expect(embedHostFor(link)).toBeNull();
    expect(videoSiteName(link)).toBe('example.org');
  });

  it('names the site and the host the player loads from', () => {
    const yt = parseVideoLink(`https://youtu.be/${ID}`)!;
    expect(videoSiteName(yt)).toBe('YouTube');
    expect(embedHostFor(yt)).toBe('youtube-nocookie.com');
    expect(embedHostFor(parseVideoLink('https://vimeo.com/1')!)).toBe('player.vimeo.com');
  });

  it('only ever embeds from the two hosts the content security policy allows', () => {
    const urls = [`https://www.youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}`, 'https://vimeo.com/76979871', 'https://player.vimeo.com/video/1?h=abcdef'];
    for (const u of urls) expect(embedUrlFor(parseVideoLink(u)!)).toMatch(/^https:\/\/(www\.youtube-nocookie\.com|player\.vimeo\.com)\//);
  });
});

describe('YouTube search link', () => {
  it('searches for "<exercise name> form" on youtube.com', () => {
    expect(videoSearchQuery('Bench Press (Barbell)')).toBe('Bench Press (Barbell) form');
    expect(youtubeSearchUrl('Bench Press (Barbell)')).toBe('https://www.youtube.com/results?search_query=Bench+Press+(Barbell)+form');
  });

  it('collapses whitespace and encodes everything else', () => {
    expect(youtubeSearchUrl('  Romanian   deadlift ')).toBe('https://www.youtube.com/results?search_query=Romanian+deadlift+form');
    expect(youtubeSearchUrl('Push-up & hold #2 / 50%')).toBe('https://www.youtube.com/results?search_query=Push-up+%26+hold+%232+%2F+50%25+form');
    expect(youtubeSearchUrl('Côté à côté')).toBe(`https://www.youtube.com/results?search_query=${encodeURIComponent('Côté à côté form').replace(/%20/g, '+')}`);
  });

  it('builds a link that passes the app’s own link check and is not a video', () => {
    const url = youtubeSearchUrl('Squat');
    expect(validateVideoUrl(url)).toEqual({ ok: true, url });
    expect(parseVideoLink(url)).toMatchObject({ kind: 'link' });
  });
});
