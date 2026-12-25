// Writes dist/trial/pages/<name>-<form>.html: the form of today, the packed image, and the raw image.
// The elements are the ones of the page, one in each line.
// KERNEL names another module than dist/trial/kernel.wasm.
// usage: node build-pages.mjs <name> <page of today.html> <elements.jsonl> [stored]
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { bundle } from '../scripts/bundle.ts';
import * as kernel from './kernel.mjs';
import { instance } from './kernel-node.mjs';
import { pack } from './pack.mjs';
import { writeImage } from './format.mjs';

const [name, page, elements, form = 'whole'] = process.argv.slice(2);
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const out = here('../dist/trial/pages/');
mkdirSync(out, { recursive: true });

const workerSource = readFileSync(here('../dist/part-worker.js'), 'utf8');
mkdirSync(here('../dist/trial'), { recursive: true });
writeFileSync(here('../dist/trial/part-worker-source.mjs'), `export default ${JSON.stringify(workerSource)};\n`);
const app = bundle({ entryPoints: [here('page.mjs')], bundle: true, format: 'iife', minify: process.env.PLAIN === undefined, write: false, target: 'es2022', alias: { 'virtual:part-worker': here('../dist/trial/part-worker-source.mjs') }, logLevel: 'error' }).outputFiles[0].text;
const wasm = readFileSync(process.env.KERNEL ?? here('../dist/trial/kernel.wasm')).toString('base64');
const pageOf = (data) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Trial</title><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:"></head><body data-form="${form}">
<script type="application/octet-stream" id="kernel">${wasm}</script>
${data}
<script id="app">${app.replaceAll('</script', '<\\/script')}</script></body></html>`;
const put = (kind, data) => { const html = pageOf(data); writeFileSync(`${out}${name}-${kind}.html`, html); console.log(name, kind, Buffer.byteLength(html), 'data', data.length); };

const html = readFileSync(page, 'latin1');
const scripts = html.match(/<script type="application\/(?:octet-stream" class="jsonld-part"[^>]*data-doc="main"|json"[^>]*data-version=)[^>]*>[^<]*<\/script>/g);
writeFileSync(`${out}${name}-today.html`, Buffer.from(pageOf(scripts.join('\n')), 'latin1'));
console.log(name, 'today', 'data', scripts.join('\n').length);

// A line of the file holds one element, and a comma may stand behind the last one for the reader of the kernel.
const [before, after] = scripts.at(-1).replace(/^<[^>]*>|<\/script>$/g, '').split('"@graph":[]');
const encoding = kernel.encoding(instance());
encoding.add(Buffer.from(`${before}"@graph":[`, 'latin1'));
for await (const chunk of createReadStream(elements, { highWaterMark: 1 << 20 })) encoding.add(chunk.map((byte) => (byte === 10 ? 44 : byte)));
encoding.add(Buffer.from(`]${after}`, 'latin1'));
const image = encoding.end();
const script = (id, bytes) => `<script type="application/octet-stream" id="${id}">${gzipSync(bytes, { level: 9 }).toString('base64')}</script>`;
const raw = writeImage(image);
console.log(name, 'image', raw.length);
if (form === 'whole') put('raw', script('image', raw));
put('packed', script('packed', pack(image)));
