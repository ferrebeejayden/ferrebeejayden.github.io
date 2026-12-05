import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { githubIssueUrl, reportBody, reportTitle } from '@/core/app/feedback';
import { checksFor, DEVICE_CHECKS, resultsMarkdown } from '@/data/deviceChecks';

const DOC = readFileSync(join(__dirname, '..', 'docs', '11-DEVICE-TESTING.md'), 'utf8');

describe('device checklist', () => {
  it('has unique ids and covers every area of the Phase 8 brief', () => {
    expect(new Set(DEVICE_CHECKS.map((c) => c.id)).size).toBe(DEVICE_CHECKS.length);
    const text = DEVICE_CHECKS.map((c) => `${c.title} ${c.how.join(' ')} ${c.expect}`).join(' ').toLowerCase();
    for (const topic of ['safari', 'onboarding', 'gym', 'routine', 'custom equipment', 'seat height', 'warm-up', 'rest timer', 'lock', 'another app', 'close', 'repeat', 'history', 'food', 'water', 'sleep', 'steps', 'body weight', 'airplane mode', 'backup', 'restore'])
      expect(text, topic).toContain(topic);
  });

  it('shows only the matching install check on a phone', () => {
    expect(checksFor('ios').map((c) => c.id)).toContain('install-ios');
    expect(checksFor('ios').map((c) => c.id)).not.toContain('install-android');
    expect(checksFor('android').map((c) => c.id)).not.toContain('install-ios');
    expect(checksFor('desktop').length).toBe(DEVICE_CHECKS.length);
  });

  it('the printable checklist (docs/11-DEVICE-TESTING.md) lists every check', () => {
    for (const c of DEVICE_CHECKS) expect(DOC, c.title).toContain(c.title);
  });

  it('summarises results with notes and device details', () => {
    const checks = checksFor('ios');
    const md = resultsMarkdown(checks, { 'install-ios': { status: 'pass', at: 1 }, 'rest-timer': { status: 'fail', note: 'no sound\nwhen locked', at: 2 } }, ['Forge 1.1.0, build x']);
    expect(md).toContain(`2 of ${checks.length} checked, 1 with a problem.`);
    expect(md).toContain('- **Install from Safari**: PASS');
    expect(md).toContain('- **Rest timer**: PROBLEM (no sound when locked)');
    expect(md).toContain('- **Onboarding**: not tested');
    expect(md).toContain('- Forge 1.1.0, build x');
  });
});

describe('problem reports', () => {
  it('builds a title, a body with the device details, and a GitHub link that fits in a URL', () => {
    const r = { what: 'Timer froze after unlocking the phone\nsecond line', expected: 'It keeps counting', steps: '', where: 'Workout' };
    expect(reportTitle(r)).toBe('Forge: Timer froze after unlocking the phone');
    expect(reportTitle({ what: 'x'.repeat(100) }).length).toBeLessThanOrEqual(7 + 70);
    const body = reportBody(r, ['Forge 1.1.0, build b']);
    expect(body).toContain('### What happened\n\nTimer froze');
    expect(body).toContain('### What I expected');
    expect(body).not.toContain('Steps to make it happen again'); // empty sections are left out
    expect(body).toContain('- Forge 1.1.0, build b');
    const url = githubIssueUrl(reportTitle(r), body);
    expect(url.startsWith('https://github.com/ferrebeejayden/ferrebeejayden.github.io/issues/new?title=Forge%3A%20Timer')).toBe(true);
    expect(decodeURIComponent(url.split('&body=')[1])).toBe(body);
    expect(githubIssueUrl('t', 'y'.repeat(20_000)).length).toBeLessThan(8000);
  });
});
