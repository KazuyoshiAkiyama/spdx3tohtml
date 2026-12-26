// Compares the kernel with today's code, on whole results. HALF, REFUSED and ONE_ELEMENT are the known differences, and all else must be equal.
// --break changes one name in the document of the kernel, which must then differ.
// usage: node check.mjs [--break] [--part 2/3] <document.json>...   (without a path: the fixtures and documents.mjs)
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { graphOf, indentedPieces, parseDocument } from '../src/model/document.ts';
import { removeElementCascade } from '../src/model/edit.ts';
import { tableIndexOf } from '../src/model/table-index.ts';
import { compareViews } from './check-view.mjs';
import { DOCUMENTS, LONG_LISTS, NESTED, ONE_ELEMENT, REFUSED } from './documents.mjs';
import * as node from './kernel-node.mjs';
import { editing, perVersion } from './edits.ts';
import { fromBase64, open, seedHashes } from './kernel.ts';
import { readFindings } from './rows.ts';
import { differences, finish, hashOf, same } from './same.mjs';

const { values: { break: broken, part }, positionals: paths } = parseArgs({ allowPositionals: true, options: { break: { type: 'boolean', default: false }, part: { type: 'string', default: '1/1' } } });
const [first, parts] = part.split('/').map(Number);
// Texts that share up to 22,000 bytes. A sort that calls itself for each of these steps has no stack left.
async function checkSharedTexts() {
  const count = 2800, name = (i) => `${'a'.repeat(8 * i)}1`;
  const side = await node.openText(JSON.stringify({ '@graph': Array.from({ length: count }, (_, i) => ({ type: 'software_File', spdxId: name(count - 1 - i) })) }));
  side.view({ tab: 'files', sort: { column: 'id', direction: 'asc' } });
  same('order of texts that share many bytes', Uint32Array.from({ length: count }, (_, i) => count - 1 - i), side.shown());
}

// Base64 of every length that ends a block of 16 characters in its own way, and of each byte.
async function checkBase64() {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 167) ^ (i >> 3));
  for (let length = 0; length <= 64; length++) for (const part of [bytes.subarray(0, length), bytes.subarray(length)]) {
    const text = Buffer.from(part).toString('base64');
    same(`base64 of ${part.length} bytes`, part.slice(), new Uint8Array(await new Response(fromBase64(text)).arrayBuffer()));
  }
}

// Cells that JS gives again take the place of the ones before, also in a column that was read.
async function checkGivenAgain() {
  const side = await node.openText(DOCUMENTS['order of X and Y']), column = 'vulnerabilities', tab = 'packages';
  for (const value of ['zzz', 'aaa']) {
    side.give([{ tab, column, element: 0, items: [{ shown: value, value }] }]);
    same(`filter of the given text ${value}`, ['aaa', 'zzz'].map((text) => Number(text === value)), ['aaa', 'zzz'].map((contains) => side.view({ tab, sort: { column, direction: 'asc' }, filters: { [column]: { contains, values: null } } }).shown));
    same(`filter values of the given text ${value}`, [value, ''], side.facets(tab, column).map((facet) => facet.value));
  }
}

// Undo leads to a version whose last question was for another tab than that of the version left.
async function checkFacetsAfterUndo() {
  const side = await node.openText(DOCUMENTS['cells of Files']), edits = editing(side, await readFindings(side)), values = () => ['concluded', 'supplier', 'files'].map((column) => side.facets('packages', column));
  side.view({ tab: 'packages' });
  const before = values();
  edits.set({ index: 0, key: 'name' }, 'another');
  side.view({ tab: 'packages' });
  side.view({ tab: 'files' });
  edits.undo();
  same('filter values after an undo', before, values());
}

// Each removed relationship adds an id to look for in the lists of the others.
async function checkLongRemoval() {
  const files = Array.from({ length: 8000 }, (_, i) => `f/${i}`), graph = [{ type: 'software_Package', spdxId: 'p' }, ...files.flatMap((spdxId) => [{ type: 'software_File', spdxId }, { type: 'Relationship', spdxId: `r/${spdxId}`, from: 'p', to: [spdxId], relationshipType: 'contains' }])];
  const text = JSON.stringify({ '@graph': [...graph, { type: 'software_Sbom', spdxId: 's', element: graph.map(({ spdxId }) => spdxId) }] });
  const side = await node.openText(text), start = performance.now();
  side.remove(0);
  const took = performance.now() - start;
  same('ms of a removal with 8,000 relationships, at most 500', 500, Math.max(500, took));
  same('a removal with 8,000 relationships', hashOf(indentedPieces(removeElementCascade(parseDocument(text), 0).document)), hashOf(side.exportPieces()));
}

// What is kept for versions goes with them: the kernel has the shown one and 100 before it.
async function checkVersions() {
  const side = await node.openText(DOCUMENTS['order of X and Y']), kept = new Map(), numbers = perVersion(side, kept);
  const change = (i) => { side.edit([{ do: 'set', node: 0, key: 'name', text: `"${i}"` }]); numbers.set(i); };
  for (let i = 0; i < 130; i++) change(i);
  same('versions that are kept', [101, 101], [side.facts().versions.length, kept.size]);
  for (let i = 0; i < 60; i++) side.step(false);
  same('what a version was left with', 69, numbers.get());
  change('a');
  same('versions after those that were taken back', [42, 42, false], [side.facts().versions.length, kept.size, side.facts().canRedo]);
}

