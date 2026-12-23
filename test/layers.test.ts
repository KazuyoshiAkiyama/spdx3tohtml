import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { imports, repoSources } from './support/imports.ts';

const CORE = ['src/model/', 'src/html/', 'src/config/', 'src/notice/'];
const PARTS_ENTRY = 'src/parts/index.ts';
const PAGE_VERSION_SOURCE = 'package.json';

const isCore = (path: string): boolean => CORE.some((folder) => path.startsWith(folder));
const isUi = (path: string): boolean => path.startsWith('src/app/');
const isCli = (path: string): boolean => path.startsWith('src/cli/');

function breaches(): string[] {
  return imports(['src']).flatMap(([from, specifier, to]) => {
    const found: string[] = [];
    if ((isCore(from) || isUi(from)) && specifier.startsWith('node:')) found.push(`${from} imports ${specifier}: core and ui import no node: module`);
    if (isCore(from) && to !== null && !isCore(to) && to !== PARTS_ENTRY) found.push(`${from} imports ${specifier}: core imports only core and ${PARTS_ENTRY}`);
    if (isUi(from) && to !== null && !isUi(to) && !isCore(to) && to !== PARTS_ENTRY && to !== PAGE_VERSION_SOURCE) found.push(`${from} imports ${specifier}: ui imports only ui, core and ${PARTS_ENTRY}`);
    if (isCli(from) && to !== null && isUi(to)) found.push(`${from} imports ${specifier}: cli imports nothing from src/app`);
    return found;
  });
}

function processUsers(): string[] {
  return [...CORE, 'src/app/'].flatMap((folder) => [...repoSources(folder)])
    .filter((file) => /\bprocess\./.test(readFileSync(repoPath(file), 'utf8')))
    .map((file) => `${file} names process: core and ui run without Node.js`);
}

describe('layers', () => {
  it('keeps core free of the command and the page, the page free of the command, and the command free of the page', () => {
    assert.ok(imports(['src']).some(([from, , to]) => isCli(from) && to !== null && isCore(to)));
    assert.deepEqual(breaches(), []);
  });

  it('keeps core and the page free of the Node.js process global', () => {
    assert.deepEqual(processUsers(), []);
  });
});
