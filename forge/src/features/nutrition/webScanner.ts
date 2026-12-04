/**
 * Barcode scanning in the browser.
 *
 * expo-camera's web scanner uses the browser's own BarcodeDetector where it exists (Chrome
 * on Android and macOS) and otherwise the zxing-wasm `barcode-detector` polyfill (iOS
 * Safari, Firefox, Chrome on Windows/Linux). That polyfill is a separate lazy chunk
 * (~47 KB, ~15 KB gzipped) plus a ~0.95 MB WebAssembly file (~0.4 MB gzipped), loaded only
 * when a scan starts on a browser without a usable built-in detector.
 *
 * By default the polyfill downloads its WebAssembly from a third-party CDN. Forge serves its
 * own copy from `public/vendor/zxing-wasm-<version>/` instead, so scanning doesn't depend on
 * another site and works offline once the app's files are cached.
 *
 * Everything here must run before the camera view starts scanning, because the polyfill
 * begins loading its module as soon as a detector is created.
 */
export type WebScanner = { status: 'ready'; engine: 'native' | 'zxing' } | { status: 'unavailable'; reason: 'unsupported' | 'offline' | 'failed'; message: string };

/** The formats Forge scans (food packaging). */
export const WEB_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

const BASE = process.env.EXPO_BASE_URL ?? '';

/** Where Forge serves the polyfill's WebAssembly (copied from node_modules into public/). */
export const zxingWasmUrl = (version: string, file: string, base = BASE) => `${base.replace(/\/$/, '')}/vendor/zxing-wasm-${version}/${file}`;

interface DetectorClass {
  getSupportedFormats?: () => Promise<string[]>;
}

/** Whether the browser's own detector reads at least one packaging format. */
export async function nativeDetectorWorks(g: { BarcodeDetector?: DetectorClass } = globalThis as never): Promise<boolean> {
  const BD = g.BarcodeDetector;
  if (!BD || typeof BD.getSupportedFormats !== 'function') return false;
  try {
    const formats = await BD.getSupportedFormats();
    return WEB_FORMATS.some((f) => formats.includes(f));
  } catch {
    return false;
  }
}

export const SCANNER_MESSAGES = {
  unsupported: 'This browser can’t read barcodes from the camera. Type the number under the bars instead.',
  offline: 'The barcode scanner needs a one-time download (about 0.4 MB) and you’re offline. Type the number under the bars, or try again when you’re online.',
  failed: 'The barcode scanner couldn’t load. Type the number under the bars, or try again.',
} as const;

const unavailable = (reason: keyof typeof SCANNER_MESSAGES): WebScanner => ({ status: 'unavailable', reason, message: SCANNER_MESSAGES[reason] });

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function load(timeoutMs: number): Promise<WebScanner> {
  if (await nativeDetectorWorks()) return { status: 'ready', engine: 'native' };
  if (typeof WebAssembly === 'undefined' || typeof createImageBitmap === 'undefined') return unavailable('unsupported');
  let mod: typeof import('barcode-detector') | null = null;
  try {
    mod = await import('barcode-detector');
    // A built-in detector that can't read EAN/UPC (e.g. Android without the needed services)
    // is replaced, because expo-camera uses whatever globalThis.BarcodeDetector is.
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = mod.BarcodeDetector;
    const version = mod.ZXING_WASM_VERSION;
    await withTimeout(
      mod.prepareZXingModule({
        overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? zxingWasmUrl(version, path) : prefix + path) },
        fireImmediately: true,
      }),
      timeoutMs,
    );
    return { status: 'ready', engine: 'zxing' };
  } catch {
    try {
      mod?.purgeZXingModule();
    } catch {
      // Nothing cached yet.
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return unavailable(offline ? 'offline' : 'failed');
  }
}

let pending: Promise<WebScanner> | null = null;

/** Gets the web barcode reader ready (call on the web only). Failures can be retried. Never throws. */
export function prepareWebScanner(timeoutMs = 20_000): Promise<WebScanner> {
  if (!pending) {
    pending = load(timeoutMs).then((r) => {
      if (r.status !== 'ready') pending = null;
      return r;
    });
  }
  return pending;
}

/** Whether this browser can open a camera at all (needs HTTPS and getUserMedia). */
export function webCameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
}

/** Copy for camera start-up errors on the web (DOMException names from getUserMedia). */
export function cameraErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access is blocked for this site. Allow it in your browser’s site settings, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is in use by another app or tab. Close it and try again.';
  return 'The camera couldn’t start.';
}
