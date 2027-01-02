import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { elementId } from '../../src/model/document.ts';
import { openText } from '../../src/kernel/node.ts';
import { childrenOf, detailsOf, popupOf, Refused, removeNode, topCards } from '../../src/kernel/index.ts';
import { TAB_CELL_KINDS, type ColumnId } from '../../src/model/tables.ts';
import { GRID_TABS } from '../../src/model/tabs.ts';
import { tempDir } from './temp.ts';
import { assertSameNormalized } from '../normalized.ts';
import { loadAssets } from '../../src/assets.ts';
import { fixture, repoPath } from '../fixture.ts';
import { makeRandom, type Random } from '../random-edits.ts';
import { runCli } from './cli.ts';
import type { Extra } from './expected.ts';
import { answersOf, openKernel } from './kernel-answers.ts';

const SEEDS = ['small-package.spdx.json', 'minimum-elements.spdx.json', 'incomplete-sample.spdx.json', 'zephyr-shape.spdx.json', 'vex/sbom.spdx.json', 'diff/after.spdx.json', 'corpus/synthetic/cycles.json', 'corpus/synthetic/hostile-strings.json', 'corpus/synthetic/duplicate-identifiers.json'].map(fixture);
const VEX = ['vex/vendor.openvex.json', 'vex/distributor.openvex.json'].map(fixture);

const KEYS = ['type', '@type', 'spdxId', '@id', '@graph', '@context', 'from', 'to', 'relationshipType', 'creationInfo', 'element', 'rootElement', 'import', 'verifiedUsing', 'externalIdentifier', 'name', 'software_packageUrl', 'software_copyrightText', 'security_assessedElement', '__proto__', 'constructor', 'toString', '', '5', 'statements', 'vulnerability', 'products', 'subcomponents', 'identifiers', 'status', 'justification', 'timestamp'];
const VALUES: unknown[] = [null, true, false, 0, -1, 1e308, 9007199254740993, 1.5, '', ' ', '\0', '\ud800', '日本語 😀', '<script>', '</script>', '<!--', '__proto__', 'constructor', 'contains', 'Relationship', 'software_Package', 'SpdxDocument', 'CreationInfo', '_:b0', 'pkg:npm/%', 'pkg:npm/a@1?x=%zz#', 'https://[', '2026-99-99T00:00:00Z', [], {}, [[]], [null], [{}], { type: 'software_Package' }, { '@value': 'x' }, { '@id': '_:b0' }];
const PIECES = ['{', '}', '[', ']', ',', ':', '"', '\\', '\\u', '\\ud800', '\\u0000', '-', '1e999', 'null', '\ufeff', '\0', '/*', '//', "'", '{"a":1,"a":2}', '['.repeat(70), '{"x":'.repeat(70)];

type Holder = Record<string, unknown> | unknown[];

function holders(root: unknown): Holder[] {
  const found: Holder[] = [], waiting = [root];
  while (waiting.length > 0) {
    const value = waiting.pop();
    if (typeof value !== 'object' || value === null) continue;
    found.push(value as Holder);
    waiting.push(...Object.values(value));
  }
  return found;
}

function put(holder: Holder, key: string, value: unknown): void {
  Object.defineProperty(holder, key, { value, writable: true, enumerable: true, configurable: true });
}

function changeValues(text: string, random: Random, most: number): string {
  const root: unknown = JSON.parse(text), all = holders(root);
  const ids = all.flatMap((holder) => elementId(holder as never) ?? []);
  for (let left = 1 + random.int(most); left > 0; left -= 1) {
    const holder = random.pick(all)!, keys = Object.keys(holder), key = random.pick(keys);
    // A copy, because a value inside itself is no JSON.
    const copied = (): unknown => JSON.parse(JSON.stringify(random.pick(all)));
    const value = random.pick([random.pick(VALUES), random.pick(ids) ?? 'x', copied()]);
    if (Array.isArray(holder)) {
      if (random.next() < 0.5) holder.splice(random.int(holder.length + 1), random.int(3)); else holder.splice(random.int(holder.length + 1), 0, value);
    } else if (key === undefined || random.next() < 0.3) put(holder, random.pick(KEYS)!, value);
    else if (random.next() < 0.3) Reflect.deleteProperty(holder, key);
    else put(holder, key, value);
  }
  return JSON.stringify(root);
}

function changeText(text: string, random: Random): string {
  for (let left = 1 + random.int(4); left > 0; left -= 1) {
    const at = random.int(text.length + 1), long = random.int(random.next() < 0.5 ? 4 : 400);
    text = random.next() < 0.2 ? text.slice(0, at) : text.slice(0, at) + (random.next() < 0.5 ? random.pick(PIECES) : text.slice(random.int(text.length)).slice(0, long)) + text.slice(at + random.int(long + 1));
  }
  return text;
}

