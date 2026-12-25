// The script of a trial page. Its side reads the document of the page, and `trial.run` times one operation.
import { documentIndex } from '../src/model/index.ts';
import { tableIndexOf } from '../src/model/table-index.ts';
import { openDocument, readWholeDocument } from '../src/app/open.ts';
import { takePartsFromDocument } from '../src/parts/index.ts';
import { readImage } from './format.mjs';
import * as kernel from './kernel.mjs';
import { unpack } from './pack.mjs';
import * as today from './today.mjs';
import * as twin from './twin.mjs';
import { wholeExport } from './whole-export.mjs';

const inPage = typeof document !== 'undefined';

function stopwatch() {
  const laps = {};
  let last = performance.now();
  return { laps, lap(name) { const now = performance.now(); laps[name] = now - last; last = now; } };
}

async function inflated(name, { lap }) {
  const script = document.getElementById(name), compressed = Uint8Array.fromBase64(script.textContent);
  script.remove();
  lap('base64');
  const bytes = new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  lap('inflate');
  return bytes;
}

const moduleBytes = () => Uint8Array.fromBase64(document.getElementById('kernel').textContent);

async function openKernel(wasm, packed, { lap }) {
  const compiled = await WebAssembly.compile(wasm);
  lap('compile');
  const instance = await WebAssembly.instantiate(compiled);
  lap('instantiate');
  return kernel.open(instance, packed, lap);
}

const SIDES = {
  async today(watch) {
    const found = takePartsFromDocument(document, 'main', document.querySelector('script[data-version]').id);
    // The page of today opens a document whole when 3 bytes for each character of JSON fit the limit of the heap. The builder has said how.
    watch.laps.opensWhole = found.jsonCharacters * 3 <= performance.memory.jsHeapSizeLimit ? 1 : 0;
    if (document.body.dataset.form === 'stored') {
      const stored = await openDocument(found, 256_000_000 / 3, () => {});
      watch.lap('stored');
      return { n: stored.columns.partOf.length };
    }
    const whole = await readWholeDocument(found, () => {});
    watch.lap('parts');
    documentIndex(whole);
    tableIndexOf(whole);
    watch.lap('index');
    return today.open(whole);
  },
  async twin(watch) {
    const packed = await inflated('packed', watch), image = unpack(packed);
    watch.lap('unpack');
    const side = twin.open(image);
    watch.lap('index');
    return side;
  },
  async raw(watch) {
    const bytes = await inflated('image', watch), image = readImage(bytes.buffer, 0);
    watch.lap('unpack');
    const side = twin.open(image);
    watch.lap('index');
    return side;
  },
  async kernel(watch) {
    const wasm = moduleBytes();
    watch.lap('module');
    return openKernel(wasm, await inflated('packed', watch), watch);
  },
  async worker(watch) {
    const source = URL.createObjectURL(new Blob([document.getElementById('app').textContent]));
    const worker = new Worker(source), wasm = moduleBytes(), answer = () => new Promise((done, fail) => { worker.onmessage = ({ data }) => done(data); worker.onerror = fail; });
    watch.lap('module');
    const packed = await inflated('packed', watch);
    const opened = answer();
    worker.postMessage({ wasm, packed }, [wasm.buffer, packed.buffer]);
    const { n } = await opened;
    watch.lap('in the worker');
    return { n, searchFiles: async (needle) => { const found = answer(); worker.postMessage({ needle }); return found; } };
  },
};

function digest(words) {
  let sum = 0x811c9dc5;
  for (const word of words) sum = Math.imul(sum ^ word, 0x01000193);
  return sum >>> 0;
}

function spread(n, count) {
  return Array.from({ length: Math.min(n, count) }, (_, i) => Math.floor((i * n) / Math.min(n, count)));
}

const OPERATIONS = {
  files: (side, needle) => side.searchFiles(needle),
  all: (side, needle) => side.search(needle),
  counts: (side) => side.packageCounts(),
  dependencies: (side) => trial.packages.flatMap((p) => Array.from(side.dependencies(p))),
  scope: (side) => trial.packages.slice(0, 20).map((p) => side.scope(p).length),
  neighbors: (side) => spread(side.n, 500).flatMap((p) => { const { nodes, edges } = side.neighbors(p); return [nodes.length, edges.length]; }),
  users: (side) => spread(side.n, 500).map((p) => side.licenseUsers(p)),
  // The side of today has no root of its own: its pieces are the whole file.
  export: (side) => { const blobs = []; for (const piece of side.root === undefined ? side.exportPieces() : wholeExport(side)) blobs.push(new Blob([piece])); return new Blob(blobs); },
};

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

if (inPage) {
  globalThis.trial = {
    async open(name) {
      const start = performance.now(), watch = stopwatch();
      const side = await SIDES[name](watch);
      const end = performance.now();
      trial.side = side;
      return { ms: end - start, sinceNavigation: end, laps: watch.laps, n: side.n };
    },
    async run(name, argument) {
      const start = performance.now();
      const result = await OPERATIONS[name](trial.side, argument);
      const ms = performance.now() - start;
      if (name === 'counts') {
        const rows = Array.from({ length: result.length / 3 }, (_, i) => result.subarray(i * 3, i * 3 + 3));
        trial.packages = rows.sort((a, b) => b[1] + b[2] - a[1] - a[2] || a[0] - b[0]).map(([p]) => p);
      }
      if (name === 'export') return { ms, size: result.size, digest: hex(await crypto.subtle.digest('SHA-256', await result.arrayBuffer())) };
      return { ms, size: result.length, digest: digest(result) };
    },
    facts: () => ({ crossed: trial.side.crossed, wasm: trial.side.instance?.exports.memory.buffer.byteLength ?? 0 }),
  };
} else {
  let side;
  onmessage = async ({ data }) => {
    if (data.wasm === undefined) return postMessage(side.searchFiles(data.needle));
    side = await openKernel(data.wasm, data.packed, stopwatch());
    postMessage({ n: side.n });
  };
}
