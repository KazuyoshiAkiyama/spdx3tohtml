// Writes the page on the kernel from today's page of the same document: the style, the notices and the license texts stay; the content security policy, the data and the app script change.
// usage: node scripts/kernel-page.mjs <page of dist/cli.js with --view table --edit off> <document.json> <output.html>
import vue from '@vitejs/plugin-vue';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { inputWarnings } from '../src/convert/input.ts';
import { CONTENT_SECURITY_POLICY } from '../src/html/page.ts';
import { escapeEmbeddedSource } from '../src/html/escape.ts';
import { encoding } from '../src/kernel/index.ts';
import { newInstance } from '../src/kernel/node.ts';

const [today, input, output] = process.argv.slice(2);
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const [{ output: [app] }] = await build({
  configFile: false, root: here('..'), logLevel: 'warn', plugins: [vue()], define: { 'process.env.NODE_ENV': '"production"' },
  build: { write: false, target: 'es2022', lib: { entry: here('../src/app/start.ts'), name: 'KernelPage', formats: ['iife'] }, rollupOptions: { output: { charset: 'ascii' } } },
});
const module = readFileSync(here('../dist/kernel.wasm'));

const reading = encoding(newInstance());
for await (const chunk of createReadStream(input, { highWaterMark: 1 << 20 })) reading.add(chunk);
const { image, report } = reading.end();
const { halves } = report;
for (const line of [...inputWarnings(report, 'the page', ''), ...(halves > 0 ? [`the input contained ${halves} ${halves === 1 ? 'half' : 'halves'} of a character, replaced with U+FFFD`] : [])]) console.error(`Warning: ${line}`);
const embedded = (id, bytes) => `<script type="text/plain" id="${id}" data-length="${bytes.length}">${gzipSync(bytes, { level: 9 }).toString('base64')}</script>\n`;

const html = readFileSync(today, 'latin1');
const data = html.search(/<script type="application\/octet-stream" class="jsonld-part"|<script type="application\/json"[^>]*data-version=/);
const head = html.slice(0, data), tail = html.slice(html.indexOf('<script type="application/json" id="license-notices">'), html.indexOf('<script id="app-script">'));
const unread = /id="(column-config|vex-statements)"/.exec(tail);
if (unread) throw new Error(`The page has ${unread[1]}, which the page on the kernel does not read yet`);
const policy = CONTENT_SECURITY_POLICY.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'wasm-unsafe-eval'").replace(' worker-src blob:;', '');
writeFileSync(output, Buffer.from([
  head.replace(CONTENT_SECURITY_POLICY, policy), embedded('kernel', module), embedded('image', image), tail,
  `<script id="app-script">${escapeEmbeddedSource(app.code)}</script>\n</body>\n</html>\n`,
].join(''), 'latin1'));
console.log(JSON.stringify({ app: app.code.length, module: module.length, embeddedModule: embedded('kernel', module).length }));
