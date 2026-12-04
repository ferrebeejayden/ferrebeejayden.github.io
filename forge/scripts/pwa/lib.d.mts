// Types for lib.mjs (used by tests/pwaBuild.test.ts).
export const THEME: { background: string; theme: string; accent: string };
export function normalizeBase(input: string | null | undefined): string;
export function scopeOf(base: string): string;
export function webManifest(base: string, opts?: { buildId?: string }): Record<string, any>;
export const ROUTE_PARAM: string;
export function shellBootScript(base: string): string;
export function redirect404Script(base: string): string;
export function deepLinkTarget(base: string, href: string): { redirect: string; restored: string } | null;
export function notFoundPage(base: string): string;
export function withRedirect404(html: string, base: string): string;
export function contentSecurityPolicy(base: string, opts?: { supabaseUrl?: string | null }): string;
export function headTags(base: string, splash: { media: string; href: string }[], opts?: { buildId?: string; supabaseUrl?: string | null }): string;
export function injectHead(html: string, tags: string): string;
export function sha256(buf: Uint8Array | string): string;
export function shouldPrecache(rel: string): boolean;
export function precacheEntries(files: { rel: string; data: Uint8Array }[]): [string, string, number][];
export function encodePath(rel: string): string;
export function buildIdFrom(opts?: { sha?: string; date?: Date }): string;