async function checkSecondOpen() {
  const instance = node.instance(), opened = (text) => { const { image } = node.encode(new TextEncoder().encode(text)); return open(instance, new Blob([image]).stream(), image.length); };
  const text = DOCUMENTS['order of X and Y'];
  same('a damaged image is refused', 'refused', await open(instance, new Blob([new Uint8Array(9)]).stream(), 9).then(() => 'read', () => 'refused'));
  (await opened(DOCUMENTS.vulnerabilities)).edit([{ do: 'set', node: 0, key: 'name', text: '"x"' }]);
  const side = await opened(text), { versions, canUndo } = side.facts();
  side.step(false);
  same('a second document has no version of the first', [1, false, hashOf(indentedPieces(parseDocument(text)))], [versions.length, canUndo, hashOf(side.exportPieces())]);
}

// The decided difference of a rename: renameToday of check-edits.mjs has the same rule for random edits.
async function checkRenamedReferences() {
  const graph = (id) => ({ '@graph': [{ type: 'software_Package', spdxId: id }, { type: 'Relationship', spdxId: 'r', from: { '@id': id, name: 'x' }, to: [{ '@id': 'b' }, { '@id': id }, { spdxId: id }, { spdxId: id, name: 'x' }, id], relationshipType: 'contains' }] });
  const side = await node.openText(JSON.stringify(graph('a'))), edits = editing(side, await readFindings(side));
  const expect = (what, id) => same(`${what} and the references that are objects`, hashOf(indentedPieces(parseDocument(JSON.stringify(graph(id))))), hashOf(side.exportPieces()));
  edits.set({ index: 0, key: 'spdxId' }, 'new');
  expect('a rename', 'new');
  side.step(false);
  expect('the undo of a rename', 'a');
}

async function checkSeeds() {
  const bytes = new TextEncoder().encode(DOCUMENTS['texts in ASCII']), instance = node.instance();
  seedHashes(instance);
  same('an image with another seed', node.encode(bytes).image, node.encode(bytes, undefined, instance).image);
}

async function checkRefused(name, [text, reason]) {
  parseDocument(text); // Today's code reads it.
  const said = await node.openText(text).then(() => 'read', (error) => error.message);
  same(`${name}: refused by the kernel`, reason, said.includes(reason) ? reason : said);
}

// Half of a character of two in UTF-16. By decision the kernel reads U+FFFD and counts them, and today's code keeps them, so it gets U+FFFD here.
// Behind an escaped backslash it is no half.
const HALF = /(?<=(?<!\\)(?:\\\\)*)(?:\\ud[89ab]..(?!\\ud[c-f])|(?<!\\ud[89ab]..)\\ud[c-f]..)/gi;

async function check(name, text) {
  let document, inexactNumbers = 0;
  try { document = parseDocument(text.replace(HALF, '\ufffd'), { onInexactNumber: () => inexactNumbers++ }); } catch { return same(`${name}: refused as today`, ONE_ELEMENT.includes(name) ? 'read' : 'refused', await node.openText(text).then(() => 'read', () => 'refused')); }
  const before = differences(), isLarge = graphOf(document).length > 20_000;
  let kernelText = text;
  if (broken) {
    const changed = parseDocument(text), element = graphOf(changed)[graphOf(changed).length >> 1];
    element.name = `${element.name}x`;
    kernelText = [...indentedPieces(changed)].join('');
  }
  const side = await node.openText(kernelText);
  same(`${name}: warnings`, { replaced: false, halves: text.match(HALF)?.length ?? 0, inexactNumbers }, side.report);
  await compareViews(name, document, side, isLarge);
  const { counts, document: at } = tableIndexOf(document);
  same(`${name}: counts and document`, [counts, at], [side.facts().counts, side.facts().document]);
  same(`${name}: export`, hashOf(indentedPieces(document)), hashOf(side.exportPieces()));
  const pieces = [];
  for (const piece of side.exportPieces(1 << 10)) { pieces.push(piece); if (pieces.length === 2) side.instance.exports.input(8 << 20); }
  same(`${name}: small pieces of the export, kept while the memory grows`, hashOf(side.exportPieces()), hashOf(pieces));
  if (differences() === before && paths.length > 0) console.log(`${name}: equal`);
}

const read = (path) => readFileSync(path, 'utf8').replace(/^\ufeff/, '');
const fixtures = () => globSync('../fixtures/**/*.{json,jsonld}', { cwd: import.meta.dirname }).filter((path) => !path.includes('/agl/') && !path.includes('manifest.json')).sort();
const viewsOf = (name, text) => async () => compareViews(name, parseDocument(text), await node.openText(text), true);
const jobs = paths.length > 0 ? paths.map((path) => () => check(basename(path), read(path))) : [
  ...Object.entries(DOCUMENTS).map((entry) => () => check(...entry)),
  ...Object.entries(REFUSED).map((entry) => () => checkRefused(...entry)),
  ...Object.entries({ ...NESTED, ...LONG_LISTS }).map((entry) => viewsOf(...entry)),
  checkBase64, checkSharedTexts, checkGivenAgain, checkFacetsAfterUndo, checkLongRemoval, checkVersions, checkSecondOpen, checkRenamedReferences, checkSeeds,
  ...fixtures().map((path) => () => check(path.replace('../fixtures/', ''), read(`${import.meta.dirname}/${path}`))),
];
const chosen = jobs.filter((_, i) => i % parts === first - 1);
if (chosen.length === 0) throw new Error(`There is no part ${part}`);
for (const job of chosen) await job();
if (paths.length === 0 && first === 1) {
  const { status, stdout } = spawnSync('npx', ['tsc', '--noEmit', '-p', import.meta.dirname], { encoding: 'utf8' });
  same('errors of the type check', [0, ''], [status, stdout]);
}
same('paths of this machine in the module', [], [homedir(), import.meta.dirname].filter((path) => readFileSync(new URL('../dist/trial/kernel.wasm', import.meta.url)).includes(path)));
finish();
