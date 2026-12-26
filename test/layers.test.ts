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
const KERNEL_ENTRY = 'src/kernel/index.ts';
const CONVERT = 'src/convert/';
const ASSETS = 'src/assets.ts';

const LAYERS: readonly Layer[] = [
  { name: 'core', folders: CORE, mayImport: [...CORE, PARTS_ENTRY], node: [] },
  { name: 'the conversion', folders: [CONVERT], mayImport: [CONVERT, ASSETS, ...CORE, PARTS_ENTRY, 'src/parts/node.ts', KERNEL_ENTRY], node: ['node:buffer', 'node:stream', 'node:string_decoder', 'node:util/types', 'node:zlib'] },
  { name: 'the page', folders: ['src/app/'], mayImport: ['src/app/', ...CORE, PARTS_ENTRY, KERNEL_ENTRY], node: [] },
  { name: 'the kernel', folders: ['src/kernel/'], mayImport: ['src/kernel/', 'src/model/', 'src/config/'], node: ['node:fs'] },
  { name: 'the assets', folders: [ASSETS], mayImport: CORE, node: ['node:fs', 'node:path', 'node:zlib'] },
  { name: 'the API', folders: ['src/index.ts'], mayImport: [CONVERT, ASSETS, ...CORE], node: ['node:path', 'node:url'] },
  { name: 'the parts', folders: ['src/parts/'], mayImport: ['src/parts/'], node: ['node:zlib'] },
  { name: 'the command', folders: ['src/cli/'], mayImport: ['src/cli/', CONVERT, ASSETS, ...CORE, 'src/parts/', KERNEL_ENTRY], node: 'any' },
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

function unplaced(): string[] {
  return [...repoSources('src')].flatMap((file) => {
    const rows = LAYERS.filter((layer) => within(file, layer.folders)).length;
    return rows === 1 ? [] : [`${file} lies in ${rows} rows: each file of src lies in one`];
  });
}

function processUsers(): string[] {
  return LAYERS.filter((layer) => layer.node !== 'any').flatMap((layer) =>
    [...repoSources('src')].filter((file) => within(file, layer.folders) && /\bprocess\./.test(readFileSync(repoPath(file), 'utf8')))
      .map((file) => `${file} names process: only the command reads the process global`));
}

describe('layers', () => {
  it('lets each layer import only what its row allows', () => {
    assert.deepEqual(breaches(), []);
  });

  it('places each file of src in one row', () => {
    assert.deepEqual(unplaced(), []);
  });

  it('keeps the process global in the command', () => {
    assert.deepEqual(processUsers(), []);
  });
});

const PARTS = 'src/parts/';
const ENTRIES = new Set(['src/parts/index.ts', 'src/parts/node.ts']);
const ALLOWED_BARE_IMPORTS: Readonly<Record<string, readonly string[]>> = { 'src/parts/node.ts': ['node:zlib'] };

function partsBreaches(folders: readonly string[]): string[] {
  const inside = (path: string): boolean => path.startsWith(PARTS);
  return imports(folders).flatMap(([from, specifier, to]) => {
    if (inside(from)) return (to === null ? ALLOWED_BARE_IMPORTS[from]?.includes(specifier) : inside(to) && to !== 'src/parts/node.ts') ? [] : [`${from} imports ${specifier}`];
    return to !== null && inside(to) && !ENTRIES.has(to) ? [`${from} imports ${specifier}`] : [];
  });
}

describe('src/parts', () => {
  it('imports nothing outside itself but node:zlib in its Node.js entry, which no other file of it imports, and is used only through its entries', () => {
    const all = imports(['src', 'scripts', 'test']);
    assert.ok(all.some(([, , to]) => to === 'src/parts/index.ts'));
    assert.ok(all.some(([from, specifier]) => from === 'src/parts/node.ts' && specifier === 'node:zlib'));
    assert.deepEqual(partsBreaches(['src', 'scripts', 'test']), []);
  });
});

describe('src/kernel', () => {
  it('is used only through its entries, and no file of it reads files but its Node.js entry, which no other one imports', () => {
    const node = 'src/kernel/node.ts';
    const all = imports(['src', 'scripts', 'test']), inside = (path: string | null): boolean => path?.startsWith('src/kernel/') ?? false;
    assert.ok(all.some(([, , to]) => to === KERNEL_ENTRY));
    assert.deepEqual(all.filter(([from, specifier, to]) => (inside(from) ? to === node || (specifier === 'node:fs' && from !== node) : inside(to) && to !== KERNEL_ENTRY && to !== node)), []);
  });
});
