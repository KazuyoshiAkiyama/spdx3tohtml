import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { imports, repoSources } from './support/imports.ts';

interface Layer {
  name: string;
  folders: readonly string[];
  mayImport: readonly string[];
  node: readonly string[] | 'any';
}

const CORE = ['src/model/', 'src/html/', 'src/config/', 'src/notice/'];
const PARTS_ENTRY = 'src/parts/index.ts';
// The page and the command read their version here until a version constant replaces the import.
const VERSION_SOURCE = 'package.json';

const LAYERS: readonly Layer[] = [
  { name: 'core', folders: CORE, mayImport: [...CORE, PARTS_ENTRY], node: [] },
  { name: 'the page', folders: ['src/app/'], mayImport: ['src/app/', ...CORE, PARTS_ENTRY, VERSION_SOURCE], node: [] },
  { name: 'the command', folders: ['src/cli/'], mayImport: ['src/cli/', ...CORE, 'src/parts/', VERSION_SOURCE], node: 'any' },
];

const within = (path: string, prefixes: readonly string[]): boolean => prefixes.some((prefix) => path.startsWith(prefix));

function breaches(): string[] {
  const edges = imports(['src']);
  return LAYERS.flatMap((layer) => {
    const own = edges.filter(([from]) => within(from, layer.folders));
    if (own.length === 0) return [`${layer.name}: no file of ${layer.folders.join(', ')} imports anything, so the rule checks nothing`];
    return own.flatMap(([from, specifier, to]) => {
      if (to !== null && !within(to, layer.mayImport)) return [`${from} imports ${specifier}: ${layer.name} imports only ${layer.mayImport.join(', ')}`];
      if (isBuiltin(specifier) && layer.node !== 'any' && !layer.node.includes(specifier)) return [`${from} imports ${specifier}: ${layer.name} imports no node: module${layer.node.length > 0 ? ` but ${layer.node.join(', ')}` : ''}`];
      return [];
    });
  });
}

function processUsers(): string[] {
  return LAYERS.filter((layer) => layer.node !== 'any').flatMap((layer) =>
    layer.folders.flatMap((folder) => [...repoSources(folder)])
      .filter((file) => /\bprocess\./.test(readFileSync(repoPath(file), 'utf8')))
      .map((file) => `${file} names process: ${layer.name} runs without Node.js`));
}

describe('layers', () => {
  it('lets each layer import only what its row allows', () => {
    assert.deepEqual(breaches(), []);
  });

  it('keeps the layers that run without Node.js free of the process global', () => {
    assert.deepEqual(processUsers(), []);
  });
});
