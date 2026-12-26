import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from './html/page.ts';
import type { LicenseTexts } from './model/license-texts.ts';

// The module to run, and as the page contains it.
export interface KernelAsset {
  module: WebAssembly.Module;
  packed: string;
}

export type Assets = { css: string; js: string; graph: string; validator: string; notices: string; defaultConfig: string; licenseTexts: () => LicenseTexts; kernel: () => KernelAsset };

export function kernelAsset(path: string): KernelAsset {
  const packed = readFileSync(path);
  return { module: new WebAssembly.Module(gunzipSync(packed)), packed: packed.toString('base64') };
}

export function loadAssets(folder: string): Assets {
  let kernel: KernelAsset | undefined;
  return {
    css: readFileSync(join(folder, 'app.css'), 'utf8'),
    js: readFileSync(join(folder, 'app.js'), 'utf8'),
    graph: readFileSync(join(folder, GRAPH_SCRIPT.file), 'utf8'),
    validator: readFileSync(join(folder, VALIDATOR_SCRIPT.file), 'utf8'),
    notices: readFileSync(join(folder, 'notices.json'), 'utf8'),
    defaultConfig: readFileSync(join(folder, 'default-columns.yaml'), 'utf8'),
    licenseTexts: () => JSON.parse(brotliDecompressSync(readFileSync(join(folder, 'license-texts.json.br'))).toString()),
    kernel: () => (kernel ??= kernelAsset(join(folder, 'kernel.wasm.gz'))),
  };
}
