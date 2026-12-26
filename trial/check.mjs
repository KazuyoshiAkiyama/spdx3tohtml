// Compares the kernel with today's code, on whole results. HALF and REFUSED are the differences by decision, and all else must be equal.
// --break changes one name in the document of the kernel, which must then differ.
// usage: node check.mjs [--break] [--part 2/3] <document.json>...   (without a path: the fixtures and documents.mjs)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { graphOf, indentedPieces, parseDocument } from '../src/model/document.ts';
import { tableIndexOf } from '../src/model/table-index.ts';
import { compareViews } from './check-view.mjs';
import { DOCUMENTS, LONG_LISTS, NESTED, REFUSED } from './documents.mjs';
import * as node from './kernel-node.mjs';
import { fromBase64 } from './kernel.ts';

const { values: { break: broken, part }, positionals: paths } = parseArgs({ allowPositionals: true, options: { break: { type: 'boolean', default: false }, part: { type: 'string', default: '1/1' } } });
const [first, parts] = part.split('/').map(Number);
let checks = 0, failures = 0;

function same(what, left, right) {
  checks++;
  const [a, b] = [left, right].map((value) => (ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : JSON.stringify(value)));
  if (typeof a === 'string' ? a === b : a.equals(b)) return;
  failures++;
  if (failures < 40) console.log(`DIFFERENT ${what}\n   today ${String(left).slice(0, 200)}\n   side  ${String(right).slice(0, 200)}`);
}
const hashOf = (pieces) => { const hash = createHash('sha256'); for (const piece of pieces) hash.update(piece); return hash.digest('hex'); };

// Texts that share up to 22,000 bytes. A sort that calls itself for each of these steps has no stack left.
async function checkSharedTexts() {
  const count = 2800, name = (i) => `${'a'.repeat(8 * i)}1`;
  const side = await node.openText(JSON.stringify({ '@graph': Array.from({ length: count }, (_, i) => ({ type: 'software_File', spdxId: name(count - 1 - i) })) }));
  side.view({ tab: 'files', sort: { column: 'id', descending: false } });
  same('order of texts that share many bytes', Uint32Array.from({ length: count }, (_, i) => count - 1 - i), side.shown());
}

// Base64 of every length that ends a block of 16 characters in its own way, and of each byte.
async function checkBase64() {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 167) ^ (i >> 3));
  for (let length = 0; length <= 64; length++) for (const part of [bytes.subarray(0, length), bytes.subarray(length)]) {
    const text = Buffer.from(part).toString('base64');
    same(`base64 of ${part.length} bytes`, part.slice(), new Uint8Array(await new Response(fromBase64(node.instance(), text)).arrayBuffer()));
  }
}

// Cells that JS gives again take the place of the ones before, also in a column that was read.
async function checkGivenAgain() {
  const side = await node.openText(DOCUMENTS['order of X and Y']), column = 'vulnerabilities', tab = 'packages';
  for (const value of ['zzz', 'aaa']) {
    side.give([{ tab, column, element: 0, items: [{ shown: value, value }] }]);
    same(`filter of the given text ${value}`, ['aaa', 'zzz'].map((text) => Number(text === value)), ['aaa', 'zzz'].map((contains) => side.view({ tab, sort: { column, descending: false }, filters: [{ column, contains, values: null }] }).shown));
    same(`filter values of the given text ${value}`, [value, ''], side.facets(column).map((facet) => facet.value));
  }
}

async function checkRefused(name, [text, reason]) {
  parseDocument(text); // Today's code reads it.
  const said = await node.openText(text).then(() => 'read', (error) => error.message);
  same(`${name}: refused by the kernel`, reason, said.includes(reason) ? reason : said);
}

// Half of a character of two in UTF-16. By decision the kernel reads U+FFFD and counts them, and today's code keeps them, so it gets U+FFFD here.
const HALF = /\\ud[89ab]..(?!\\ud[c-f])|(?<!\\ud[89ab]..)\\ud[c-f]../gi;

async function check(name, text) {
  let document, inexactNumbers = 0;
  try { document = parseDocument(text.replace(HALF, '\ufffd'), { onInexactNumber: () => inexactNumbers++ }); } catch (error) { console.log(`${name}: today refuses it (${error.message})`); return; }
  const before = failures, isLarge = graphOf(document).length > 20_000;
  let kernelText = text;
  if (broken) {
    const changed = parseDocument(text), element = graphOf(changed)[graphOf(changed).length >> 1];
    element.name = `${element.name}x`;
    kernelText = [...indentedPieces(changed)].join('');
  }
  const side = await node.openText(kernelText);
  same(`${name}: warnings`, { replaced: false, halves: text.match(HALF)?.length ?? 0, inexactNumbers }, side.report);
  await compareViews(name, document, side, same, isLarge);
  const { counts, document: at } = tableIndexOf(document);
  same(`${name}: counts and document`, [counts, at], [side.facts().counts, side.facts().document]);
  same(`${name}: export`, hashOf(indentedPieces(document)), hashOf(side.exportPieces()));
  const pieces = [];
  for (const piece of side.exportPieces(1 << 10)) { pieces.push(piece); if (pieces.length === 2) side.instance.exports.input(8 << 20); }
  same(`${name}: small pieces of the export, kept while the memory grows`, hashOf(side.exportPieces()), hashOf(pieces));
  if (failures === before && paths.length > 0) console.log(`${name}: equal`);
}

const read = (path) => readFileSync(path, 'utf8').replace(/^\ufeff/, '');
const fixtures = () => globSync('../fixtures/**/*.{json,jsonld}', { cwd: import.meta.dirname }).filter((path) => !path.includes('/agl/') && !path.includes('manifest.json')).sort();
const viewsOf = (name, text) => async () => compareViews(name, parseDocument(text), await node.openText(text), same, true);
const jobs = paths.length > 0 ? paths.map((path) => () => check(basename(path), read(path))) : [
  ...Object.entries(DOCUMENTS).map((entry) => () => check(...entry)),
  ...Object.entries(REFUSED).map((entry) => () => checkRefused(...entry)),
  ...Object.entries({ ...NESTED, ...LONG_LISTS }).map((entry) => viewsOf(...entry)),
  checkBase64, checkSharedTexts, checkGivenAgain,
  ...fixtures().map((path) => () => check(path.replace('../fixtures/', ''), read(`${import.meta.dirname}/${path}`))),
];
for (const [i, job] of jobs.entries()) if (i % parts === first - 1) await job();
if (paths.length === 0 && first === 1) {
  const { status, stdout } = spawnSync('npx', ['tsc', '--noEmit', '-p', import.meta.dirname], { encoding: 'utf8' });
  same('errors of the type check', [0, ''], [status, stdout]);
}
same('paths of this machine in the module', [], [homedir(), import.meta.dirname].filter((path) => readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)).includes(path)));
console.log(`${checks} comparisons, ${failures} differences`);
process.exitCode = failures > 0 ? 1 : 0;
