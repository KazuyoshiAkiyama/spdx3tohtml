// Compares the twin and the kernel with today's code, on whole results.
// --break changes one value of the image, and every side must then differ.
// usage: node check.mjs [--break] [--part 2/3] <document.json>...   (without a path: the fixtures and documents.mjs)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { graphOf, indentedPieces, parseDocument } from '../src/model/document.ts';
import { DOCUMENTS, EDGE_NEEDLES, LONG_LISTS, NEEDLES, NESTED } from './documents.mjs';
import { encoder } from './encode.mjs';
import { cell, ID, NONE, readImage } from './format.mjs';
import * as kernel from './kernel-node.mjs';
import { pack, unpack } from './pack.mjs';
import * as schema from './schema.mjs';
import { compareViews } from './check-view.mjs';
import { COLUMNS } from './rows.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import * as today from './today.mjs';
import * as twin from './twin.mjs';
import { wholeExport } from './whole-export.mjs';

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
const openText = (text) => kernel.openPacked(pack(kernel.encode(new TextEncoder().encode(text))));
const hashOf = (pieces) => { const hash = createHash('sha256'); for (const piece of pieces) hash.update(piece); return hash.digest('hex'); };
const neighborText = ({ center, nodes, edges, hidden }) => JSON.stringify([center, nodes.map(({ index, side }) => [index, side]), edges.map(({ index, source, target, label }) => [index ?? null, source, target, label]), hidden]);

function linksText(index, name) {
  const hash = createHash('sha256');
  const { start, target, code } = index;
  const names = [];
  for (let p = 0; p + 1 < start.length; p++) for (let edge = start[p]; edge < start[p + 1]; edge++) names.push(`${p} ${code[edge]} ${name(target[edge])}`);
  return hash.update(names.join('\n')).digest('hex');
}
function incomingText(starts, items, codes, name) {
  const lists = [];
  for (let t = 0; t + 1 < starts.length; t++) if (starts[t] < starts[t + 1]) lists.push(`${name(t)}: ${Array.from({ length: starts[t + 1] - starts[t] }, (_, i) => `${items[starts[t] + i]}/${codes[starts[t] + i]}`)}`);
  return createHash('sha256').update(lists.sort().join('\n')).digest('hex');
}

function compare(name, old, side, document) {
  const o = old.index(), s = side.index();
  const strangers = Array.from(s.owner.keys()).filter((id) => s.owner[id] === NONE), names = side.textsOf(strangers.map((id) => cell(ID, id)));
  const nameOf = new Map(strangers.map((id, i) => [id, names[i]])), idName = (id) => nameOf.get(id) ?? s.owner[id];
  same(`${name}: number of elements, counts, document`, [old.n, old.counts, old.document], [side.n, side.counts, side.document]);
  same(`${name}: links`, linksText(o, old.targetName), linksText(s, idName));
  same(`${name}: incoming links`, incomingText(o.incomingStart, o.incoming, o.incomingCode, old.targetName), incomingText(s.intoStart, s.into, s.intoCode, idName));
  for (const list of ['contentStart', 'contentItems', 'ownerStart', 'ownerItems']) same(`${name}: ${list}`, o[list], s[list]);
  same(`${name}: export`, hashOf(indentedPieces(document)), hashOf(wholeExport(side)));
  for (const needle of NEEDLES.map((text) => text.trim().toLowerCase())) {
    same(`${name}: search ${needle}`, old.search(needle), side.search(needle));
    same(`${name}: search of Files ${needle}`, old.searchFiles(needle), side.searchFiles(needle));
  }
  same(`${name}: files and dependencies of the packages`, old.packageCounts(), side.packageCounts());
  const all = Array.from({ length: old.n }, (_, p) => p);
  same(`${name}: dependencies`, old.dependencies(all).map((list) => list.join()), side.dependencies(all).map((list) => list.join()));
  const step = old.n > 200 && !paths.length ? 7 : 1;
  for (let p = 0; p < old.n; p += step) {
    const isPackage = old.tabOf(p) === 0;
    if (old.n > 20_000 && !isPackage && p % 97 > 0 && old.tabOf(p) !== 3) continue;
    same(`${name}: neighbors of ${p}`, neighborText(old.neighbors(p)), neighborText(side.neighbors(p)));
    same(`${name}: users of ${p}`, old.licenseUsers(p), side.licenseUsers(p));
    same(`${name}: scope of ${p}`, old.scope(p), side.scope(p));
  }
}

// Each step has a second, which a walk from each file up through all its holders does not keep.
async function checkNested(name, text) {
  const document = parseDocument(text), packed = pack(kernel.encode(new TextEncoder().encode(text))), old = today.open(document), all = old.index();
  const elements = Uint32Array.from({ length: old.n }, (_, p) => p);
  const timed = async (what, work) => { const start = performance.now(), result = await work(); same(`${name}: ${what} within a second`, true, performance.now() - start < 1000); return result; };
  const side = await timed('opening', () => kernel.openPacked(packed));
  for (const [list, start, items] of [['contents', all.contentStart, all.contentItems], ['owners', all.ownerStart, all.ownerItems]]) {
    const found = await timed(list, () => side.lists(list, elements));
    same(`${name}: ${list}`, Array.from(elements, (p) => start[p + 1] - start[p]), found.map(({ length }) => length));
    same(`${name}: items of ${list}`, items, Uint32Array.from(found.flatMap((list) => Array.from(list))));
  }
  await compareViews(name, document, side, same, true);
  for (const needle of ['a, b', 'p1', 'f/9']) same(`${name}: search of Files ${needle}`, old.searchFiles(needle), await timed(`search of ${needle}`, () => side.searchFiles(needle)));
}

