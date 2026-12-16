/**
 * Error boundary and crash report (AW-1). The boundary's state changes are checked directly
 * (there is no component renderer in these tests); the report must carry no personal data.
 */
import { describe, expect, it, vi } from 'vitest';

// The fallback's look isn't under test; keep the native UI kit out of the node test run.
vi.mock('@/ui/primitives', () => ({}));
vi.mock('@/ui/theme', () => ({ useTheme: () => ({}) }));

import { crashReportText, crashSummary } from '@/features/app/crashReport';
import { ErrorBoundary, toError } from '@/ui/ErrorBoundary';

describe('ErrorBoundary', () => {
  it('turns anything thrown into an Error and clears it when the reset key changes', () => {
    expect(toError(new TypeError('x'))).toBeInstanceOf(TypeError);
    expect(toError('boom').message).toBe('boom');
    expect(toError({ a: 1 }).message).toBe('{"a":1}');
    expect(toError(undefined).message).toBe('undefined');
    expect(ErrorBoundary.getDerivedStateFromError('bad')).toEqual({ error: new Error('bad') });
    const shown = { error: new Error('x'), key: 1 };
    expect(ErrorBoundary.getDerivedStateFromProps({ children: null, resetKey: 1 }, shown)).toBeNull();
    expect(ErrorBoundary.getDerivedStateFromProps({ children: null, resetKey: 2 }, shown)).toEqual({ error: null, key: 2 });
  });
});

describe('crash report', () => {
  const e = new Error('Cannot read properties of undefined (reading \u0007"kcal") for sam@example.com row 1b4e28ba-2fa1-11d2-883f-0016d3cca427');
  e.stack = `Error: ${e.message}\n    at Today (index.js:1:200)\n    at render (index.js:2:10)`;

  it('masks emails, record ids and control characters and keeps the stack short', () => {
    const s = crashSummary(e);
    expect(s).not.toContain('sam@example.com');
    expect(s).toContain('[email]');
    expect(s).not.toContain('1b4e28ba');
    expect(s).toContain('[id]');
    expect(s).not.toContain('\u0007');
    expect(s.split('\n')).toEqual([expect.stringMatching(/^Error: Cannot read/), '    at Today (index.js:1:200)', '    at render (index.js:2:10)']);
    const long = new Error('x'.repeat(1000));
    long.stack = '';
    expect(crashSummary(long).length).toBe(300);
  });

  it('builds a report with the device details given and nothing else', () => {
    const r = crashReportText(e, ['Forge 1.6.0, build abc']);
    expect(r.title).toBe('Forge: the app showed “Something went wrong”');
    expect(r.body).toContain('- Forge 1.6.0, build abc');
    expect(r.body).toContain('at Today (index.js:1:200)');
    expect(r.body).not.toContain('sam@example.com');
  });
});
