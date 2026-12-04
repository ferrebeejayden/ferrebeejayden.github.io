/** Web barcode scanning set-up: Forge's own copy of the zxing WebAssembly, detector choice, camera errors. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from 'barcode-detector/ponyfill';
import { afterEach, describe, expect, it } from 'vitest';

import { cameraErrorMessage, nativeDetectorWorks, prepareWebScanner, SCANNER_MESSAGES, zxingWasmUrl } from '@/features/nutrition/webScanner';

describe('self-hosted zxing WebAssembly', () => {
  it('public/ has the exact file the installed polyfill expects (re-copy it after upgrading barcode-detector)', () => {
    const file = join(__dirname, '..', 'public', 'vendor', `zxing-wasm-${ZXING_WASM_VERSION}`, 'zxing_reader.wasm');
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
    expect(sha).toBe(ZXING_WASM_SHA256);
  });

  it('URL respects the base path', () => {
    expect(zxingWasmUrl('3.1.8', 'zxing_reader.wasm', '/forge')).toBe('/forge/vendor/zxing-wasm-3.1.8/zxing_reader.wasm');
    expect(zxingWasmUrl('3.1.8', 'zxing_reader.wasm', '/forge/')).toBe('/forge/vendor/zxing-wasm-3.1.8/zxing_reader.wasm');
    expect(zxingWasmUrl('3.1.8', 'zxing_reader.wasm', '')).toBe('/vendor/zxing-wasm-3.1.8/zxing_reader.wasm');
  });
});

describe('detector choice', () => {
  const g = globalThis as { BarcodeDetector?: unknown };
  afterEach(() => {
    delete g.BarcodeDetector;
  });

  it('uses the built-in detector only when it reads packaging barcodes', async () => {
    expect(await nativeDetectorWorks({})).toBe(false);
    expect(await nativeDetectorWorks({ BarcodeDetector: { getSupportedFormats: async () => ['qr_code'] } })).toBe(false);
    expect(await nativeDetectorWorks({ BarcodeDetector: { getSupportedFormats: async () => ['qr_code', 'ean_13'] } })).toBe(true);
    expect(
      await nativeDetectorWorks({
        BarcodeDetector: {
          getSupportedFormats: async () => {
            throw new Error('x');
          },
        },
      }),
    ).toBe(false);
  });

  it('reports an unsupported browser, then a working built-in detector', async () => {
    // Node has WebAssembly but no createImageBitmap → nothing to scan with.
    expect(await prepareWebScanner()).toEqual({ status: 'unavailable', reason: 'unsupported', message: SCANNER_MESSAGES.unsupported });
    g.BarcodeDetector = { getSupportedFormats: async () => ['ean_13', 'upc_a'] };
    expect(await prepareWebScanner()).toEqual({ status: 'ready', engine: 'native' });
  });
});

it('camera errors get plain copy', () => {
  expect(cameraErrorMessage({ name: 'NotAllowedError' })).toMatch(/blocked/);
  expect(cameraErrorMessage({ name: 'NotFoundError' })).toBe('No camera was found on this device.');
  expect(cameraErrorMessage({ name: 'NotReadableError' })).toMatch(/in use/);
  expect(cameraErrorMessage(null)).toBe('The camera couldn’t start.');
});