// Texts that share up to 22,000 bytes. A sort that calls itself for each of these steps has no stack left.
async function checkSharedTexts() {
  const count = 2800, name = (i) => `${'a'.repeat(8 * i)}1`;
  const side = await openText(JSON.stringify({ '@graph': Array.from({ length: count }, (_, i) => ({ type: 'software_File', spdxId: name(count - 1 - i) })) }));
  side.view({ tab: TAB_IDS.indexOf('files'), sort: { column: COLUMNS.indexOf('id'), descending: false } });
  same('order of texts that share many bytes', Uint32Array.from({ length: count }, (_, i) => count - 1 - i), side.shown());
}

// Base64 of every length that ends a block of 16 characters in its own way, and of each byte.
async function checkBase64() {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 167) ^ (i >> 3));
  for (let length = 0; length <= 64; length++) for (const part of [bytes.subarray(0, length), bytes.subarray(length)]) {
    const text = Buffer.from(part).toString('base64');
    same(`base64 of ${part.length} bytes`, part.slice(), new Uint8Array(await new Response(kernel.fromBase64(kernel.instance(), text)).arrayBuffer()));
  }
}

// Cells that JS gives again take the place of the ones before, also in a column that was read.
async function checkGivenAgain() {
  const side = await openText(DOCUMENTS['order of X and Y']), column = COLUMNS.indexOf('vulnerabilities');
  for (const value of ['zzz', 'aaa']) {
    side.give([{ column, element: 0, items: [{ shown: value, value }] }]);
    same(`filter of the given text ${value}`, ['aaa', 'zzz'].map((text) => Number(text === value)), ['aaa', 'zzz'].map((contains) => side.view({ tab: 0, sort: { column, descending: false }, filters: [{ column, contains, values: null }] }).shown));
    same(`filter values of the given text ${value}`, [value, ''], side.facets(column).map((facet) => facet.value));
  }
}

// A search that stops in the middle must not spoil the next one.
async function checkInterrupted() {
  const side = await openText(DOCUMENTS['characters outside ASCII']);
  const { toLowerCase } = String.prototype;
  String.prototype.toLowerCase = () => { throw new Error('stopped'); };
  try { side.search('ünï'); } catch {} finally { String.prototype.toLowerCase = toLowerCase; }
  same('search after one that stopped', 2, side.search('ünï').length);
}

async function check(name, text) {
  let document;
  try { document = parseDocument(text); } catch (error) { console.log(`${name}: today refuses it (${error.message})`); return; }
  const writer = encoder();
  for (const element of graphOf(document)) writer.add(element);
  const image = writer.finish(document.root), raw = readImage(image.buffer, image.byteOffset);
  if (broken) raw.values[raw.values.length >> 1] ^= 1;
  const packed = pack(raw);
  const old = today.open(document), sections = unpack(packed);
  for (const section of Object.keys(raw)) same(`${name}: ${section} after pack and unpack`, raw[section], sections[section]);
  const before = failures;
  compare(`${name}, twin`, old, twin.open(sections), document);
  const side = await kernel.openPacked(packed);
  compare(`${name}, kernel`, old, side, document);
  await compareViews(name, document, side, same, old.n > 20_000);
  for (const needle of EDGE_NEEDLES) {
    same(`${name}: search ${JSON.stringify(needle)}`, old.search(needle.trim()), side.search(needle.trim()));
    same(`${name}: search of Files ${JSON.stringify(needle)}`, old.searchFiles(needle.trim()), side.searchFiles(needle.trim()));
  }
  const pieces = [];
  for (const piece of side.exportPieces(1 << 10)) { pieces.push(piece); if (pieces.length === 2) side.instance.exports.input(8 << 20); }
  same(`${name}: small pieces of the export, kept while the memory grows`, hashOf(side.exportPieces()), hashOf(pieces));
  const encoded = kernel.encode(new TextEncoder().encode(text));
  if (name === 'keys') same(`${name}: export of the image that the kernel writes`, hashOf(indentedPieces(document)), hashOf(wholeExport(twin.open(encoded))));
  else for (const section of Object.keys(raw)) same(`${name}: ${section} that the kernel writes`, raw[section], encoded[section]);
  if (failures === before && paths.length > 0) console.log(`${name}: equal`);
}

const read = (path) => readFileSync(path, 'utf8').replace(/^\ufeff/, '');
const fixtures = () => globSync('../fixtures/**/*.{json,jsonld}', { cwd: import.meta.dirname }).filter((path) => !path.includes('/agl/') && !path.includes('manifest.json')).sort();
const jobs = paths.length > 0 ? paths.map((path) => () => check(basename(path), read(path))) : [
  ...Object.entries(DOCUMENTS).map((entry) => () => check(...entry)),
  ...Object.entries(NESTED).map((entry) => () => checkNested(...entry)),
  ...Object.entries(LONG_LISTS).map(([name, text]) => async () => compareViews(name, parseDocument(text), await openText(text), same, true)),
  checkInterrupted, checkBase64, checkSharedTexts, checkGivenAgain,
  ...fixtures().map((path) => () => check(path.replace('../fixtures/', ''), read(`${import.meta.dirname}/${path}`))),
];
for (const job of jobs.filter((_, i) => i % parts === first - 1)) await job();
if (paths.length === 0 && first === 1) {
  const { status, stdout } = spawnSync('npx', ['tsc', '--noEmit', '-p', import.meta.dirname], { encoding: 'utf8' });
  same('errors of the type check', [0, ''], [status, stdout]);
}
same('facts of the schema in Rust', schema.text, readFileSync(schema.path, 'utf8'));
same('paths of this machine in the module', [], [homedir(), import.meta.dirname].filter((path) => readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)).includes(path)));
console.log(`${checks} comparisons, ${failures} differences`);
process.exitCode = failures > 0 ? 1 : 0;