export function damaged(seed: number): string {
  const random = makeRandom(seed), isVex = commandOf(seed).includes('--vex'), text = random.pick(isVex ? VEX : SEEDS)!, kind = random.next();
  // The schema of OpenVEX refuses most files with several changes.
  const change = (): string => changeValues(text, random, isVex ? 1 : 6);
  if (kind < 0.7) return change();
  return changeText(kind < 0.85 ? text : change(), random);
}

// Opens the document as the page does, and asks what the tables, the details, the graph, the validation and the export ask. Gives whether it opens.
export function useDocument(text: string, seed: number): boolean {
  let side;
  try {
    side = openText(text);
  } catch (error) {
    assert.ok(error instanceof Refused, error instanceof Error ? error.stack : String(error));
    return false;
  }
  const answers = answersOf(side), random = makeRandom(seed), first = answers.exported(), size = answers.size();
  const { inexactNumbers, halves } = side.report;
  // Each of these changes a value, and the command and the page say so.
  if (inexactNumbers === 0 && halves === 0) assertSameNormalized(first, text.replace(/^\ufeff/, ''));
  assertSameNormalized(answersOf(openText(first)).exported(), first);
  const look = (): void => {
    // New ones, because the findings change with the document.
    const answers = answersOf(side);
    for (const tab of GRID_TABS) {
      for (const row of answers.rows(tab).slice(0, 20)) row.cells();
      answers.view(tab, { query: 'a', sort: { column: random.pick(Object.keys(TAB_CELL_KINDS[tab]) as ColumnId[])!, direction: 'desc' } });
    }
    answers.documentTab();
    answers.issues();
    answers.graph({});
    for (const { card } of topCards(side, 0, 20).items) childrenOf(side, card, 0, 20);
  };
  look();
  if (size > 0) {
    const node = random.int(size);
    detailsOf(side, node, null);
    popupOf(side, node);
    removeNode(side, node, random.next() < 0.5);
    look();
    side.step(false);
    assert.equal(answers.exported(), first);
  }
  return true;
}

const GOOD = fixture('vex/sbom.spdx.json');
const COMMANDS: string[][] = [['damaged.json'], ['rehash', 'damaged.json'], ['good.json', '--diff', 'damaged.json'], ['damaged.json', '--diff', 'good.json'], ['good.json', '--vex', 'damaged.json']];

function commandOf(seed: number): string[] {
  return COMMANDS[seed % COMMANDS.length]!;
}

// Opens the page of --diff or --vex, whose second document the command only embeds or checks.
async function usePair(text: string, extra: Extra): Promise<void> {
  const answers = await openKernel(text, extra);
  for (const tab of answers ? GRID_TABS : []) for (const row of answers!.rows(tab).slice(0, 20)) row.cells();
}

// For each seed, gives a damaged document to the command and to the page. A message names the seed.
export async function fuzz(from: number, to: number): Promise<{ opened: number; refused: number }> {
  const assets = loadAssets(repoPath('dist')), cwd = tempDir('spdx3-fuzz-'), count = { opened: 0, refused: 0 };
  writeFileSync(join(cwd, 'good.json'), GOOD);
  try {
    for (let seed = from; seed <= to; seed += 1) {
      const text = damaged(seed), command = commandOf(seed);
      try {
        writeFileSync(join(cwd, 'damaged.json'), text);
        const opens = useDocument(text, seed), { code, out, err } = await runCli([...command, '-o', '-'], assets, { cwd });
        assert.ok(code === 0 || code === 2, `exit code ${code}: ${err}`);
        // The page opens a document with a ring, as an adapter can give it one.
        if (!command.includes('--vex')) assert.equal(code === 0 || / in a ring: /.test(err), opens, `exit code ${code}, and the page ${opens ? 'opens' : 'refuses'} it: ${err}`);
        assert.equal(out === '', code === 2);
        if (code === 0 && command.includes('--vex')) await usePair(GOOD, { vex: [{ name: 'damaged.json', text }] });
        if (opens && command.includes('--diff')) await (command[0] === 'good.json' ? usePair(GOOD, { before: text }) : usePair(text, { before: GOOD }));
        assert.match(err, code === 2 ? /^(Warning: [^\n]+\n)*[^\n]+\n$/ : /^([^\n]+\n)*$/);
        assert.doesNotMatch(err, /^\s+at |RangeError|TypeError|unreachable|spdx3tohtml stopped/m);
        count[opens ? 'opened' : 'refused'] += 1;
      } catch (error) {
        throw new Error(`seed ${seed}, ${command.join(' ')}: node scripts/tests.mjs test/fuzz.heavy.test.ts with FUZZ_SEEDS=${seed}-${seed}`, { cause: error });
      }
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  assert.equal(count.opened + count.refused, to - from + 1, 'FUZZ_SEEDS is <first>-<last>');
  return count;
}
