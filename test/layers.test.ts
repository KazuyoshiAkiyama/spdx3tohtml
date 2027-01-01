import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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
const KERNEL_ENTRY = 'src/kernel/index.ts';
const CONVERT = 'src/convert/';
const ASSETS = 'src/assets.ts';

const LAYERS: readonly Layer[] = [
  { name: 'core', folders: CORE, mayImport: [...CORE], node: [] },
  { name: 'the conversion', folders: [CONVERT], mayImport: [CONVERT, ASSETS, ...CORE, KERNEL_ENTRY], node: ['node:buffer', 'node:stream', 'node:string_decoder', 'node:util/types', 'node:zlib'] },
  { name: 'the page', folders: ['src/app/'], mayImport: ['src/app/', ...CORE, KERNEL_ENTRY], node: [] },
  { name: 'the kernel', folders: ['src/kernel/'], mayImport: ['src/kernel/', 'src/model/', 'src/config/'], node: ['node:fs'] },
  { name: 'the assets', folders: [ASSETS], mayImport: CORE, node: ['node:fs', 'node:path', 'node:zlib'] },
  { name: 'the API', folders: ['src/index.ts'], mayImport: [CONVERT, ASSETS, ...CORE], node: ['node:path', 'node:url'] },
  { name: 'the command', folders: ['src/cli/'], mayImport: ['src/cli/', CONVERT, ASSETS, ...CORE, KERNEL_ENTRY], node: 'any' },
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

// The modules that lead back to themselves, each with those that it uses.
function onCycles(edges: readonly (readonly [string, string])[]): string[] {
  const left = new Set(edges.flat());
  const open = (name: string): string[] => edges.flatMap(([from, to]) => (from === name && left.has(to) ? [to] : []));
  const isDone = (name: string): boolean => open(name).length === 0;
  for (let done = [...left].filter(isDone); done.length > 0; done = [...left].filter(isDone)) done.forEach((name) => left.delete(name));
  return [...left].map((name) => `${name} uses ${open(name).join(', ')}`);
}

// Methods of Rust or spdx3-rs that one module of the kernel has under the same name. Without its name here, such a method shows as a cycle that is none.
const ALSO_ELSEWHERE = new Set(['load', 'nodes', 'set', 'skip', 'split']);

// The modules that a module names, and those whose methods it calls. A method that several modules define counts for none.
function kernelEdges(): [string, string][] {
  const sources = readdirSync(repoPath('kernel', 'src'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.rs'))
    .map((file) => [file, readFileSync(repoPath('kernel', 'src', file), 'utf8').replace(/\/\/.*/g, '').split('#[cfg(test)]')[0]!] as const);
  const definedIn = new Map<string, Set<string>>();
  for (const [file, text] of sources) for (const [, name] of text.matchAll(/\bfn (\w+)(?:<[^(]*>)?\(\s*&?(?:'\w+ )?(?:mut )?self\b/g)) definedIn.set(name!, (definedIn.get(name!) ?? new Set()).add(file));
  return sources.flatMap(([file, text]) => {
    assert.doesNotMatch(text, /\bsuper::|\bcrate::\{|\bcrate::exports\b/, `${file}: this check reads only paths such as crate::tabs::Tabs`);
    const named = Array.from(text.matchAll(/\bcrate::(\w+)/g), ([, used]) => `${used}.rs`);
    const called = Array.from(text.matchAll(/\.(\w+)\(/g), ([, name]) => name!).filter((name) => !ALSO_ELSEWHERE.has(name)).flatMap((name) => { const files = [...definedIn.get(name) ?? []]; return files.length === 1 ? files : []; });
    return [...new Set([...named, ...called])].filter((used) => used !== file).map((used): [string, string] => [file, used]);
  });
}

describe('layers', () => {
  it('has no cycle among the modules of src, types included', () => {
    assert.deepEqual(onCycles(imports(['src']).flatMap(([from, , to]) => (to === null ? [] : [[from, to] as const]))), []);
  });

  it('has no cycle among the modules of the kernel', () => {
    const edges = kernelEdges();
    assert.ok(edges.length > 100);
    assert.deepEqual(onCycles(edges), []);
  });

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

describe('src/kernel', () => {
  it('is used only through its entries, and no file of it reads files but its Node.js entry, which no other one imports', () => {
    const node = 'src/kernel/node.ts';
    const all = imports(['src', 'scripts', 'test']), inside = (path: string | null): boolean => path?.startsWith('src/kernel/') ?? false;
    assert.ok(all.some(([, , to]) => to === KERNEL_ENTRY));
    assert.deepEqual(all.filter(([from, specifier, to]) => (inside(from) ? to === node || (specifier === 'node:fs' && from !== node) : inside(to) && to !== KERNEL_ENTRY && to !== node)), []);
  });
});
