// The script of a trial page. Its side reads the document of the page, and `trial.run` times one operation.
import { documentIndex } from '../src/model/index.ts';
import { tableIndexOf } from '../src/model/table-index.ts';
import { openDocument, readWholeDocument } from '../src/app/open.ts';
import { takePartsFromDocument } from '../src/parts/index.ts';
import { readImage } from './format.mjs';
import * as kernel from './kernel.ts';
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

function inflating(name, { lap }) {
  const script = document.getElementById(name), compressed = Uint8Array.fromBase64(script.textContent);
  script.remove();
  lap('base64');
  return new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
}

async function inflated(name, watch) {
  const bytes = new Uint8Array(await new Response(inflating(name, watch)).arrayBuffer());
  watch.lap('inflate');
  return bytes;
}

const moduleBytes = () => Uint8Array.fromBase64(document.getElementById('kernel').textContent);

async function openKernel(wasm, stream, { lap }) {
  const compiled = await WebAssembly.compile(wasm);
  lap('compile');
  const instance = await WebAssembly.instantiate(compiled);
  lap('instantiate');
  return kernel.open(instance, stream, { lap });
}

const SIDES = {
  async today(watch) {
    const found = takePartsFromDocument(document, 'main', document.querySelector('script[data-version]').id);
    // The rule of src/app/main.ts, only recorded: data-form of the trial page decides.
    watch.laps.opensWhole = found.jsonCharacters * 3 <= performance.memory.jsHeapSizeLimit ? 1 : 0;
    if (document.body.dataset.form === 'stored') {
      const stored = await openDocument(found, 256_000_000 / 3, () => {});
      watch.lap('stored');
      return { stored, n: stored.columns.partOf.length };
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
  // The twin with its strings in workers, as the page of today has a pool for a stored document.
  async pool(watch) {
    const side = await SIDES.twin(watch);
    const source = URL.createObjectURL(new Blob([document.getElementById('app').textContent]));
    const workers = Array.from({ length: Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1)) }, () => new Worker(source));
    const strings = side.strings(), lengths = strings.map(([, start]) => start.length - 1);
    strings.forEach(([bytes, start], kind) => {
      let from = 0;
      workers.forEach((worker, i) => {
        const end = i === workers.length - 1 ? start.length - 1 : Math.max(from, start.findIndex((at) => at >= (bytes.length * (i + 1)) / workers.length));
        const slice = { bytes: bytes.slice(start[from], start[end]), start: start.slice(from, end + 1).map((at) => at - start[from]) };
        worker.postMessage({ kind, from, slice }, [slice.bytes.buffer, slice.start.buffer]);
        from = end;
      });
    });
    watch.lap('hand over');
    return {
      n: side.n,
      // For a needle with / or #, the page lowers the tails itself.
      async search(needle) {
        const scanned = lengths.map((length) => new Uint8Array(length));
        await Promise.all(workers.map((worker) => new Promise((done, fail) => {
          worker.onerror = fail;
          worker.onmessage = ({ data }) => { data.forEach(({ from, hits }, kind) => scanned[kind].set(hits, from)); done(); };
          worker.postMessage({ scan: needle });
        })));
        return side.search(needle, { texts: scanned[0], tails: scanned[1] });
      },
    };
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
    return openKernel(wasm, inflating('packed', watch), watch);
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
  dependencies: (side) => side.dependencies(trial.packages).flatMap((found) => Array.from(found)),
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
  const slices = [];
  onmessage = async ({ data }) => {
    if (data.slice !== undefined) { slices[data.kind] = data; return; }
    if (data.scan !== undefined) {
      const found = slices.map((slice) => {
        const { start, bytes } = slice.slice, hits = new Uint8Array(start.length - 1);
        twin.scan((slice.lower ??= twin.lowerCase(bytes)), start, data.scan, hits);
        return { from: slice.from, hits };
      });
      return postMessage(found, found.map(({ hits }) => hits.buffer));
    }
    if (data.wasm === undefined) return postMessage(side.searchFiles(data.needle));
    side = await openKernel(data.wasm, new Blob([data.packed]).stream(), stopwatch());
    postMessage({ n: side.n });
  };
}
